package model

import (
	cryptorand "crypto/rand"
	_ "embed"
	"encoding/binary"
	"errors"
	"fmt"
	"maps"
	"math/rand/v2"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

const (
	adventureIslandCount  = 15
	adventureLowerIslands = 12
)

var ErrGachaAdventure = errors.New("adventure route changed or action unavailable")
var ErrGachaAdventureTeam = errors.New("no surviving adventure squad members")

type GachaAdventureMilestone struct {
	Rarity string   `json:"rarity"`
	Amount int      `json:"amount"`
	Cards  []string `json:"cards"`
	Pool   string   `json:"pool,omitempty"`
}

type GachaAdventureRules struct {
	Islands   []string                        `json:"islands"`
	Shards    map[int]GachaAdventureMilestone `json:"shards"`
	Materials []string                        `json:"materials"`
	Offers    []GachaShopItem                 `json:"offers"`
	Rewards   GachaAdventureRewards           `json:"rewards"`
}

type GachaAdventureRewards struct {
	CoinBase      int `json:"coin_base"`
	CoinPerIsland int `json:"coin_per_island"`
	RandomRange   int `json:"random_range"`
	GoldBase      int `json:"gold_base"`
	GoldPerIsland int `json:"gold_per_island"`
	TokenEvery    int `json:"token_every"`
	MaterialEvery int `json:"material_every"`
	BookEvery     int `json:"book_every"`
}

//go:embed catalogs/gacha_adventure.json
var adventureRulesJSON []byte

var gachaAdventure = func() GachaAdventureRules {
	var rules GachaAdventureRules
	if err := common.Unmarshal(adventureRulesJSON, &rules); err != nil {
		panic(err)
	}
	// Resolve the island pool once. Both the profile preview and the prize draw
	// use these IDs. Adventure shop offers are a separate, fixed catalog.
	chest := rules.Shards[adventureIslandCount]
	if chest.Pool == "non_world_ssr" {
		if len(chest.Cards) != 0 {
			panic("dynamic adventure pool cannot have a fixed card list")
		}
		for i := range gachaCatalog.Girls {
			girl := &gachaCatalog.Girls[i]
			if chest.accepts(girl) {
				chest.Cards = append(chest.Cards, girl.ID)
			}
		}
		rules.Shards[adventureIslandCount] = chest
	}
	if err := validateGachaAdventureRules(rules); err != nil {
		panic(err)
	}
	return rules
}()

func (chest GachaAdventureMilestone) accepts(girl *GachaGirl) bool {
	if girl == nil || girl.Rarity != chest.Rarity || gachaCardHasSource(girl, "world") {
		return false
	}
	if chest.Rarity == "SSR" {
		return chest.Pool == "non_world_ssr"
	}
	return chest.Pool == "" && gachaCardHasSource(girl, "voyage")
}

func validateGachaAdventureRules(rules GachaAdventureRules) error {
	invalid := errors.New("invalid adventure rules")
	r := rules.Rewards
	if len(rules.Islands) != adventureIslandCount || len(rules.Shards) != 5 || len(rules.Materials) == 0 || r.RandomRange < 1 || r.RandomRange > 100 || r.CoinBase < 1 || r.CoinPerIsland < 1 || r.GoldBase < 1 || r.GoldPerIsland < 1 || r.TokenEvery < 1 || r.MaterialEvery < 1 || r.BookEvery < 1 {
		return invalid
	}
	for i, rarity := range []string{"S", "S", "SR", "SR", "SSR"} {
		chest := rules.Shards[(i+1)*3]
		if chest.Rarity != rarity || chest.Amount < 1 || chest.Amount > gachaMaxResource || len(chest.Cards) == 0 {
			return invalid
		}
		for index, id := range chest.Cards {
			girl := gachaGirl(id)
			if !chest.accepts(girl) || slices.Contains(chest.Cards[:index], id) {
				return invalid
			}
		}
	}
	for i, id := range rules.Materials {
		if gachaItems.Items[id].Name == "" || slices.Contains(rules.Materials[:i], id) {
			return invalid
		}
	}
	seen := map[string]bool{}
	for _, offer := range rules.Offers {
		if offer.ID == "" || seen[offer.ID] || offer.Amount < 1 || offer.Price < 1 || offer.Limit < 1 || offer.Amount > gachaMaxResource || offer.Price > gachaMaxResource || offer.Limit > gachaMaxResource {
			return invalid
		}
		seen[offer.ID] = true
		if id, whole := strings.CutPrefix(offer.Resource, "card:"); whole {
			girl := gachaGirl(id)
			if girl == nil || girl.Rarity != "SR" || offer.Amount != 1 || gachaCardHasSource(girl, "world") {
				return invalid
			}
		} else if id, shard := strings.CutPrefix(offer.Resource, "shard:"); shard {
			girl := gachaGirl(id)
			if girl == nil || girl.Rarity != "SSR" || !gachaCardHasSource(girl, "voyage") || gachaCardHasSource(girl, "world") {
				return invalid
			}
		} else if gachaItems.Items[offer.Resource].Name == "" {
			return invalid
		}
	}
	return nil
}

// Retain only the data needed to reproduce the posted squad. In particular a
// defender's mail, currency, action history and own adventure never enter another save.
type GachaAdventureDefense struct {
	PowerVersion        int                        `json:"power_version,omitempty"`
	RoleSubstitute      string                     `json:"role_substitute,omitempty"`
	GemProtectionActive bool                       `json:"gem_protection_active,omitempty"`
	GuildTreeBP         int                        `json:"guild_tree_bp,omitempty"`
	CurioResonance      string                     `json:"curio_resonance,omitempty"`
	Reform              bool                       `json:"reform,omitempty"`
	StarGrowth          bool                       `json:"star_growth,omitempty"`
	Squad               []string                   `json:"squad"`
	Girls               map[string]*GachaOwnedGirl `json:"girls"`
	Sigils              map[string]*GachaSigil     `json:"sigils,omitempty"`
	Relic               string                     `json:"relic,omitempty"`
}

// Re-locking a defense must preserve its stat formula after equipment restoration.
func (s *GachaGameState) rosterPowerVersion() int {
	switch {
	case s.previousBalance:
		return 11
	case s.previousTalent:
		return gachaStarRoutesVersion
	case s.previousPrimaryGrowth:
		return gachaPrePrimaryVersion
	case s.previousEquipmentGrowth:
		return gachaPrimaryGrowthVersion
	case s.previousRankGrowth:
		return gachaEquipmentGrowthVersion
	default:
		return gachaPowerVersion
	}
}

func adventureDefense(s *GachaGameState) GachaAdventureDefense {
	d := GachaAdventureDefense{StarGrowth: s.starGrowthEnabled(), Reform: s.reformEnabled(), GemProtectionActive: s.GemProtectionActive, CurioResonance: s.CurioResonance, Squad: slices.Clone(s.Squad), Girls: make(map[string]*GachaOwnedGirl)}
	d.PowerVersion = s.rosterPowerVersion()
	d.GuildTreeBP = s.Daily.GuildTreeBP
	d.RoleSubstitute = s.roleSubstitute
	for id, girl := range s.Girls {
		if !gachaCardOwned(girl) {
			continue
		}
		if !slices.Contains(d.Squad, id) {
			// Bond and collection bonuses need the reserve cards' stars only.
			d.Girls[id] = &GachaOwnedGirl{Star: girl.Star}
			continue
		}
		card := *girl
		if girl.Secondary != nil {
			v := *girl.Secondary
			card.Secondary = &v
		}
		card.Gems = slices.Clone(girl.Gems)
		card.Chips = slices.Clone(girl.Chips)
		card.ChipProtocols = slices.Clone(girl.ChipProtocols)
		card.IVValues = slices.Clone(girl.IVValues)
		card.TalentNodes = slices.Clone(girl.TalentNodes)
		card.Equipment = maps.Clone(girl.Equipment)
		if girl.Training != nil {
			v := *girl.Training
			v.Effort = maps.Clone(v.Effort)
			v.Skills = maps.Clone(v.Skills)
			card.Training = &v
		}
		if girl.Vigil != nil {
			v := *girl.Vigil
			card.Vigil = &v
		}
		card.Exp, card.Shards, card.Copies = 0, 0, 0
		card.Investment = nil
		d.Girls[id] = &card
		if card.Sigil != "" {
			if d.Sigils == nil {
				d.Sigils = map[string]*GachaSigil{}
			}
			if original := s.Sigils[card.Sigil]; original != nil {
				v := *original
				v.Affixes = maps.Clone(original.Affixes)
				d.Sigils[card.Sigil] = &v
			}
		}
	}
	if s.Dispatch != nil && s.Dispatch.Relics[s.Dispatch.Active] {
		d.Relic = s.Dispatch.Active
	}
	return d
}

func (d *GachaAdventureDefense) state() *GachaGameState {
	s := &GachaGameState{previousStarGrowth: !d.StarGrowth, previousReform: !d.Reform, GemProtectionActive: d.GemProtectionActive, CurioResonance: d.CurioResonance, Squad: d.Squad, Girls: d.Girls, Sigils: d.Sigils}
	s.previousPrimaryGrowth = d.PowerVersion < gachaPrimaryGrowthVersion
	s.previousBalance = d.PowerVersion < gachaStarRoutesVersion
	s.Daily.GuildTreeBP = d.GuildTreeBP
	s.previousTalent = d.PowerVersion < gachaRoleAwakeningVersion
	s.previousEquipmentGrowth = d.PowerVersion < gachaEquipmentGrowthVersion
	s.previousRankGrowth = d.PowerVersion < gachaPowerVersion
	if s.previousRankGrowth {
		s.Girls = maps.Clone(d.Girls)
		for id, girl := range d.Girls {
			if girl != nil {
				card := *girl
				card.previousEquipmentGrowth = s.previousEquipmentGrowth
				card.previousRankGrowth = true
				card.Gems = slices.Clone(girl.Gems)
				card.Chips = slices.Clone(girl.Chips)
				s.Girls[id] = &card
			}
		}
		if d.PowerVersion < gachaEquipmentRestoreVersion {
			restoreRosterEquipment(s)
		}
	}
	s.roleSubstitute = d.RoleSubstitute
	if d.Relic != "" {
		s.Dispatch = &GachaDispatchState{Active: d.Relic, Relics: map[string]bool{d.Relic: true}}
	}
	return s
}

type GachaAdventureOpponent struct {
	ID       int                   `json:"id,omitempty"`
	Practice bool                  `json:"practice,omitempty"`
	Rank     int                   `json:"rank"`
	Name     string                `json:"name"`
	Power    int                   `json:"power"`
	Defense  GachaAdventureDefense `json:"defense"`
}

type GachaAdventureHealth struct {
	CombatCarry        map[string]any  `json:"combat_carry,omitempty"`
	ChipCarry          *GachaChipCarry `json:"chip_carry,omitempty"`
	TeamImmortalUsed   bool            `json:"team_immortal_used,omitempty"`
	TeamChipRescueUsed bool            `json:"team_chip_rescue_used,omitempty"`
	RescueUsed         bool            `json:"rescue_used,omitempty"`
	CurioUses          map[int]int     `json:"curio_uses,omitempty"`
	CurioFirst         bool            `json:"curio_first,omitempty"`
	CurioStarted       bool            `json:"curio_started,omitempty"`
	HP                 int             `json:"hp"`
	MaxHP              int             `json:"max_hp"`
	Rage               int             `json:"rage"`
}

type GachaAdventureDay struct {
	RouteEdition int                             `json:"route_edition,omitempty"`
	OwnRank      int                             `json:"own_rank,omitempty"`
	Round        int                             `json:"round"`
	Turn         int                             `json:"turn"`
	Cleared      int                             `json:"cleared"`
	FirstClear   bool                            `json:"first_clear"`
	Champion     bool                            `json:"champion,omitempty"`
	Route        []int                           `json:"route,omitempty"`
	Opponents    []GachaAdventureOpponent        `json:"opponents,omitempty"`
	Crew         map[string]GachaAdventureHealth `json:"crew,omitempty"`
	Enemy        map[string]GachaAdventureHealth `json:"enemy,omitempty"`
	Bought       map[string]int                  `json:"bought,omitempty"`
}

type GachaAdventureReceipt struct {
	Island int                `json:"island"`
	Count  int                `json:"count"`
	Report *GachaBattleReport `json:"report,omitempty"`
}

func validateGachaAdventureDay(d *GachaAdventureDay) error {
	if d == nil {
		return nil
	}
	if d.Round < 0 || d.Round > 2 || d.Turn < 0 || d.Turn >= gachaMaxResource || d.Cleared < 0 || d.Cleared > adventureIslandCount {
		return ErrGachaRunState
	}
	for id, count := range d.Bought {
		offer := adventureOffer(id)
		if offer == nil || count < 0 || count > offer.Limit {
			return ErrGachaRunState
		}
	}
	if d.Round == 0 {
		if d.Turn != 0 || d.Cleared != 0 || d.FirstClear || d.Champion || len(d.Route)+len(d.Opponents)+len(d.Crew)+len(d.Enemy) != 0 {
			return ErrGachaRunState
		}
		return nil
	}
	if len(d.Route) != adventureIslandCount || len(d.Opponents) < 1 || len(d.Opponents) > adventureIslandCount || d.Round == 1 && (d.FirstClear != (d.Cleared == adventureIslandCount) || d.Turn < d.Cleared) {
		return ErrGachaRunState
	}
	for _, index := range d.Route {
		if index < 0 || index >= len(d.Opponents) {
			return ErrGachaRunState
		}
	}
	if d.RouteEdition == 2 || d.RouteEdition == 3 {
		seen := map[int]bool{}
		if d.OwnRank < 1 || len(d.Opponents) != adventureIslandCount {
			return ErrGachaRunState
		}
		lowerIslands := adventureLowerIslands
		if d.RouteEdition == 2 {
			lowerIslands = 8
		}
		for i, index := range d.Route {
			opponent := d.Opponents[index]
			if opponent.ID == 0 || seen[opponent.ID] || i < lowerIslands && opponent.Rank <= d.OwnRank {
				return ErrGachaRunState
			}
			if d.RouteEdition == 3 && (opponent.Rank == d.OwnRank || i > 0 && opponent.Rank >= d.Opponents[d.Route[i-1]].Rank) {
				return ErrGachaRunState
			}
			seen[opponent.ID] = true
		}
	} else if d.RouteEdition != 0 {
		return ErrGachaRunState
	}
	for _, opponent := range d.Opponents {
		if opponent.Rank < 1 || len(opponent.Defense.Squad) < 1 || len(opponent.Defense.Squad) > GachaSquadLimit {
			return ErrGachaRunState
		}
		for i, id := range opponent.Defense.Squad {
			own := opponent.Defense.Girls[id]
			if gachaGirl(id) == nil || !gachaCardOwned(own) || slices.Contains(opponent.Defense.Squad[:i], id) {
				return ErrGachaRunState
			}
		}
	}
	for _, health := range []map[string]GachaAdventureHealth{d.Crew, d.Enemy} {
		for id, prior := range health {
			if gachaGirl(id) == nil || prior.MaxHP < 1 || prior.MaxHP > gachaMaxResource || prior.HP < 0 || prior.HP > prior.MaxHP || prior.Rage < 0 || prior.Rage > gachaCatalog.Formula.RageMax {
				return ErrGachaRunState
			}
		}
	}
	return nil
}

func adventureOffer(id string) *GachaShopItem {
	for i := range gachaAdventure.Offers {
		if gachaAdventure.Offers[i].ID == id {
			return &gachaAdventure.Offers[i]
		}
	}
	return nil
}

func validateGachaAdventureIntent(in GachaActionIntent) error {
	if in.Choice == nil || len(*in.Choice) > 48 || in.GirlID != nil || in.Squad != nil || in.Enabled != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil || in.Config != nil || in.Materials != nil {
		return ErrGachaIntent
	}
	switch in.Action {
	case "adventure_buy":
		if in.ItemID != nil && adventureOffer(*in.ItemID) != nil && gachaShopQuantity(in.Count) > 0 && gachaShopQuantity(in.Count) <= gachaMaxResource {
			return nil
		}
	case "adventure_start", "adventure_reset", "adventure_fight", "adventure_sweep":
		if in.ItemID == nil && in.Count == nil {
			return nil
		}
	}
	return ErrGachaIntent
}

func adventureRoute(n int) []int {
	route := make([]int, adventureIslandCount)
	for i := range route {
		route[i] = i * n / adventureIslandCount
	}
	return route
}

func newAdventureRoute(tx *gorm.DB, userID int, day *GachaAdventureDay, now time.Time) error {
	var me GachaLadderEntry
	if err := tx.Select("position").Where("id = ? AND position > 0", userID).Take(&me).Error; err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	base := func() *gorm.DB {
		return tx.Model(&GachaLadderEntry{}).Select("gacha_ladder_entries.*").
			Joins("LEFT JOIN users ON users.id = gacha_ladder_entries.id").
			Where("position > 0 AND gacha_ladder_entries.id <> ? AND (gacha_ladder_entries.id < 0 OR users.status = ?)", userID, common.UserStatusEnabled)
	}
	myRank := me.Rank
	if myRank <= 0 {
		var tail int
		if err := base().Select("COALESCE(MAX(position),0)").Scan(&tail).Error; err != nil {
			return err
		}
		myRank = tail + 1
	}
	var lower, upper []GachaLadderEntry
	if err := base().Where("position < ?", myRank).Order("position DESC").Limit(adventureIslandCount - adventureLowerIslands).Find(&upper).Error; err != nil {
		return err
	}
	lowerCount := adventureIslandCount - len(upper)
	if err := base().Where("position > ?", myRank).Order("position ASC").Limit(lowerCount).Find(&lower).Error; err != nil {
		return err
	}
	// A concurrent ladder move can put a captain in both reads.
	lower = slices.DeleteFunc(lower, func(entry GachaLadderEntry) bool {
		return slices.ContainsFunc(upper, func(other GachaLadderEntry) bool { return other.ID == entry.ID })
	})
	tailRank := myRank
	if len(lower) > 0 {
		tailRank = lower[len(lower)-1].Rank
	}
	day.Champion = me.Rank == 1
	day.Opponents = nil
	// Pad sparse ladders below their lowest selected rank, then climb toward
	// the closest real rivals. The champion uses only lower-ranked rivals.
	for missing := lowerCount - len(lower); missing > 0; missing-- {
		rank := tailRank + missing
		defender := gachaLadderBotState(time.Unix(0, 0), min(GachaLadderBots, rank))
		power, _ := GachaSquadPower(defender)
		day.Opponents = append(day.Opponents, GachaAdventureOpponent{ID: -100000 - missing, Practice: true, Rank: rank, Name: fmt.Sprintf("群岛演练队 %02d", len(day.Opponents)+1), Power: power, Defense: adventureDefense(defender)})
	}
	slices.Reverse(lower)
	entries := append(lower, upper...)
	var ids []int
	for _, entry := range entries {
		if entry.ID > 0 {
			ids = append(ids, entry.ID)
		}
	}
	guilds, err := gachaGuildMemberships(tx, ids, now)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		defender, err := ladderDefenseAt(&entry, guilds[entry.ID], now)
		if err != nil {
			return err
		}
		day.Opponents = append(day.Opponents, GachaAdventureOpponent{ID: entry.ID, Rank: entry.Rank, Name: entry.Name, Power: entry.Power, Defense: adventureDefense(defender)})
	}
	day.RouteEdition, day.OwnRank = 3, myRank
	day.Route = adventureRoute(adventureIslandCount)
	day.Crew, day.Enemy = nil, nil
	day.Round++
	day.Turn, day.Cleared = 0, 0
	return nil
}

func adventureQuote(state *GachaGameState, d *GachaAdventureDay) string {
	return fmt.Sprintf("%s/%d/%d", state.Daily.Date, d.Round, d.Turn)
}

func applyGachaAdventure(tx *gorm.DB, userID int, state *GachaGameState, in GachaActionIntent, out *GachaActionResult, now time.Time) error {
	d := state.Daily.Adventure
	if err := validateGachaAdventureDay(d); err != nil {
		return err
	}
	if d == nil {
		d = &GachaAdventureDay{}
		state.Daily.Adventure = d
	}
	if in.Action == "adventure_buy" {
		if *in.Choice != state.Daily.Date {
			return ErrGachaAdventure
		}
		return buyGachaAdventure(state, d, adventureOffer(*in.ItemID), gachaShopQuantity(in.Count), out, now)
	}
	if *in.Choice != adventureQuote(state, d) {
		return ErrGachaAdventure
	}
	switch in.Action {
	case "adventure_start", "adventure_reset":
		if in.Action == "adventure_start" && d.Round != 0 || in.Action == "adventure_reset" && d.Round != 1 {
			return ErrGachaAdventure
		}
		return newAdventureRoute(tx, userID, d, now)
	case "adventure_fight":
		if d.Round < 1 || d.Cleared >= adventureIslandCount || len(d.Route) != adventureIslandCount {
			return ErrGachaAdventure
		}
		opponent := d.Route[d.Cleared]
		if opponent < 0 || opponent >= len(d.Opponents) {
			return ErrGachaRunState
		}
		var seed [16]byte
		if _, err := cryptorand.Read(seed[:]); err != nil {
			return err
		}
		rng := rand.New(rand.NewPCG(binary.LittleEndian.Uint64(seed[:8]), binary.LittleEndian.Uint64(seed[8:])))
		report, err := fightAdventure(state, d, d.Opponents[opponent].Defense.state(), rng)
		if err != nil {
			return err
		}
		d.Turn++
		out.Adventure = &GachaAdventureReceipt{Island: d.Cleared + 1, Report: report}
		if !report.Win {
			return nil
		}
		d.Enemy = nil
		return awardAdventureIslands(state, d, 1, out, now)
	case "adventure_sweep":
		if d.Round != 2 || !d.FirstClear || d.Cleared >= adventureIslandCount {
			return ErrGachaAdventure
		}
		out.Adventure = &GachaAdventureReceipt{Island: d.Cleared + 1}
		d.Turn++
		return awardAdventureIslands(state, d, adventureIslandCount-d.Cleared, out, now)
	}
	return ErrGachaIntent
}

func restoreAdventureHealth(units []*gachaCombatUnit, health map[string]GachaAdventureHealth) {
	for _, u := range units {
		if prev, ok := health[u.GirlID]; ok {
			u.HP = 0
			if prev.HP > 0 && prev.MaxHP > 0 {
				u.HP = min(u.MaxHP, max(1, int(int64(prev.HP)*int64(u.MaxHP)/int64(prev.MaxHP))))
			}
			u.Rage, u.Alive = prev.Rage, u.HP > 0
			u.runtimeCarry = prev.CombatCarry
		}
	}
}

func recordAdventureHealth(units []*gachaCombatUnit, health map[string]GachaAdventureHealth) map[string]GachaAdventureHealth {
	if health == nil {
		health = map[string]GachaAdventureHealth{}
	}
	for _, u := range units {
		health[u.GirlID] = GachaAdventureHealth{HP: max(0, u.HP), MaxHP: u.MaxHP, Rage: u.Rage, CombatCarry: u.runtimeCarry}
	}
	return health
}

func fightAdventure(state *GachaGameState, d *GachaAdventureDay, defense *GachaGameState, rng *rand.Rand) (*GachaBattleReport, error) {
	combat := *state
	combat.Squad = slices.Clone(gachaModeSquad(state, "adventure"))
	allies, err := gachaSquadUnits(&combat, "ally", "a")
	if err != nil {
		return nil, err
	}
	enemies, err := gachaSquadUnits(defense, "enemy", "e")
	if err != nil {
		return nil, err
	}
	restoreAdventureHealth(allies, d.Crew)
	if len(gachaLivingUnits(allies)) == 0 {
		return nil, ErrGachaAdventureTeam
	}
	restoreAdventureHealth(enemies, d.Enemy)
	report := &GachaBattleReport{Waves: [][]GachaBattleUnit{{}}, Events: []GachaBattleEvent{}}
	for _, u := range allies {
		report.Allies = append(report.Allies, u.GachaBattleUnit)
	}
	for _, u := range enemies {
		report.Waves[0] = append(report.Waves[0], u.GachaBattleUnit)
	}
	battle := gachaCombat{allies: allies, waves: [][]*gachaCombatUnit{enemies}, rng: rng, formula: gachaCatalog.Formula, report: report, pvp: true, logOnly: true}
	if _, err := battle.run(60); err != nil {
		return nil, err
	}
	d.Crew = recordAdventureHealth(allies, d.Crew)
	d.Enemy = recordAdventureHealth(enemies, d.Enemy)
	return report, nil
}

func adventurePrize(island int, random func(int) (int, error)) (map[string]int, error) {
	if island < 1 || island > adventureIslandCount {
		return nil, ErrGachaIntent
	}
	r := gachaAdventure.Rewards
	roll, err := random(r.RandomRange)
	if err != nil {
		return nil, err
	}
	pick, err := random(len(gachaAdventure.Materials))
	if err != nil {
		return nil, err
	}
	mat := gachaAdventure.Materials[pick]
	amount := 1 + (island-1)/r.MaterialEvery
	if mat == "field_notes" {
		amount = 1 + (island-1)/r.BookEvery
	}
	rewards := map[string]int{"adventure_coin": r.CoinBase + r.CoinPerIsland*island + roll, "gold": (r.GoldBase + r.GoldPerIsland*island + roll) * gachaGoldUnit, mat: amount}
	if tokens := (island - 1) / r.TokenEvery; tokens > 0 {
		rewards["token"] = tokens
	}
	if chest, ok := gachaAdventure.Shards[island]; ok {
		pick, err := random(len(chest.Cards))
		if err != nil {
			return nil, err
		}
		girl := gachaGirl(chest.Cards[pick])
		if !chest.accepts(girl) {
			return nil, ErrGachaCardSource
		}
		rewards["shard:"+girl.ID] = chest.Amount
	}
	return rewards, nil
}

func awardAdventureIslands(state *GachaGameState, d *GachaAdventureDay, count int, out *GachaActionResult, now time.Time) error {
	prizes := map[string]int{}
	for island := d.Cleared + 1; island <= d.Cleared+count; island++ {
		reward, err := adventurePrize(island, gachaRandom)
		if err != nil {
			return err
		}
		for key, qty := range reward {
			prizes[key] += qty
		}
	}
	if err := grantGachaIssuedResources(state, prizes, out, now); err != nil {
		return err
	}
	out.Adventure.Count = count
	d.Cleared += count
	if d.Round == 1 && d.Cleared == adventureIslandCount {
		d.FirstClear = true
	}
	advanceGachaCaptainTaskBy(state, "adventure", count)
	return nil
}

func buyGachaAdventure(state *GachaGameState, d *GachaAdventureDay, item *GachaShopItem, count int, out *GachaActionResult, now time.Time) error {
	if item == nil {
		return ErrGachaIntent
	}
	offer, err := item.purchase(count, d.Bought[item.ID])
	if err != nil {
		return err
	}
	if state.Mats["adventure_coin"] < offer.Price {
		return ErrGachaFunds
	}
	if id, whole := strings.CutPrefix(offer.Resource, "card:"); whole {
		girl := gachaGirl(id)
		if offer.Amount != 1 || girl == nil || girl.Rarity != "SR" || gachaCardHasSource(girl, "world") {
			return ErrGachaCardSource
		}
		pull, err := grantGachaExchangeCard(state, girl)
		if err != nil {
			return err
		}
		out.Results = append(out.Results, pull)
		if pull.IsNew {
			out.Drops = append(out.Drops, girl.Name+" ×1")
		} else {
			out.Drops = append(out.Drops, fmt.Sprintf("%s碎片 +%d", girl.Name, pull.Shards))
		}
	} else {
		if id, shard := strings.CutPrefix(offer.Resource, "shard:"); shard {
			girl := gachaGirl(id)
			if girl == nil || girl.Rarity != "SSR" || gachaCardHasSource(girl, "world") || !gachaCardHasSource(girl, "voyage") {
				return ErrGachaCardSource
			}
		}
		if err := grantGachaIssuedResources(state, map[string]int{offer.Resource: offer.Amount}, out, now); err != nil {
			return err
		}
	}
	state.Mats["adventure_coin"] -= offer.Price
	if d.Bought == nil {
		d.Bought = map[string]int{}
	}
	d.Bought[offer.ID] += count
	return nil
}
