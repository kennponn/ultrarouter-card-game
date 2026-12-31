package model

import (
	_ "embed"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var ErrGachaTower = errors.New("trial tower round changed or action unavailable")

type GachaTowerReward struct {
	MaxRank int `json:"max_rank"`
	Tickets int `json:"tickets"`
	Stones  int `json:"stones"`
	Boxes   int `json:"boxes"`
	Coins   int `json:"coins"`
	Rare    int `json:"rare"`
}
type GachaTowerReinforcementBand struct {
	MinFloor int   `json:"min_floor"`
	Tiers    []int `json:"tiers"`
}
type GachaTowerRules struct {
	Version            int                           `json:"version"`
	Floors             int                           `json:"floors"`
	HistoryStep        int                           `json:"history_step"`
	CoinBands          [][2]int                      `json:"coin_bands"`
	ChestPool          []string                      `json:"chest_pool"`
	ReinforcementBands []GachaTowerReinforcementBand `json:"reinforcement_bands"`
	Milestones         []int                         `json:"milestones"`
	Rewards            []GachaTowerReward            `json:"rewards"`
	Offers             []GachaShopItem               `json:"offers"`
	ShardSlots         int                           `json:"shard_slots"`
	ShardAmount        int                           `json:"shard_amount"`
	ShardLimit         int                           `json:"shard_limit"`
	ShardPrices        map[string]int                `json:"shard_prices"`
}

//go:embed catalogs/gacha_tower.json
var gachaTowerJSON []byte
var gachaTowerRules = func() GachaTowerRules {
	var rules GachaTowerRules
	if err := common.Unmarshal(gachaTowerJSON, &rules); err != nil {
		panic(err)
	}
	if rules.Floors != 500 || rules.HistoryStep != 50 || rules.Version != 1 || len(rules.CoinBands) != 7 || len(rules.ChestPool) == 0 || len(rules.Rewards) == 0 {
		panic("invalid tower rules")
	}
	if len(rules.ReinforcementBands) != 3 {
		panic("invalid tower reinforcement bands")
	}
	if rules.ShardSlots != 4 || rules.ShardAmount < 1 || rules.ShardLimit < 1 {
		panic("invalid tower shard shelf")
	}
	for _, rarity := range []string{"B", "A", "R", "S", "SR", "SSR"} {
		if rules.ShardPrices[rarity] < 1 || rules.ShardPrices[rarity] > gachaMaxResource {
			panic("invalid tower shard price")
		}
	}
	for index, band := range rules.ReinforcementBands {
		if band.MinFloor != []int{1, 75, 150}[index] || !slices.Equal(band.Tiers, []int{1, 2, 3}[:index+1]) {
			panic("invalid tower reinforcement band")
		}
	}
	for _, reward := range rules.Rewards {
		if reward.Stones < 1 || reward.Boxes < 1 {
			panic("invalid tower reward tier")
		}
	}
	return rules
}()

type GachaTowerState struct {
	DesignVersion  string                 `json:"design_version,omitempty"`
	Blessing       string                 `json:"blessing,omitempty"`
	Path           []string               `json:"path,omitempty"`
	SweepPath      []string               `json:"sweep_path,omitempty"`
	Version        int                    `json:"version"`
	Round          int                    `json:"round"`
	Cleared        int                    `json:"cleared"`
	Best           int                    `json:"best"`
	Failed         bool                   `json:"failed"`
	SweepTarget    int                    `json:"sweep_target"`
	SweepAvailable bool                   `json:"sweep_available"`
	ResetDay       string                 `json:"reset_day,omitempty"`
	Locked         *GachaAdventureDefense `json:"locked,omitempty"`
	Chests         map[int]bool           `json:"chests"`
	Claims         map[int]bool           `json:"claims"`
	ShopWeek       string                 `json:"shop_week"`
	ShopShards     []string               `json:"shop_shards,omitempty"`
	Bought         map[string]int         `json:"bought"`
	ReachedAt      int64                  `json:"reached_at"`
	LastBattleID   string                 `json:"last_battle_id,omitempty"`
}
type GachaTowerEntry struct {
	UserID    int    `gorm:"primaryKey;autoIncrement:false" json:"user_id"`
	Name      string `gorm:"type:varchar(128)" json:"name"`
	Cleared   int    `gorm:"not null;index" json:"cleared"`
	ReachedAt int64  `gorm:"not null" json:"reached_at"`
}
type GachaActivityBattle struct {
	GuildWar    *GachaGuildWarReplayDetails `json:"guildwar,omitempty"`
	Preview     *GachaAwakeningPreview      `json:"preview,omitempty"`
	ResultLabel string                      `json:"result_label,omitempty"`
	Name        string                      `json:"name"`
	Mode        string                      `json:"mode"`
	Report      *GachaBattleReport          `json:"report"`
	Drops       []string                    `json:"drops"`
}
type GachaTowerView struct {
	HistoryRewards []GachaTowerHistoryReward `json:"history_rewards"`
	Design         GachaTowerDesign          `json:"design"`
	NextTrial      *GachaTowerFloor          `json:"next_trial,omitempty"`
	Rules          GachaTowerRules           `json:"rules"`
	Board          []GachaTowerEntry         `json:"board"`
	Rank           int64                     `json:"rank"`
	ServerNow      int64                     `json:"server_now"`
	NextSettlement int64                     `json:"next_settlement"`
	NextStage      GachaStage                `json:"next_stage"`
	Save           *GachaGameState           `json:"save"`
	Revision       int64                     `json:"revision"`
}

type GachaTowerHistoryReward struct {
	Floor   int            `json:"floor"`
	Prizes  map[string]int `json:"prizes"`
	Claimed bool           `json:"claimed"`
}

func towerHistoryReward(floor int) map[string]int {
	if floor < gachaTowerRules.HistoryStep || floor > gachaTowerRules.Floors || floor%gachaTowerRules.HistoryStep != 0 {
		return nil
	}
	tier := 1 + (floor-1)/50
	stoneTiers := towerReinforcementTiers(floor)
	stoneTier := stoneTiers[len(stoneTiers)-1]
	return map[string]int{fmt.Sprintf("gem_xp_%d", stoneTier): tier, fmt.Sprintf("chip_xp_%d", stoneTier): tier, fmt.Sprintf("curio_xp_%d", stoneTier): tier, "effort_stone": tier * 2, "effort_advanced": tier, "break_seal": tier, "weapon_core": tier * 5}
}

func syncGachaTower(s *GachaGameState, now time.Time) error {
	if s.Tower == nil {
		s.Tower = &GachaTowerState{Version: 1, Round: 1, Chests: map[int]bool{}, Claims: map[int]bool{}, Bought: map[string]int{}}
	}
	t := s.Tower
	if t.DesignVersion == "" {
		// Historical rewards survive, but old difficulty cannot create a new
		// version's sweep entitlement or continue a partially locked run.
		if t.Locked == nil && t.Cleared == 0 {
			t.DesignVersion = gachaTowerDesign.Version
			t.SweepAvailable, t.SweepTarget = false, 0
		} else {
			t.DesignVersion = "tower-legacy"
		}
	}
	if t.Version != 1 || t.Round < 1 || t.Round >= gachaMaxResource || t.Cleared < 0 || t.Cleared > 500 || t.Best < t.Cleared || t.Best > 500 || t.SweepTarget < 0 || t.SweepTarget > 500 || t.SweepTarget > t.Best || t.Failed && t.Locked == nil {
		return ErrGachaRunState
	}
	if t.Chests == nil {
		t.Chests = map[int]bool{}
	}
	if t.Claims == nil {
		t.Claims = map[int]bool{}
	}
	week := gachaWeekKey(now)
	if t.ShopWeek != week || len(t.ShopShards) == 0 {
		shards, err := drawTowerShopShards(gachaRandom)
		if err != nil {
			return err
		}
		t.ShopShards = shards
	}
	if t.ShopWeek != week {
		t.ShopWeek = week
		t.Bought = map[string]int{}
	}
	if t.Bought == nil {
		t.Bought = map[string]int{}
	}
	return nil
}

// Draw once under the player transaction, then persist the selected cards.
// Reloading the page and resetting the tower never reroll a week's shelf.
func drawTowerShopShards(random func(int) (int, error)) ([]string, error) {
	pool := []string{}
	for _, girl := range gachaCatalog.Girls {
		if bountyShardSource(&girl) != "" && gachaTowerRules.ShardPrices[girl.Rarity] > 0 {
			pool = append(pool, girl.ID)
		}
	}
	if len(pool) < gachaTowerRules.ShardSlots {
		return nil, ErrGachaRunState
	}
	for i := 0; i < gachaTowerRules.ShardSlots; i++ {
		index, err := random(len(pool) - i)
		if err != nil {
			return nil, err
		}
		if index < 0 || index >= len(pool)-i {
			return nil, ErrGachaRunState
		}
		pool[i], pool[i+index] = pool[i+index], pool[i]
	}
	return slices.Clone(pool[:gachaTowerRules.ShardSlots]), nil
}

func towerShopOffers(t *GachaTowerState) []GachaShopItem {
	offers := slices.Clone(gachaTowerRules.Offers)
	for _, id := range t.ShopShards {
		girl := gachaGirl(id)
		if bountyShardSource(girl) == "" {
			continue
		}
		offers = append(offers, GachaShopItem{ID: "tower_shard:" + t.ShopWeek + ":" + id, Resource: "shard:" + id,
			Amount: gachaTowerRules.ShardAmount, Price: gachaTowerRules.ShardPrices[girl.Rarity], Limit: gachaTowerRules.ShardLimit})
	}
	return offers
}

func towerStage(floor int) GachaStage {
	if floor < 1 || floor > 500 {
		return GachaStage{}
	}
	d := gachaTowerDesign.Floors[floor-1]
	return GachaStage{ID: "trial_tower", Name: fmt.Sprintf("试炼之塔 · 第%d层 · %s", floor, d.Name), Img: "assets/d06-observatory.webp", Waves: 1, EnemyCount: 6, EnemyLv: d.Level, StarRound: 30, HasBoss: d.Boss, HPScale: d.Scale, AtkScale: d.Scale, DefScale: d.Scale, Mechanic: "mixed_tower"}
}
func towerCoin(floor int) int {
	for _, band := range gachaTowerRules.CoinBands {
		if floor <= band[0] {
			return band[1]
		}
	}
	return 0
}
func towerReinforcementTiers(floor int) []int {
	var tiers []int
	for _, band := range gachaTowerRules.ReinforcementBands {
		if floor >= band.MinFloor {
			tiers = band.Tiers
		}
	}
	return tiers
}

func towerChestPool(floor int) []string {
	pool := slices.Clone(gachaTowerRules.ChestPool)
	for _, tier := range towerReinforcementTiers(floor) {
		for _, family := range []string{"gem", "chip", "curio"} {
			pool = append(pool, fmt.Sprintf("%s_xp_%d", family, tier))
		}
	}
	return pool
}

func towerChest(floor int, random func(int) (int, error)) (map[string]int, error) {
	if floor < 5 || floor > 500 || floor%5 != 0 {
		return nil, ErrGachaIntent
	}
	pool := towerChestPool(floor)
	i, err := random(len(pool))
	if err != nil {
		return nil, err
	}
	if i < 0 || i >= len(pool) {
		return nil, ErrGachaRunState
	}
	tier := 1 + (floor-1)/50
	return map[string]int{pool[i]: tier * 2, "gold": tier * 500 * gachaGoldUnit}, nil
}
func towerReward(rank, floor int) map[string]int {
	tiers := towerReinforcementTiers(floor)
	if len(tiers) == 0 {
		return nil
	}
	stoneTier := tiers[len(tiers)-1]
	for _, r := range gachaTowerRules.Rewards {
		if rank > 0 && (r.MaxRank == 0 || rank <= r.MaxRank) {
			return map[string]int{"limited_ticket": r.Tickets, fmt.Sprintf("gem_xp_%d", stoneTier): r.Stones, fmt.Sprintf("chip_xp_%d", stoneTier): r.Stones, fmt.Sprintf("curio_xp_%d", stoneTier): r.Stones, "gear_material_box": r.Boxes, "trial_coin": r.Coins, "weapon_core": r.Rare}
		}
	}
	return nil
}
func settleGachaTower(tx *gorm.DB, now time.Time) error {
	_, err := settleGachaTowerThrough(tx, now)
	return err
}

// Return the boundary actually locked. Another instance may have already
// advanced the daily rankings while this request was simulating or waiting.
func settleGachaTowerThrough(tx *gorm.DB, now time.Time) (int64, error) {
	boundary := gachaLadderBoundary(now, 0)
	gate, err := lockGachaCompetition(tx, "tower", boundary)
	if err != nil {
		return 0, err
	}
	for next := time.UnixMilli(gate.Through).In(gameZone).AddDate(0, 0, 1); !next.After(boundary); next = next.AddDate(0, 0, 1) {
		var entries []GachaTowerEntry
		if err := tx.Where("cleared > ?", 0).Order("cleared DESC, reached_at ASC, user_id ASC").Find(&entries).Error; err != nil {
			return 0, err
		}
		for i, entry := range entries {
			if err := queueGachaCompetitionMail(tx, entry.UserID, "tower:"+gachaDay(next.Add(-time.Millisecond)), "试炼之塔每日排名", i+1, towerReward(i+1, entry.Cleared), next); err != nil {
				return 0, err
			}
		}
		gate.Through = next.UnixMilli()
	}
	return gate.Through, tx.Model(gate).Update("through", gate.Through).Error
}
func validateGachaTowerIntent(in GachaActionIntent) error {
	if in.GirlID != nil || in.Materials != nil || in.Config != nil || in.OpponentID != nil || in.QueueID != nil || in.RoomID != nil || in.StakeE != nil || in.Enabled != nil || in.Choice == nil || in.Count == nil {
		return ErrGachaIntent
	}
	round, err := strconv.Atoi(*in.Choice)
	if err != nil || round < 1 || strconv.Itoa(round) != *in.Choice {
		return ErrGachaIntent
	}
	if in.Action != "tower_fight" && in.Squad != nil {
		return ErrGachaIntent
	}
	if in.Squad != nil && (len(*in.Squad) < 1 || len(*in.Squad) > 6) {
		return ErrGachaTeam
	}
	switch in.Action {
	case "tower_fight":
		if in.ItemID != nil && len(*in.ItemID) <= 32 && *in.Count >= 1 && *in.Count <= 500 {
			return nil
		}
	case "tower_reset", "tower_sweep":
		if in.ItemID == nil && *in.Count >= 0 && *in.Count <= 500 {
			return nil
		}
	case "tower_claim":
		if in.ItemID == nil && towerHistoryReward(*in.Count) != nil {
			return nil
		}
	case "tower_chest":
		if in.ItemID == nil && *in.Count >= 5 && *in.Count <= 500 && *in.Count%5 == 0 {
			return nil
		}
	case "tower_shop":
		if in.ItemID != nil && *in.Count > 0 && *in.Count <= gachaMaxResource {
			return nil
		}
	}
	return ErrGachaIntent
}
func awardTowerChests(s *GachaGameState, through int, out *GachaActionResult, now time.Time) error {
	prizes := map[string]int{}
	for floor := 5; floor <= through; floor += 5 {
		if !s.Tower.Chests[floor] {
			p, err := towerChest(floor, gachaRandom)
			if err != nil {
				return err
			}
			for id, n := range p {
				prizes[id] += n
			}
		}
	}
	if len(prizes) > 0 {
		if err := grantGachaIssuedResources(s, prizes, out, now); err != nil {
			return err
		}
	}
	for floor := 5; floor <= through; floor += 5 {
		s.Tower.Chests[floor] = true
	}
	return nil
}

// Prepare on a disposable read snapshot and re-derive under the commit lock.
// A failed simulation never persists a new route, locked party or defeat.
func prepareTowerFight(s *GachaGameState, in GachaActionIntent, now time.Time) error {
	if err := syncGachaTower(s, now); err != nil {
		return err
	}
	t := s.Tower
	if *in.Choice != strconv.Itoa(t.Round) {
		return ErrGachaTower
	}
	if t.Failed || t.Cleared >= 500 || *in.Count != t.Cleared+1 || t.DesignVersion != gachaTowerDesign.Version || in.ItemID == nil {
		return ErrGachaTower
	}
	if err := towerRouteChoice(t, *in.ItemID); err != nil {
		return err
	}
	if t.Locked == nil {
		ids := gachaModeSquad(s, "tower")
		if in.Squad != nil {
			ids = *in.Squad
		}
		if len(ids) != 6 {
			return ErrGachaTeam
		}
		if err := validateGachaTeamMembers(s, ids); err != nil {
			return err
		}
		copy := *s
		copy.Squad = slices.Clone(ids)
		snapshot := adventureDefense(&copy)
		raw, err := common.Marshal(snapshot)
		if err != nil {
			return err
		}
		t.Locked = &GachaAdventureDefense{}
		if err := common.Unmarshal(raw, t.Locked); err != nil {
			return err
		}
	} else if in.Squad != nil && !slices.Equal(*in.Squad, t.Locked.Squad) {
		return ErrGachaTeam
	}
	t.SweepAvailable = false
	return nil
}

func settleTowerFight(s *GachaGameState, in GachaActionIntent, out *GachaActionResult, now time.Time, report *GachaBattleReport) error {
	t := s.Tower
	t.LastBattleID = in.RequestID
	if report.Win {
		t.Cleared++
		if t.Cleared%50 == 0 {
			t.Path = nil
		}
		t.Best = max(t.Best, t.Cleared)
		t.ReachedAt = now.UnixMilli()
		if err := grantGachaIssuedResources(s, map[string]int{"trial_coin": towerCoin(t.Cleared)}, out, now); err != nil {
			return err
		}
		// Round rewards belong to the battle receipt, independent of lifetime claims.
		if err := awardTowerChests(s, t.Cleared, out, now); err != nil {
			return err
		}
	} else {
		t.Failed = true
		out.Drops = append(out.Drops, "本轮挑战已结束，重置后可重新挑战")
	}
	out.ActivityBattle = &GachaActivityBattle{Name: towerStage(*in.Count).Name, Mode: "tower", Report: report, Drops: slices.Clone(out.Drops)}
	return nil
}

func applyTowerState(s *GachaGameState, in GachaActionIntent, out *GachaActionResult, now time.Time) error {
	if err := syncGachaTower(s, now); err != nil {
		return err
	}
	t := s.Tower
	if *in.Choice != strconv.Itoa(t.Round) {
		return ErrGachaTower
	}
	switch in.Action {
	case "tower_reset":
		if t.ResetDay == gachaDay(now) && t.DesignVersion == gachaTowerDesign.Version || *in.Count != t.Cleared {
			return ErrGachaTower
		}
		if err := awardTowerChests(s, t.Cleared, out, now); err != nil {
			return err
		}
		t.SweepTarget = t.Cleared
		t.SweepAvailable = t.Cleared > 0
		t.SweepPath = slices.Clone(t.Path)
		if t.DesignVersion != gachaTowerDesign.Version {
			t.SweepTarget = 0
			t.SweepAvailable = false
			t.SweepPath = nil
		}
		t.DesignVersion = gachaTowerDesign.Version
		t.Blessing = ""
		t.Path = nil
		t.Cleared = 0
		t.Failed = false
		t.Locked = nil
		t.Round++
		t.ResetDay = gachaDay(now)
		t.Chests = map[int]bool{}
		t.ReachedAt = now.UnixMilli()
		t.LastBattleID = ""
	case "tower_sweep":
		if !t.SweepAvailable || t.Locked != nil || t.Cleared != 0 || *in.Count != t.SweepTarget {
			return ErrGachaTower
		}
		needed := (t.SweepTarget%50 + 4) / 5
		if len(t.SweepPath) < needed {
			return ErrGachaTower
		}
		coins := 0
		for floor := 1; floor <= t.SweepTarget; floor++ {
			coins += towerCoin(floor)
		}
		if err := grantGachaIssuedResources(s, map[string]int{"trial_coin": coins}, out, now); err != nil {
			return err
		}
		if err := awardTowerChests(s, t.SweepTarget, out, now); err != nil {
			return err
		}
		t.Cleared = t.SweepTarget
		t.Path = slices.Clone(t.SweepPath[:needed])
		t.SweepAvailable = false
		t.ReachedAt = now.UnixMilli()
	case "tower_chest":
		if *in.Count < 5 || *in.Count > t.Cleared || *in.Count%5 != 0 || t.Chests[*in.Count] {
			return ErrGachaTower
		}
		prizes, err := towerChest(*in.Count, gachaRandom)
		if err != nil {
			return err
		}
		if err := grantGachaIssuedResources(s, prizes, out, now); err != nil {
			return err
		}
		t.Chests[*in.Count] = true
	case "tower_claim":
		prizes := towerHistoryReward(*in.Count)
		if prizes == nil || *in.Count > t.Best || t.Claims[*in.Count] {
			return ErrGachaTower
		}
		if err := grantGachaIssuedResources(s, prizes, out, now); err != nil {
			return err
		}
		t.Claims[*in.Count] = true
	case "tower_shop":
		offers := towerShopOffers(t)
		index := slices.IndexFunc(offers, func(o GachaShopItem) bool { return o.ID == *in.ItemID })
		if index < 0 {
			return ErrGachaIntent
		}
		offer, err := offers[index].purchase(*in.Count, t.Bought[*in.ItemID])
		if err != nil {
			return err
		}
		if s.Mats["trial_coin"] < offer.Price {
			return ErrGachaFunds
		}
		if id, shard := strings.CutPrefix(offer.Resource, "shard:"); shard {
			girl := gachaGirl(id)
			if err := grantGachaSourceShards(s, girl, bountyShardSource(girl), offer.Amount); err != nil {
				return err
			}
			out.Drops = append(out.Drops, fmt.Sprintf("%s碎片 +%d", girl.Name, offer.Amount))
		} else if err := grantGachaIssuedResources(s, map[string]int{offer.Resource: offer.Amount}, out, now); err != nil {
			return err
		}
		s.Mats["trial_coin"] -= offer.Price
		t.Bought[offer.ID] += *in.Count
	default:
		return ErrGachaIntent
	}
	return nil
}
func applyGachaTowerAction(userID int, in GachaActionIntent, now time.Time) (*GachaActionResult, error) {
	return runTowerAction(userID, in, now, simulateTowerRuntime)
}

func runTowerAction(userID int, in GachaActionIntent, now time.Time, simulate func(*GachaTowerState) (*GachaBattleReport, error)) (*GachaActionResult, error) {
	started := time.Now()
	in.RequestID = strings.ToLower(in.RequestID)
	hash, err := gachaIntentHash(in)
	if err != nil {
		return nil, err
	}
	var snapshot *GachaTowerState
	var revision int64
	var report *GachaBattleReport
	if in.Action == "tower_fight" {
		player, s, _, missing, err := loadGachaPlayerReadOnly(DB, userID, now)
		if err != nil {
			return nil, err
		}
		if missing {
			return nil, ErrGachaTeam
		}
		// A replay must still work after the win advanced the floor or the
		// player reset the run. Recheck under the lock for concurrent submits.
		receipt := &GachaActionResult{}
		if replay, err := gachaReplayResult(DB, userID, in.RequestID, hash, receipt); err != nil {
			return nil, err
		} else if replay {
			return receipt, nil
		}
		if err := checkGachaAccess(s, in); err != nil {
			return nil, err
		}
		if err := requireGachaRunIdle(DB, userID, now); err != nil {
			return nil, err
		}
		if err := prepareTowerFight(s, in, now); err != nil {
			return nil, err
		}
		revision, snapshot = player.Revision, s.Tower
		// No player or competition lock is held here. Transaction retries
		// below reuse this report, including its original server-selected seed.
		report, err = simulate(snapshot)
		if err != nil {
			return nil, err
		}
		if !report.validBattleResult(6, 1, 1, 30) || len(report.Waves[0]) != 6 {
			return nil, invalidBattleReport("tower")
		}
	}
	var out *GachaActionResult
	err = gachaTransaction(func(tx *gorm.DB) error {
		out = &GachaActionResult{}
		commitNow := now
		if snapshot != nil {
			commitNow = now.Add(time.Since(started))
		}
		through, err := settleGachaTowerThrough(tx, commitNow)
		if err != nil {
			return err
		}
		player, s, rawRevision, err := loadGachaPlayerForUpdateWithRawRevision(tx, userID, commitNow)
		if err != nil {
			return err
		}
		if replay, err := gachaReplayResult(tx, userID, in.RequestID, hash, out); replay || err != nil {
			return err
		}
		if err := checkGachaAccess(s, in); err != nil {
			return err
		}
		if snapshot != nil {
			commitNow = now.Add(time.Since(started))
			if revision != rawRevision || gachaDay(now) != gachaDay(commitNow) || gachaWeekKey(now) != gachaWeekKey(commitNow) ||
				through != gachaLadderBoundary(now, 0).UnixMilli() {
				return ErrGachaTower
			}
			if err := requireGachaRunIdle(tx, userID, commitNow); err != nil {
				return err
			}
			if err := prepareTowerFight(s, in, commitNow); err != nil {
				return err
			}
			if s.Tower.Blessing != snapshot.Blessing || !slices.Equal(s.Tower.Path, snapshot.Path) || !reflect.DeepEqual(s.Tower.Locked, snapshot.Locked) {
				return ErrGachaTower
			}
			// Preserve the acceptance time for same-floor ranking ties.
			if err := settleTowerFight(s, in, out, now, report); err != nil {
				return err
			}
		} else if err := applyTowerState(s, in, out, commitNow); err != nil {
			return err
		}
		var user User
		if err := tx.Select("display_name").First(&user, userID).Error; err != nil {
			return err
		}
		entry := GachaTowerEntry{UserID: userID, Name: fleetPublicName(user.DisplayName, userID), Cleared: s.Tower.Cleared, ReachedAt: s.Tower.ReachedAt}
		if err := tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "user_id"}}, DoUpdates: clause.AssignmentColumns([]string{"name", "cleared", "reached_at"})}).Create(&entry).Error; err != nil {
			return err
		}
		if err := storeGachaPlayer(tx, player, s, commitNow); err != nil {
			return err
		}
		out.Save, out.Revision = s, player.Revision
		return recordGachaAction(tx, userID, in.RequestID, hash, out, commitNow)
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}
func GetGachaTower(userID int, now time.Time) (*GachaTowerView, error) {
	view := &GachaTowerView{Design: gachaTowerDesign, Board: []GachaTowerEntry{}, Rules: gachaTowerRules, ServerNow: now.UnixMilli(), NextSettlement: gachaLadderBoundary(now, 0).AddDate(0, 0, 1).UnixMilli()}
	buildView := func(tx *gorm.DB, p *GachaPlayer, s *GachaGameState) error {
		view.Board, view.HistoryRewards, view.Rank, view.NextTrial = []GachaTowerEntry{}, nil, 0, nil
		if err := tx.Where("cleared > ?", 0).Order("cleared DESC, reached_at ASC, user_id ASC").Limit(100).Find(&view.Board).Error; err != nil {
			return err
		}
		if s.Tower.Cleared > 0 {
			if err := tx.Model(&GachaTowerEntry{}).Where("cleared > ? OR (cleared = ? AND (reached_at < ? OR (reached_at = ? AND user_id < ?)))", s.Tower.Cleared, s.Tower.Cleared, s.Tower.ReachedAt, s.Tower.ReachedAt, userID).Count(&view.Rank).Error; err != nil {
				return err
			}
			view.Rank++
		}
		view.NextStage = towerStage(s.Tower.Cleared + 1)
		view.Rules.Offers = towerShopOffers(s.Tower)
		for floor := gachaTowerRules.HistoryStep; floor <= gachaTowerRules.Floors; floor += gachaTowerRules.HistoryStep {
			view.HistoryRewards = append(view.HistoryRewards, GachaTowerHistoryReward{Floor: floor, Prizes: towerHistoryReward(floor), Claimed: s.Tower.Claims[floor]})
		}
		if s.Tower.Cleared < 500 {
			d := gachaTowerDesign.Floors[s.Tower.Cleared]
			view.NextTrial = &d
		}
		view.Save, view.Revision = s, p.Revision
		return nil
	}

	boundary := gachaLadderBoundary(now, 0)
	var gate GachaCompetitionGate
	gateErr := DB.Where("kind = ?", "tower").First(&gate).Error
	if gateErr == nil && gate.Through >= boundary.UnixMilli() {
		p, s, dirty, needsInit, err := loadGachaPlayerReadOnly(DB, userID, now)
		if err != nil {
			return nil, err
		}
		if !dirty && !needsInit && s.Tower != nil {
			if err := buildView(DB, p, s); err != nil {
				return nil, err
			}
			return view, nil
		}
	} else if gateErr != nil && !errors.Is(gateErr, gorm.ErrRecordNotFound) {
		return nil, gateErr
	}

	err := gachaTransaction(func(tx *gorm.DB) error {
		if err := settleGachaTower(tx, now); err != nil {
			return err
		}
		p, s, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		if err := syncGachaTower(s, now); err != nil {
			return err
		}
		if err := storeGachaPlayer(tx, p, s, now); err != nil {
			return err
		}
		return buildView(tx, p, s)
	})
	if err != nil {
		return nil, err
	}
	return view, nil
}
