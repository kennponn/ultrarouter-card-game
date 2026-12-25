package model

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type gachaProfileMeta struct {
	Player           GachaPlayer
	User             User
	TodayKey         string
	PendingMailCount int
	GuildRevision    int64
	ActiveRunID      string
	Daily            GachaDaily
	ActiveCardID     string
	StoredCards      int64
	OnlineMinutes    int
	NeedsInit        bool
	CanUse304        bool
	Compact          bool
	ETag             string
}

func gachaETagMatches(ifNoneMatch, etag string) bool {
	if strings.TrimSpace(ifNoneMatch) == "" || strings.TrimSpace(etag) == "" {
		return false
	}
	norm := func(tag string) string {
		t := strings.TrimSpace(tag)
		t = strings.TrimPrefix(t, "W/")
		return strings.TrimSpace(t)
	}
	target := norm(etag)
	for _, part := range strings.Split(ifNoneMatch, ",") {
		token := strings.TrimSpace(part)
		if token == "*" || norm(token) == target {
			return true
		}
	}
	return false
}

func GachaETagMatches(ifNoneMatch, etag string) bool {
	return gachaETagMatches(ifNoneMatch, etag)
}

func formatGachaWeakETag(token string) string {
	return `W/"` + token + `"`
}

func buildGachaProfileETag(meta gachaProfileMeta) string {
	activeRun := meta.ActiveRunID
	if activeRun == "" {
		activeRun = "0"
	}
	extraHash := fnv.New64a()
	_, _ = fmt.Fprintf(extraHash, "%s|%d|%d|%d|%d|%s|%d",
		meta.User.Username, meta.User.Role,
		meta.Daily.Runs, meta.Daily.Quota, meta.Daily.Cards,
		meta.ActiveCardID, meta.StoredCards)
	compactFlag := "f"
	if meta.Compact {
		compactFlag = "c"
	}
	token := fmt.Sprintf("u%d-r%d-d%s-c%s-s%s-%s-m%d-g%d-a%s-q%d-o%d-e%d-x%x",
		meta.Player.UserID,
		meta.Player.Revision,
		meta.TodayKey,
		gachaCatalogVersion,
		GachaCatalogVersion(),
		compactFlag,
		meta.PendingMailCount,
		meta.GuildRevision,
		activeRun,
		meta.User.Quota,
		meta.OnlineMinutes,
		gachaOptionsCacheEpoch(),
		extraHash.Sum64(),
	)
	return formatGachaWeakETag(token)
}

func hasPendingGachaLadderMail(tx *gorm.DB, userID int) (bool, error) {
	var row struct{ UserID int }
	err := tx.Model(&GachaLadderMail{}).Select("user_id").
		Where("user_id = ? AND claimed = ? AND delivered_at = ? AND kind <> ? AND day NOT LIKE ?", userID, false, 0, "best", "best:%").
		Limit(1).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	return err == nil, err
}

func hasPendingGachaCompetitionMail(tx *gorm.DB, userID int) (bool, error) {
	var row struct{ UserID int }
	err := tx.Model(&GachaCompetitionMail{}).Select("user_id").
		Where("user_id = ? AND delivered_at = ?", userID, 0).
		Limit(1).Take(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	return err == nil, err
}

func loadGachaProfileMeta(db *gorm.DB, userID int, now time.Time) (gachaProfileMeta, error) {
	return loadGachaProfileMetaWithOptions(db, userID, false, now)
}

func loadGachaProfileMetaWithOptions(db *gorm.DB, userID int, compact bool, now time.Time) (gachaProfileMeta, error) {
	meta := gachaProfileMeta{TodayKey: gachaDay(now), Compact: compact}
	if userID <= 0 {
		return meta, ErrGachaIntent
	}
	var player GachaPlayer
	err := db.Select(
		"user_id", "revision", "updated_at", "created_at",
		"last_seen_at", "online_millis",
		"power_version", "fleet_indexed", "fleet_edition", "fleet_leader",
	).Where("user_id = ?", userID).First(&player).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		meta.NeedsInit = true
		return meta, nil
	}
	if err != nil {
		return meta, err
	}
	meta.Player = player
	var user User
	if err := db.Select("id", "status", "username", "quota", "role").First(&user, userID).Error; err != nil {
		return meta, err
	}
	if user.Status != common.UserStatusEnabled {
		return meta, ErrGachaIntent
	}
	meta.User = user
	ladderPending, err := hasPendingGachaLadderMail(db, userID)
	if err != nil {
		return meta, err
	}
	compPending, err := hasPendingGachaCompetitionMail(db, userID)
	if err != nil {
		return meta, err
	}
	if ladderPending {
		meta.PendingMailCount++
	}
	if compPending {
		meta.PendingMailCount++
	}
	if player.FleetLeader > 0 {
		var guildRev struct{ GuildRevision int64 }
		if err := db.Model(&GachaGuild{}).Select("guild_revision").Where("leader_user_id = ?", player.FleetLeader).Take(&guildRev).Error; err == nil {
			meta.GuildRevision = guildRev.GuildRevision
		} else if errors.Is(err, gorm.ErrRecordNotFound) {
			if player.FleetLeader == userID {
				meta.GuildRevision = player.Revision
			} else {
				var leader struct{ Revision int64 }
				if err := db.Model(&GachaPlayer{}).Select("revision").Where("user_id = ?", player.FleetLeader).Take(&leader).Error; err == nil {
					meta.GuildRevision = leader.Revision
				} else if !errors.Is(err, gorm.ErrRecordNotFound) {
					return meta, err
				}
			}
		} else {
			return meta, err
		}
	}
	var run struct{ ID string }
	if err := db.Model(&GachaRun{}).Select("id").
		Where("user_id = ? AND status = ? AND expire_at > ? AND ready_at > ?", userID, "running", now.UnixMilli(), 0).
		Order("started_at DESC").Limit(1).Take(&run).Error; err == nil {
		meta.ActiveRunID = run.ID
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return meta, err
	}
	var daily GachaDaily
	if err := db.Select("day", "runs", "quota", "cards").Where("day = ? AND user_id = ?", meta.TodayKey, userID).First(&daily).Error; err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return meta, err
	}
	meta.Daily = daily
	var active struct{ ID string }
	if err := db.Model(&GachaCard{}).Select("id").
		Where("user_id = ? AND status = ? AND expire_at > ?", userID, "active", now.UnixMilli()).
		Order("discount DESC").Limit(1).Take(&active).Error; err == nil {
		meta.ActiveCardID = active.ID
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return meta, err
	}
	if err := db.Model(&GachaCard{}).Where("user_id = ? AND status = ?", userID, "stored").Count(&meta.StoredCards).Error; err != nil {
		return meta, err
	}
	meta.OnlineMinutes = onlineViewReadOnly(&player, now).Minutes
	meta.CanUse304 = !meta.NeedsInit &&
		meta.PendingMailCount == 0 &&
		player.PowerVersion == gachaPowerIndexVersion &&
		player.FleetIndexed &&
		player.FleetEdition == fleetEdition &&
		player.UpdatedAt > 0 &&
		gachaDay(time.UnixMilli(player.UpdatedAt)) == meta.TodayKey
	meta.ETag = buildGachaProfileETag(meta)
	return meta, nil
}

func gachaStateSteadyDigest(state *GachaGameState) uint64 {
	savedStamina, savedStaminaTs := state.Stamina, state.StaminaTs
	savedRules := state.ProgressionRules
	var savedSkillPoints int
	var savedSkillTick int64
	maskSkill := state.SkillPool != nil && state.Daily.SkillSpent == 0
	if maskSkill {
		savedSkillPoints, savedSkillTick = state.SkillPool.Points, state.SkillPool.TickAt
		state.SkillPool.Points, state.SkillPool.TickAt = 0, 0
	}
	state.Stamina, state.StaminaTs = 0, 0
	state.ProgressionRules = GachaProgressionConfig{}
	h := fnv.New64a()
	_ = json.NewEncoder(h).Encode(state)
	state.Stamina, state.StaminaTs = savedStamina, savedStaminaTs
	state.ProgressionRules = savedRules
	if maskSkill {
		state.SkillPool.Points, state.SkillPool.TickAt = savedSkillPoints, savedSkillTick
	}
	return h.Sum64()
}

func gachaFleetColumnsMatch(player *GachaPlayer, columns map[string]any) bool {
	if !player.FleetIndexed || player.FleetEdition != fleetEdition {
		return false
	}
	return player.FleetStars == columns["fleet_stars"].(int) &&
		player.FleetWins == columns["fleet_wins"].(int) &&
		player.FleetPortrait == columns["fleet_portrait"].(string) &&
		player.CollectionCount == columns["collection_count"].(int) &&
		player.FleetLeader == columns["fleet_leader"].(int) &&
		player.FleetMembers == columns["fleet_members"].(int) &&
		player.FleetWeek == columns["fleet_week"].(string) &&
		player.FleetScore == columns["fleet_score"].(int) &&
		player.FleetName == columns["fleet_name"].(string)
}

func loadGachaPlayer(tx *gorm.DB, userID int, now time.Time) (*GachaPlayer, *GachaGameState, error) {
	return loadGachaPlayerForUpdate(tx, userID, now)
}

func loadGachaPlayerForUpdate(tx *gorm.DB, userID int, now time.Time) (*GachaPlayer, *GachaGameState, error) {
	player, state, _, err := loadGachaPlayerForUpdateWithRawRevision(tx, userID, now)
	return player, state, err
}

func loadGachaPlayerForUpdateWithRawRevision(tx *gorm.DB, userID int, now time.Time) (*GachaPlayer, *GachaGameState, int64, error) {
	if userID <= 0 {
		return nil, nil, 0, ErrGachaIntent
	}
	var player GachaPlayer
	err := lockForUpdate(tx).Where("user_id = ?", userID).First(&player).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		// Only the successful INSERT persists this attachment. Existing accounts
		// never receive it, including after the message is claimed and deleted.
		fresh := newGachaState(now)
		fresh.FirstVoyage = true
		if err := sendGachaMail(fresh, "welcome:v1", "欢迎来到星霜港 · 启航赠礼",
			"亲爱的船长，您好！欢迎来到星霜港。为祝贺您首次启航，我们为您准备了 30 份 120 体力礼包、50 张招募券和 10 万金币。请点击下方的「领取附件」查收，体力礼包可在背包中按需使用。祝您一路顺风，与伙伴们共度愉快的航程！",
			map[string]int{"stamina_pack_120": 30, "permits": 50, "gold": 100_000 * gachaGoldUnit}, 0, now); err != nil {
			return nil, nil, 0, err
		}
		initial, err := common.Marshal(fresh)
		if err != nil {
			return nil, nil, 0, err
		}
		created := GachaPlayer{UserID: userID, State: GachaDocument(initial), Revision: 1, CreatedAt: now.UnixMilli(), UpdatedAt: now.UnixMilli()}
		if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&created).Error; err != nil {
			return nil, nil, 0, err
		}
		if err := lockForUpdate(tx).Where("user_id = ?", userID).First(&player).Error; err != nil {
			return nil, nil, 0, err
		}
	} else if err != nil {
		return nil, nil, 0, err
	}
	rawRevision := player.Revision
	state, mailChanged, _, err := hydrateGachaPlayer(tx, &player, userID, now, false)
	if err != nil {
		return nil, nil, 0, err
	}
	// Replay paths can return without storing. Persist the inbox and its outbox
	// delivery marks in this same transaction before returning the locked player.
	if mailChanged {
		if err := storeGachaPlayer(tx, &player, state, now); err != nil {
			return nil, nil, 0, err
		}
	}
	return &player, state, rawRevision, nil
}

func loadGachaPlayerReadOnly(tx *gorm.DB, userID int, now time.Time) (*GachaPlayer, *GachaGameState, bool, bool, error) {
	if userID <= 0 {
		return nil, nil, false, false, ErrGachaIntent
	}
	var player GachaPlayer
	err := tx.Where("user_id = ?", userID).First(&player).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil, true, true, nil
	}
	if err != nil {
		return nil, nil, false, false, err
	}
	state, _, dirty, err := hydrateGachaPlayer(tx, &player, userID, now, true)
	if err != nil {
		return nil, nil, false, false, err
	}
	state.cipherSeed = ""
	return &player, state, dirty, false, nil
}

func hydrateGachaPlayer(tx *gorm.DB, player *GachaPlayer, userID int, now time.Time, readOnly bool) (*GachaGameState, bool, bool, error) {
	// Establish MySQL's consistent-read snapshot only after serialization. A
	// pre-lock read could miss the action/run committed while this request waited.
	var user User
	if err := tx.Select("id", "status").First(&user, userID).Error; err != nil {
		return nil, false, false, err
	}
	if user.Status != common.UserStatusEnabled {
		return nil, false, false, ErrGachaIntent
	}
	var state GachaGameState
	var err error
	state.ContractFeatures, err = loadContractFeatures(tx)
	if err != nil {
		return nil, false, false, err
	}
	if err := decodeGachaCipherDocument([]byte(player.State), &state); err != nil {
		return nil, false, false, err
	}
	if state.Girls == nil || state.Mats == nil || state.Stars == nil || state.Cleared == nil || state.StaminaMax != 120 || state.Stamina < 0 || state.Stamina > gachaMaxResource || state.Gold < 0 || state.Gold > gachaMaxGold || state.Token < 0 || state.Token > gachaMaxResource || state.Multi < 0 || state.Multi > gachaMaxResource {
		return nil, false, false, ErrGachaRunState
	}
	var beforeDigest uint64
	if readOnly {
		beforeDigest = gachaStateSteadyDigest(&state)
	}
	if err := migrateGachaGold(&state); err != nil {
		return nil, false, false, err
	}
	if err := restoreGachaEquipment(&state); err != nil {
		return nil, false, false, err
	}
	if err := normalizeGachaArtifacts(&state); err != nil {
		return nil, false, false, err
	}
	if err := migrateGachaEffort(&state); err != nil {
		return nil, false, false, err
	}
	if state.Daily.Date > gachaDay(now) {
		return nil, false, false, ErrGachaCaptainClaim
	}
	migrateGachaVoyage(&state)
	if err := syncGachaMarket(&state, now); err != nil {
		return nil, false, false, err
	}
	normalizeGachaTeams(&state)
	regenGachaState(&state, now)
	if err := validateGachaAdventureDay(state.Daily.Adventure); err != nil {
		return nil, false, false, err
	}
	if err := syncGachaCaptain(&state); err != nil {
		return nil, false, false, err
	}
	if err := migrateGachaCaptainDay(tx, userID, &state, now); err != nil {
		return nil, false, false, err
	}
	if err := syncGachaFestival(&state, now); err != nil {
		return nil, false, false, err
	}
	if err := syncGachaMailbox(&state); err != nil {
		return nil, false, false, err
	}
	mailChanged := false
	pendingExternalMail := false
	if readOnly {
		ladderPending, err := hasPendingGachaLadderMail(tx, userID)
		if err != nil {
			return nil, false, false, err
		}
		compPending, err := hasPendingGachaCompetitionMail(tx, userID)
		if err != nil {
			return nil, false, false, err
		}
		pendingExternalMail = ladderPending || compPending
	} else {
		ladderMail, err := syncGachaLadderMailbox(tx, userID, &state, now)
		if err != nil {
			return nil, false, false, err
		}
		competitionMail, err := syncGachaCompetitionMailbox(tx, userID, &state, now)
		if err != nil {
			return nil, false, false, err
		}
		mailChanged = ladderMail || competitionMail
	}
	for _, deliver := range []func(*GachaGameState, time.Time) (bool, error){
		syncGachaUpdateMailbox, syncGachaMobileUIMaintenanceMailbox, syncGachaShopUIMaintenanceMailbox,
		syncGachaHarborExpansionMailbox,
	} {
		delivered, err := deliver(&state, now)
		if err != nil {
			return nil, false, false, err
		}
		mailChanged = mailChanged || delivered
	}
	if state.Tower != nil {
		if err := syncGachaTower(&state, now); err != nil {
			return nil, false, false, err
		}
	}
	if err := syncGachaDispatch(&state, userID, now); err != nil {
		return nil, false, false, err
	}
	if err := normalizeGachaFriends(&state, now); err != nil {
		return nil, false, false, err
	}
	if err := syncGachaCipher(&state, now); err != nil {
		return nil, false, false, err
	}
	if err := normalizeGachaCasebook(&state); err != nil {
		return nil, false, false, err
	}
	if err := regenGachaSkillPool(&state, now); err != nil {
		return nil, false, false, err
	}
	for mode, ids := range state.ModeSquads {
		in := GachaActionIntent{Choice: &mode, Squad: &ids}
		if err := validateGachaModeSquad(in); err != nil {
			return nil, false, false, err
		}
		for _, id := range ids {
			if !gachaCardOwned(state.Girls[id]) {
				return nil, false, false, ErrGachaRunState
			}
		}
	}
	if err := validateGachaBuildState(&state); err != nil {
		return nil, false, false, err
	}
	resetGachaWeeklyModes(&state, now)
	if err := syncGachaGuildProgress(&state, now); err != nil {
		return nil, false, false, err
	}
	if state.Expedition.Floor < 1 || state.Expedition.Floor > 11 || state.Expedition.Best < 0 || state.Expedition.Best > 10 || state.WeeklyBoss.Attempts < 0 || state.WeeklyBoss.Attempts > 3 || state.WeeklyBoss.BestDamage < 0 {
		return nil, false, false, ErrGachaRunState
	}
	for _, own := range state.Girls {
		if own == nil || own.Copies < 0 || own.Copies > gachaMaxResource || own.Copies > 0 && !gachaCardOwned(own) {
			return nil, false, false, ErrGachaRunState
		}
	}
	if dust, ok := state.Mats["shard_dust"]; ok && (dust < 0 || dust > gachaMaxResource) {
		return nil, false, false, ErrGachaRunState
	}
	if _, ok := state.Mats["shard_dust"]; !ok {
		state.Mats["shard_dust"] = 0
	}
	rules, err := loadGachaProgressionConfig(tx)
	if err != nil {
		return nil, false, false, err
	}
	state.ProgressionRules = rules
	if err := normalizeGachaProgression(&state, now, rules); err != nil {
		return nil, false, false, err
	}
	if err := initializeGachaInvestments(&state); err != nil {
		return nil, false, false, err
	}
	if err := migrateGachaReform(&state); err != nil {
		return nil, false, false, err
	}
	if err := migrateGachaGems(&state, now); err != nil {
		return nil, false, false, err
	}
	if state.Daily.GoldDraws < 0 || state.Daily.GoldDraws > 3 {
		return nil, false, false, ErrGachaRunState
	}
	if readOnly {
		if err := syncWhale(&state, now); err != nil {
			return nil, false, false, err
		}
	}
	reconcileGachaCaptainDay(&state)
	syncAlmanacAccess(&state)
	if err := syncAlmanac(&state, now); err != nil {
		return nil, false, false, err
	}
	syncAlmanacAccess(&state)
	state.accountCreatedAt = player.CreatedAt
	if err := syncSevenDay(&state, now); err != nil {
		return nil, false, false, err
	}
	if readOnly {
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
	}
	gachaCapturePowerBaseline(&state)
	dirty := mailChanged || pendingExternalMail
	if readOnly && !dirty {
		afterDigest := gachaStateSteadyDigest(&state)
		if afterDigest != beforeDigest {
			dirty = true
		}
	}
	if readOnly && !dirty {
		if player.PowerVersion != gachaPowerIndexVersion || player.ArenaPoints != state.Arena.Points || state.CardPower == nil || state.SquadPower == nil || len(state.SquadPower) != len(state.Squad) {
			dirty = true
		} else {
			ownedCount := 0
			for id, own := range state.Girls {
				if !gachaCardOwned(own) {
					continue
				}
				ownedCount++
				if _, ok := state.CardPower[id]; !ok {
					dirty = true
					break
				}
			}
			if !dirty && len(state.CardPower) != ownedCount {
				dirty = true
			}
		}
	}
	if readOnly && !dirty {
		power, err := GachaSquadPower(&state)
		if err != nil {
			return nil, false, false, err
		}
		indexedPower, portrait, err := gachaPowerIndex(&state, power)
		if err != nil {
			return nil, false, false, err
		}
		if power != state.Power || indexedPower != player.Power || portrait != player.PowerPortrait {
			dirty = true
		}
	}
	if readOnly && !dirty {
		columns, err := gachaFleetIndex(player.UserID, &state)
		if err != nil {
			return nil, false, false, err
		}
		if !gachaFleetColumnsMatch(player, columns) {
			dirty = true
		}
	}
	return &state, mailChanged, dirty, nil
}

// Convert the saved balance and attachments before adding any new-unit rewards.
func migrateGachaGold(state *GachaGameState) error {
	if state.GoldUnitVersion == gachaGoldUnitVersion {
		return nil
	}
	if state.GoldUnitVersion != 0 && state.GoldUnitVersion != 1 {
		return ErrGachaRunState
	}
	// Pre-#28 saves and the restored unit both use base amounts. The preview
	// that used scaled gold without a version marker wrote edition 2 ledgers.
	scaled := state.GoldUnitVersion == 1 || state.CardInvestmentEdition == 2
	if scaled && state.Mailbox != nil {
		for _, message := range state.Mailbox.Messages {
			if message == nil {
				return ErrGachaRunState
			}
			if message.Claimed {
				continue
			}
			if err := convertGachaResourceGold(message.Resources, gachaLegacyGoldUnit); err != nil {
				return err
			}
		}
	}
	if scaled {
		state.Gold /= gachaLegacyGoldUnit
	}
	state.GoldUnitVersion = gachaGoldUnitVersion
	return nil
}

func storeGachaPlayer(tx *gorm.DB, player *GachaPlayer, state *GachaGameState, now time.Time) error {
	if err := syncWhale(state, now); err != nil {
		return err
	}
	if state.Stamina >= state.StaminaMax {
		state.StaminaTs = now.UnixMilli()
	}
	reconcileGachaCaptainDay(state)
	syncAlmanacAccess(state)
	if err := syncAlmanac(state, now); err != nil {
		return err
	}
	syncAlmanacAccess(state)
	state.accountCreatedAt = player.CreatedAt
	if err := syncSevenDay(state, now); err != nil {
		return err
	}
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
	power, portrait, err := gachaPowerIndex(state, power)
	if err != nil {
		return err
	}
	if err := refreshGachaCardPowerIncremental(state); err != nil {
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
	columns["power"], columns["power_portrait"], columns["power_version"], columns["arena_points"] = power, portrait, gachaPowerIndexVersion, state.Arena.Points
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
	player.UpdatedAt = now.UnixMilli()
	player.Power = power
	player.PowerPortrait = portrait
	player.PowerVersion = gachaPowerIndexVersion
	player.ArenaPoints = state.Arena.Points
	player.FleetIndexed = true
	player.FleetEdition = fleetEdition
	player.FleetLeader = columns["fleet_leader"].(int)
	player.FleetMembers = columns["fleet_members"].(int)
	player.FleetName = columns["fleet_name"].(string)
	player.FleetWeek = columns["fleet_week"].(string)
	player.FleetScore = columns["fleet_score"].(int)
	player.FleetStars = columns["fleet_stars"].(int)
	player.FleetWins = columns["fleet_wins"].(int)
	player.FleetPortrait = columns["fleet_portrait"].(string)
	player.CollectionCount = columns["collection_count"].(int)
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
	raw := []byte(action.Result)
	var marker struct {
		ReceiptSlim bool `json:"receipt_slim"`
	}
	if common.Unmarshal(raw, &marker) == nil && marker.ReceiptSlim {
		var receipt GachaActionResult
		if err := common.Unmarshal(raw, &receipt); err == nil {
			if receipt.Save == nil {
				if err := hydrateSlimReplayState(DB, userID, &receipt); err != nil {
					return nil, err
				}
			} else {
				receipt.ReceiptSlim = false
			}
			hydrated, err := common.Marshal(&receipt)
			if err != nil {
				return nil, err
			}
			return common.RawMessage(hydrated), nil
		}
	}
	return common.RawMessage(raw), nil
}

func slimGachaActionPayload(result any) any {
	switch typed := result.(type) {
	case *GachaActionResult:
		if typed == nil {
			return nil
		}
		slim := *typed
		slim.Save = nil
		slim.BaseRevision = nil
		slim.ETag = ""
		slim.FullSave = nil
		slim.Patch = nil
		slim.Deleted = nil
		slim.ReceiptSlim = true
		return &slim
	case *GachaRunResult:
		if typed == nil {
			return nil
		}
		slim := *typed
		slim.Save = nil
		slim.BaseRevision = nil
		slim.ETag = ""
		slim.FullSave = nil
		slim.Patch = nil
		slim.Deleted = nil
		slim.ReceiptSlim = true
		return &slim
	default:
		return result
	}
}

func loadGachaPlayerStateForSlimReplay(tx *gorm.DB, userID int) (*GachaGameState, int64, error) {
	var player GachaPlayer
	if err := tx.Select("user_id", "revision", "state").Where("user_id = ?", userID).First(&player).Error; err != nil {
		return nil, 0, err
	}
	var state GachaGameState
	if err := decodeGachaCipherDocument([]byte(player.State), &state); err != nil {
		return nil, 0, err
	}
	state.cipherSeed = ""
	return &state, player.Revision, nil
}

func hydrateSlimReplayState(tx *gorm.DB, userID int, result any) error {
	switch typed := result.(type) {
	case *GachaActionResult:
		if typed == nil {
			return nil
		}
		if typed.Save == nil && typed.ReceiptSlim {
			state, _, err := loadGachaPlayerStateForSlimReplay(tx, userID)
			if err != nil {
				return err
			}
			typed.Save = state
		}
		typed.ReceiptSlim = false
	case *GachaRunResult:
		if typed == nil {
			return nil
		}
		if typed.Save == nil && typed.ReceiptSlim {
			state, _, err := loadGachaPlayerStateForSlimReplay(tx, userID)
			if err != nil {
				return err
			}
			typed.Save = state
		}
		typed.ReceiptSlim = false
	}
	return nil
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
	if err := common.Unmarshal([]byte(action.Result), result); err != nil {
		return false, err
	}
	if err := hydrateSlimReplayState(tx, userID, result); err != nil {
		return false, err
	}
	return true, nil
}
func recordGachaAction(tx *gorm.DB, userID int, requestID, hash string, result any, now time.Time) error {
	data, err := common.Marshal(slimGachaActionPayload(result))
	if err != nil {
		return err
	}
	return tx.Create(&GachaAction{UserID: userID, RequestID: strings.ToLower(requestID), IntentHash: hash, Result: GachaDocument(data), CreatedAt: now.UnixMilli()}).Error
}

// PurgeExpiredGachaActions deletes expired gacha_actions receipts in bounded batches
// using dialect-safe two-step queries compatible with SQLite, MySQL, and PostgreSQL.
func PurgeExpiredGachaActions(db *gorm.DB, olderThan time.Duration, batchSize int, now time.Time) (int64, error) {
	if db == nil {
		return 0, nil
	}
	if olderThan <= 0 {
		olderThan = GachaReplayRetention
	}
	if batchSize <= 0 {
		batchSize = 500
	}
	const maxBatches = 20
	cutoff := now.Add(-olderThan).UnixMilli()
	var totalDeleted int64
	type actionKey struct {
		UserID    int
		RequestID string
	}
	for range maxBatches {
		var keys []actionKey
		err := db.Model(&GachaAction{}).
			Select("user_id", "request_id").
			Where("created_at < ?", cutoff).
			Order("created_at ASC, user_id ASC, request_id ASC").
			Limit(batchSize).
			Find(&keys).Error
		if err != nil {
			return totalDeleted, err
		}
		if len(keys) == 0 {
			break
		}
		byUser := make(map[int][]string)
		for _, k := range keys {
			byUser[k.UserID] = append(byUser[k.UserID], k.RequestID)
		}
		var batchDeleted int64
		err = db.Transaction(func(tx *gorm.DB) error {
			for uid, reqIDs := range byUser {
				res := tx.Where("user_id = ? AND request_id IN ?", uid, reqIDs).Delete(&GachaAction{})
				if res.Error != nil {
					return res.Error
				}
				batchDeleted += res.RowsAffected
			}
			return nil
		})
		if err != nil {
			return totalDeleted, err
		}
		totalDeleted += batchDeleted
		if len(keys) < batchSize {
			break
		}
	}
	return totalDeleted, nil
}
