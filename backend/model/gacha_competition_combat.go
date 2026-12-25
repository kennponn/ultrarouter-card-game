package model

import (
	"fmt"
	"maps"
	"math/big"
	"math/rand/v2"
	"time"
)

const (
	gachaBountyRoundLimit    = 20
	gachaBountyBattleTimeout = 6 * time.Second
)

type GachaCompetitionBout struct {
	Report   *GachaBattleReport `json:"report"`
	LeftWin  bool               `json:"left_win"`
	Decision string             `json:"decision"`
}

// Both sides enter with their original full-team HP denominator, including
// already fallen members. Carry HP is optional and belongs to the caller.
func fightGachaCompetition(left, right *GachaAdventureDefense, leftHP, rightHP map[string]GachaAdventureHealth, rng *rand.Rand) (*GachaCompetitionBout, map[string]GachaAdventureHealth, map[string]GachaAdventureHealth, error) {
	return fightGachaCompetitionWithOptions(left, right, leftHP, rightHP, rng, 0, false, 25*time.Second)
}

// Bounty uses a shorter round cap and resolves draws by remaining HP ratio
// first so stalemates finish quickly without hitting battle worker timeouts.
func fightGachaBountyBout(left, right *GachaAdventureDefense, rng *rand.Rand) (*GachaCompetitionBout, error) {
	bout, _, _, err := fightGachaCompetitionWithOptions(left, right, nil, nil, rng, gachaBountyRoundLimit, true, gachaBountyBattleTimeout)
	if err != nil {
		return bountyFallbackBout(left, right, rng), nil
	}
	return bout, nil
}

func bountyFallbackBout(left, right *GachaAdventureDefense, rng *rand.Rand) *GachaCompetitionBout {
	a, errA := gachaSquadUnits(left.state(), "ally", "a")
	b, errB := gachaSquadUnits(right.state(), "enemy", "e")
	hp := [2]int64{}
	power := [2]int64{}
	report := &GachaBattleReport{Version: 2, Waves: [][]GachaBattleUnit{{}}, Events: []GachaBattleEvent{}, Rounds: 0, TimedOut: true}
	if errA == nil {
		for _, u := range a {
			report.Allies = append(report.Allies, u.GachaBattleUnit)
			hp[0] += int64(max(0, u.MaxHP))
			power[0] += int64(gachaPowerRating(u).Total)
		}
	}
	if errB == nil {
		for _, u := range b {
			report.Waves[0] = append(report.Waves[0], u.GachaBattleUnit)
			hp[1] += int64(max(0, u.MaxHP))
			power[1] += int64(gachaPowerRating(u).Total)
		}
	}
	win, decision := false, "战斗异常兜底血量裁定"
	if hp[0] != hp[1] {
		win = hp[0] > hp[1]
	} else if power[0] != power[1] {
		win = power[0] > power[1]
		decision = "战斗异常兜底战力裁定"
	} else {
		win = rng.IntN(2) == 0
		decision = "战斗异常兜底等概率裁定"
	}
	report.Win = win
	report.AliveN = len(report.Allies)
	report.TotalN = len(report.Allies)
	report.Events = append(report.Events, GachaBattleEvent{
		Seq:       1,
		Round:     0,
		Kind:      "notice",
		SkillName: fmt.Sprintf("%s：%s获胜", decision, map[bool]string{true: "左方", false: "右方"}[win]),
		Targets:   []GachaBattleTarget{},
		Units:     []GachaBattleSnapshot{},
	})
	return &GachaCompetitionBout{Report: report, LeftWin: win, Decision: decision}
}

func fightGachaCompetitionWithOptions(left, right *GachaAdventureDefense, leftHP, rightHP map[string]GachaAdventureHealth, rng *rand.Rand, roundLimit int, hpFirst bool, timeout time.Duration) (*GachaCompetitionBout, map[string]GachaAdventureHealth, map[string]GachaAdventureHealth, error) {
	a, err := gachaSquadUnits(left.state(), "ally", "a")
	if err != nil {
		return nil, nil, nil, err
	}
	b, err := gachaSquadUnits(right.state(), "enemy", "e")
	if err != nil {
		return nil, nil, nil, err
	}
	maxHP := [2]int64{}
	for _, u := range a {
		maxHP[0] += int64(u.MaxHP)
	}
	for _, u := range b {
		maxHP[1] += int64(u.MaxHP)
	}
	restoreAdventureHealth(a, leftHP)
	restoreAdventureHealth(b, rightHP)
	for n, team := range [][]*gachaCombatUnit{a, b} {
		prior := []map[string]GachaAdventureHealth{leftHP, rightHP}[n]
		for _, u := range team {
			v := prior[u.GirlID]
			restoreChipCarry(u, v.ChipCarry)
			if v.RescueUsed {
				u.gemState().Rescued = true
			}
			if u.curio != nil {
				if v.CurioUses != nil {
					u.curio.Uses = maps.Clone(v.CurioUses)
				}
				u.curio.First = v.CurioFirst
				u.curio.Started = v.CurioStarted
			}
		}
	}
	report := &GachaBattleReport{Waves: [][]GachaBattleUnit{{}}, Events: []GachaBattleEvent{}}
	for _, u := range a {
		report.Allies = append(report.Allies, u.GachaBattleUnit)
	}
	for _, u := range b {
		report.Waves[0] = append(report.Waves[0], u.GachaBattleUnit)
	}
	combat := gachaCombat{allies: a, waves: [][]*gachaCombatUnit{b}, rng: rng, formula: gachaCatalog.Formula, report: report, pvp: true, roundLimit: roundLimit}
	combat.gemImmortalUsed, combat.chipTeamRescueUsed = map[string]bool{}, map[string]bool{}
	for n, team := range [][]*gachaCombatUnit{a, b} {
		prior := []map[string]GachaAdventureHealth{leftHP, rightHP}[n]
		for _, u := range team {
			v := prior[u.GirlID]
			combat.gemImmortalUsed[u.Side] = combat.gemImmortalUsed[u.Side] || v.TeamImmortalUsed
			combat.chipTeamRescueUsed[u.Side] = combat.chipTeamRescueUsed[u.Side] || v.TeamChipRescueUsed
		}
	}
	starRound := 60
	if roundLimit > 0 {
		starRound = roundLimit
	}
	if _, err := combat.runWithTimeout(starRound, timeout); err != nil {
		return nil, nil, nil, err
	}
	win, decision := report.Win, "击败对手"
	na, nb := len(gachaLivingUnits(a)), len(gachaLivingUnits(b))
	if report.TimedOut || na == 0 && nb == 0 {
		hp := [2]int64{}
		for _, u := range a {
			hp[0] += int64(max(0, u.HP))
		}
		for _, u := range b {
			hp[1] += int64(max(0, u.HP))
		}
		x := new(big.Int).Mul(big.NewInt(hp[0]), big.NewInt(maxHP[1]))
		y := new(big.Int).Mul(big.NewInt(hp[1]), big.NewInt(maxHP[0]))
		if hpFirst && x.Cmp(y) != 0 {
			win = x.Cmp(y) > 0
			decision = "超时剩余生命比例裁定"
		} else if hpFirst && hp[0] != hp[1] {
			win = hp[0] > hp[1]
			decision = "超时剩余生命总量裁定"
		} else if na != nb {
			win = na > nb
			decision = "存活人数裁定"
		} else if x.Cmp(y) != 0 {
			win = x.Cmp(y) > 0
			decision = "全队剩余生命比例裁定"
		} else {
			sides := map[string]int{}
			for _, u := range a {
				sides[u.UID] = 0
			}
			for _, u := range b {
				sides[u.UID] = 1
			}
			damage := [2]int64{}
			for _, event := range report.Events {
				for _, target := range event.Targets {
					if target.Cost {
						continue
					}
					if side, ok := sides[target.UID]; ok {
						damage[1-side] += int64(target.Damage + target.Absorbed)
						damage[side] += int64(target.Reflected)
					}
				}
			}
			if damage[0] != damage[1] {
				win = damage[0] > damage[1]
				decision = "有效伤害裁定"
			} else {
				win = rng.IntN(2) == 0
				decision = "全部相同时服务器等概率裁定"
			}
		}
		report.Events = append(report.Events, GachaBattleEvent{Seq: len(report.Events) + 1, Round: report.Rounds, Kind: "notice", SkillName: fmt.Sprintf("%s：%s获胜", decision, map[bool]string{true: "左方", false: "右方"}[win]), Targets: []GachaBattleTarget{}, Units: []GachaBattleSnapshot{}})
	}
	report.Win = win
	leftHP, rightHP = recordAdventureHealth(a, leftHP), recordAdventureHealth(b, rightHP)
	for n, team := range [][]*gachaCombatUnit{a, b} {
		health := []map[string]GachaAdventureHealth{leftHP, rightHP}[n]
		for _, u := range team {
			v := health[u.GirlID]
			v.ChipCarry = chipCarry(u)
			v.TeamImmortalUsed = combat.gemImmortalUsed[u.Side]
			v.TeamChipRescueUsed = combat.chipTeamRescueUsed[u.Side]
			v.RescueUsed = u.gem != nil && u.gem.Rescued || u.Joinery != nil && u.Joinery.RescueUsed
			if u.curio != nil {
				v.CurioUses = maps.Clone(u.curio.Uses)
				v.CurioFirst = u.curio.First
				v.CurioStarted = u.curio.Started
			}
			health[u.GirlID] = v
		}
	}
	return &GachaCompetitionBout{Report: report, LeftWin: win, Decision: decision}, leftHP, rightHP, nil
}
