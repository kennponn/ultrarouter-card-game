package model

import (
	_ "embed"
	"fmt"
	"math/bits"
	"slices"

	"github.com/QuantumNous/new-api/common"
)

type GachaCultivationEffect struct {
	Name  string `json:"name"`
	Stat  string `json:"stat"`
	Value int    `json:"value,omitempty"`
}

type GachaCollectionBond struct {
	Name     string   `json:"name"`
	Members  []string `json:"members"`
	Stat     string   `json:"stat"`
	Base     int      `json:"base,omitempty"`
	Advanced int      `json:"advanced,omitempty"`
}

type GachaStarMilestone struct {
	Star   int    `json:"star"`
	Name   string `json:"name"`
	Effect string `json:"effect"`
	Value  int    `json:"value"`
}

type GachaShardRules struct {
	CostToThreeStars     map[string]int `json:"cost_to_three_stars"`
	UpgradeGrowthPercent int            `json:"upgrade_growth_percent"`
	PerOre               map[string]int `json:"per_ore"`
	LegacyDustPerOre     int            `json:"legacy_dust_per_ore"`
}

type GachaSocketRule struct {
	Star int `json:"star"`
	Gold int `json:"gold"`
	Mat  int `json:"mat"`
}

type GachaArtifactBonus struct {
	Count int    `json:"count,omitempty"`
	Stat  string `json:"stat"`
	Value int    `json:"value"`
}

type GachaArtifactSet struct {
	Name  string               `json:"name"`
	Base  *GachaArtifactBonus  `json:"base,omitempty"`
	Tiers []GachaArtifactBonus `json:"tiers"`
}

type GachaArtifactRules struct {
	GemSockets []GachaSocketRule           `json:"gem_sockets"`
	ChipStars  []int                       `json:"chip_stars"`
	GemSets    map[string]GachaArtifactSet `json:"gem_sets"`
	ChipSets   map[string]GachaArtifactSet `json:"chip_sets"`
	TicketOre  int                         `json:"ticket_ore"`
	DrawToken  int                         `json:"draw_token"`
}

type GachaIndividualStat struct {
	Stat string `json:"stat"`
	Step int    `json:"step"`
}

type GachaIndividualRules struct {
	MaxValue       int                   `json:"max_value"`
	Gold           int                   `json:"gold"`
	Solvent        int                   `json:"solvent"`
	SolventPerLock int                   `json:"solvent_per_lock"`
	LockTokens     []int                 `json:"lock_tokens"`
	Stats          []GachaIndividualStat `json:"stats"`
}

// Extra multipliers for HP and both attack and defense channels, in basis points.
type GachaPrimaryGrowthRules struct {
	StarMaxBPS        int `json:"star_max_bps"`
	IVPointBPS        int `json:"iv_point_bps"`
	AwakeningPointBPS int `json:"awakening_point_bps"`
	AwakeningRingBPS  int `json:"awakening_ring_bps"`
}

type GachaCultivationRules struct {
	PrimaryGrowth          GachaPrimaryGrowthRules           `json:"primary_growth"`
	RoleAwakening          GachaRoleAwakeningRules           `json:"role_awakening"`
	StarGrowth             GachaStarGrowthRules              `json:"star_growth"`
	AdvancedShards         map[string][]int                  `json:"advanced_shards,omitempty"` // Pre-ledger rebirth only.
	AdvancedAwakening      []int                             `json:"advanced_awakening"`
	AdvancedMatMultiplier  []int                             `json:"advanced_mat_multiplier"`
	PotentialStars         []int                             `json:"potential_stars"`
	PotentialMats          []int                             `json:"potential_mats"`
	PotentialLevelXP       []int                             `json:"potential_level_xp"`
	PotentialStoneXP       map[string]int                    `json:"potential_stone_xp"`
	PotentialLevelBPS      int                               `json:"potential_level_bps"`
	PotentialPerNode       int                               `json:"potential_per_node"`
	WeaponOre              []int                             `json:"weapon_ore"`
	WeaponCores            []int                             `json:"weapon_cores"`
	WeaponLevelGates       []int                             `json:"weapon_level_gates"`
	WeaponAwakeningGates   []int                             `json:"weapon_awakening_gates"`
	WeaponPerLevel         int                               `json:"weapon_per_level"`
	WeaponRagePerAwake     int                               `json:"weapon_rage_per_awake"`
	WeaponVitalityPerAwake int                               `json:"weapon_vitality_per_awake"`
	WeaponRuneLevel        int                               `json:"weapon_rune_level"`
	WeaponRuneOre          int                               `json:"weapon_rune_ore"`
	Engravings             map[string]GachaCultivationEffect `json:"engravings"`
	ManualXP               int                               `json:"manual_xp"`
	CodexFlat              map[string]int                    `json:"codex_flat"`
	BondBase               int                               `json:"bond_base"`
	BondAdvanced           int                               `json:"bond_advanced"`
	BondStar               int                               `json:"bond_star"`
	Weapons                map[string]GachaCultivationEffect `json:"weapons"`
	Bonds                  []GachaCollectionBond             `json:"bonds"`
	Fellowships            []GachaCollectionBond             `json:"fellowships"`
	Crews                  []GachaCollectionBond             `json:"crews"`
	BondCap                int                               `json:"bond_cap"`
	Milestones             map[string][]GachaStarMilestone   `json:"milestones"`
	Shards                 GachaShardRules                   `json:"shards"`
	Artifacts              GachaArtifactRules                `json:"artifacts"`
	Individual             GachaIndividualRules              `json:"individual"`
}

//go:embed catalogs/gacha_cultivation.json
var gachaCultivationJSON []byte

var gachaCultivation = func() GachaCultivationRules {
	var rules GachaCultivationRules
	if err := common.Unmarshal(gachaCultivationJSON, &rules); err != nil {
		panic(err)
	}
	if len(rules.PotentialLevelXP) == 0 || rules.PotentialLevelBPS <= 0 || len(rules.PotentialStoneXP) != 2 || rules.PotentialStoneXP["potential_xp_1"] <= 0 || rules.PotentialStoneXP["potential_xp_2"] <= rules.PotentialStoneXP["potential_xp_1"] {
		panic("invalid potential upgrade rules")
	}
	previous := 0
	for _, cost := range rules.PotentialLevelXP {
		if cost <= previous {
			panic("potential XP must increase per level")
		}
		previous = cost
	}
	growth := rules.PrimaryGrowth
	for _, bps := range []int{growth.StarMaxBPS, growth.IVPointBPS, growth.AwakeningPointBPS, growth.AwakeningRingBPS} {
		if bps <= 0 || bps > 10000 {
			panic("invalid primary growth multiplier")
		}
	}
	if !validGachaStarGrowthRules(rules.StarGrowth) {
		panic("invalid star growth rules")
	}
	for rarity := range gachaCatalog.Rarity {
		if rules.Shards.CostToThreeStars[rarity] <= 0 || rules.Shards.UpgradeGrowthPercent <= 0 {
			panic("invalid star shard costs")
		}
	}
	if !rules.RoleAwakening.valid() {
		panic("invalid role awakening rules")
	}
	individual := rules.Individual
	if individual.Gold < 1 || individual.Solvent < 1 || len(individual.Stats) != 6 || len(individual.LockTokens) != len(individual.Stats) || individual.LockTokens[0] != 0 {
		panic("invalid individual value prices")
	}
	for index := 1; index < len(individual.LockTokens); index++ {
		if individual.LockTokens[index] <= individual.LockTokens[index-1] || individual.LockTokens[index] > gachaMaxResource {
			panic("invalid individual value lock price")
		}
	}
	if len(rules.Weapons) != len(gachaCatalog.Girls) {
		panic("every catalog card needs weapon cultivation")
	}
	names := map[string]bool{}
	for _, girl := range gachaCatalog.Girls {
		weapon, exists := rules.Weapons[girl.ID]
		if !exists || weapon.Name == "" || names[weapon.Name] || !slices.Contains([]string{"hp", "atk", "def", "spd"}, weapon.Stat) {
			panic("invalid card weapon cultivation")
		}
		names[weapon.Name] = true
	}
	rules.Individual.Gold *= gachaGoldUnit
	for index := range rules.Artifacts.GemSockets {
		rules.Artifacts.GemSockets[index].Gold *= gachaGoldUnit
	}
	return rules
}()

func gachaIndividualIndex(stat string) int {
	return slices.IndexFunc(gachaCultivation.Individual.Stats, func(item GachaIndividualStat) bool { return item.Stat == stat })
}

func validGachaIndividualState(own *GachaOwnedGirl) bool {
	if len(own.IVValues) == 0 {
		return own.IVLocks == 0
	}
	rules := &gachaCultivation.Individual
	return own.Star > 0 && len(own.IVValues) == len(rules.Stats) && own.IVLocks >= 0 && own.IVLocks < 1<<len(rules.Stats) &&
		!slices.ContainsFunc(own.IVValues, func(value int) bool { return value < 0 || value > rules.MaxValue })
}

func applyGachaIndividualAction(state *GachaGameState, own *GachaOwnedGirl, intent GachaActionIntent, result *GachaActionResult) error {
	rules := &gachaCultivation.Individual
	if intent.Action == "iv_lock" {
		if len(own.IVValues) == 0 {
			return ErrGachaCultivationLocked
		}
		bit := 1 << gachaIndividualIndex(*intent.Choice)
		if *intent.Enabled {
			own.IVLocks |= bit
		} else {
			own.IVLocks &^= bit
		}
		return nil
	}
	locked := bits.OnesCount(uint(own.IVLocks))
	if locked >= len(rules.Stats) || locked >= len(rules.LockTokens) {
		return ErrGachaCultivationLocked
	}
	tokens := rules.LockTokens[locked]
	solvent := rules.Solvent + locked*rules.SolventPerLock
	if state.Gold < rules.Gold || state.Token < tokens || state.Mats["iv_solvent"] < solvent {
		return ErrGachaFunds
	}
	values := make([]int, len(rules.Stats))
	copy(values, own.IVValues)
	for index := range values {
		if own.IVLocks&(1<<index) == 0 {
			value, err := gachaRandom(rules.MaxValue + 1)
			if err != nil {
				return err
			}
			values[index] = value
		}
	}
	state.Mats["iv_solvent"] -= solvent
	state.Gold -= rules.Gold
	state.Token -= tokens
	own.IVValues = values
	result.Drops = append(result.Drops, fmt.Sprintf("个体值洗练 · 金币 −%d · 洗练剂 −%d · 代币 −%d", rules.Gold, solvent, tokens))
	return nil
}

func gachaArtifactBonuses(own *GachaOwnedGirl, gemCounts map[string]int) GachaStats {
	return gachaArtifactBonusesFor(own, gemCounts, true)
}

func gachaArtifactBonusesFor(own *GachaOwnedGirl, gemCounts map[string]int, reform bool) GachaStats {
	rules := &gachaCultivation.Artifacts
	var stats GachaStats
	add := stats.addCultivationStat
	applySet := func(set GachaArtifactSet, count int) {
		if set.Base != nil {
			add(set.Base.Stat, set.Base.Value*count)
		}
		for _, tier := range set.Tiers {
			if count >= tier.Count {
				add(tier.Stat, tier.Value)
			}
		}
	}
	for gem, count := range gemCounts {
		applySet(rules.GemSets[gem], count)
	}
	chipCounts := map[string]int{}
	for _, chip := range own.Chips {
		if item, ok := parseGachaArtifactKey(chip); ok && item.ChipV4 != nil {
			continue
		}
		if family, _, ok := parseGachaChip(chip); ok {
			chipCounts[family]++
		}
	}
	for family, count := range chipCounts {
		applySet(rules.ChipSets[family], count)
	}
	for index, value := range own.IVValues {
		stat := gachaCultivation.Individual.Stats[index]
		if !reform {
			stat = gachaReformLegacy.Cultivation.Individual.Stats[index]
		}
		step := stat.Step
		if reform {
			step = 1
			if stat.Stat == "cr" {
				step = 3
			}
		}
		add(stat.Stat, value/step)
	}
	return stats
}

type gachaFrozenRoster struct {
	*GachaGameState
	PowerVersion int `json:"arena_power_version"`
}

func freezeGachaRoster(state *GachaGameState) ([]byte, error) {
	roster := *state
	roster.Casebook, roster.Cipher, roster.Daily.Dispatch = nil, nil, nil
	roster.Dispatch = nil
	if state.Dispatch != nil && state.Dispatch.Active != "" {
		id := state.Dispatch.Active
		roster.Dispatch = &GachaDispatchState{Active: id, Relics: map[string]bool{id: state.Dispatch.Relics[id]}}
	}
	return common.Marshal(gachaFrozenRoster{&roster, state.rosterPowerVersion()})
}

func thawGachaRoster(document GachaDocument) (*GachaGameState, error) {
	return decodeGachaRoster(document, 0)
}

func thawGachaLadderDefense(document GachaDocument) (*GachaGameState, error) {
	return decodeGachaRoster(document, gachaStarRoutesVersion)
}

func decodeGachaRoster(document GachaDocument, defaultVersion int) (*GachaGameState, error) {
	roster := gachaFrozenRoster{GachaGameState: &GachaGameState{}, PowerVersion: defaultVersion}
	if err := common.Unmarshal([]byte(document), &roster); err != nil {
		return nil, err
	}
	switch roster.PowerVersion {
	case 0:
		roster.legacyArenaStats = true
	case 5:
		roster.previousAtelier = true
	case 6:
		roster.previousMastery = true
	case 7:
		roster.previousTraining = true
	case 8:
		roster.previousArtifactGrowth = true
	case 9:
		roster.previousReform = true
	case 10:
		roster.previousStarGrowth = true
	case 11, gachaStarRoutesVersion, gachaRoleAwakeningVersion, gachaEquipmentRestoreVersion, gachaPrePrimaryVersion, gachaPrimaryGrowthVersion, gachaEquipmentGrowthVersion, gachaPowerVersion:
	default:
		return nil, ErrGachaRunState
	}
	roster.previousPrimaryGrowth = roster.PowerVersion < gachaPrimaryGrowthVersion
	roster.previousBalance = roster.PowerVersion < gachaStarRoutesVersion
	roster.previousTalent = roster.PowerVersion < gachaRoleAwakeningVersion
	restoreRosterEquipment(roster.GachaGameState)
	roster.previousEquipmentGrowth = roster.PowerVersion < gachaEquipmentGrowthVersion
	roster.previousRankGrowth = roster.PowerVersion < gachaPowerVersion
	if roster.previousRankGrowth {
		for _, card := range roster.Girls {
			if card != nil {
				card.previousEquipmentGrowth = roster.previousEquipmentGrowth
				card.previousRankGrowth = true
			}
		}
	}
	return roster.GachaGameState, nil
}

type gachaCollection struct {
	flat         GachaStats
	bonds        map[string]GachaStats
	legacyWeapon bool
	reform       bool
}

func (state *GachaGameState) currentAtelierRules() bool {
	return !state.legacyArenaStats && !state.previousAtelier
}

func (state *GachaGameState) masteryEnabled() bool {
	return state.currentAtelierRules() && !state.previousMastery
}

func (state *GachaGameState) advancedMasteryEnabled() bool {
	return state.masteryEnabled() && !state.previousTraining
}

func (state *GachaGameState) collection() gachaCollection {
	girls := state.Girls
	collection := gachaCollection{bonds: make(map[string]GachaStats), reform: state.reformEnabled(), legacyWeapon: !state.masteryEnabled()}
	for id, weapon := range gachaCultivation.Weapons {
		if own := girls[id]; own == nil || own.Star < 1 {
			continue
		}
		amount := gachaCultivation.CodexFlat[weapon.Stat]
		switch weapon.Stat {
		case "atk":
			collection.flat.Atk += amount
		case "hp":
			collection.flat.HP += amount
		case "def":
			collection.flat.Def += amount
		}
	}
	bonds := gachaCultivation.Bonds
	if state.masteryEnabled() {
		bonds = gachaCultivation.Crews
	} else if state.currentAtelierRules() {
		bonds = gachaCultivation.Fellowships
	}
	for _, bond := range bonds {
		lowest := gachaCatalog.Growth.StarMax
		for _, id := range bond.Members {
			if girls[id] == nil {
				lowest = 0
				break
			}
			lowest = min(lowest, girls[id].Star)
		}
		if lowest < 1 {
			continue
		}
		bonus := gachaCultivation.BondBase
		if bond.Base > 0 {
			bonus = bond.Base
		}
		if lowest >= gachaCultivation.BondStar {
			bonus = gachaCultivation.BondAdvanced
			if bond.Advanced > 0 {
				bonus = bond.Advanced
			}
		}
		for _, id := range bond.Members {
			stats := collection.bonds[id]
			limit := gachaCultivation.BondCap
			if state.starGrowthEnabled() {
				limit = gachaMaxResource // Cap after this card's own amplification.
			}
			switch bond.Stat {
			case "hp":
				stats.HP = min(limit, stats.HP+bonus)
			case "atk":
				stats.Atk = min(limit, stats.Atk+bonus)
			case "def":
				stats.Def = min(limit, stats.Def+bonus)
			}
			collection.bonds[id] = stats
		}
	}
	return collection
}

func (collection gachaCollection) stats(id string, own *GachaOwnedGirl, hp, atk, def, spd float64, growth ...gachaStarFactors) (float64, float64, float64, float64) {
	f := gachaStarGrowth("", 0, 1, false)
	if len(growth) > 0 {
		f = growth[0]
	}
	apply := func(stat string, value float64) {
		multiplier := 1 + value/100
		switch stat {
		case "hp":
			hp *= multiplier
		case "atk":
			atk *= multiplier
		case "def":
			def *= multiplier
		case "spd":
			spd += value
		}
	}
	weaponLevel := own.WeaponLevel
	if collection.legacyWeapon {
		weaponLevel = min(weaponLevel, len(gachaCultivation.WeaponOre))
	}
	if !collection.reform {
		apply(gachaCultivation.Weapons[id].Stat, float64(weaponLevel*gachaCultivation.WeaponPerLevel))
	}
	apply("hp", float64(own.WeaponAwake*gachaCultivation.WeaponVitalityPerAwake))
	bond := collection.bonds[id]
	apply("hp", min(f.cap(float64(gachaCultivation.BondCap)), float64(bond.HP)*f.B))
	apply("atk", min(f.cap(float64(gachaCultivation.BondCap)), float64(bond.Atk)*f.B))
	apply("def", min(f.cap(float64(gachaCultivation.BondCap)), float64(bond.Def)*f.B))
	potential := 1 + float64(gachaPotentialBPS(own))*f.A/10000
	hp, atk, def = hp*potential, atk*potential, def*potential
	rune := gachaCultivation.Engravings[own.WeaponRune]
	amount := rune.Value
	if collection.reform && own.WeaponRune != "" {
		amount += max(0, own.RuneRank-1)
	}
	if collection.reform && own.WeaponRune != "" {
		flat := max(0, own.RuneLevel-1)
		switch rune.Stat {
		case "atk":
			atk += float64(flat*3) * f.A
		case "def":
			def += float64(flat*2) * f.A
		case "spd":
			spd += float64(flat/5) * f.A
		}
	}
	if collection.reform && rune.Stat == "spd" {
		spd *= 1 + float64(amount)*f.A/100
	} else {
		apply(rune.Stat, float64(amount)*f.A)
	}
	return hp + float64(collection.flat.HP), atk + float64(collection.flat.Atk), def + float64(collection.flat.Def), spd
}

func applyGachaMilestones(unit *gachaCombatUnit, role string, star int) {
	for _, milestone := range gachaCultivation.Milestones[role] {
		if star < milestone.Star {
			continue
		}
		applyGachaCultivationEffect(unit, milestone.Effect, milestone.Value)
	}
}

func applyGachaCultivationEffect(unit *gachaCombatUnit, effect string, value int) {
	switch effect {
	case "rage":
		unit.Rage += value
	case "rage_gain":
		unit.rageBonus += value
	case "shield":
		unit.Shield += unit.MaxHP * value / 100
	case "skill":
		unit.skillBoost += float64(value) / 100
	case "heal":
		unit.healBoost += float64(value) / 100
	case "counter":
		unit.counter += float64(value) / 100
	case "leech":
		unit.lifeSteal += float64(value) / 100
	}
}
