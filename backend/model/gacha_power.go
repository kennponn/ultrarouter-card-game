package model

import "math"

// Versioned reference assessment, not a predicted win probability. Only final
// battle stats/effects enter this function: no levels, stars, gear or IV scores.
type GachaPowerRating struct {
	Chips      *GachaChipLedger `json:"chips,omitempty"`
	Total      int              `json:"total"`
	Offense    int              `json:"offense"`
	Survival   int              `json:"survival"`
	Initiative int              `json:"initiative"`
	Utility    int              `json:"utility"`
	Stats      GachaStats       `json:"stats"`
}

// Twelve own actions against a neutral reference: no incoming-hit rage, death,
// silence or extra turns. Casting consumes an action, so it cannot also generate
// normal-attack rage. XS039 has a separate peg/cooldown skill and ultimate.
func gachaPowerRotation(u *gachaCombatUnit) (normal, skill, ultimate float64) {
	rage, peg, cooldown := u.Rage, 2, 0
	for range 12 {
		cooldown = max(0, cooldown-1)
		if u.girl.CombatProfile == "joinery" {
			switch {
			case rage >= 100:
				ultimate++
				rage = min(100, u.castRefund)
				if peg == 3 {
					peg -= 2
				}
			case peg > 0 && cooldown == 0:
				skill++
				peg--
				cooldown = u.girl.Skills.Skill.Cooldown
			default:
				normal++
				rage = min(100, rage+u.girl.Skills.Normal.RageGain+u.rageBonus)
				peg = min(3, peg+1)
			}
		} else if rage >= gachaCatalog.Formula.RageMax {
			skill++
			rage = min(gachaCatalog.Formula.RageMax, u.castRefund)
		} else {
			normal++
			rage = min(gachaCatalog.Formula.RageMax, rage+gachaCatalog.Formula.RagePerNormal+u.rageBonus)
		}
	}
	return normal / 12, skill / 12, ultimate / 12
}

func gachaPowerTargets(target string) float64 {
	switch target {
	case "allEnemies", "team":
		return 3 // three living, useful recipients in the standard reference
	case "column":
		return 2
	default:
		return 1
	}
}

func gachaPowerRating(u *gachaCombatUnit) GachaPowerRating {
	clamp := func(x, lo, hi float64) float64 { return min(hi, max(lo, x)) }
	hp, atk, def := float64(max(1, u.MaxHP)), float64(max(1, u.Atk)), float64(max(0, u.Def))
	sa, sd := float64(max(1, u.SpAtk)), float64(max(0, u.SpDef))
	if u.SpAtk == 0 {
		sa = atk
	}
	if u.SpDef == 0 {
		sd = def
	}
	// 80% current attack channel, 20% secondary channel, fixed for all builds of
	// the same card. Defense uses a 50/50 physical/special reference opponent.
	attack := .8*atk + .2*sa
	if u.AtkType == "magic" {
		attack = .2*atk + .8*sa
	}
	crit := 1 + clamp(float64(u.CR), 0, 100)*max(0, float64(u.CD))/10000
	defK := float64(gachaCatalog.Formula.DefK + 60*gachaCatalog.Formula.DefLv)
	mitigation := .5*defK/(defK+def) + .5*defK/(defK+sd)
	ehp := (hp + float64(max(0, u.Shield))) / mitigation
	normal, rage, ultimate := u.girl.Skills.Normal, u.girl.Skills.Skill, u.girl.Skills.JoineryUltimate
	// Source profiles encode their actions in dedicated modules. Their ordinary
	// attack still uses 100%; a missing generic multiplier does not mean zero.
	if u.girl.CombatProfile != "" && normal.Mult == 0 {
		normal.Mult = 1
	}
	normalFraction, fraction, ultimateFraction := gachaPowerRotation(u)
	// Mult is the TOTAL multiplier, split across Hits by the combat engine.
	// Normal attacks always hit one enemy. Support skills do not deal damage.
	damageScale := func(skill GachaSkill) float64 {
		if skill.Target == "team" || skill.Target == "self" || skill.Target == "ally" {
			return 0
		}
		ignore := clamp(float64(skill.IgnoreDefPct)/100+skill.IgnoreSpDef, 0, 1)
		// Reference defense 200; normalize to an otherwise identical unpierced hit.
		pierce := (defK + 200) / (defK + 200*(1-ignore))
		return max(0, skill.Mult) * gachaPowerTargets(skill.Target) * pierce * (1 + max(0, skill.LowHPBonus)*.5)
	}
	rageScale := damageScale(rage)
	supportAttack, supportFraction := atk, fraction
	if u.girl.CombatProfile == "joinery" {
		// The small skill chooses rescue OR attack; reference uses 50% each.
		rageScale *= .5
		supportAttack, supportFraction = sa, fraction*.5
	}
	damage := attack * crit * (normalFraction*max(0, normal.Mult) + (fraction*rageScale+ultimateFraction*damageScale(ultimate))*max(0, 1+u.skillBoost))
	offense := 2.2 * damage
	survival := .35 * ehp
	// Speed determines initiative, not action count: a bounded 15% modifier.
	initiative := (offense + survival) * .15 * float64(max(0, u.Spd)) / float64(100+max(0, u.Spd))
	support := supportFraction * supportAttack * max(1, u.healBoost) * (max(0, rage.HealMult)*.7 + max(0, rage.ShieldMult+rage.LowHPShield*.5)*.5) * gachaPowerTargets(rage.Target)
	controlChance := 0.0
	if rage.StunChance > 0 {
		controlChance = clamp(rage.StunChance+float64(u.EHR-20)/200, 0, 1)
	}
	control := .12*controlChance*float64(min(3, max(1, rage.StunTurns))) + .06*clamp(float64(rage.Slow)/100, 0, 1)*float64(min(3, max(1, rage.SlowTurns)))
	control += .08 * clamp(float64(rage.DefBreak)/100, 0, 1) * float64(min(3, max(1, rage.DefBreakTurns)))
	buffs := .1*clamp(float64(rage.TeamAtkUp+rage.SelfDefUp)/100, 0, 1)*float64(min(3, max(1, rage.BuffTurns))) + .025*float64(min(3, max(0, rage.Cleanse)))
	if rage.ExtraTurn {
		buffs += .1
	}
	if rage.Taunt {
		buffs += .02
	}
	buffs += .04 * clamp(float64(rage.RageGain+rage.RageDrain)/float64(gachaCatalog.Formula.RageMax), 0, 1)
	effects := min(.3, fraction*(control+buffs)*gachaPowerTargets(rage.Target)) * (offense + survival)
	dot := 0.0
	if u.dotChance > 0 {
		dot = clamp(u.dotChance+float64(u.EHR-20)/200, 0, 1) * min(2000*max(0, u.dotPct), atk*max(0, u.dotCap))
	}
	if rage.DotPct > 0 {
		// Same status keeps the stronger damage, rather than stacking talent
		// and active-skill poison twice on the same reference recipient.
		dot = max(dot, fraction*gachaPowerTargets(rage.Target)*clamp(1+float64(u.EHR-20)/200, 0, 1)*min(2000*rage.DotPct, atk*max(0, rage.DotCap)))
	}
	reflection := supportFraction * supportAttack * max(1, u.healBoost) * max(0, rage.ShieldMult) * gachaPowerTargets(rage.Target) * clamp(rage.ShieldReflect, 0, 1) * .3
	utility := support + effects + dot + reflection + survival*.1*clamp(float64(u.Res), 0, 100)/100 + damage*min(.5, max(0, u.lifeSteal))*.5 + def*min(2, max(0, u.counter))*.3
	r := GachaPowerRating{Offense: int(math.Round(offense)), Survival: int(math.Round(survival)), Initiative: int(math.Round(initiative)), Utility: int(math.Round(utility)), Stats: GachaStats{HP: u.MaxHP, Atk: u.Atk, Def: u.Def, SpAtk: int(sa), SpDef: int(sd), Spd: u.Spd, CR: u.CR, CD: u.CD, EHR: u.EHR, Res: u.Res}}
	r.Total = r.Offense + r.Survival + r.Initiative + r.Utility
	return r
}

func refreshGachaPowerRatings(state *GachaGameState) error {
	state.CardPower = map[string]GachaPowerRating{}
	state.SquadPower = map[string]GachaPowerRating{}
	if len(state.Squad) > 0 {
		units, err := gachaSquadUnits(state, "ally", "a")
		if err != nil {
			return err
		}
		for _, unit := range units {
			rating := gachaPowerRating(unit)
			ledger := chipEquippedBonus(state.Girls[unit.GirlID], unit.starFactors.B)
			if len(ledger.Flat) > 0 {
				ledger.Bonus.add(chipTeamBonus(state), 1)
				rating.Chips = &ledger
			}
			state.SquadPower[unit.GirlID] = rating
		}
	}
	for id, own := range state.Girls {
		if !gachaCardOwned(own) {
			continue
		}
		solo := *state
		solo.Squad = []string{id}
		units, err := gachaSquadUnits(&solo, "ally", "a")
		if err != nil {
			return err
		}
		rating := gachaPowerRating(units[0])
		ledger := chipEquippedBonus(own, units[0].starFactors.B)
		if len(ledger.Flat) > 0 {
			ledger.Bonus.add(chipTeamBonus(&solo), 1)
			rating.Chips = &ledger
		}
		state.CardPower[id] = rating
	}
	return nil
}
