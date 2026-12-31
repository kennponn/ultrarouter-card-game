package model

import (
	_ "embed"
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"

	"github.com/QuantumNous/new-api/common"
)

type GachaCurioQuality struct {
	RankFlat     float64                       `json:"rank_flat,omitempty"`
	Previous     *gachaPreviousEquipmentGrowth `json:"previous,omitempty"`
	ID           string                        `json:"id"`
	Name         string                        `json:"name"`
	Base         float64                       `json:"base"`
	Growth       float64                       `json:"growth"`
	Acceleration float64                       `json:"acceleration"`
	Cost         float64                       `json:"cost"`
	Budget       float64                       `json:"budget"`
	Step         float64                       `json:"step"`
	Lines        int                           `json:"lines"`
	K            float64                       `json:"k"`
	Dust         int                           `json:"dust"`
	Weight       int                           `json:"weight"`
	RankFactor   float64                       `json:"rank_factor"`
	Fodder       int                           `json:"fodder"`
}
type GachaCurioTemplate struct {
	Name     string             `json:"name"`
	Kind     string             `json:"kind"`
	Directed []string           `json:"directed"`
	Hall     string             `json:"hall"`
	Seal     string             `json:"seal"`
	Handover bool               `json:"handover"`
	Annex    bool               `json:"annex"`
	Effects  []GachaCurioEffect `json:"effects"`
	CostKind string             `json:"cost_kind"`
	Cost     float64            `json:"cost"`
}

// Values absent from the supplied design are explicit catalog defaults.
type GachaCurioEffect struct {
	Tier    int     `json:"tier"`
	Trigger string  `json:"trigger"`
	Target  string  `json:"target"`
	Kind    string  `json:"kind"`
	Value   float64 `json:"value"`
	Every   int     `json:"every"`
	Charges int     `json:"charges"`
	Turns   int     `json:"turns"`
}
type GachaCurioRules struct {
	Enabled      bool                          `json:"enabled"`
	Version      int                           `json:"version"`
	Qualities    []GachaCurioQuality           `json:"qualities"`
	Templates    map[string]GachaCurioTemplate `json:"templates"`
	Bases        map[string]map[string]float64 `json:"bases"`
	Conversion   map[string]float64            `json:"conversion"`
	Stones       map[string]int                `json:"stones"`
	DrawStones   map[string]int                `json:"draw_stones"`
	TokenCost    int                           `json:"token_cost"`
	AscendRanks  []int                         `json:"ascend_ranks"`
	AscendCopies []int                         `json:"ascend_copies"`
	AscendDust   []int                         `json:"ascend_dust"`
}

//go:embed catalogs/gacha_curios.json
var gachaCuriosJSON []byte

var gachaCurios = func() GachaCurioRules {
	var r GachaCurioRules
	if err := common.Unmarshal(gachaCuriosJSON, &r); err != nil {
		panic(err)
	}
	if r.Version != 1 || len(r.Qualities) != 10 || len(r.Templates) != 20 {
		panic("invalid curio rules")
	}
	return r
}()

// Independent from carry (藏具) and dispatch (密务封存柜).
// Each card owns one scalar slot; candidates and binding travel with the item.
type gachaCurio struct {
	Template, Quality   string
	Level, Rank, XP     int
	Modules, Candidates []string
	Pending             int
	Bound               string
	Open                bool
}

func curioQuality(id string) int {
	return slices.IndexFunc(gachaCurios.Qualities, func(q GachaCurioQuality) bool { return q.ID == id })
}
func (i gachaCurio) id() string {
	opened := 0
	if i.Open {
		opened = 1
	}
	return fmt.Sprintf("c2:%s:%s:%d:%d:%d:%s:%d:%s:%s:%d", i.Template, i.Quality, i.Level, i.Rank, i.XP, strings.Join(i.Modules, ","), i.Pending, strings.Join(i.Candidates, ","), i.Bound, opened)
}
func (i gachaCurio) name() string {
	return gachaCurios.Qualities[curioQuality(i.Quality)].Name + "·" + gachaCurios.Templates[i.Template].Name
}
func (i gachaCurio) xpNeed() int {
	if i.Level >= 150 {
		return 0
	}
	return int(math.Ceil(float64(gachaArtifactXPNeeded(i.Level))*gachaCurios.Qualities[curioQuality(i.Quality)].Cost - 1e-9))
}
func (i gachaCurio) investedXP() int64 {
	xp := int64(i.XP)
	for l := 1; l < i.Level; l++ {
		step := i
		step.Level = l
		xp += int64(step.xpNeed())
	}
	return xp
}
func (i gachaCurio) fodderXP() int64 {
	return int64(gachaCurios.Qualities[curioQuality(i.Quality)].Fodder) + i.investedXP()*7/100
}
func (i gachaCurio) rankCost() int {
	if i.Rank >= 60 {
		return 0
	}
	return int(math.Ceil(float64((i.Rank+4)/5)*gachaCurios.Qualities[curioQuality(i.Quality)].RankFactor - 1e-9))
}
func parseGachaCurio(key string) (gachaCurio, bool) {
	p := strings.Split(key, ":")
	i := gachaCurio{}
	if len(key) > 240 || len(p) != 11 || p[0] != "c2" {
		return i, false
	}
	t, ok := gachaCurios.Templates[p[1]]
	q := curioQuality(p[2])
	if !ok || q < 0 || t.Annex && q > 8 {
		return i, false
	}
	i.Template, i.Quality = p[1], p[2]
	for n, dst := range []*int{&i.Level, &i.Rank, &i.XP} {
		v, err := strconv.Atoi(p[3+n])
		if err != nil {
			return i, false
		}
		*dst = v
	}
	if i.Level < 1 || i.Level > 150 || i.Rank < 1 || i.Rank > 60 || i.XP < 0 || i.Level == 150 && i.XP != 0 || i.Level < 150 && i.XP >= i.xpNeed() {
		return i, false
	}
	if p[6] != "" {
		i.Modules = strings.Split(p[6], ",")
	}
	if len(i.Modules) != max(0, gachaCurios.Qualities[q].Lines-2) {
		return i, false
	}
	seen := map[string]bool{}
	for _, k := range t.Directed {
		seen[k] = true
	}
	for _, k := range i.Modules {
		if k == "_" {
			continue
		}
		if gachaCurios.Conversion[k] <= 0 || seen[k] {
			return i, false
		}
		seen[k] = true
	}
	n, err := strconv.Atoi(p[7])
	if err != nil || n < 0 || n > len(i.Modules) {
		return i, false
	}
	i.Pending = n
	if p[8] != "" {
		i.Candidates = strings.Split(p[8], ",")
	}
	if i.Pending == 0 && len(i.Candidates) != 0 || i.Pending > 0 && len(i.Candidates) != 3 {
		return i, false
	}
	if slices.Contains(i.Modules, "_") && (i.Pending == 0 || i.Modules[i.Pending-1] != "_") {
		return i, false
	}
	seen = map[string]bool{}
	for _, k := range i.Candidates {
		if gachaCurios.Conversion[k] <= 0 || seen[k] || slices.Contains(t.Directed, k) {
			return i, false
		}
		seen[k] = true
		for n, selected := range i.Modules {
			if n != i.Pending-1 && k == selected {
				return i, false
			}
		}
	}
	i.Bound = p[9]
	if i.Bound != "" && gachaGirl(i.Bound) == nil {
		return i, false
	}
	if p[10] != "0" && p[10] != "1" {
		return i, false
	}
	i.Open = p[10] == "1"
	if q < 7 && (i.Bound != "" || i.Open) || t.Seal != "wax" && i.Open || t.Seal == "public" && !t.Handover && i.Bound != "" {
		return i, false
	}
	return i, i.id() == key
}
func curioMilestone(rank int) float64 {
	if rank >= 60 {
		return 1.7
	}
	if rank >= 45 {
		return 1.4
	}
	if rank >= 30 {
		return 1.2
	}
	if rank >= 15 {
		return 1.1
	}
	return 1
}
func curioBonuses(i gachaCurio) (gachaGemBonus, gachaGemBonus) {
	return curioBonusesFor(i, false)
}

func curioBonusesFor(i gachaCurio, previous bool, previousRank ...bool) (gachaGemBonus, gachaGemBonus) {
	flat, bonus := gachaGemBonus{}, gachaGemBonus{}
	q, t := gachaCurios.Qualities[curioQuality(i.Quality)], gachaCurios.Templates[i.Template]
	if previous && q.Previous != nil {
		q.Growth, q.Acceleration, q.Step, q.RankFlat = q.Previous.Growth, q.Previous.Acceleration, q.Previous.Step, 0
	}
	l := float64(i.Level - 1)
	reference := math.Floor(12*q.Base + 1.2*q.Growth*l + .005*q.Acceleration*l*l + 1e-9)
	board := 1.0
	if t.Annex {
		board = .85
	}
	for k, v := range gachaCurios.Bases[t.Kind] {
		flat[k] = math.Floor(reference*v*board*(1+max(.1, q.RankFlat)*float64(i.Rank/5)) + 1e-9)
	}
	if q.Lines > 0 {
		shares := [][]float64{nil, {1}, {.6, .4}, {.5, .3, .2}, {.4, .3, .2, .1}}[q.Lines]
		keys := append(slices.Clone(t.Directed), i.Modules...)
		budget := (q.Budget + equipmentRankSteps(i.Rank, i.Quality == "apocalypse", previous || len(previousRank) > 0 && previousRank[0])*q.Step) * curioMilestone(i.Rank)
		for n := 0; n < q.Lines; n++ {
			if keys[n] != "_" && i.Level >= []int{1, 50, 100, 150}[n] {
				bonus[keys[n]] += budget * shares[n] * gachaCurios.Conversion[keys[n]]
			}
		}
	}
	return flat, bonus
}
func validGachaCurioState(s *GachaGameState) bool {
	worn := map[string]int{}
	for id, own := range s.Girls {
		if own == nil {
			return false
		}
		if own.Curio == "" {
			continue
		}
		i, ok := parseGachaCurio(own.Curio)
		if !ok || !gachaCardOwned(own) || i.Bound != "" && i.Bound != id {
			return false
		}
		worn[own.Curio]++
	}
	for key, n := range s.CurioInventory {
		if _, ok := parseGachaCurio(key); !ok || n < 0 || n > gachaMaxResource-worn[key] {
			return false
		}
	}
	return s.CurioResonance == "" || curioQuality(s.CurioResonance) >= 3
}
