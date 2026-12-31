package model

import (
	cryptorand "crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"maps"
	"math"
	"math/rand/v2"
	"slices"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

const GachaArenaDailyLimit = 5
const gachaStarRoutesVersion = 12
const gachaRoleAwakeningVersion = 13
const gachaEquipmentRestoreVersion = 14
const gachaPrePrimaryVersion = 15
const gachaPrimaryGrowthVersion = 16
const gachaEquipmentGrowthVersion = 17
const gachaPowerVersion = 18 // Top-quality percentage growth after rank 15.
const gachaPowerIndexVersion = 20 // Refresh power derived from reworked cards. Frozen roster formats are unchanged.

var (
	ErrGachaShopLimit    = errors.New("personal shop stock is unavailable")
	ErrGachaCapacity     = errors.New("resource capacity would be exceeded")
	ErrGachaArenaLimit   = errors.New("daily arena limit reached")
	ErrGachaOpponent     = errors.New("arena opponent is unavailable")
	ErrGachaArenaPending = errors.New("arena is not open")
)

type GachaArenaMatch struct {
	ID         string `json:"id"`
	OpponentID int    `json:"opponent_id"`
	Name       string `json:"name"`
	Win        bool   `json:"win"`
	Draw       bool   `json:"draw"`
	Points     int    `json:"points"`
	PlayedAt   int64  `json:"played_at"`
	StakeE     int    `json:"stake_e"`
	DeltaQuota int    `json:"delta_quota"`
}
type GachaArenaState struct {
	Points  int               `json:"points"`
	Wins    int               `json:"wins"`
	Played  int               `json:"played"`
	History []GachaArenaMatch `json:"history"`
}
type GachaArenaResult struct {
	GachaArenaMatch
	Report *GachaBattleReport `json:"report"`
}
type GachaPublicGirl struct {
	ID        string               `json:"id"`
	Level     int                  `json:"level"`
	Star      int                  `json:"star"`
	Training  *GachaPublicTraining `json:"training,omitempty"`
	Awakening int                  `json:"awakening,omitempty"`
}

// Only the visible breakthrough stage is public, not private training allocations.
type GachaPublicTraining struct {
	Grade int `json:"grade"`
	Plus  int `json:"plus"`
}

func gachaPublicGirl(id string, own *GachaOwnedGirl) GachaPublicGirl {
	card := GachaPublicGirl{ID: id, Level: own.Level, Star: own.Star, Awakening: own.Awakening}
	card.Training = &GachaPublicTraining{}
	if own.Training != nil {
		card.Training.Grade, card.Training.Plus = own.Training.Grade, own.Training.Plus
	}
	return card
}

type GachaCompetitor struct {
	UserID      int               `json:"user_id"`
	Name        string            `json:"name"`
	Power       int               `json:"power"`
	ArenaPoints int               `json:"arena_points"`
	Squad       []GachaPublicGirl `json:"squad" gorm:"-"`
	State       string            `json:"-"`
}
type GachaSocialView struct {
	ArenaEnabled bool              `json:"arena_enabled"`
	PowerBoard   []GachaCompetitor `json:"power_board"`
	ArenaBoard   []GachaCompetitor `json:"arena_board"`
	Opponents    []GachaCompetitor `json:"opponents"`
	PowerRank    int64             `json:"power_rank"`
	ArenaRank    int64             `json:"arena_rank"`
	ArenaLimit   int               `json:"arena_limit"`
}

// Power includes combat stats and a bounded estimate of each awakening route's utility.
func GachaSquadPower(state *GachaGameState) (int, error) {
	if state == nil {
		return 0, ErrGachaTeam
	}
	if len(state.Squad) == 0 {
		return 0, nil
	}
	units, err := gachaSquadUnits(state, "ally", "a")
	if err != nil {
		return 0, err
	}
	power := 0
	for _, u := range units {
		if state.reformEnabled() {
			power += gachaPowerRating(u).Total
			continue
		}
		critExpectation := 1 + float64(u.CR)*float64(u.CD)/10_000
		base := float64(u.Atk)*2.2*critExpectation + float64(u.MaxHP)*0.35 + float64(u.Def)*1.6 + float64(u.Spd)*3 + float64(u.EHR)*2 + float64(u.Res)*2
		power += int(math.Round(base * (1 + float64(u.Awakening)*gachaAwakeningPowerWeights[u.Branch])))
	}
	return power, nil
}

// Compare the four saved presets in slot order. The active power is already
// computed for the live profile and can be reused unless it has a daily buff.
func gachaPowerIndex(state *GachaGameState, activePower int) (int, string, error) {
	best := 0
	portrait := GachaFleetPortrait{}
	if state.Captain != nil {
		portrait.Level = min(gachaCatalog.Growth.MaxLevel, max(1, state.Captain.Level))
	}
	active := state.TeamOn - 1
	if active < 0 || active >= len(state.AwakeningPresets) {
		active = 0
	}
	for slot := range state.AwakeningPresets {
		candidate := *state
		if slot != active {
			if slot >= len(state.Teams) || len(state.Teams[slot]) == 0 {
				continue
			}
			candidate.TeamOn, candidate.Squad = slot+1, state.Teams[slot]
			if len(state.AwakeningPresets[slot]) > 0 {
				// Restoring another preset must not change the player's active route.
				candidate.Girls = maps.Clone(state.Girls)
				for _, id := range candidate.Squad {
					if own := state.Girls[id]; own != nil {
						copy := *own
						candidate.Girls[id] = &copy
					}
				}
				restoreSecondaryPreset(&candidate)
			}
		}
		power := activePower
		if slot != active || power < 0 || candidate.Daily.GuildTreeBP > 0 {
			candidate.Daily.GuildTreeBP = 0
			var err error
			power, err = GachaSquadPower(&candidate)
			if err != nil {
				return 0, "", err
			}
		}
		if power > best {
			best = power
			portrait.Team = portrait.Team[:0]
			for _, id := range candidate.Squad {
				portrait.Team = append(portrait.Team, gachaPublicGirl(id, candidate.Girls[id]))
			}
		}
	}
	encoded, err := common.Marshal(portrait)
	return best, string(encoded), err
}

// Backfill only derived indexes. A revision condition protects concurrent saves;
// gameplay JSON and resources are never rewritten by this migration.
func InitializeGachaPower() error {
	var cursor int
	for {
		var players []GachaPlayer
		if err := DB.Where("power_version < ? AND user_id > ?", gachaPowerIndexVersion, cursor).Order("user_id ASC").Limit(100).Find(&players).Error; err != nil {
			return err
		}
		if len(players) == 0 {
			return initializeGachaFleetIndexes()
		}
		for _, player := range players {
			var state GachaGameState
			power, portrait := 0, ""
			if decodeGachaCipherDocument([]byte(player.State), &state) == nil && restoreGachaEquipment(&state) == nil && migrateGachaEffort(&state) == nil {
				// Index-only projection: do not persist a ledger or any migrated assets.
				state.CardInvestmentEdition = gachaInvestmentEdition
				normalizeGachaTeams(&state)
				if migrateGachaReform(&state) == nil {
					power, portrait, _ = gachaPowerIndex(&state, -1)
				}
			}
			if err := DB.Model(&GachaPlayer{}).Where("user_id = ? AND revision = ? AND power_version < ?", player.UserID, player.Revision, gachaPowerIndexVersion).
				UpdateColumns(map[string]any{"power": power, "power_portrait": portrait, "power_version": gachaPowerIndexVersion, "arena_points": state.Arena.Points}).Error; err != nil {
				return err
			}
			cursor = player.UserID
		}
	}
}

func gachaCompetitors(tx *gorm.DB) *gorm.DB {
	return tx.Model(&GachaPlayer{}).Joins("JOIN users ON users.id = gacha_players.user_id").
		Where("users.status = ? AND users.deleted_at IS NULL AND gacha_players.power > ?", common.UserStatusEnabled, 0)
}

func GetGachaSocial(userID int) (*GachaSocialView, error) {
	var user User
	if err := DB.Select("id", "status").First(&user, userID).Error; err != nil {
		return nil, err
	}
	if userID <= 0 || user.Status != common.UserStatusEnabled {
		return nil, ErrGachaIntent
	}
	var player GachaPlayer
	if err := DB.Select("user_id", "power", "arena_points").First(&player, "user_id = ?", userID).Error; err != nil {
		return nil, err
	}
	view := &GachaSocialView{PowerBoard: []GachaCompetitor{}, ArenaBoard: []GachaCompetitor{}, Opponents: []GachaCompetitor{}, ArenaLimit: GachaArenaDailyLimit}
	view.ArenaEnabled = GachaArenaEnabled()
	loadBoard := func() ([]GachaCompetitor, error) {
		var rows []GachaCompetitor
		query := gachaCompetitors(DB).Select("gacha_players.user_id, gacha_players.power, gacha_players.arena_points, gacha_players.power_portrait AS state, COALESCE(users.display_name, '') AS name")
		if err := query.Order("gacha_players.power DESC, gacha_players.user_id ASC").Limit(fleetBoardLimit).Scan(&rows).Error; err != nil {
			return nil, err
		}
		for i := range rows {
			entry := &rows[i]
			entry.Name = fleetPublicName(entry.Name, entry.UserID)
			var portrait GachaFleetPortrait
			if err := common.Unmarshal([]byte(entry.State), &portrait); err != nil {
				return nil, err
			}
			entry.Squad = portrait.Team
			entry.State = ""
		}
		return rows, nil
	}
	board, err := gachaSocialBoardCache.GetOrLoad(DB, "power_board", gachaSocialCacheTTL, loadBoard)
	if err != nil {
		return nil, err
	}
	if len(board) > 0 {
		ids := make([]int, 0, len(board))
		for _, entry := range board {
			ids = append(ids, entry.UserID)
		}
		var disabledIDs []int
		if err := DB.Model(&User{}).Where("id IN ? AND status <> ?", ids, common.UserStatusEnabled).Pluck("id", &disabledIDs).Error; err != nil {
			return nil, err
		}
		if len(disabledIDs) > 0 {
			InvalidateGachaSocialCache()
			board, err = gachaSocialBoardCache.GetOrLoad(DB, "power_board", gachaSocialCacheTTL, loadBoard)
			if err != nil {
				return nil, err
			}
		}
	}
	view.PowerBoard = make([]GachaCompetitor, len(board))
	topPowerRank := int64(0)
	for i, entry := range board {
		if len(entry.Squad) > 0 {
			entry.Squad = slices.Clone(entry.Squad)
		}
		if entry.UserID == userID && entry.Power == player.Power {
			topPowerRank = int64(i + 1)
		}
		view.PowerBoard[i] = entry
	}
	if player.Power > 0 {
		if topPowerRank > 0 && player.ArenaPoints <= 0 {
			view.PowerRank = topPowerRank
		} else {
			rankKey := fmt.Sprintf("u%d-p%d-a%d", userID, player.Power, player.ArenaPoints)
			ranks, err := gachaSocialRankCache.GetOrLoad(DB, rankKey, gachaSocialCacheTTL, func() (gachaSocialRankSnapshot, error) {
				var snap gachaSocialRankSnapshot
				if topPowerRank > 0 {
					snap.PowerRank = topPowerRank
				} else {
					if err := gachaCompetitors(DB).Where("gacha_players.power > ? OR (gacha_players.power = ? AND gacha_players.user_id < ?)", player.Power, player.Power, userID).Count(&snap.PowerRank).Error; err != nil {
						return snap, err
					}
					snap.PowerRank++
				}
				if player.ArenaPoints > 0 {
					if err := gachaCompetitors(DB).Where("gacha_players.arena_points > ? OR (gacha_players.arena_points = ? AND (gacha_players.power > ? OR (gacha_players.power = ? AND gacha_players.user_id < ?)))", player.ArenaPoints, player.ArenaPoints, player.Power, player.Power, userID).Count(&snap.ArenaRank).Error; err != nil {
						return snap, err
					}
					snap.ArenaRank++
				}
				return snap, nil
			})
			if err != nil {
				return nil, err
			}
			view.PowerRank = ranks.PowerRank
			view.ArenaRank = ranks.ArenaRank
		}
	}
	return view, nil
}

func SimulateGachaArena(attack, defense *GachaGameState) (*GachaBattleReport, error) {
	return randomGachaArena(attack, defense, false)
}

func simulateGachaLadder(attack, defense *GachaGameState) (*GachaBattleReport, error) {
	return randomGachaArena(attack, defense, true)
}

func randomGachaArena(attack, defense *GachaGameState, ladder bool) (*GachaBattleReport, error) {
	var seed [16]byte
	if _, err := cryptorand.Read(seed[:]); err != nil {
		return nil, err
	}
	rng := rand.New(rand.NewPCG(binary.LittleEndian.Uint64(seed[:8]), binary.LittleEndian.Uint64(seed[8:])))
	return simulateGachaArenaRules(attack, defense, rng, ladder)
}

func simulateGachaArena(attack, defense *GachaGameState, rng *rand.Rand) (*GachaBattleReport, error) {
	return simulateGachaArenaRules(attack, defense, rng, false)
}

func simulateGachaArenaRules(attack, defense *GachaGameState, rng *rand.Rand, ladder bool) (*GachaBattleReport, error) {
	allies, err := gachaSquadUnits(attack, "ally", "a")
	if err != nil {
		return nil, ErrGachaTeam
	}
	enemies, err := gachaSquadUnits(defense, "enemy", "e")
	if err != nil {
		return nil, ErrGachaOpponent
	}
	if rng == nil {
		return nil, ErrGachaIntent
	}
	report := &GachaBattleReport{Allies: []GachaBattleUnit{}, Waves: [][]GachaBattleUnit{{}}, Events: []GachaBattleEvent{}}
	for _, u := range allies {
		report.Allies = append(report.Allies, u.GachaBattleUnit)
	}
	for _, u := range enemies {
		report.Waves[0] = append(report.Waves[0], u.GachaBattleUnit)
	}
	b := &gachaCombat{allies: allies, waves: [][]*gachaCombatUnit{enemies}, rng: rng, formula: gachaCatalog.Formula, report: report, pvp: true}
	if !ladder {
		// Escrow matchmaking keeps its 60-round draw and refund rules.
		return b.run(60)
	}
	return b.runLadderFight()
}

func (b *gachaCombat) runLadderFight() (*GachaBattleReport, error) {
	_, attackerMax := competitionHealth(b.allies)
	_, defenderMax := competitionHealth(b.waves[0])
	b.roundLimit = gachaCompetitionRoundLimit
	report, err := b.run(gachaCompetitionRoundLimit)
	if err != nil || !report.TimedOut {
		return report, err
	}
	attacker, _ := competitionHealth(b.allies)
	defender, _ := competitionHealth(b.waves[0])
	cmp := compareCompetitionHP(attacker, attackerMax, defender, defenderMax)
	report.Win = cmp > 0
	decision := "回合上限，按全队剩余生命比例裁定"
	if cmp == 0 {
		decision = "回合上限，双方剩余生命比例相同，防守方守擂"
	}
	competitionNotice(report, decision)
	return report, nil
}
