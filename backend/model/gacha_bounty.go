package model

import (
	"errors"
	"fmt"
	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"slices"
	"strconv"
	"strings"
	"time"
)

var ErrGachaBounty = errors.New("bounty deadline, lineup version or enrollment changed")

type GachaBountyDay struct {
	Day         string `gorm:"type:varchar(10);primaryKey" json:"day"`
	Seed        int    `json:"-"`
	Status      string `gorm:"type:varchar(16);not null" json:"status"`
	Round       int    `json:"round"`
	StartAt     int64  `json:"start_at"`
	LockAt      int64  `json:"lock_at"`
	CompletedAt int64  `json:"completed_at"`
	RuleVersion string `gorm:"type:varchar(40)" json:"rule_version"`
	WaitSeconds int    `json:"wait_seconds"`
}
type GachaBountyEntry struct {
	Day          string        `gorm:"type:varchar(10);primaryKey" json:"day"`
	UserID       int           `gorm:"primaryKey;autoIncrement:false" json:"user_id"`
	Name         string        `gorm:"type:varchar(128)" json:"name"`
	Version      int           `json:"version"`
	Teams        GachaDocument `gorm:"not null" json:"-"`
	OpponentID   int           `json:"opponent_id"`
	Status       string        `gorm:"type:varchar(16)" json:"status"`
	Round        int           `json:"round"`
	Wins         int           `json:"wins"`
	Byes         int           `json:"byes"`
	EliminatedAt int64         `json:"eliminated_at"`
	Rank         int           `json:"rank"`
}
type GachaBountyMatch struct {
	Day          string        `gorm:"type:varchar(10);primaryKey;index:idx_gacha_bounty_left,priority:2;index:idx_gacha_bounty_right,priority:2" json:"day"`
	Round        int           `gorm:"primaryKey;autoIncrement:false" json:"round"`
	LeftID       int           `gorm:"primaryKey;autoIncrement:false;index:idx_gacha_bounty_left,priority:1" json:"left_id"`
	RightID      int           `gorm:"index:idx_gacha_bounty_right,priority:1" json:"right_id"`
	LeftName     string        `gorm:"type:varchar(128)" json:"left_name"`
	RightName    string        `gorm:"type:varchar(128)" json:"right_name"`
	LeftScore    int           `json:"left_score"`
	RightScore   int           `json:"right_score"`
	Status       string        `gorm:"type:varchar(16)" json:"status"`
	StartAt      int64         `json:"start_at"`
	LockAt       int64         `json:"lock_at"`
	LeftVersion  int           `json:"left_version"`
	RightVersion int           `json:"right_version"`
	LeftTeams    GachaDocument `gorm:"not null" json:"-"`
	RightTeams   GachaDocument `gorm:"not null" json:"-"`
	Reports      GachaDocument `gorm:"not null" json:"-"`
}

// Use a separate table from the abandoned, unreleased one-match draft.
func (GachaBountyMatch) TableName() string { return "gacha_bounty_round_matches" }

type GachaBountyState struct {
	EnrollmentVersion int            `json:"enrollment_version"`
	Squads            [][]string     `json:"squads"`
	ShopWeek          string         `json:"shop_week"`
	Bought            map[string]int `json:"bought"`
}
type GachaBountyPublic struct {
	GachaBountyEntry
	Squads [][]string `json:"squads"`
	Power  []int      `json:"power"`
}
type GachaBountyView struct {
	Day          GachaBountyDay      `json:"day"`
	Me           *GachaBountyPublic  `json:"me,omitempty"`
	Opponent     *GachaBountyPublic  `json:"opponent,omitempty"`
	BoardDay     string              `json:"board_day,omitempty"`
	Board        []GachaBountyEntry  `json:"board"`
	Match        *GachaBountyMatch   `json:"match,omitempty"`
	History      []GachaBountyMatch  `json:"history"`
	ServerNow    int64               `json:"server_now"`
	Cutoff       int64               `json:"cutoff"`
	Start        int64               `json:"start"`
	LockAt       int64               `json:"lock_at"`
	CanEdit      bool                `json:"can_edit"`
	IntentChoice string              `json:"intent_choice"`
	Settlement   int64               `json:"settlement"`
	Rewards      []GachaBountyReward `json:"rewards"`
	Offers       []GachaShopItem     `json:"offers"`
	Save         *GachaGameState     `json:"save,omitempty"`
	Revision     int64               `json:"revision"`
}
type GachaBountyReward struct {
	MaxRank int `json:"max_rank"`
	Tickets int `json:"tickets"`
	Coins   int `json:"coins"`
}

var gachaBountyRewards = []GachaBountyReward{{1, 10, 1000}, {2, 8, 800}, {3, 6, 650}, {10, 5, 500}, {50, 4, 350}, {100, 3, 250}, {500, 2, 150}, {0, 1, 80}}

func bountyTimes(day string) (time.Time, time.Time, time.Time) {
	d, _ := gachaCalendarDay(day)
	return d.Add(19*time.Hour + 30*time.Minute), d.Add(20 * time.Hour), d.Add(21 * time.Hour)
}
func bountyShardSource(girl *GachaGirl) string {
	if girl == nil || gachaCardHasSource(girl, "world") || gachaCardHasSource(girl, "shop") || gachaCardHasSource(girl, "choice") {
		return ""
	}
	// Preserve the dedicated shard rosters of other currency shops.
	for _, offers := range [][]GachaShopItem{gachaAdventure.Offers, gachaMarket.Offers} {
		if slices.ContainsFunc(offers, func(o GachaShopItem) bool { return o.Resource == "shard:"+girl.ID }) {
			return ""
		}
	}
	for _, source := range []string{"summon", "growth"} {
		if gachaCardHasSource(girl, source) {
			return source
		}
	}
	return ""
}

func bountyOffers(now time.Time) []GachaShopItem {
	offers := []GachaShopItem{
		{ID: "bounty_gem_purple", Resource: "gem_choice_chest_purple", Amount: 1, Price: 3000, Limit: 1},
		{ID: "bounty_gem_gold", Resource: "gem_choice_chest_gold", Amount: 1, Price: 8000, Limit: 1},
		{ID: "bounty_gem_orange", Resource: "gem_choice_chest_orange", Amount: 1, Price: 12000, Limit: 1},
		{ID: "bounty_gem_red", Resource: "gem_choice_chest_red", Amount: 1, Price: 30000, Limit: 1},
		{ID: "bounty_chip_orange", Resource: "chip_choice_chest_orange", Amount: 1, Price: 12000, Limit: 1},
		{ID: "bounty_chip_red", Resource: "chip_choice_chest_red", Amount: 1, Price: 30000, Limit: 1},
	}
	prices := map[string]int{"B": 100, "A": 200, "R": 300, "S": 500, "SR": 1000, "SSR": 2500}
	pools := map[string][]string{}
	for _, girl := range gachaCatalog.Girls {
		if prices[girl.Rarity] > 0 && bountyShardSource(&girl) != "" {
			pools[girl.Rarity] = append(pools[girl.Rarity], girl.ID)
		}
	}
	// Both the listing and checkout derive the same six slots for this week.
	for _, rarity := range []string{"SSR", "SR", "S", "R", "A", "B"} {
		pool := pools[rarity]
		if len(pool) == 0 {
			continue
		}
		rng := dispatchRNG(dispatchSeed("bounty-shop", gachaWeekKey(now), rarity))
		id := pool[rng.IntN(len(pool))]
		offers = append(offers, GachaShopItem{ID: "bounty:" + id, Resource: "shard:" + id, Amount: 5, Price: prices[rarity], Limit: 4})
	}
	return offers
}
func syncGachaBounty(s *GachaGameState, now time.Time) error {
	if s.Bounty == nil {
		s.Bounty = &GachaBountyState{Squads: [][]string{}, Bought: map[string]int{}}
	}
	b := s.Bounty
	if b.ShopWeek != gachaWeekKey(now) {
		b.ShopWeek = gachaWeekKey(now)
		b.Bought = map[string]int{}
	}
	if b.Bought == nil {
		b.Bought = map[string]int{}
	}
	return nil
}
func bountyTeams(s *GachaGameState, ids []string) ([]GachaAdventureDefense, error) {
	if len(ids) != 18 {
		return nil, ErrGachaTeam
	}
	if err := validateGachaTeamMembers(s, ids); err != nil {
		return nil, err
	}
	for i, id := range ids {
		if slices.Contains(ids[:i], id) {
			return nil, ErrGachaTeam
		}
	}
	teams := []GachaAdventureDefense{}
	for i := 0; i < 3; i++ {
		copy := *s
		copy.Squad = slices.Clone(ids[i*6 : (i+1)*6])
		teams = append(teams, adventureDefense(&copy))
	}
	return teams, nil
}
func publicBounty(e *GachaBountyEntry) (*GachaBountyPublic, error) {
	if e == nil {
		return nil, nil
	}
	var teams []GachaAdventureDefense
	if err := common.Unmarshal([]byte(e.Teams), &teams); err != nil {
		return nil, err
	}
	p := &GachaBountyPublic{GachaBountyEntry: *e, Squads: [][]string{}, Power: []int{}}
	for _, team := range teams {
		p.Squads = append(p.Squads, slices.Clone(team.Squad))
		units, err := gachaSquadUnits(team.state(), "ally", "a")
		if err != nil {
			return nil, err
		}
		power := 0
		for _, u := range units {
			power += gachaPowerRating(u).Total
		}
		p.Power = append(p.Power, power)
	}
	return p, nil
}

func bountyIntentRound(choice string) (string, int, error) {
	day, text, found := strings.Cut(choice, ":")
	round, err := strconv.Atoi(text)
	if !found || err != nil || round < 0 || round > 64 || strconv.Itoa(round) != text {
		return "", 0, ErrGachaIntent
	}
	if _, err := gachaCalendarDay(day); err != nil {
		return "", 0, ErrGachaIntent
	}
	return day, round, nil
}

func validateGachaBountyIntent(in GachaActionIntent) error {
	if in.Choice == nil || in.Count == nil || in.GirlID != nil || in.Enabled != nil || in.Materials != nil || in.Config != nil || in.OpponentID != nil || in.QueueID != nil || in.RoomID != nil || in.StakeE != nil {
		return ErrGachaIntent
	}
	if in.Action == "bounty_shop" {
		if _, err := gachaCalendarDay(*in.Choice); err != nil {
			return ErrGachaIntent
		}
	} else if _, _, err := bountyIntentRound(*in.Choice); err != nil {
		return err
	}
	switch in.Action {
	case "bounty_save":
		if in.Squad != nil && len(*in.Squad) == 18 && in.ItemID == nil && *in.Count >= 0 {
			return nil
		}
	case "bounty_cancel":
		if in.Squad == nil && in.ItemID == nil && *in.Count >= 1 {
			return nil
		}
	case "bounty_shop":
		if in.Squad == nil && in.ItemID != nil && *in.Count > 0 && *in.Count <= gachaMaxResource {
			return nil
		}
	}
	return ErrGachaIntent
}
func applyGachaBountyAction(userID int, in GachaActionIntent, now time.Time) (*GachaActionResult, error) {
	in.RequestID = strings.ToLower(in.RequestID)
	hash, err := gachaIntentHash(in)
	if err != nil {
		return nil, err
	}
	out := &GachaActionResult{}
	err = gachaBountyTransaction(now, func(tx *gorm.DB) error {
		*out = GachaActionResult{}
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
		if err := syncGachaBounty(s, now); err != nil {
			return err
		}
		if in.Action == "bounty_shop" {
			if *in.Choice != gachaDay(now) {
				return ErrGachaBounty
			}
			offers := bountyOffers(now)
			index := slices.IndexFunc(offers, func(o GachaShopItem) bool { return o.ID == *in.ItemID })
			if index < 0 {
				return ErrGachaIntent
			}
			o, err := offers[index].purchase(*in.Count, s.Bounty.Bought[*in.ItemID])
			if err != nil {
				return err
			}
			if s.Mats["bounty_coin"] < o.Price {
				return ErrGachaFunds
			}
			if strings.HasPrefix(o.Resource, "shard:") {
				girl := gachaGirl(strings.TrimPrefix(o.Resource, "shard:"))
				source := bountyShardSource(girl)
				if source == "" {
					return ErrGachaCardSource
				}
				if err := grantGachaSourceShards(s, girl, source, o.Amount); err != nil {
					return err
				}
				out.Drops = append(out.Drops, fmt.Sprintf("%s碎片 +%d", girl.Name, o.Amount))
			} else if err := grantGachaIssuedResources(s, map[string]int{o.Resource: o.Amount}, out, now); err != nil {
				return err
			}
			s.Mats["bounty_coin"] -= o.Price
			s.Bounty.Bought[o.ID] += *in.Count
		} else {
			day, round, err := bountyIntentRound(*in.Choice)
			if err != nil {
				return err
			}
			if day != gachaDay(now) {
				return ErrGachaBounty
			}
			cutoff, _, _ := bountyTimes(day)
			var e GachaBountyEntry
			err = tx.Where("day = ? AND user_id = ?", day, userID).First(&e).Error
			exists := err == nil
			if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
			if !exists && (!now.Before(cutoff) || *in.Count != 0) || exists && e.Version != *in.Count {
				return ErrGachaBounty
			}
			current := GachaBountyDay{Day: day, Status: "open"}
			if err := tx.Where("day = ?", day).First(&current).Error; err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
			if round != current.Round || !bountyCanEdit(current, &e, now) {
				return ErrGachaBounty
			}

			if in.Action == "bounty_cancel" {
				if !exists || !now.Before(cutoff) {
					return ErrGachaBounty
				}
				if err := tx.Delete(&e).Error; err != nil {
					return err
				}
			} else {
				teams, err := bountyTeams(s, *in.Squad)
				if err != nil {
					return err
				}
				raw, err := common.Marshal(teams)
				if err != nil {
					return err
				}
				if !exists {
					var user User
					if err := tx.Select("display_name").First(&user, userID).Error; err != nil {
						return err
					}
					e = GachaBountyEntry{Day: day, UserID: userID, Name: fleetPublicName(user.DisplayName, userID), Status: "active"}
				}
				s.Bounty.EnrollmentVersion = max(s.Bounty.EnrollmentVersion, e.Version) + 1
				e.Version = s.Bounty.EnrollmentVersion
				e.Teams = GachaDocument(raw)
				if err := tx.Save(&e).Error; err != nil {
					return err
				}
				if !exists {
					advanceGachaCaptainTask(s, "bounty")
				}
				s.Bounty.Squads = [][]string{}
				for _, team := range teams {
					s.Bounty.Squads = append(s.Bounty.Squads, slices.Clone(team.Squad))
				}
				var n int64
				if err := tx.Model(&GachaBountyDay{}).Where("day = ?", day).Count(&n).Error; err != nil {
					return err
				}
				if n == 0 {
					seed, err := gachaRandom(1 << 30)
					if err != nil {
						return err
					}
					if err := tx.Create(&GachaBountyDay{Day: day, Status: "open", Seed: seed, RuleVersion: gachaBountyRules.Version, WaitSeconds: gachaBountyRules.WaitSeconds}).Error; err != nil {
						return err
					}
				}
				out.Drops = append(out.Drops, fmt.Sprintf("三队配置版本 %d 已保存；本轮开战前 30 秒锁定", e.Version))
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

func GetGachaBounty(userID int, now time.Time) (*GachaBountyView, error) {
	return GetGachaBountyWithOptions(userID, false, now)
}

func hasDueGachaBountySettlement(db *gorm.DB, now time.Time) (bool, error) {
	cutoffDay := bountyRetentionCutoffDay(now)
	// Cleanup deliberately keeps the latest champion board, but not its
	// expired replay blobs. That board alone must never force a write on GET.
	expired := db.Model(&GachaBountyDay{}).Select("1").
		Where("day < ? AND day <> COALESCE((?), '')", cutoffDay, latestBountyBoardDay(db, gachaDay(now)))
	replays := db.Model(&GachaBountyMatch{}).Select("1").Where("day < ?", cutoffDay)
	var gate struct{ NeedsCleanup bool }
	if err := db.Model(&GachaCompetitionGate{}).Select("(EXISTS (?) OR EXISTS (?)) AS needs_cleanup", expired, replays).
		Where("kind = ?", "bounty").Take(&gate).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return true, nil
		}
		return false, err
	}
	if gate.NeedsCleanup {
		return true, nil
	}
	var days []GachaBountyDay
	if err := db.Where("status <> ? AND day >= ? AND day <= ?", "settled", cutoffDay, gachaDay(now)).Order("day ASC").Find(&days).Error; err != nil {
		return false, err
	}
	nowMs := now.UnixMilli()
	for _, d := range days {
		cutoff, _, settlement := bountyTimes(d.Day)
		if now.Before(cutoff) {
			continue
		}
		switch d.Status {
		case "open":
			return true, nil
		case "preparing":
			if d.Round < 1 || d.Round > 64 || d.WaitSeconds <= 30 || nowMs >= d.LockAt {
				return true, nil
			}
		case "locked":
			if d.Round < 1 || d.Round > 64 || d.WaitSeconds <= 30 || nowMs >= d.StartAt {
				return true, nil
			}
		case "completed":
			if !now.Before(settlement) {
				return true, nil
			}
		default:
			return true, nil
		}
	}
	return false, nil
}

func GetGachaBountyWithOptions(userID int, omitSave bool, now time.Time) (*GachaBountyView, error) {
	day := gachaDay(now)
	cutoff, start, settlement := bountyTimes(day)
	buildView := func(tx *gorm.DB, p *GachaPlayer, s *GachaGameState) (*GachaBountyView, error) {
		v := &GachaBountyView{Day: GachaBountyDay{Day: day, Status: "open", WaitSeconds: gachaBountyRules.WaitSeconds, RuleVersion: gachaBountyRules.Version}, ServerNow: now.UnixMilli(), Cutoff: cutoff.UnixMilli(), Start: start.UnixMilli(), LockAt: start.Add(-30 * time.Second).UnixMilli(), Settlement: settlement.UnixMilli(), Board: []GachaBountyEntry{}, History: []GachaBountyMatch{}, Rewards: gachaBountyRewards, Offers: bountyOffers(now), Revision: p.Revision}
		if err := tx.Where("day = ?", day).First(&v.Day).Error; err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, err
		}
		if v.Day.Round > 0 {
			v.Start, v.LockAt = v.Day.StartAt, v.Day.LockAt
		}
		v.Settlement = max(v.Settlement, v.Day.CompletedAt)
		v.IntentChoice = fmt.Sprintf("%s:%d", day, v.Day.Round)
		v.CanEdit = bountyCanEdit(v.Day, nil, now)
		var e GachaBountyEntry
		if err := tx.Where("day = ? AND user_id = ?", day, userID).First(&e).Error; err == nil {
			var err error
			v.Me, err = publicBounty(&e)
			if err != nil {
				return nil, err
			}
			v.CanEdit = bountyCanEdit(v.Day, &e, now)
			if e.Round > 0 {
				var m GachaBountyMatch
				if err := tx.Omit("LeftTeams", "RightTeams", "Reports").Where("day = ? AND round = ? AND (left_id = ? OR right_id = ?)", day, e.Round, userID, userID).First(&m).Error; err == nil {
					v.Match = &m
				} else if !errors.Is(err, gorm.ErrRecordNotFound) {
					return nil, err
				}
			}
			if e.Status == "active" && e.OpponentID > 0 {
				var other GachaBountyEntry
				if err := tx.Where("day = ? AND user_id = ?", day, e.OpponentID).First(&other).Error; err == nil {
					v.Opponent, err = publicBounty(&other)
					if err != nil {
						return nil, err
					}
				} else if !errors.Is(err, gorm.ErrRecordNotFound) {
					return nil, err
				}
			}
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, err
		}
		if err := loadGachaBountyBoard(tx, v); err != nil {
			return nil, err
		}
		if err := tx.Omit("LeftTeams", "RightTeams", "Reports").Where("day >= ? AND day <= ? AND (left_id = ? OR right_id = ?) AND status IN ?", bountyRetentionCutoffDay(now), day, userID, userID, []string{"played", "bye"}).Order("day DESC, round DESC").Find(&v.History).Error; err != nil {
			return nil, err
		}
		if !omitSave {
			v.Save = s
		}
		return v, nil
	}

	due, err := hasDueGachaBountySettlement(DB, now)
	if err != nil {
		return nil, err
	}
	if !due {
		p, s, dirty, needsInit, err := loadGachaPlayerReadOnly(DB, userID, now)
		if err != nil {
			return nil, err
		}
		if !dirty && !needsInit && s.Bounty != nil && s.Bounty.ShopWeek == gachaWeekKey(now) {
			return buildView(DB, p, s)
		}
	}

	v := &GachaBountyView{}
	err = gachaBountyTransaction(now, func(tx *gorm.DB) error {
		p, s, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		if err := syncGachaBounty(s, now); err != nil {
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

func latestBountyBoardDay(tx *gorm.DB, today string) *gorm.DB {
	finished := tx.Model(&GachaBountyDay{}).Select("day").Where("day <= ? AND status IN ?", today, []string{"completed", "settled"})
	return tx.Model(&GachaBountyEntry{}).Select("day").Where("day IN (?) AND status = ?", finished, "champion").
		Order("day DESC").Limit(1)
}

func loadGachaBountyBoard(tx *gorm.DB, v *GachaBountyView) error {
	// A tournament only replaces the public board once it has a champion.
	var days []string
	if err := latestBountyBoardDay(tx, v.Day.Day).Pluck("day", &days).Error; err != nil || len(days) == 0 {
		return err
	}
	v.BoardDay = days[0]
	return tx.Omit("Teams").Where("day = ?", v.BoardDay).
		Where(clause.Gt{Column: clause.Column{Name: "rank"}, Value: 0}).
		Order(clause.OrderByColumn{Column: clause.Column{Name: "rank"}}).
		Order(clause.OrderByColumn{Column: clause.Column{Name: "user_id"}}).
		Limit(100).Find(&v.Board).Error
}

func GetGachaBountyReplay(userID int, day string, round, bout int) (*GachaActivityBattle, error) {
	view, _, _, err := GetGachaBountyReplayIfModified(userID, day, round, bout, "")
	return view, err
}

func GetGachaBountyReplayIfModified(userID int, day string, round, bout int, ifNoneMatch string) (*GachaActivityBattle, string, bool, error) {
	if _, err := gachaCalendarDay(day); err != nil || userID <= 0 || round < 1 || round > 64 || bout < 1 || bout > 3 {
		return nil, "", false, ErrGachaIntent
	}
	etag := fmt.Sprintf(`"bounty-replay-v4-%d-%s-%d-%d"`, userID, day, round, bout)
	if ifNoneMatch != "" && gachaETagMatches(ifNoneMatch, etag) {
		var m GachaBountyMatch
		if err := DB.Select("day", "round", "left_id", "left_score", "right_score").Where("day = ? AND round = ? AND (left_id = ? OR right_id = ?) AND status = ?", day, round, userID, userID, "played").First(&m).Error; err != nil {
			return nil, "", false, ErrGachaIntent
		}
		if m.LeftScore+m.RightScore >= bout {
			return nil, etag, true, nil
		}
	}
	var m GachaBountyMatch
	if err := DB.Where("day = ? AND round = ? AND (left_id = ? OR right_id = ?) AND status = ?", day, round, userID, userID, "played").First(&m).Error; err != nil {
		return nil, "", false, ErrGachaIntent
	}
	var reports []GachaCompetitionBout
	if err := common.Unmarshal([]byte(m.Reports), &reports); err != nil {
		_ = DB.Where("day = ? AND round = ? AND left_id = ?", m.Day, m.Round, m.LeftID).Delete(&GachaBountyMatch{}).Error
		return nil, "", false, ErrGachaBounty
	}
	if bout > len(reports) || reports[bout-1] == (GachaCompetitionBout{}) || reports[bout-1].Report == nil {
		return nil, "", false, ErrGachaBounty
	}
	r := reports[bout-1]
	return &GachaActivityBattle{Name: fmt.Sprintf("%s · 第%d轮 · %s 对 %s · 第%d局（左方视角）", day, round, m.LeftName, m.RightName, bout), Mode: "bounty", Report: r.Report, Drops: []string{r.Decision}}, etag, false, nil
}
