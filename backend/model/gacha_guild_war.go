package model

import (
	"errors"
	"fmt"
	"maps"
	"math/big"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

var ErrGachaGuildWar = errors.New("guild war registration, period or version changed")

// Rules are copied into each edition. Changing these initial economy values
// cannot change an existing entitlement or a historical battle.
const guildWarVersion = "guild-war-3-ranked"

// Four daily rates per resource. Beyond fourth place the last row tapers
// linearly to half speed. Freeze the table before any matches are played.
var guildWarDaily = []map[string]int{
	{"gold": 30000, "gem_xp_3": 24, "chip_xp_3": 24, "curio_xp_3": 24, "gear_material_box": 24, "effort_advanced": 12, "potential_xp_2": 16},
	{"gold": 24000, "gem_xp_2": 20, "chip_xp_2": 20, "curio_xp_2": 20, "gear_material_box": 20, "effort_advanced": 10, "potential_xp_1": 14},
	{"gold": 19000, "gem_xp_1": 16, "chip_xp_1": 16, "curio_xp_1": 16, "gear_material_box": 16, "effort_advanced": 8, "potential_xp_1": 12},
	{"gold": 16000, "gem_xp_1": 14, "chip_xp_1": 14, "curio_xp_1": 14, "gear_material_box": 14, "effort_stone": 10, "potential_xp_1": 10},
}

// Keep pre-update hourly and daily snapshots readable. Ranked editions
// contain the table, while each earned island stores just its own row.
type guildWarProduction struct {
	PeriodSeconds int              `json:"period_seconds"`
	RankScale     int              `json:"rank_scale"`
	Amounts       map[string]int   `json:"amounts,omitempty"`
	Tiers         []map[string]int `json:"tiers,omitempty"`
}

func guildWarRankedProduction() guildWarProduction {
	return guildWarProduction{PeriodSeconds: 86400, RankScale: 3, Tiers: guildWarDaily}
}

func guildWarRewardPreview() []map[string]int {
	rows := make([]map[string]int, len(guildWarDaily))
	for i, row := range guildWarDaily {
		rows[i] = maps.Clone(row)
		scaleGachaGold(rows[i])
	}
	return rows
}

func (rules guildWarProduction) island(rank, guilds int) (GachaDocument, int64, int64, error) {
	if rank < 1 || rank > guilds || len(rules.Tiers) != 4 {
		return "", 0, 0, ErrGachaRunState
	}
	rules.Amounts = rules.Tiers[min(rank, 4)-1]
	rules.Tiers = nil
	num, den := int64(3), int64(1)
	if rank > 4 {
		den = 2 * int64(guilds-4)
		num = 3 * (den - int64(rank-4))
	}
	raw, err := common.Marshal(rules)
	return GachaDocument(raw), num, den, err
}

func guildWarProductionRules(raw GachaDocument) (guildWarProduction, error) {
	var rules guildWarProduction
	if err := common.Unmarshal([]byte(raw), &rules); err != nil {
		return rules, err
	}
	if rules.Amounts == nil && rules.Tiers == nil {
		if err := common.Unmarshal([]byte(raw), &rules.Amounts); err != nil {
			return rules, err
		}
		rules.PeriodSeconds, rules.RankScale = 3600, 1
	} else if rules.PeriodSeconds != 86400 || rules.RankScale != 3 || rules.Tiers != nil && (len(rules.Tiers) != 4 || rules.Amounts != nil) {
		return rules, ErrGachaRunState
	}
	return rules, nil
}

type GachaGuildWarEdition struct {
	ID          string        `gorm:"type:varchar(10);primaryKey" json:"id"`
	StartAt     int64         `gorm:"index" json:"start_at"`
	EndAt       int64         `json:"end_at"`
	Status      string        `gorm:"type:varchar(16);index" json:"status"`
	Version     string        `gorm:"type:varchar(40)" json:"version"`
	Seed        int           `json:"-"`
	Round       int           `json:"round"`
	Guilds      int           `json:"guilds"`
	CompletedAt int64         `json:"completed_at"`
	Groups      GachaDocument `gorm:"not null" json:"-"`
	Hourly      GachaDocument `gorm:"not null" json:"-"`
}

type GachaGuildWarEntry struct {
	Edition   string        `gorm:"type:varchar(10);primaryKey;index:idx_gacha_gw_entry_guild_status,priority:1;index:idx_gacha_gw_entry_status,priority:1" json:"edition"`
	UserID    int           `gorm:"primaryKey;autoIncrement:false" json:"user_id"`
	GuildCode string        `gorm:"type:varchar(16);index;index:idx_gacha_gw_entry_guild_status,priority:2" json:"guild_code"`
	GuildName string        `gorm:"type:varchar(128)" json:"guild_name"`
	Name      string        `gorm:"type:varchar(128)" json:"name"`
	Status    string        `gorm:"type:varchar(16);index:idx_gacha_gw_entry_guild_status,priority:3;index:idx_gacha_gw_entry_status,priority:2" json:"status"`
	Version   int           `json:"version"`
	Team      GachaDocument `gorm:"not null" json:"-"`
}

type GachaGuildWarRank struct {
	Edition string `gorm:"type:varchar(10);primaryKey" json:"edition"`
	Code    string `gorm:"type:varchar(16);primaryKey" json:"code"`
	Name    string `gorm:"type:varchar(128)" json:"name"`
	Members int    `json:"members"`
	Rank    int    `gorm:"column:rank_position" json:"rank"`
	Low     int    `json:"low"`
	High    int    `json:"high"`
	Wins    int    `json:"wins"`
	Losses  int    `json:"losses"`
	Byes    int    `json:"byes"`
}

type GachaGuildWarMatch struct {
	Edition    string        `gorm:"type:varchar(10);primaryKey" json:"edition"`
	Round      int           `gorm:"primaryKey;autoIncrement:false" json:"round"`
	Slot       int           `gorm:"primaryKey;autoIncrement:false" json:"slot"`
	LeftCode   string        `gorm:"type:varchar(16)" json:"left_code"`
	RightCode  string        `gorm:"type:varchar(16)" json:"right_code"`
	LeftName   string        `gorm:"type:varchar(128)" json:"left_name"`
	RightName  string        `gorm:"type:varchar(128)" json:"right_name"`
	Low        int           `json:"low"`
	High       int           `json:"high"`
	Wave       int           `json:"wave"`
	Status     string        `gorm:"type:varchar(16)" json:"status"`
	Winner     string        `gorm:"type:varchar(16)" json:"winner"`
	Decision   string        `gorm:"type:varchar(160)" json:"decision"`
	Checkpoint GachaDocument `gorm:"not null" json:"-"`
}

type GachaGuildWarBout struct {
	EndHealth [][]GachaGuildWarCardHealth `gorm:"-" json:"end_health,omitempty"`
	Edition   string                      `gorm:"type:varchar(10);primaryKey" json:"edition"`
	Round     int                         `gorm:"primaryKey;autoIncrement:false" json:"round"`
	Slot      int                         `gorm:"primaryKey;autoIncrement:false" json:"slot"`
	Wave      int                         `gorm:"primaryKey;autoIncrement:false" json:"wave"`
	Pair      int                         `gorm:"primaryKey;autoIncrement:false" json:"pair"`
	LeftID    int                         `json:"left_id"`
	RightID   int                         `json:"right_id"`
	LeftName  string                      `gorm:"type:varchar(128)" json:"left_name"`
	RightName string                      `gorm:"type:varchar(128)" json:"right_name"`
	LeftOut   string                      `gorm:"type:varchar(24)" json:"left_out"`
	RightOut  string                      `gorm:"type:varchar(24)" json:"right_out"`
	Decision  string                      `gorm:"type:varchar(160)" json:"decision"`
	Report    GachaDocument               `gorm:"not null" json:"-"`
	Health    GachaDocument               `gorm:"not null" json:"-"`
}

type GachaGuildWarIsland struct {
	Edition     string        `gorm:"type:varchar(10);primaryKey" json:"edition"`
	UserID      int           `gorm:"primaryKey;autoIncrement:false" json:"-"`
	GuildName   string        `gorm:"type:varchar(128)" json:"guild_name"`
	Rank        int           `json:"rank"`
	StartAt     int64         `json:"start_at"`
	EndAt       int64         `json:"end_at"`
	Numerator   int64         `json:"numerator"`
	Denominator int64         `json:"denominator"`
	Version     int           `json:"version"`
	Hourly      GachaDocument `gorm:"not null" json:"-"`
	Claimed     GachaDocument `gorm:"not null" json:"-"`
}

type guildWarPublicEntry struct {
	GachaGuildWarEntry
	Squad []string `json:"squad"`
	Power int      `json:"power,omitempty"`
}
type guildWarIslandView struct {
	GachaGuildWarIsland
	Rates         map[string]int `json:"hourly"`
	Available     map[string]int `json:"available"`
	PeriodSeconds int            `json:"period_seconds"`
	RankScale     int            `json:"rank_scale"`
}
type GachaGuildWarView struct {
	Rewards     []map[string]int             `json:"rewards"`
	Pages       map[string]GachaGuildWarPage `json:"pages"`
	ServerNow   int64                        `json:"server_now"`
	Next        GachaGuildWarEdition         `json:"next"`
	CanEdit     bool                         `json:"can_edit"`
	Guild       *GachaGuildView              `json:"guild,omitempty"`
	Me          *guildWarPublicEntry         `json:"me,omitempty"`
	Entries     []guildWarPublicEntry        `json:"entries"`
	Edition     *GachaGuildWarEdition        `json:"edition,omitempty"`
	History     []GachaGuildWarEdition       `json:"history"`
	Board       []GachaGuildWarRank          `json:"board"`
	Matches     []GachaGuildWarMatch         `json:"matches"`
	MyGuildCode string                       `json:"my_guild_code"`
	Islands     []guildWarIslandView         `json:"islands"`
	Save        *GachaGameState              `json:"save,omitempty"`
	Revision    int64                        `json:"revision"`
}

func guildWarNextStart(now time.Time) time.Time {
	d, _ := gachaCalendarDay(gachaDay(now))
	d = d.AddDate(0, 0, -(int(d.Weekday())+6)%7)
	d = d.Add(20 * time.Hour)
	if !now.Before(d) {
		d = d.AddDate(0, 0, 7)
	}
	return d
}
func guildWarEdition(start time.Time) (GachaGuildWarEdition, error) {
	seed, err := gachaRandom(1 << 30)
	if err != nil {
		return GachaGuildWarEdition{}, err
	}
	hourly, err := common.Marshal(guildWarRankedProduction())
	return GachaGuildWarEdition{ID: gachaDay(start), StartAt: start.UnixMilli(), EndAt: start.AddDate(0, 0, 7).UnixMilli(), Status: "open", Version: guildWarVersion, Seed: seed, Hourly: GachaDocument(hourly), Groups: GachaDocument("[]")}, err
}
func validGuildWarEdition(id string) bool {
	d, err := gachaCalendarDay(id)
	return err == nil && d.Weekday() == time.Monday
}
func validateGachaGuildWarIntent(in GachaActionIntent) error {
	if in.Choice == nil || !validGuildWarEdition(*in.Choice) || in.Count == nil || *in.Count < 0 || in.GirlID != nil || in.Enabled != nil || in.Materials != nil || in.Config != nil || in.OpponentID != nil || in.QueueID != nil || in.RoomID != nil || in.StakeE != nil {
		return ErrGachaIntent
	}
	switch in.Action {
	case "guildwar_save":
		if in.Squad != nil && len(*in.Squad) > 0 && len(*in.Squad) <= GachaSquadLimit && in.ItemID == nil {
			return nil
		}
	case "guildwar_cancel":
		if in.Squad == nil && in.ItemID == nil {
			return nil
		}
	case "guildwar_claim":
		if in.Squad == nil && (in.ItemID == nil || slices.ContainsFunc(guildWarDaily, func(tier map[string]int) bool { return tier[*in.ItemID] > 0 })) {
			return nil
		}
	}
	return ErrGachaIntent
}

func applyGachaGuildWarAction(userID int, in GachaActionIntent, now time.Time) (*GachaActionResult, error) {
	in.RequestID = strings.ToLower(in.RequestID)
	hash, err := gachaIntentHash(in)
	if err != nil {
		return nil, err
	}
	out := &GachaActionResult{}
	err = gachaTransaction(func(tx *gorm.DB) error {
		if err := lockDueGachaGuildWars(tx, now); err != nil {
			return err
		}
		p, s, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		if replay, err := gachaReplayResult(tx, userID, in.RequestID, hash, out); replay || err != nil {
			return err
		}
		if err := checkGachaAccess(s, in); err != nil {
			return err
		}
		*out = GachaActionResult{}
		if in.Action == "guildwar_claim" {
			if err := claimGuildWarIsland(tx, userID, s, in, out, now); err != nil {
				return err
			}
		} else {
			start := guildWarNextStart(now)
			if *in.Choice != gachaDay(start) {
				return ErrGachaGuildWar
			}
			var running int64
			if err := tx.Model(&GachaGuildWarEdition{}).Where("status = ?", "active").Count(&running).Error; err != nil {
				return err
			}
			if running > 0 {
				return ErrGachaGuildWar
			}
			guild, err := getGachaGuildView(tx, userID, s, now)
			if err != nil {
				return err
			}
			if guild == nil {
				return ErrGachaGuild
			}
			e := GachaGuildWarEntry{}
			err = tx.Where("edition = ? AND user_id = ?", *in.Choice, userID).First(&e).Error
			if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
			if e.Version != *in.Count {
				return ErrGachaGuildWar
			}
			if in.Action == "guildwar_cancel" {
				if e.Status != "open" || e.GuildCode != guild.Code {
					return ErrGachaGuildWar
				}
				e.Status = "cancelled"
				e.Version++
			} else {
				if err := validateGachaTeamMembers(s, *in.Squad); err != nil {
					return err
				}
				copy := *s
				copy.Squad = slices.Clone(*in.Squad)
				team := adventureDefense(&copy)
				if _, err := gachaSquadUnits(team.state(), "ally", "a"); err != nil {
					return err
				}
				raw, err := common.Marshal(team)
				if err != nil {
					return err
				}
				var user User
				if err := tx.Select("display_name").First(&user, userID).Error; err != nil {
					return err
				}
				e = GachaGuildWarEntry{Edition: *in.Choice, UserID: userID, GuildCode: guild.Code, GuildName: guild.Name, Name: fleetPublicName(user.DisplayName, userID), Version: e.Version + 1, Status: "open", Team: GachaDocument(raw)}
				var edition GachaGuildWarEdition
				if err := tx.Where("id = ?", *in.Choice).First(&edition).Error; errors.Is(err, gorm.ErrRecordNotFound) {
					edition, err = guildWarEdition(start)
					if err != nil {
						return err
					}
					if err = tx.Create(&edition).Error; err != nil {
						return err
					}
				} else if err != nil {
					return err
				} else if edition.Status != "open" {
					return ErrGachaGuildWar
				}
			}
			if err := tx.Save(&e).Error; err != nil {
				return err
			}
			out.Drops = []string{map[bool]string{true: "公会战完整配置已保存，到时自动参赛", false: "已取消下届报名"}[in.Action == "guildwar_save"]}
			if in.Action == "guildwar_save" {
				if err := recordGuildWarSignup(s, out, now); err != nil {
					return err
				}
			}
		}
		if err := storeGachaPlayer(tx, p, s, now); err != nil {
			return err
		}
		out.Save, out.Revision = s, p.Revision
		return recordGachaAction(tx, userID, in.RequestID, hash, out, now)
	})
	return out, err
}

func guildWarIslandAmounts(i *GachaGuildWarIsland, now time.Time) (map[string]int, map[string]int, map[string]int, error) {
	rules, err := guildWarProductionRules(i.Hourly)
	if err != nil {
		return nil, nil, nil, err
	}
	rates := rules.Amounts
	if len(rates) == 0 {
		return nil, nil, nil, ErrGachaRunState
	}
	var claimed map[string]int
	if err := common.Unmarshal([]byte(i.Claimed), &claimed); err != nil {
		return nil, nil, nil, err
	}
	if i.Denominator <= 0 || i.Denominator > gachaMaxResource || i.Numerator < i.Denominator || i.Numerator > 3*i.Denominator || i.EndAt-i.StartAt != int64(168*time.Hour/time.Millisecond) {
		return nil, nil, nil, ErrGachaRunState
	}
	seconds := max(int64(0), min(now.UnixMilli(), i.EndAt)-i.StartAt) / 1000
	available := map[string]int{}
	for id, base := range rates {
		if base < 0 || base > 100000 || claimed[id] < 0 {
			return nil, nil, nil, ErrGachaRunState
		}
		amount := new(big.Int).Mul(big.NewInt(int64(base)*seconds), big.NewInt(i.Numerator))
		amount.Quo(amount, big.NewInt(int64(rules.PeriodSeconds*rules.RankScale)*i.Denominator))
		if !amount.IsInt64() || amount.Int64() > gachaMaxResource {
			return nil, nil, nil, ErrGachaRunState
		}
		total := int(amount.Int64())
		if total < claimed[id] {
			return nil, nil, nil, ErrGachaRunState
		}
		available[id] = total - claimed[id]
	}
	return rates, claimed, available, nil
}

// Eligibility follows the locked roster for this edition, even after a guild change.
func guildWarEligibleIslands(tx *gorm.DB, userID int) *gorm.DB {
	locked := tx.Model(&GachaGuildWarEntry{}).Select("edition").Where("user_id = ? AND status = ?", userID, "locked")
	return tx.Where("user_id = ? AND edition IN (?)", userID, locked)
}

func claimGuildWarIsland(tx *gorm.DB, userID int, s *GachaGameState, in GachaActionIntent, out *GachaActionResult, now time.Time) error {
	var island GachaGuildWarIsland
	if err := guildWarEligibleIslands(tx, userID).Where("edition = ?", *in.Choice).First(&island).Error; err != nil {
		return ErrGachaGuildWar
	}
	if island.Version != *in.Count {
		return ErrGachaGuildWar
	}
	_, claimed, available, err := guildWarIslandAmounts(&island, now)
	if err != nil {
		return err
	}
	if in.ItemID != nil {
		value, ok := available[*in.ItemID]
		if !ok {
			return ErrGachaIntent
		}
		available = map[string]int{*in.ItemID: value}
	}
	prizes := map[string]int{}
	for id, n := range available {
		if n > 0 {
			prizes[id] = n
			claimed[id] += n
		}
	}
	if len(prizes) == 0 {
		return ErrGachaGuildWar
	}
	scaleGachaGold(prizes)
	if err := grantGachaIssuedResources(s, prizes, out, now); err != nil {
		return err
	}
	raw, err := common.Marshal(claimed)
	if err != nil {
		return err
	}
	update := tx.Model(&GachaGuildWarIsland{}).Where("edition = ? AND user_id = ? AND version = ?", island.Edition, userID, island.Version).Updates(map[string]any{"claimed": GachaDocument(raw), "version": island.Version + 1})
	if update.Error != nil {
		return update.Error
	}
	if update.RowsAffected != 1 {
		return ErrGachaConcurrent
	}
	return nil
}

func publicGuildWarEntry(e GachaGuildWarEntry, viewerID int) (guildWarPublicEntry, error) {
	var team GachaAdventureDefense
	if err := common.Unmarshal([]byte(e.Team), &team); err != nil {
		return guildWarPublicEntry{}, err
	}
	entry := guildWarPublicEntry{GachaGuildWarEntry: e, Squad: team.Squad}
	// Use the registered snapshot, including its equipment and team bonuses.
	if e.UserID == viewerID && e.Status == "open" {
		power, err := GachaSquadPower(team.state())
		if err != nil {
			return guildWarPublicEntry{}, err
		}
		entry.Power = power
	}
	return entry, nil
}

func GetGachaGuildWar(userID int, edition string, now time.Time, options ...GachaGuildWarQuery) (*GachaGuildWarView, error) {
	return GetGachaGuildWarWithOptions(userID, edition, false, now, options...)
}

func hasDueGachaGuildWarLock(db *gorm.DB, now time.Time) (bool, error) {
	var gate GachaCompetitionGate
	if err := db.Where("kind = ?", "guildwar").First(&gate).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return true, nil
		}
		return false, err
	}
	var row struct{ ID string }
	if err := db.Model(&GachaGuildWarEdition{}).Select("id").Where("status = ? AND start_at <= ?", "open", now.UnixMilli()).Limit(1).Take(&row).Error; err == nil {
		return true, nil
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return false, err
	}
	if err := db.Model(&GachaGuildWarEdition{}).Select("id").Where("status IN ? AND end_at > ? AND guilds > 0 AND version <> ?", []string{"active", "settled"}, now.UnixMilli(), guildWarVersion).Limit(1).Take(&row).Error; err == nil {
		return true, nil
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return false, err
	}
	return false, nil
}

func GetGachaGuildWarWithOptions(userID int, edition string, omitSave bool, now time.Time, options ...GachaGuildWarQuery) (*GachaGuildWarView, error) {
	q := GachaGuildWarQuery{}
	if len(options) > 0 {
		q = options[0]
	}
	if userID <= 0 || edition != "" && !validGuildWarEdition(edition) || !q.valid() {
		return nil, ErrGachaIntent
	}
	buildView := func(tx *gorm.DB, p *GachaPlayer, s *GachaGameState) (*GachaGuildWarView, error) {
		v := &GachaGuildWarView{Rewards: guildWarRewardPreview(), ServerNow: now.UnixMilli(), Entries: []guildWarPublicEntry{}, History: []GachaGuildWarEdition{}, Board: []GachaGuildWarRank{}, Matches: []GachaGuildWarMatch{}, Islands: []guildWarIslandView{}, Pages: map[string]GachaGuildWarPage{}, Revision: p.Revision}
		var err error
		v.Guild, err = getGachaGuildView(tx, userID, s, now)
		if err != nil {
			return nil, err
		}
		start := guildWarNextStart(now)
		v.Next = GachaGuildWarEdition{ID: gachaDay(start), StartAt: start.UnixMilli(), EndAt: start.AddDate(0, 0, 7).UnixMilli(), Status: "open", Version: guildWarVersion}
		v.Pages["history"], err = guildWarReadPage(tx.Omit("Groups", "Hourly", "Seed").Order("start_at DESC, id DESC"), q.History, &v.History)
		if err != nil {
			return nil, err
		}
		var running int64
		if err := tx.Model(&GachaGuildWarEdition{}).Where("status = ?", "active").Count(&running).Error; err != nil {
			return nil, err
		}
		v.CanEdit = v.Guild != nil && running == 0
		var entries []GachaGuildWarEntry
		if err := tx.Where("edition = ?", v.Next.ID).Where("user_id = ? OR (guild_code = ? AND status = ?)", userID, func() string {
			if v.Guild != nil {
				return v.Guild.Code
			}
			return ""
		}(), "open").Order("user_id ASC").Find(&entries).Error; err != nil {
			return nil, err
		}
		for _, e := range entries {
			public, err := publicGuildWarEntry(e, userID)
			if err != nil {
				return nil, err
			}
			if e.UserID == userID {
				v.Me = &public
			}
			if v.Guild != nil && e.GuildCode == v.Guild.Code && e.Status == "open" {
				v.Entries = append(v.Entries, public)
			}
		}
		selected := edition
		if selected == "" {
			for _, e := range v.History {
				if e.StartAt <= now.UnixMilli() {
					selected = e.ID
					break
				}
			}
		}
		if selected != "" {
			var e GachaGuildWarEdition
			if err := tx.Omit("Groups", "Hourly", "Seed").Where("id = ?", selected).First(&e).Error; err != nil {
				return nil, ErrGachaGuildWar
			}
			v.Edition = &e
			var mine GachaGuildWarEntry
			if err := tx.Select("guild_code").Where("edition = ? AND user_id = ? AND status = ?", selected, userID, "locked").First(&mine).Error; err == nil {
				v.MyGuildCode = mine.GuildCode
			} else if !errors.Is(err, gorm.ErrRecordNotFound) {
				return nil, err
			}
			v.Pages["board"], err = guildWarReadPage(tx.Where("edition = ?", selected).Order("rank_position ASC, low ASC, code ASC"), q.Board, &v.Board)
			if err != nil {
				return nil, err
			}
			matches := tx.Omit("Checkpoint").Where("edition = ?", selected)
			if q.Filter == "mine" || q.Filter == "guild" {
				code := v.MyGuildCode
				if q.Filter == "guild" {
					code = ""
					if v.Guild != nil {
						code = v.Guild.Code
					}
				}
				if code == "" {
					matches = matches.Where("1 = 0")
				} else {
					matches = matches.Where("left_code = ? OR right_code = ?", code, code)
				}
			}
			v.Pages["matches"], err = guildWarReadPage(matches.Order("round ASC, slot ASC"), q.Matches, &v.Matches)
			if err != nil {
				return nil, err
			}
		}
		var islands []GachaGuildWarIsland
		if err := guildWarEligibleIslands(tx, userID).Order("edition DESC").Find(&islands).Error; err != nil {
			return nil, err
		}
		for _, i := range islands {
			rates, _, available, err := guildWarIslandAmounts(&i, now)
			if err != nil {
				return nil, err
			}
			has := false
			for _, n := range available {
				has = has || n > 0
			}
			if has || now.UnixMilli() < i.EndAt {
				rules, err := guildWarProductionRules(i.Hourly)
				if err != nil {
					return nil, err
				}
				scaleGachaGold(available)
				scaleGachaGold(rates)
				v.Islands = append(v.Islands, guildWarIslandView{GachaGuildWarIsland: i, Rates: rates, Available: available, PeriodSeconds: rules.PeriodSeconds, RankScale: rules.RankScale})
			}
		}
		if !omitSave {
			v.Save = s
		}
		return v, nil
	}

	dueLock, err := hasDueGachaGuildWarLock(DB, now)
	if err != nil {
		return nil, err
	}
	if !dueLock {
		p, s, dirty, needsInit, err := loadGachaPlayerReadOnly(DB, userID, now)
		if err != nil {
			return nil, err
		}
		if !dirty && !needsInit {
			return buildView(DB, p, s)
		}
	}

	v := &GachaGuildWarView{}
	err = gachaTransaction(func(tx *gorm.DB) error {
		if err := lockDueGachaGuildWars(tx, now); err != nil {
			return err
		}
		p, s, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		if err := storeGachaPlayer(tx, p, s, now); err != nil {
			return err
		}
		built, err := buildView(tx, p, s)
		if err != nil {
			return err
		}
		*v = *built
		return nil
	})
	return v, err
}

func guildWarMatchAccess(tx *gorm.DB, userID int, m *GachaGuildWarMatch, now time.Time) error {
	if m.Status == "played" || m.Status == "bye" {
		return nil
	}
	var count int64
	if err := tx.Model(&GachaGuildWarEntry{}).Where("edition = ? AND user_id = ? AND status = ? AND guild_code IN ?", m.Edition, userID, "locked", []string{m.LeftCode, m.RightCode}).Count(&count).Error; err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	var p GachaPlayer
	if err := tx.Where("user_id = ?", userID).First(&p).Error; err != nil {
		return ErrGachaGuildWar
	}
	var s GachaGameState
	if err := common.Unmarshal([]byte(p.State), &s); err != nil {
		return err
	}
	g, err := getGachaGuildView(tx, userID, &s, now)
	if err != nil {
		return err
	}
	if g == nil || g.Code != m.LeftCode && g.Code != m.RightCode {
		return ErrGachaGuildWar
	}
	return nil
}

type GachaGuildWarReportView struct {
	Waiting []GachaGuildWarWaiting   `json:"waiting,omitempty"`
	Page    GachaGuildWarPage        `json:"page"`
	Stats   []GachaGuildWarSideStats `json:"stats,omitempty"`
	Match   GachaGuildWarMatch       `json:"match"`
	Bouts   []GachaGuildWarBout      `json:"bouts"`
}

func GetGachaGuildWarReport(userID int, edition string, round, slot int, now time.Time, pages ...int) (*GachaGuildWarReportView, error) {
	page := 1
	if len(pages) > 0 {
		page = pages[0]
	}
	if userID <= 0 || !validGuildWarEdition(edition) || round < 1 || slot < 0 || page < 1 || page > 100000 {
		return nil, ErrGachaIntent
	}
	v := &GachaGuildWarReportView{Bouts: []GachaGuildWarBout{}}
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("edition = ? AND round = ? AND slot = ?", edition, round, slot).First(&v.Match).Error; err != nil {
			return ErrGachaGuildWar
		}
		if err := guildWarMatchAccess(tx, userID, &v.Match, now); err != nil {
			return err
		}
		var err error
		v.Stats, err = guildWarMatchStats(v.Match.Checkpoint)
		if err != nil {
			return err
		}
		var checkpoint guildWarCheckpoint
		if len(v.Match.Checkpoint) > 0 {
			if err := common.Unmarshal([]byte(v.Match.Checkpoint), &checkpoint); err != nil {
				return err
			}
			v.Waiting = checkpoint.Waiting
		}
		v.Page, err = guildWarReadPage(tx.Omit("Report").Where("edition = ? AND round = ? AND slot = ?", edition, round, slot).Order("wave ASC, pair ASC"), page, &v.Bouts)
		if err != nil {
			return err
		}
		for n := range v.Bouts {
			var health []map[string]GachaAdventureHealth
			if err := common.Unmarshal([]byte(v.Bouts[n].Health), &health); err != nil {
				return err
			}
			for _, side := range health {
				v.Bouts[n].EndHealth = append(v.Bouts[n].EndHealth, guildWarHealthView(side, nil))
			}
		}
		return nil
	})
	return v, err
}
func GetGachaGuildWarReplay(userID int, edition string, round, slot, wave, pair int, now time.Time) (*GachaActivityBattle, error) {
	view, _, _, err := GetGachaGuildWarReplayIfModified(userID, edition, round, slot, wave, pair, "", now)
	return view, err
}

func GetGachaGuildWarReplayIfModified(userID int, edition string, round, slot, wave, pair int, ifNoneMatch string, now time.Time) (*GachaActivityBattle, string, bool, error) {
	if userID <= 0 || !validGuildWarEdition(edition) || round < 1 || slot < 0 || wave < 1 || pair < 0 {
		return nil, "", false, ErrGachaIntent
	}
	var matchStatus string
	var bout GachaGuildWarBout
	var next *GachaGuildWarReplayCursor
	notModified := false
	var etag string
	err := DB.Transaction(func(tx *gorm.DB) error {
		var m GachaGuildWarMatch
		if err := tx.Omit("Checkpoint").Where("edition = ? AND round = ? AND slot = ?", edition, round, slot).First(&m).Error; err != nil {
			return ErrGachaGuildWar
		}
		if err := guildWarMatchAccess(tx, userID, &m, now); err != nil {
			return err
		}
		matchStatus = m.Status
		var following GachaGuildWarBout
		err := tx.Select("wave", "pair").Where("edition = ? AND round = ? AND slot = ? AND (wave > ? OR (wave = ? AND pair > ?))", edition, round, slot, wave, wave, pair).Order("wave ASC, pair ASC").Take(&following).Error
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if err == nil {
			next = &GachaGuildWarReplayCursor{Wave: following.Wave, Pair: following.Pair}
		}
		nextWave, nextPair := 0, 0
		if next != nil {
			nextWave, nextPair = next.Wave, next.Pair
		}
		etag = fmt.Sprintf(`"gw-replay-v4-%s-%d-%d-%d-%d-%s-%d-%d"`, edition, round, slot, wave, pair, matchStatus, nextWave, nextPair)
		if ifNoneMatch != "" && gachaETagMatches(ifNoneMatch, etag) {
			var exists struct{ Wave int }
			if err := tx.Model(&GachaGuildWarBout{}).Select("wave").Where("edition = ? AND round = ? AND slot = ? AND wave = ? AND pair = ?", edition, round, slot, wave, pair).Take(&exists).Error; err != nil {
				return err
			}
			notModified = true
			return nil
		}
		if err := tx.Where("edition = ? AND round = ? AND slot = ? AND wave = ? AND pair = ?", edition, round, slot, wave, pair).First(&bout).Error; err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return nil, "", false, err
	}
	if notModified {
		return nil, etag, true, nil
	}
	var report GachaBattleReport
	if err := common.Unmarshal([]byte(bout.Report), &report); err != nil {
		return nil, "", false, err
	}
	label := "左方获胜"
	if !report.Win {
		label = "右方获胜"
	}
	if bout.LeftOut == "阵亡" && bout.RightOut == "阵亡" {
		label = "双方阵亡"
	}
	left, right := bout.LeftOut, bout.RightOut
	if left == "" {
		left = "残血继续参战"
	}
	if right == "" {
		right = "残血继续参战"
	}
	details := guildWarCombatStats(&report)
	details.Next = next
	return &GachaActivityBattle{GuildWar: details, Mode: "guildwar", ResultLabel: label, Name: fmt.Sprintf("%s 第%d轮 第%d波 · %s 对 %s（左方视角）", edition, round, wave, bout.LeftName, bout.RightName), Report: &report, Drops: []string{bout.Decision, "左方：" + left, "右方：" + right}}, etag, false, nil
}
