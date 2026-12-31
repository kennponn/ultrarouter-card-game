package model

import (
	_ "embed"
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

type gachaPreviousEquipmentGrowth struct {
	Growth       float64 `json:"growth"`
	Acceleration float64 `json:"acceleration"`
	RankBudget   float64 `json:"rank_budget,omitempty"`
	Step         float64 `json:"step,omitempty"`
}

type GachaGemQuality struct {
	RankFlat     float64                       `json:"rank_flat,omitempty"`
	Previous     *gachaPreviousEquipmentGrowth `json:"previous,omitempty"`
	ID           string                        `json:"id"`
	Name         string                        `json:"name"`
	Budget       float64                       `json:"budget"`
	Base         float64                       `json:"base"`
	Growth       float64                       `json:"growth"`
	Acceleration float64                       `json:"acceleration"`
	RankBudget   float64                       `json:"rank_budget"`
	Cost         float64                       `json:"cost"`
	SubCount     int                           `json:"sub_count"`
	SubPower     float64                       `json:"sub_power"`
	Dust         int                           `json:"dust"`
}
type GachaGemFamily struct {
	BasicOnly  bool                 `json:"basic_only"`
	Name       string               `json:"name"`
	Core       bool                 `json:"core"`
	Flat       map[string]float64   `json:"flat"`
	Tendencies []string             `json:"tendencies"`
	Milestones []map[string]float64 `json:"milestones"`
	Quality    []map[string]float64 `json:"quality"`
}
type GachaGemTendency struct {
	Family   string             `json:"family"`
	Name     string             `json:"name"`
	Shares   map[string]float64 `json:"shares"`
	Directed []string           `json:"directed"`
	Effects  map[string]float64 `json:"effects"`
}
type GachaGemSub struct {
	Name   string  `json:"name"`
	Effect string  `json:"effect"`
	Value  float64 `json:"value"`
	Weight int     `json:"weight"`
}
type GachaGemRules struct {
	RankCopies        []int                           `json:"rank_copies"`
	Version           int                             `json:"version"`
	Qualities         []GachaGemQuality               `json:"qualities"`
	Families          map[string]GachaGemFamily       `json:"families"`
	Tendencies        map[string]GachaGemTendency     `json:"tendencies"`
	Subs              map[string]GachaGemSub          `json:"subs"`
	SpecialSubs       []string                        `json:"special_subs"`
	Conversion        map[string]float64              `json:"conversion"`
	Stones            map[string]int                  `json:"stones"`
	SmeltShards       map[string]int                  `json:"smelt_shards"`
	Sets              map[string][]map[string]float64 `json:"sets"`
	Resonances        map[string][]map[string]float64 `json:"resonances"`
	Alliances         map[string]map[string]float64   `json:"alliances"`
	NoCompletionScale []string                        `json:"no_completion_scale"`
}

//go:embed catalogs/gacha_gems.json
var gachaGemJSON []byte
var gachaGems = func() GachaGemRules {
	var rules GachaGemRules
	if err := common.Unmarshal(gachaGemJSON, &rules); err != nil {
		panic(err)
	}
	if rules.Version != 1 || len(rules.Qualities) != 8 || len(rules.Families) != 15 || len(rules.Tendencies) != 38 || len(rules.Subs) != 24 {
		panic("invalid gem rules")
	}
	if len(rules.RankCopies) != 59 || !slices.IsSorted(rules.RankCopies) || rules.RankCopies[0] < 1 || rules.RankCopies[58] > 10000 {
		panic("invalid gem rank copies")
	}
	for _, family := range rules.Families {
		if len(family.Quality) != 5 || len(family.Tendencies) < 1 {
			panic("invalid gem family")
		}
	}
	return rules
}()

// Rolled properties are part of the immutable inventory key. Equal properties
// may stack; changing one equipped/selected copy never mutates another copy.
// Rosters already store keys, so a frozen roster needs no live inventory reads.
type gachaGemIdentity struct {
	Tendency string
	Rolls    []string
	Legacy   int
}

func gemQualityIndex(id string) int {
	return slices.IndexFunc(gachaGems.Qualities, func(q GachaGemQuality) bool { return q.ID == id })
}
func (item gachaArtifactKey) gemID() string {
	return fmt.Sprintf("g2:%s:%s:%s:%d:%d:%d:%s:%d", item.Family, item.Quality, item.Gem.Tendency, item.Level, item.Rank, item.XP, strings.Join(item.Gem.Rolls, ","), item.Gem.Legacy)
}
func parseGachaGemKey(id string) (gachaArtifactKey, bool) {
	p := strings.Split(id, ":")
	if len(id) > 200 || len(p) != 9 || p[0] != "g2" {
		return gachaArtifactKey{}, false
	}
	f, ok := gachaGems.Families[p[1]]
	q := gemQualityIndex(p[2])
	if !ok || q < 0 || f.Core && q < 3 || !slices.Contains(f.Tendencies, p[3]) {
		return gachaArtifactKey{}, false
	}
	item := gachaArtifactKey{Base: p[1], Family: p[1], Quality: p[2], Gem: &gachaGemIdentity{Tendency: p[3]}}
	for i, dst := range []*int{&item.Level, &item.Rank, &item.XP} {
		n, err := strconv.Atoi(p[4+i])
		if err != nil {
			return gachaArtifactKey{}, false
		}
		*dst = n
	}
	n, err := strconv.Atoi(p[8])
	if err != nil || n < 0 || n > 100000 {
		return gachaArtifactKey{}, false
	}
	item.Gem.Legacy = n
	if item.Level < 1 || item.Level > 150 || item.Rank < 1 || item.Rank > 60 || item.XP < 0 || item.Level == 150 && item.XP != 0 || item.Level < 150 && item.XP >= gemXPNeed(item) {
		return gachaArtifactKey{}, false
	}
	if p[7] != "" {
		item.Gem.Rolls = strings.Split(p[7], ",")
	}
	if len(item.Gem.Rolls) != max(0, gachaGems.Qualities[q].SubCount-2) && !(f.BasicOnly && len(item.Gem.Rolls) == 0) {
		return gachaArtifactKey{}, false
	}
	seen := map[string]bool{}
	for i, sub := range item.Gem.Rolls {
		_, exists := gachaGems.Subs[sub]
		if !exists || seen[sub] || slices.Contains(gachaGems.SpecialSubs, sub) != (i == 2) {
			return gachaArtifactKey{}, false
		}
		seen[sub] = true
	}
	return item, item.gemID() == id
}
func gemXPNeed(item gachaArtifactKey) int {
	if item.Level >= 150 {
		return 0
	}
	m := gachaGems.Qualities[gemQualityIndex(item.Quality)].Cost
	if gachaGems.Families[item.Family].Core {
		m *= 1.5
	}
	return int(math.Ceil(float64(gachaArtifactXPNeeded(item.Level))*m - 1e-9))
}
// Top-quality percentage lines gain 1.5 steps per rank after 15 and
// another two steps at 20, 25, ..., 60. Frozen versions keep their old curve.
func equipmentRankSteps(rank int, top, legacy bool) float64 {
	steps := float64(rank - 1)
	if !top || legacy || rank <= 15 {
		return steps
	}
	return steps + float64(rank-15)*.5 + 2*float64((rank-15)/5)
}

func gemRankCost(item gachaArtifactKey) int {
	if item.Rank < 1 || item.Rank >= 60 {
		return 0
	}
	return gachaGems.RankCopies[item.Rank-1]
}
func rollGemSubs(item *gachaArtifactKey, keep int, random func(int) (int, error)) error {
	if gachaGems.Families[item.Family].BasicOnly {
		item.Gem.Rolls = nil
		return nil
	}
	q := gachaGems.Qualities[gemQualityIndex(item.Quality)]
	seen := map[string]bool{}
	for _, key := range gachaGems.Tendencies[item.Gem.Tendency].Directed {
		seen[key] = true
	}
	old := slices.Clone(item.Gem.Rolls)
	item.Gem.Rolls = make([]string, max(0, q.SubCount-2))
	if keep >= 0 && keep < len(old) {
		seen[old[keep]] = true
	}
	keys := make([]string, 0, len(gachaGems.Subs))
	for key := range gachaGems.Subs {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	for i := range item.Gem.Rolls {
		if i == keep {
			item.Gem.Rolls[i] = old[i]
			continue
		}
		total := 0
		for _, key := range keys {
			if !seen[key] && slices.Contains(gachaGems.SpecialSubs, key) == (i == 2) {
				total += gachaGems.Subs[key].Weight
			}
		}
		n, err := random(total)
		if err != nil {
			return err
		}
		for _, key := range keys {
			if seen[key] || slices.Contains(gachaGems.SpecialSubs, key) != (i == 2) {
				continue
			}
			n -= gachaGems.Subs[key].Weight
			if n < 0 {
				item.Gem.Rolls[i] = key
				seen[key] = true
				break
			}
		}
	}
	return nil
}
func newGachaGem(family, quality string) (gachaArtifactKey, error) {
	f, ok := gachaGems.Families[family]
	if !ok || gemQualityIndex(quality) < 0 || f.Core && gemQualityIndex(quality) < 3 {
		return gachaArtifactKey{}, ErrGachaIntent
	}
	n := 0
	var err error
	if !f.BasicOnly {
		n, err = gachaRandom(len(f.Tendencies))
		if err != nil {
			return gachaArtifactKey{}, err
		}
	}
	item := gachaArtifactKey{Base: family, Family: family, Quality: quality, Level: 1, Rank: 1, Gem: &gachaGemIdentity{Tendency: f.Tendencies[n]}}
	err = rollGemSubs(&item, -1, gachaRandom)
	return item, err
}

// Compatibility migration has no random draws and no unbounded per-copy loop.
// Legacy stacks take the pure tendency; their old late HP is converted to the
// family's fixed stat and persists through tuning. New drops roll independently.
func migrateGachaGems(s *GachaGameState, now time.Time) error {
	legacyFound := false
	convert := func(key string) (string, error) {
		item, ok := parseGachaArtifactKey(key)
		if !ok || item.Chip {
			return "", ErrGachaRunState
		}
		if item.Gem != nil {
			return key, nil
		}
		legacyFound = true
		q := gachaArtifactGradeIndex(item.Quality)
		late := max(0, item.Level-1-gachaArtifactGrades.Growth.EarlySteps)
		item.Gem = &gachaGemIdentity{Tendency: gachaGems.Families[item.Family].Tendencies[0], Legacy: late * gachaArtifactGrades.Growth.LateHP * gachaArtifactGrades.Growth.QualityPercent[q] / 100}
		if err := rollGemSubs(&item, -1, func(n int) (int, error) { return 0, nil }); err != nil {
			return "", err
		}
		return item.id(), nil
	}
	stock := map[string]int{}
	for key, n := range s.GemInventory {
		if n == 0 {
			continue
		}
		next, err := convert(key)
		if err != nil {
			return err
		}
		if n < 0 || stock[next] > gachaMaxResource-n {
			return ErrGachaCapacity
		}
		stock[next] += n
	}
	for _, own := range s.Girls {
		if own == nil {
			return ErrGachaRunState
		}
		for i, key := range own.Gems {
			if key != "" {
				next, err := convert(key)
				if err != nil {
					return err
				}
				own.Gems[i] = next
			}
		}
	}
	s.GemInventory = stock
	if !s.GemMigrationDone {
		if legacyFound {
			s.Mats["gem_dust"] += min(100, gachaMaxResource-s.Mats["gem_dust"])
			s.GemProtectionUntil = now.Add(7 * 24 * time.Hour).UnixMilli()
		}
		s.GemMigrationDone = true
	}
	s.GemProtectionActive = now.UnixMilli() < s.GemProtectionUntil
	return nil
}

type gachaGemBonus map[string]float64

func (out gachaGemBonus) add(values map[string]float64, scale float64) {
	for key, n := range values {
		out[key] += n * scale
	}
}

// Quality floors compare the same fixed stat across every family at the same
// level/rank. Mixed-stat families cannot undercut the preceding quality tier.
func gemFixedBase(q GachaGemQuality, level, rank int, scale float64) float64 {
	l := float64(level - 1)
	k := 1 + max(.08, q.RankFlat)*float64(rank/10)
	initial := 9 * math.Floor(scale*10*q.Base+1e-9)
	return math.Floor((scale*(10*q.Base+q.Growth*l+.004*q.Acceleration*l*l)+initial)*k + 1e-9)
}

func gemFixedStat(q GachaGemQuality, grade, level, rank int, stat string, scale float64) float64 {
	maximum := scale
	for _, family := range gachaGems.Families {
		maximum = max(maximum, family.Flat[stat])
	}
	floor := 0.0
	for i := 0; i < grade; i++ {
		floor = max(floor, gemFixedBase(gachaGems.Qualities[i], level, rank, maximum)) + 1
	}
	return max(floor, gemFixedBase(q, level, rank, scale))
}

func gemItemBonus(item gachaArtifactKey) (gachaGemBonus, gachaGemBonus) {
	return gemItemBonusFor(item, false)
}

func gemItemBonusFor(item gachaArtifactKey, previous bool, previousRank ...bool) (gachaGemBonus, gachaGemBonus) {
	flat, bonus := gachaGemBonus{}, gachaGemBonus{}
	if item.Gem == nil {
		return flat, bonus
	}
	q, f, t := gachaGems.Qualities[gemQualityIndex(item.Quality)], gachaGems.Families[item.Family], gachaGems.Tendencies[item.Gem.Tendency]
	if previous && q.Previous != nil {
		q.Growth, q.Acceleration, q.RankBudget, q.RankFlat = q.Previous.Growth, q.Previous.Acceleration, q.Previous.RankBudget, 0
	}
	l := float64(item.Level - 1)
	for stat, scale := range f.Flat {
		flat[stat] = gemFixedStat(q, gemQualityIndex(item.Quality), item.Level, item.Rank, stat, scale) + math.Floor(float64(item.Gem.Legacy)*scale/4)
	}
	budget := q.Budget + equipmentRankSteps(item.Rank, item.Quality == "stellar", previous || len(previousRank) > 0 && previousRank[0])*q.RankBudget
	if f.Core {
		budget *= 1.4
	}
	for stat, share := range t.Shares {
		value := budget * share * gachaGems.Conversion[stat]
		if stat == "rage" {
			value = max(1, math.Round(value))
		}
		bonus[stat] += value
	}
	if f.BasicOnly {
		return flat, bonus
	}
	levelGates := []int{1, 20, 50, 90, 130}
	all := append(gemDirected(item), item.Gem.Rolls...)
	for i, key := range all {
		if i >= q.SubCount || item.Level < levelGates[i] {
			break
		}
		sub := gachaGems.Subs[key]
		scale := q.SubPower * (.4 + .6*l/149) * (1 + .08*float64(item.Rank/10))
		if i == 4 {
			scale = 1
		}
		bonus[sub.Effect] += sub.Value * scale
	}
	grade := gemQualityIndex(item.Quality)
	if grade >= 3 {
		bonus.add(t.Effects, 1+.5*float64(grade-3))
		factor := 1.0
		if f.Core {
			for _, r := range []int{6, 18, 36, 60} {
				if item.Rank >= r {
					factor += .25
				}
			}
		}
		for i := 0; i < grade-2; i++ {
			bonus.add(f.Quality[i], factor)
		}
	}
	for i, effect := range f.Milestones {
		if item.Rank >= []int{10, 20, 40, 60}[i] {
			bonus.add(effect, 1)
		}
	}
	return flat, bonus
}
func gemEquippedBonus(own *GachaOwnedGirl, growth ...float64) (gachaGemBonus, gachaGemBonus, string) {
	flat, bonus := gachaGemBonus{}, gachaGemBonus{}
	factor := 1.0
	if len(growth) > 0 {
		factor = growth[0]
	}
	families, grades := map[string]int{}, make([]int, 8)
	for _, key := range own.Gems {
		item, ok := parseGachaArtifactKey(key)
		if !ok || item.Gem == nil {
			continue
		}
		f, b := gemItemBonusFor(item, own.previousEquipmentGrowth, own.previousRankGrowth)
		flat.add(f, factor)
		bonus.add(gachaStarBonus(b, factor), 1)
		families[item.Family]++
		if gachaGems.Families[item.Family].BasicOnly {
			continue
		}
		for i := 0; i <= gemQualityIndex(item.Quality); i++ {
			grades[i]++
		}
	}
	apply := func(tiers []map[string]float64, n int) {
		scale := 1.0
		if n > 0 && n%3 == 0 {
			scale = 1.2
		}
		for i, tier := range tiers {
			if n >= (i+1)*3 {
				for key, value := range tier {
					factor := scale
					if slices.Contains(gachaGems.NoCompletionScale, key) {
						factor = 1
					}
					bonus[key] += value * factor
				}
			}
		}
	}
	for key, n := range families {
		if gachaGems.Families[key].BasicOnly {
			for i, tier := range gachaGems.Sets[key] {
				if n >= (i+1)*3 {
					for stat, value := range tier {
						if stat == "spd" {
							flat[stat] += value
						} else {
							bonus[stat] += value
						}
					}
				}
			}
		} else {
			apply(gachaGems.Sets[key], n)
		}
	}
	selected := ""
	for i := 7; i >= 3; i-- {
		if grades[i] >= 3 {
			selected = gachaGems.Qualities[i].ID
			break
		}
	}
	if i := gemQualityIndex(own.GemResonance); i >= 3 && grades[i] >= 3 {
		selected = own.GemResonance
	}
	if selected != "" {
		apply(gachaGems.Resonances[selected], grades[gemQualityIndex(selected)])
	}
	o, d, r := families["cinder"]+families["nightprism"], families["verdant"]+families["tideglass"], families["stormglass"]
	alliance := ""
	switch {
	case o >= 3 && d >= 3 && r >= 3:
		alliance = "trinity"
	case r >= 3 && d >= 3:
		alliance = "shelter"
	case r >= 3 && o >= 3:
		alliance = "rush"
	case o >= 3 && d >= 3:
		alliance = "balance"
	}
	bonus.add(gachaGems.Alliances[alliance], 1)
	if families["cinder"] > 0 && families["verdant"] > 0 && families["tideglass"] > 0 && families["stormglass"] > 0 && families["nightprism"] > 0 {
		bonus.add(gachaGems.Alliances["colors"], 1)
	}
	return flat, bonus, selected
}
