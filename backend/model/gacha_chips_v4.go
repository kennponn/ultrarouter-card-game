package model

import (
	_ "embed"
	"fmt"
	"github.com/QuantumNous/new-api/common"
	"math"
	"slices"
	"sort"
	"strconv"
	"strings"
)

type GachaChipQuality struct {
	RankFlat       float64                       `json:"rank_flat,omitempty"`
	Previous       *gachaPreviousEquipmentGrowth `json:"previous,omitempty"`
	ID             string                        `json:"id"`
	Name           string                        `json:"name"`
	Base           float64                       `json:"base"`
	Growth         float64                       `json:"growth"`
	Acceleration   float64                       `json:"acceleration"`
	Cost           float64                       `json:"cost"`
	Budget         float64                       `json:"budget"`
	RankBudget     float64                       `json:"rank_budget"`
	Frequencies    int                           `json:"frequencies"`
	FrequencyPower float64                       `json:"frequency_power"`
	Modules        int                           `json:"modules"`
	ModulePower    float64                       `json:"module_power"`
	ProgramPower   float64                       `json:"program_power"`
	K              float64                       `json:"k"`
	Dust           int                           `json:"dust"`
}
type GachaChipFamily struct {
	BasicOnly             bool                 `json:"basic_only"`
	MilestoneDescriptions []string             `json:"milestone_descriptions"`
	QualityDescriptions   []string             `json:"quality_descriptions"`
	Name                  string               `json:"name"`
	Band                  string               `json:"band"`
	Core                  bool                 `json:"core"`
	Programs              []string             `json:"programs"`
	Theme                 string               `json:"theme"`
	Link                  map[string]float64   `json:"link"`
	Milestones            []map[string]float64 `json:"milestones"`
	Quality               []map[string]float64 `json:"quality"`
}
type GachaChipProgram struct {
	Description string             `json:"description"`
	Family      string             `json:"family"`
	Name        string             `json:"name"`
	Shares      map[string]float64 `json:"shares"`
	Directed    []string           `json:"directed"`
	Effects     map[string]float64 `json:"effects"`
}
type GachaChipModule struct {
	Name    string  `json:"name"`
	Effect  string  `json:"effect"`
	Value   float64 `json:"value"`
	Weight  int     `json:"weight"`
	Special bool    `json:"special"`
}
type GachaChipSet struct {
	Bonus     map[string]float64   `json:"bonus"`
	Mechanics map[string][]float64 `json:"mechanics"`
	Effects   map[string]float64   `json:"effects"`
}
type GachaChipProtocol struct {
	Name     string             `json:"name"`
	Families []string           `json:"families"`
	Bonus    map[string]float64 `json:"bonus"`
	Effects  map[string]float64 `json:"effects"`
}
type GachaChipRules struct {
	EffectNames  map[string]string            `json:"effect_names"`
	Version      int                          `json:"version"`
	Enabled      bool                         `json:"enabled"`
	Qualities    []GachaChipQuality           `json:"qualities"`
	Conversion   map[string]float64           `json:"conversion"`
	Families     map[string]GachaChipFamily   `json:"families"`
	Programs     map[string]GachaChipProgram  `json:"programs"`
	Modules      map[string]GachaChipModule   `json:"modules"`
	Frequencies  [][]string                   `json:"frequencies"`
	Traits       map[string]float64           `json:"traits"`
	Sets         map[string][]GachaChipSet    `json:"sets"`
	Pairs        map[string]GachaChipProtocol `json:"pairs"`
	Triples      map[string]GachaChipProtocol `json:"triples"`
	Resonances   map[string][]GachaChipSet    `json:"resonances"`
	Stones       map[string]int               `json:"stones"`
	RankFactors  []float64                    `json:"rank_factors"`
	AscendRanks  []int                        `json:"ascend_ranks"`
	AscendCopies []int                        `json:"ascend_copies"`
	AscendShards []int                        `json:"ascend_shards"`
}

//go:embed catalogs/gacha_chips_v4.json
var gachaChipV4JSON []byte
var gachaChips = func() GachaChipRules {
	var r GachaChipRules
	if err := common.Unmarshal(gachaChipV4JSON, &r); err != nil {
		panic(err)
	}
	if r.Version != 4 || len(r.Qualities) != 12 || len(r.Families) != 15 || len(r.Programs) != 42 || len(r.Frequencies) != 6 || len(r.Sets) != 15 || len(r.Pairs) != 9 || len(r.Triples) != 4 || len(r.Resonances) != 12 || len(r.RankFactors) != 7 || len(r.AscendRanks) != 5 || len(r.AscendCopies) != 5 || len(r.AscendShards) != 5 {
		panic("invalid chip V4 catalog")
	}
	for _, q := range r.Qualities {
		if q.Base <= 0 || q.Cost <= 0 || q.K <= 0 || q.Frequencies < 1 || q.Frequencies > 4 || q.Modules < 0 || q.Modules > 6 {
			panic("invalid chip quality")
		}
	}
	for _, pool := range r.Frequencies {
		if len(pool) != 8 {
			panic("invalid chip frequencies")
		}
	}
	for f, v := range r.Families {
		if len(v.Milestones) != 4 || len(v.Quality) != 4 || len(r.Sets[f]) != 3 {
			panic("invalid chip family")
		}
		for _, p := range v.Programs {
			if r.Programs[p].Family != f {
				panic("invalid chip program")
			}
		}
	}
	return r
}()

type gachaChipIdentity struct {
	Slot        int
	Program     string
	Frequencies []string
	Modules     []string
}
type GachaChipForge struct {
	Fill   bool       `json:"fill,omitempty"`
	GirlID string     `json:"girl_id"`
	Slot   int        `json:"slot"`
	Item   string     `json:"item"`
	Offers [][]string `json:"offers"`
	Locked string     `json:"locked,omitempty"`
}

func validGachaChipForge(s *GachaGameState) bool {
	d := s.ChipForge
	if d == nil {
		return true
	}
	own := s.Girls[d.GirlID]
	item, ok := parseGachaChipV4(d.Item)
	if !ok || own == nil || d.Slot < 1 || d.Slot > len(own.Chips) || own.Chips[d.Slot-1] != d.Item || item.ChipV4.Slot != d.Slot || item.ChipV4.Program == "" {
		return false
	}
	n := chipRandomModuleCount(item)
	if n == 0 || len(d.Offers) != n || d.Locked != "" && !slices.Contains(item.ChipV4.Modules, d.Locked) {
		return false
	}
	for i, row := range d.Offers {
		if d.Fill && i < len(item.ChipV4.Modules) {
			if len(row) != 1 || row[0] != item.ChipV4.Modules[i] {
				return false
			}
			continue
		}
		locked := d.Locked != "" && slices.Index(item.ChipV4.Modules, d.Locked) == i
		if locked {
			if len(row) != 1 || row[0] != d.Locked {
				return false
			}
			continue
		}
		if len(row) != 3 {
			return false
		}
		for j, k := range row {
			m, exists := gachaChips.Modules[k]
			if !exists || k == d.Locked || slices.Contains(row[:j], k) || slices.Contains(gachaChips.Programs[item.ChipV4.Program].Directed, k) || m.Special && (chipQualityIndex(item.Quality) < 7 || i != gachaChips.Qualities[chipQualityIndex(item.Quality)].Modules-3) {
				return false
			}
		}
	}
	return true
}

func chipRandomModuleCount(item gachaArtifactKey) int {
	return max(0, min(gachaChips.Qualities[chipQualityIndex(item.Quality)].Modules, 1+item.Level/25)-2)
}

func chipQualityIndex(q string) int {
	return slices.IndexFunc(gachaChips.Qualities, func(v GachaChipQuality) bool { return v.ID == q })
}
func (item gachaArtifactKey) chipID() string {
	c := item.ChipV4
	return fmt.Sprintf("c4:%s:%s:%d:%d:%d:%d:%s:%s:%s", item.Family, item.Quality, c.Slot, item.Level, item.Rank, item.XP, c.Program, strings.Join(c.Frequencies, ","), strings.Join(c.Modules, ","))
}
func chipXPNeed(item gachaArtifactKey) int {
	if item.Level >= 150 {
		return 0
	}
	n := item.Level - 1
	scale := gachaChips.Qualities[chipQualityIndex(item.Quality)].Cost
	if gachaChips.Families[item.Family].Core {
		scale *= 1.5
	}
	return int(math.Ceil(float64(40+12*n+2*n*n) * scale))
}
func chipInvestedXP(item gachaArtifactKey) int {
	xp := item.XP
	level := item.Level
	for item.Level = 1; item.Level < level; item.Level++ {
		xp += chipXPNeed(item)
	}
	return xp
}
func chipRankCost(item gachaArtifactKey) int {
	q := chipQualityIndex(item.Quality)
	if q < 0 || q >= 7 || item.Rank >= 60 {
		return 0
	}
	return int(math.Ceil(float64((item.Rank+4)/5) * gachaChips.RankFactors[q]))
}
func parseGachaChipV4(id string) (gachaArtifactKey, bool) {
	p := strings.Split(id, ":")
	if len(p) != 10 || p[0] != "c4" || len(id) > 400 {
		return gachaArtifactKey{}, false
	}
	f, known := gachaChips.Families[p[1]]
	q := chipQualityIndex(p[2])
	if !known || q < 0 || f.Core && q < 3 {
		return gachaArtifactKey{}, false
	}
	c := &gachaChipIdentity{Program: p[7]}
	item := gachaArtifactKey{Family: p[1], Quality: p[2], Chip: true, ChipV4: c}
	for i, dst := range []*int{&c.Slot, &item.Level, &item.Rank, &item.XP} {
		v, e := strconv.Atoi(p[i+3])
		if e != nil {
			return gachaArtifactKey{}, false
		}
		*dst = v
	}
	if c.Slot < 1 || c.Slot > 6 || item.Level < 1 || item.Level > 150 || item.Rank < 1 || item.Rank > 60 || item.XP < 0 || item.Level == 150 && item.XP != 0 || item.Level < 150 && item.XP >= chipXPNeed(item) {
		return gachaArtifactKey{}, false
	}
	item.Base = fmt.Sprintf("%s_%d", item.Family, c.Slot)
	if c.Program != "" && !slices.Contains(f.Programs, c.Program) {
		return gachaArtifactKey{}, false
	}
	if p[8] != "" {
		c.Frequencies = strings.Split(p[8], ",")
	}
	if p[9] != "" {
		c.Modules = strings.Split(p[9], ",")
	}
	if len(c.Frequencies) > gachaChips.Qualities[q].Frequencies || len(c.Modules) > max(0, gachaChips.Qualities[q].Modules-2) {
		return gachaArtifactKey{}, false
	}
	traits := 0
	for i, k := range c.Frequencies {
		n := slices.Index(gachaChips.Frequencies[c.Slot-1], k)
		if n < 0 || slices.Contains(c.Frequencies[:i], k) || n == 7 && q < 6 {
			return gachaArtifactKey{}, false
		}
		if n >= 6 {
			traits++
		}
	}
	if traits > 1 {
		return gachaArtifactKey{}, false
	}
	for i, k := range c.Modules {
		m, ok := gachaChips.Modules[k]
		if !ok || slices.Contains(c.Modules[:i], k) || m.Special && q < 7 {
			return gachaArtifactKey{}, false
		}
	}
	return item, item.chipID() == id
}
func newGachaChip(family, quality string, slot int) (gachaArtifactKey, error) {
	item := gachaArtifactKey{Family: family, Base: fmt.Sprintf("%s_%d", family, slot), Quality: quality, Chip: true, Level: 1, Rank: 1, ChipV4: &gachaChipIdentity{Slot: slot}}
	if _, ok := parseGachaChipV4(item.id()); !ok {
		return item, ErrGachaIntent
	}
	return item, nil
}
func chipEffectScale(item gachaArtifactKey) float64 {
	q := gachaChips.Qualities[chipQualityIndex(item.Quality)]
	milestone := []float64{1, 1.15, 1.3, 1.6, 2}[item.Rank/15]
	bias := []float64{1.3, 1.2, 1.1, 1, 1, 1}[item.ChipV4.Slot-1]
	origin := 1.0
	if item.Quality == "origin" {
		origin = 1.1
	}
	return min(20, q.ProgramPower*(1+.05*float64(item.Level/25))*milestone*bias*origin)
}
func chipFixedBase(q GachaChipQuality, level, rank int, scale float64) float64 {
	l := float64(level - 1)
	k := 1 + max(.1, q.RankFlat)*float64(rank/5)
	reference := math.Floor(12*q.Base + 1.2*q.Growth*l + .005*q.Acceleration*l*l)
	return math.Floor((reference*scale + 9*math.Floor(math.Floor(12*q.Base)*scale)) * k)
}

func chipFixedStat(q GachaChipQuality, grade, level, rank int, stat string, scale float64) float64 {
	maximum := map[string]float64{"atk": 1, "hp": 4, "def": .65}[stat]
	floor := 0.0
	for i := 0; i < grade; i++ {
		floor = max(floor, chipFixedBase(gachaChips.Qualities[i], level, rank, maximum)) + 1
	}
	return max(floor, chipFixedBase(q, level, rank, scale))
}

func chipItemBonus(item gachaArtifactKey) (gachaGemBonus, gachaGemBonus) {
	return chipItemBonusFor(item, false)
}

func chipItemBonusFor(item gachaArtifactKey, previous bool, previousRank ...bool) (gachaGemBonus, gachaGemBonus) {
	flat, bonus := gachaGemBonus{}, gachaGemBonus{}
	if item.ChipV4 == nil {
		return flat, bonus
	}
	c := item.ChipV4
	q := gachaChips.Qualities[chipQualityIndex(item.Quality)]
	if previous && q.Previous != nil {
		q.Growth, q.Acceleration, q.RankBudget, q.RankFlat = q.Previous.Growth, q.Previous.Acceleration, q.Previous.RankBudget, 0
	}
	l := float64(item.Level - 1)
	bases := []map[string]float64{{"atk": 1}, {"hp": 4}, {"def": .65}, {"atk": .6, "hp": 2.4}, {"hp": 2.4, "def": .4}, {"atk": .5, "hp": 2, "def": .33}}
	for k, v := range bases[c.Slot-1] {
		flat[k] = chipFixedStat(q, chipQualityIndex(item.Quality), item.Level, item.Rank, k, v)
	}
	if gachaChips.Families[item.Family].BasicOnly {
		base := gachaCultivation.Artifacts.ChipSets[item.Family].Base
		if base.Stat == "spd" {
			flat[base.Stat] += float64(base.Value + chipQualityIndex(item.Quality))
		} else {
			bonus[base.Stat] += float64(base.Value)
		}
		return flat, bonus
	}
	program := gachaChips.Programs[c.Program]
	for k, v := range program.Shares {
		bonus[k] += (q.Budget + equipmentRankSteps(item.Rank, item.Quality == "origin", previous || len(previousRank) > 0 && previousRank[0])*q.RankBudget) * v / 100 * gachaChips.Conversion[k]
	}
	for k, v := range program.Effects {
		scale := chipEffectScale(item)
		if slices.Contains([]string{"double_crit_leech", "debuff_immune"}, k) {
			scale = 1
		}
		bonus[k] += v * scale
	}
	fm := q.FrequencyPower * (1 + .1*float64((item.Rank+5)/10))
	for _, k := range c.Frequencies {
		n := slices.Index(gachaChips.Frequencies[c.Slot-1], k)
		if n < 6 {
			bonus[k] += fm * gachaChips.Conversion[k]
		} else if rate := gachaChips.Traits[k]; rate > 0 {
			bonus[k] += fm * rate
		} else {
			bonus[k] += map[string]float64{"first_cast_crit": 1, "double_counter": 1, "rage_store": 50, "low_double_leech": 1, "ally_crit_rage": 1}[k]
		}
	}
	mods := append(chipDirected(item), c.Modules...)
	if c.Program == "" {
		mods = nil
	}
	for i, k := range mods {
		if i >= q.Modules || item.Level < []int{1, 25, 50, 75, 100, 125}[i] {
			continue
		}
		m := gachaChips.Modules[k]
		bonus[m.Effect] += m.Value * q.ModulePower * (1 + .1*float64(item.Rank/10)) * (.4 + .6*l/149)
	}
	return flat, bonus
}

// Public ledger exposes the exact thresholds and selections used in combat.
type GachaChipLedger struct {
	Flat      gachaGemBonus `json:"flat"`
	Bonus     gachaGemBonus `json:"bonus"`
	Sets      []string      `json:"sets"`
	Pairs     []string      `json:"pairs"`
	Triple    string        `json:"triple"`
	Resonance string        `json:"resonance"`
}

func chipEquippedBonus(own *GachaOwnedGirl, growth ...float64) GachaChipLedger {
	ledger := GachaChipLedger{Flat: gachaGemBonus{}, Bonus: gachaGemBonus{}, Sets: []string{}, Pairs: []string{}}
	factor := 1.0
	if len(growth) > 0 {
		factor = growth[0]
	}
	flat, b := ledger.Flat, ledger.Bonus
	families := map[string][]gachaArtifactKey{}
	legacyCounts := map[string]int{}
	for _, key := range own.Chips {
		if item, ok := parseGachaArtifactKey(key); ok && item.Chip && item.ChipV4 == nil {
			legacyCounts[item.Family]++
		}
	}
	grades := make([]int, 12)
	bands := map[string]int{}
	var prior *gachaArtifactKey
	for slot, key := range own.Chips {
		item, ok := parseGachaChipV4(key)
		if !ok {
			prior = nil
			continue
		}
		f, v := chipItemBonusFor(item, own.previousEquipmentGrowth, own.previousRankGrowth)
		flat.add(f, factor)
		b.add(gachaStarBonus(v, factor), 1)
		families[item.Family] = append(families[item.Family], item)
		if gachaChips.Families[item.Family].BasicOnly {
			prior = nil
			continue
		}
		q := chipQualityIndex(item.Quality)
		for i := 0; i <= q; i++ {
			grades[i]++
		}
		bands[gachaChips.Families[item.Family].Band]++
		if prior != nil && prior.ChipV4.Slot == slot && prior.Family == item.Family {
			b.add(gachaChips.Families[item.Family].Link, min(gachaChips.Qualities[q].K, gachaChips.Qualities[chipQualityIndex(prior.Quality)].K))
		}
		copy := item
		prior = &copy
	}
	for family, items := range families {
		f := gachaChips.Families[family]
		if f.BasicOnly {
			for tier, set := range gachaChips.Sets[family] {
				n := (tier + 1) * 2
				if len(items)+legacyCounts[family] >= n {
					// Raw legacy keys already contribute their unlocked tiers through cultivation.
					if legacyCounts[family] < n {
						for stat, value := range set.Bonus {
							if stat == "spd" {
								flat[stat] += value
							} else {
								b[stat] += value
							}
						}
					}
					ledger.Sets = append(ledger.Sets, fmt.Sprintf("%s:%d:%s", family, n, items[0].Quality))
				}
			}
			continue
		}
		sort.Slice(items, func(i, j int) bool { return chipQualityIndex(items[i].Quality) > chipQualityIndex(items[j].Quality) })
		bestRank := 0
		bestQuality := chipQualityIndex(items[0].Quality)
		power := 1.0
		if bestQuality == 11 {
			power = 1.1
		}
		for _, i := range items {
			bestRank = max(bestRank, i.Rank)
		}
		points := []float64{0, 2, 4, 7, 10, 14, 18, 23, 28, 34, 40, 47, 55}[bestRank/5]
		if bestQuality >= 6 {
			points *= 1 + .25*power
		}
		b[f.Theme] += points * gachaChips.Conversion[f.Theme] * factor
		for i, v := range f.Milestones {
			if bestRank >= (i+1)*15 {
				b.add(gachaStarBonus(v, factor), 1)
			}
		}
		for i, v := range f.Quality {
			if bestQuality >= 3+i*2 {
				for k, value := range v {
					// Counts, durations and switches are not numeric strength.
					scale := power
					if slices.Contains([]string{"burn_duration", "cast_reset50", "first_cast_crit", "rescue_one"}, k) {
						scale = 1
					}
					b[k] += gachaStarBonus(gachaGemBonus{k: value * scale}, factor)[k]
				}
			}
		}
		if bestQuality >= 4 {
			b["rage"] += 4 * power * factor
		}
		if bestQuality >= 10 {
			b["first_cast"] += 30 * power * factor
		}
		completion := 1.0
		if len(items)%2 == 0 {
			completion = 1.2
		}
		if bestQuality >= 8 {
			completion *= 1 + .1*power
		}
		for tier, set := range gachaChips.Sets[family] {
			n := (tier + 1) * 2
			if len(items) < n {
				continue
			}
			q := chipQualityIndex(items[n-1].Quality)
			b.add(set.Bonus, gachaChips.Qualities[q].K*completion)
			form := 0
			if q >= 9 {
				form = 3
			} else if q >= 6 {
				form = 2
			} else if q >= 3 {
				form = 1
			}
			if form > 0 {
				for k, values := range set.Mechanics {
					b[k] += values[form-1]
				}
			}
			ledger.Sets = append(ledger.Sets, fmt.Sprintf("%s:%d:%s", family, n, items[n-1].Quality))
		}
	}
	// Deterministic default: highest qualifying K, then ID; manual selection never invents eligibility.
	type candidate struct {
		id       string
		k        float64
		complete bool
	}
	pairs := []candidate{}
	for id, p := range gachaChips.Pairs {
		a, c := families[p.Families[0]], families[p.Families[1]]
		if len(a) < 2 || len(c) < 2 {
			continue
		}
		q := min(chipQualityIndex(a[1].Quality), chipQualityIndex(c[1].Quality))
		pairs = append(pairs, candidate{id, gachaChips.Qualities[q].K, len(a) == 2 && len(c) == 2})
	}
	sort.Slice(pairs, func(i, j int) bool {
		if pairs[i].k == pairs[j].k {
			return pairs[i].id < pairs[j].id
		}
		return pairs[i].k > pairs[j].k
	})
	for _, p := range pairs {
		if len(ledger.Pairs) >= 2 {
			break
		}
		if len(own.ChipProtocols) > 0 && !slices.Contains(own.ChipProtocols, p.id) {
			continue
		}
		v := gachaChips.Pairs[p.id]
		scale := p.k
		if p.complete {
			scale *= 1.2
		}
		b.add(v.Bonus, scale)
		b.add(v.Effects, 1)
		ledger.Pairs = append(ledger.Pairs, p.id)
	}
	if grades[0] == 6 {
		for _, band := range []string{"offense", "guard", "rhythm"} {
			count := 0
			for f, items := range families {
				if !gachaChips.Families[f].BasicOnly && !gachaChips.Families[f].Core && gachaChips.Families[f].Band == band && len(items) == 2 {
					count++
				}
			}
			if count == 3 {
				ledger.Triple = band
			}
		}
		if bands["offense"] >= 2 && bands["guard"] >= 2 && bands["rhythm"] >= 2 {
			ledger.Triple = "harmony"
		}
		if ledger.Triple != "" {
			q := 0
			for i, n := range grades {
				if n == 6 {
					q = i
				}
			}
			v := gachaChips.Triples[ledger.Triple]
			b.add(v.Bonus, gachaChips.Qualities[q].K*1.2)
			b.add(v.Effects, 1)
		}
	}
	selected := -1
	for i, n := range grades {
		if n >= 2 {
			selected = i
		}
	}
	if i := chipQualityIndex(own.ChipResonance); i >= 0 && grades[i] >= 2 {
		selected = i
	}
	if selected >= 0 {
		ledger.Resonance = gachaChips.Qualities[selected].ID
		n := grades[selected]
		scale := 1.0
		if n%2 == 0 {
			scale = 1.2
		}
		for i, v := range gachaChips.Resonances[ledger.Resonance] {
			if n >= (i+1)*2 {
				b.add(v.Bonus, scale)
				b.add(v.Effects, 1)
			}
		}
	}
	b["atk"] += b["all"]
	b["hp"] += b["all"]
	b["def"] += b["all"] + b["defense"]
	for k, v := range b {
		if v == 0 {
			delete(b, k)
		}
	}
	sort.Strings(ledger.Sets)
	return ledger
}
