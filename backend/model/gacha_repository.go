package model

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func loadGachaPlayer(tx *gorm.DB, userID int, now time.Time) (*GachaPlayer, *GachaGameState, error) {
	if userID <= 0 {
		return nil, nil, ErrGachaIntent
	}
	initial, err := common.Marshal(newGachaState(now))
	if err != nil {
		return nil, nil, err
	}
	created := GachaPlayer{UserID: userID, State: GachaDocument(initial), Revision: 1, CreatedAt: now.UnixMilli(), UpdatedAt: now.UnixMilli()}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&created).Error; err != nil {
		return nil, nil, err
	}
	var player GachaPlayer
	if err := lockForUpdate(tx).Where("user_id = ?", userID).First(&player).Error; err != nil {
		return nil, nil, err
	}
	// Establish MySQL's consistent-read snapshot only after serialization. A
	// pre-lock read could miss the action/run committed while this request waited.
	var user User
	if err := tx.Select("id", "status").First(&user, userID).Error; err != nil {
		return nil, nil, err
	}
	if user.Status != common.UserStatusEnabled {
		return nil, nil, ErrGachaIntent
	}
	var state GachaGameState
	state.ContractFeatures, err = loadContractFeatures(tx)
	if err != nil {
		return nil, nil, err
	}
	if err := decodeGachaCipherDocument([]byte(player.State), &state); err != nil {
		return nil, nil, err
	}
	if state.Girls == nil || state.Mats == nil || state.Stars == nil || state.Cleared == nil || state.StaminaMax != 120 || state.Stamina < 0 || state.Stamina > gachaMaxResource || state.Gold < 0 || state.Gold > gachaMaxResource || state.Token < 0 || state.Token > gachaMaxResource || state.Multi < 0 || state.Multi > gachaMaxResource {
		return nil, nil, ErrGachaRunState
	}
	if err := normalizeGachaArtifacts(&state); err != nil {
		return nil, nil, err
	}
	if err := migrateGachaEffort(&state); err != nil {
		return nil, nil, err
	}
	if state.Daily.Date > gachaDay(now) {
		return nil, nil, ErrGachaCaptainClaim
	}
	migrateGachaVoyage(&state)
	if err := syncGachaMarket(&state, now); err != nil {
		return nil, nil, err
	}
	normalizeGachaTeams(&state)
	regenGachaState(&state, now)
	if err := validateGachaAdventureDay(state.Daily.Adventure); err != nil {
		return nil, nil, err
	}
	if err := syncGachaCaptain(&state); err != nil {
		return nil, nil, err
	}
	if err := migrateGachaCaptainDay(tx, userID, &state, now); err != nil {
		return nil, nil, err
	}
	if err := syncGachaFestival(&state, now); err != nil {
		return nil, nil, err
	}
	if err := syncGachaMailbox(&state); err != nil {
		return nil, nil, err
	}
	mailChanged, err := syncGachaLadderMailbox(tx, userID, &state, now)
	if err != nil {
		return nil, nil, err
	}
	competitionMail, err := syncGachaCompetitionMailbox(tx, userID, &state, now)
	if err != nil {
		return nil, nil, err
	}
	mailChanged = mailChanged || competitionMail
	for _, deliver := range []func(*GachaGameState, time.Time) (bool, error){
		syncGachaUpdateMailbox, syncGachaMobileUIMaintenanceMailbox, syncGachaShopUIMaintenanceMailbox,
	} {
		delivered, err := deliver(&state, now)
		if err != nil {
			return nil, nil, err
		}
		mailChanged = mailChanged || delivered
	}
	if state.Tower != nil {
		if err := syncGachaTower(&state, now); err != nil {
			return nil, nil, err
		}
	}
	if err := syncGachaDispatch(&state, userID, now); err != nil {
		return nil, nil, err
	}
	if err := normalizeGachaFriends(&state, now); err != nil {
		return nil, nil, err
	}
	if err := syncGachaCipher(&state, now); err != nil {
		return nil, nil, err
	}
	if err := normalizeGachaCasebook(&state); err != nil {
		return nil, nil, err
	}
	if err := regenGachaSkillPool(&state, now); err != nil {
		return nil, nil, err
	}
	for mode, ids := range state.ModeSquads {
		in := GachaActionIntent{Choice: &mode, Squad: &ids}
		if err := validateGachaModeSquad(in); err != nil {
			return nil, nil, err
		}
		for _, id := range ids {
			if !gachaCardOwned(state.Girls[id]) {
				return nil, nil, ErrGachaRunState
			}
		}
	}
	if err := validateGachaBuildState(&state); err != nil {
		return nil, nil, err
	}
	resetGachaWeeklyModes(&state, now)
	if err := syncGachaGuildProgress(&state, now); err != nil {
		return nil, nil, err
	}
	if state.Expedition.Floor < 1 || state.Expedition.Floor > 11 || state.Expedition.Best < 0 || state.Expedition.Best > 10 || state.WeeklyBoss.Attempts < 0 || state.WeeklyBoss.Attempts > 3 || state.WeeklyBoss.BestDamage < 0 {
		return nil, nil, ErrGachaRunState
	}
	for _, own := range state.Girls {
		if own == nil || own.Copies < 0 || own.Copies > gachaMaxResource || own.Copies > 0 && !gachaCardOwned(own) || own.Talent != "" && (!slices.Contains(gachaTalentIDs, own.Talent) || own.Star < 3) {
			return nil, nil, ErrGachaRunState
		}
	}
	if dust, ok := state.Mats["shard_dust"]; ok && (dust < 0 || dust > gachaMaxResource) {
		return nil, nil, ErrGachaRunState
	}
	if _, ok := state.Mats["shard_dust"]; !ok {
		state.Mats["shard_dust"] = 0
	}
	rules, err := loadGachaProgressionConfig(tx)
	if err != nil {
		return nil, nil, err
	}
	state.ProgressionRules = rules
	if err := normalizeGachaProgression(&state, now, rules); err != nil {
		return nil, nil, err
	}
	if err := initializeGachaInvestments(&state); err != nil {
		return nil, nil, err
	}
	if err := migrateGachaReform(&state); err != nil {
		return nil, nil, err
	}
	if err := migrateGachaGems(&state, now); err != nil {
		return nil, nil, err
	}
	if state.Daily.GoldDraws < 0 || state.Daily.GoldDraws > 3 {
		return nil, nil, ErrGachaRunState
	}
	reconcileGachaCaptainDay(&state)
	// Replay paths can return without storing. Persist the inbox and its outbox
	// delivery marks in this same transaction before returning the locked player.
	if mailChanged {
		if err := storeGachaPlayer(tx, &player, &state, now); err != nil {
			return nil, nil, err
		}
	}
	return &player, &state, nil
}
func storeGachaPlayer(tx *gorm.DB, player *GachaPlayer, state *GachaGameState, now time.Time) error {
	reconcileGachaCaptainDay(state)
	// Any write path that moves girls in or out (squad, dual-team save, story
	// recruits) updates Squad; mirror it back so the preset slots never drift.
	if len(state.Teams) == 4 && state.TeamOn >= 1 && state.TeamOn <= 4 {
		state.Teams[state.TeamOn-1] = slices.Clone(state.Squad)
	}
	if p := state.Progression; p != nil && !p.Legacy && p.Milestones["first_level60_squad"] == 0 && len(state.Squad) >= 4 && len(state.Squad) <= GachaSquadLimit {
		complete := true
		for _, id := range state.Squad {
			complete = complete && state.Girls[id] != nil && state.Girls[id].Level >= 60
		}
		if complete {
			p.Milestones["first_level60_squad"] = now.UnixMilli()
		}
	}
	power, err := GachaSquadPower(state)
	if err != nil {
		return err
	}
	state.Power = power
	if err := refreshGachaPowerRatings(state); err != nil {
		return err
	}
	if state.cipherSeed == "" && state.Cipher != nil {
		var prior struct {
			Seed string `json:"cipher_seed"`
		}
		if err := common.Unmarshal([]byte(player.State), &prior); err != nil || prior.Seed == "" {
			return ErrGachaRunState
		}
		state.cipherSeed = prior.Seed
	}
	data, err := encodeGachaCipherDocument(state)
	if err != nil {
		return err
	}
	columns, err := gachaFleetIndex(player.UserID, state)
	if err != nil {
		return err
	}
	document := GachaDocument(data)
	columns["state"], columns["revision"], columns["updated_at"] = document, player.Revision+1, now.UnixMilli()
	columns["power"], columns["power_version"], columns["arena_points"] = power, gachaPowerVersion, state.Arena.Points
	result := tx.Model(&GachaPlayer{}).Where("user_id = ? AND revision = ?", player.UserID, player.Revision).Updates(columns)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrGachaConcurrent
	}
	player.State = document
	state.cipherSeed = ""
	player.Revision++
	return nil
}
func gachaTransaction(run func(*gorm.DB) error) error {
	var err error
	for attempt := range 4 {
		err = DB.Transaction(run)
		if err == nil {
			return nil
		}
		text := strings.ToLower(err.Error())
		if !errors.Is(err, ErrGachaConcurrent) && !strings.Contains(text, "database is locked") && !strings.Contains(text, "deadlock") && !strings.Contains(text, "serialization failure") && !strings.Contains(text, "could not serialize") {
			return err
		}
		if attempt < 3 {
			time.Sleep(time.Duration(10*(attempt+1)) * time.Millisecond)
		}
	}
	return err
}

func gachaIntentHash(intent any) (string, error) {
	data, err := common.Marshal(intent)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256(data)
	return hex.EncodeToString(hash[:]), nil
}

func GetGachaActionReceipt(userID int, intent GachaActionIntent) (common.RawMessage, error) {
	if userID <= 0 {
		return nil, ErrGachaIntent
	}
	if err := ValidateGachaAction(intent); err != nil {
		return nil, err
	}
	intent.RequestID = strings.ToLower(intent.RequestID)
	hash, err := gachaIntentHash(intent)
	if err != nil {
		return nil, err
	}
	var action GachaAction
	err = DB.Select("intent_hash", "result").Where("user_id = ? AND request_id = ?", userID, intent.RequestID).Take(&action).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if action.IntentHash != hash {
		return nil, ErrGachaReplay
	}
	return common.RawMessage(action.Result), nil
}

func gachaReplayResult(tx *gorm.DB, userID int, requestID, hash string, result any) (bool, error) {
	var action GachaAction
	err := lockForUpdate(tx).Where("user_id = ? AND request_id = ?", userID, strings.ToLower(requestID)).First(&action).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if action.IntentHash != hash {
		return false, ErrGachaReplay
	}
	return true, common.Unmarshal([]byte(action.Result), result)
}
func recordGachaAction(tx *gorm.DB, userID int, requestID, hash string, result any, now time.Time) error {
	data, err := common.Marshal(result)
	if err != nil {
		return err
	}
	return tx.Create(&GachaAction{UserID: userID, RequestID: strings.ToLower(requestID), IntentHash: hash, Result: GachaDocument(data), CreatedAt: now.UnixMilli()}).Error
}
