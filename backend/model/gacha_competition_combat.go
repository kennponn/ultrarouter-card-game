package model

import (
	"fmt"
	"maps"
	"math/big"
	"math/rand/v2"
	"time"
)

const (
	gachaCompetitionRoundLimit = 20
	gachaBountyBattleTimeout   = 6 * time.Second
)

type GachaCompetitionBout struct {
	Report   *GachaBattleReport `json:"report"`
	LeftWin  bool               `json:"left_win"`
	Decision string             `json:"decision"`
}

// Both sides enter with their original full-team HP denominator, including
// already fallen members. Carry HP is optional and belongs to the caller.
func fightGachaCompetition(left, right *GachaAdventureDefense, leftHP, rightHP map[string]GachaAdventureHealth, rng *rand.Rand) (*GachaCompetitionBout, map[string]GachaAdventureHealth, map[string]GachaAdventureHealth, error) {
	return fightGachaCompetitionWithOptions(left, right, leftHP, rightHP, rng, false, 25*time.Second)
}

// Only a completed simulation can decide a bout. A busy or failed worker
// leaves the tournament transaction free to retry the same seeded match.
func fightGachaBountyBout(left, right *GachaAdventureDefense, rng *rand.Rand) (*GachaCompetitionBout, error) {
	bout, _, _, err := fightGachaCompetitionWithOptions(left, right, nil, nil, rng, true, gachaBountyBattleTimeout)
	return bout, err
}

func competitionHealth(team []*gachaCombatUnit) (remaining, maximum int64) {
	for _, u := range team {
		remaining += int64(max(0, u.HP))
		maximum += int64(u.MaxHP)
	}
	return
}

// Compare fractions exactly. Full teams include fallen members and the
// denominator is captured before carry, temporary forms or combat buffs.
func compareCompetitionHP(left, leftMax, right, rightMax int64) int {
	x := new(big.Int).Mul(big.NewInt(left), big.NewInt(rightMax))
	y := new(big.Int).Mul(big.NewInt(right), big.NewInt(leftMax))
	return x.Cmp(y)
}

func competitionNotice(report *GachaBattleReport, decision string) {
	winner := "右方"
	if report.Win {
		winner = "左方"
	}
	report.Events = append(report.Events, GachaBattleEvent{
		Seq: len(report.Events) + 1, Round: report.Rounds, Kind: "notice",
		SkillName: fmt.Sprintf("%s：%s获胜", decision, winner),
		Targets:   []GachaBattleTarget{}, Units: []GachaBattleSnapshot{},
	})
}

func fightGachaCompetitionWithOptions(left, right *GachaAdventureDefense, leftHP, rightHP map[string]GachaAdventureHealth, rng *rand.Rand, bounty bool, timeout time.Duration) (*GachaCompetitionBout, map[string]GachaAdventureHealth, map[string]GachaAdventureHealth, error) {
	a, err := gachaSquadUnits(left.state(), "ally", "a")
	if err != nil {
		return nil, nil, nil, err
	}
	b, err := gachaSquadUnits(right.state(), "enemy", "e")
	if err != nil {
		return nil, nil, nil, err
	}
	_, leftMax := competitionHealth(a)
	_, rightMax := competitionHealth(b)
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
	combat := gachaCombat{allies: a, waves: [][]*gachaCombatUnit{b}, rng: rng, formula: gachaCatalog.Formula, report: report, pvp: true, roundLimit: gachaCompetitionRoundLimit}
	combat.gemImmortalUsed, combat.chipTeamRescueUsed = map[string]bool{}, map[string]bool{}
	for n, team := range [][]*gachaCombatUnit{a, b} {
		prior := []map[string]GachaAdventureHealth{leftHP, rightHP}[n]
		for _, u := range team {
			v := prior[u.GirlID]
			combat.gemImmortalUsed[u.Side] = combat.gemImmortalUsed[u.Side] || v.TeamImmortalUsed
			combat.chipTeamRescueUsed[u.Side] = combat.chipTeamRescueUsed[u.Side] || v.TeamChipRescueUsed
		}
	}
	if _, err := combat.runWithTimeout(gachaCompetitionRoundLimit, timeout); err != nil {
		return nil, nil, nil, err
	}
	win, decision := report.Win, "击败对手"
	na, nb := len(gachaLivingUnits(a)), len(gachaLivingUnits(b))
	if report.TimedOut || na == 0 && nb == 0 {
		leftHPNow, _ := competitionHealth(a)
		rightHPNow, _ := competitionHealth(b)
		if cmp := compareCompetitionHP(leftHPNow, leftMax, rightHPNow, rightMax); cmp != 0 {
			win = cmp > 0
			decision = "超时剩余生命比例裁定"
		} else if bounty && leftHPNow != rightHPNow {
			win = leftHPNow > rightHPNow
			decision = "超时剩余生命总量裁定"
		} else if na != nb {
			win = na > nb
			decision = "存活人数裁定"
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
		report.Win = win
		competitionNotice(report, decision)
	}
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
