package model

import (
	"math"
	"slices"
)

// Only match-scoped limits cross a guild-war bout. Round-local buffs restart.
type GachaChipCarry struct {
	Hits          int  `json:"hits"`
	Actions       int  `json:"actions"`
	Casts         int  `json:"casts"`
	Crits         int  `json:"crits"`
	ShieldUses    int  `json:"shield_uses"`
	BrokenUses    int  `json:"broken_uses"`
	Reset40       int  `json:"reset40"`
	Reset50       int  `json:"reset50"`
	ExtraNormals  int  `json:"extra_normals"`
	ExtraAction   bool `json:"extra_action"`
	GemCasts      int  `json:"gem_casts"`
	GemHit        bool `json:"gem_hit"`
	GemExtraCount int  `json:"gem_extra_count"`
}

func chipCarry(u *gachaCombatUnit) *GachaChipCarry {
	if u.chip == nil && u.gem == nil {
		return nil
	}
	v := &GachaChipCarry{}
	if c := u.chip; c != nil {
		v.Hits, v.Actions, v.Casts, v.Crits = c.Hits, c.Actions, c.Casts, c.Crits
		v.ShieldUses, v.BrokenUses, v.Reset40, v.Reset50 = c.ShieldUses, c.BrokenUses, c.Reset40, c.Reset50
		v.ExtraNormals, v.ExtraAction = c.ExtraNormals, c.ExtraAction
	}
	if g := u.gem; g != nil {
		v.GemCasts, v.GemHit, v.GemExtraCount = g.Casts, g.Hit, g.ExtraCount
	}
	return v
}
func restoreChipCarry(u *gachaCombatUnit, v *GachaChipCarry) {
	if v == nil {
		return
	}
	if c := u.chip; c != nil {
		c.Hits, c.Actions, c.Casts, c.Crits = v.Hits, v.Actions, v.Casts, v.Crits
		c.ShieldUses, c.BrokenUses, c.Reset40, c.Reset50 = v.ShieldUses, v.BrokenUses, v.Reset40, v.Reset50
		c.ExtraNormals, c.ExtraAction = v.ExtraNormals, v.ExtraAction
	}
	if g := u.gem; g != nil {
		g.Casts, g.Hit, g.ExtraCount = v.GemCasts, v.GemHit, v.GemExtraCount
	}
}

// Per-battle counters never enter inventory identities or permanent card state.
type gachaChipCombat struct {
	Bonus                                                                                     gachaGemBonus
	HealedGuardUntil                                                                          int
	HealedGuard                                                                               float64
	RageBefore, NextSpeedRound                                                                int
	ExtraNormals, PulseRound, BurnBoostRound, RepeatRound                                     int
	BurnBoost, PulseReady, ActionPulse                                                        float64
	ActionNormalCrit                                                                          bool
	RepeatScale                                                                               float64
	NextSpeed                                                                                 float64
	Hits, RoundHits, Actions, Casts, Crits, ShieldUses, BrokenUses, Reset40, Reset50          int
	LastCast, ExtraRound, SupportRound, SupportCount, AllyCritRound, AllyCritCount, GainRound int
	LastSkillKill, LastCrit, LastSkillCrit, LastRoundCast                                     int
	NormalCrit, CounterPending                                                                bool
	NextDamage, ActionDamage                                                                  float64
	ExtraAction, Derived                                                                      bool
}

func (u *gachaCombatUnit) chipValue(key string) float64 {
	if u.chip == nil {
		return 0
	}
	return u.chip.Bonus[key]
}
func chipTeamBonus(state *GachaGameState) gachaGemBonus {
	result := gachaGemBonus{}
	for _, id := range state.Squad {
		own := state.Girls[id]
		if own == nil {
			continue
		}
		v := chipEquippedBonus(own, state.starFactors(id, own).B).Bonus
		for _, k := range []string{"atk", "hp", "defense", "spd"} {
			result[map[string]string{"atk": "atk", "hp": "hp", "defense": "def", "spd": "spd"}[k]] += v["team_"+k]
			if k != "spd" {
				result[map[string]string{"atk": "atk", "hp": "hp", "defense": "def"}[k]] += v["team_all"]
			}
		}
		for _, k := range []string{"rage", "rage_gain", "first_speed", "first_guard", "damage", "reduction", "first_action", "heal_received"} {
			result[k] += v["team_"+k]
		}
	}
	for k, v := range result {
		if v == 0 {
			delete(result, k)
		}
	}
	return result
}
func applyChipCombat(u *gachaCombatUnit, bonus gachaGemBonus) {
	if len(bonus) == 0 {
		return
	}
	u.chip = &gachaChipCombat{Bonus: bonus}
	// General effects share the existing capped combat evaluator. Conditional
	// effects and limited uses are evaluated below, never multiplied as stats.
	keys := []string{"skill", "heal", "leech", "counter", "rage", "shield", "rage_gain", "reduction", "pierce", "first_speed", "first_guard", "execute", "low_double_leech", "normal_extra", "normal_rage", "crit_rage", "crit_round_rage", "crit_overflow", "crit_follow", "crit_next_skill", "rage_store", "overflow", "overflow_cap", "shield_reduction", "shield_break", "shield_counter", "regen", "ally_shield", "heal_cleanse", "kill_rage", "kill_heal", "first_cast", "first_refund", "cast_refund", "immortal", "wind_rage", "vulnerable"}
	g := u.gemState()
	for _, k := range keys {
		g.Bonus[k] += bonus[k]
	}
	g.Bonus["first_skill"] += bonus["first_skill"]
	u.skillBoost += bonus["skill"] / 100
	u.healBoost += bonus["heal"] / 100
	u.lifeSteal = min(u.starFactors.cap(.3), u.lifeSteal+bonus["leech"]/100)
	u.counter = min(u.starFactors.cap(1.5), u.counter+bonus["counter"]/100)
	u.Rage = min(100, u.Rage+gemBonusRound(bonus["rage"]))
	u.Shield = min(u.MaxHP*40/100, u.Shield+gemBonusRound(float64(u.MaxHP)*bonus["shield"]/100))
}
func (b *gachaCombat) chipShield(u *gachaCombatUnit, percent float64) int {
	n := max(0, min(u.MaxHP*40/100-u.Shield, equipmentShieldAmount(u, float64(u.MaxHP)*percent/100)))
	u.Shield += n
	return n
}
func (b *gachaCombat) chipRoundStart() {
	for _, u := range append(append([]*gachaCombatUnit{}, b.allies...), b.waves[b.wave]...) {
		if !u.Alive || u.chip == nil {
			continue
		}
		c := u.chip
		c.RoundHits = 0
		if b.rounds%3 == 0 && c.PulseRound != b.rounds {
			c.PulseRound = b.rounds
			c.PulseReady = max(c.PulseReady, u.chipValue("pulse"))
		}
		team := gachaLivingUnits(b.gemTeam(u))
		targets := []GachaBattleTarget{}
		rage := 0.0
		if u.Rage < 30 {
			rage += u.chipValue("low30_rage")
		}
		if u.Rage < 50 {
			rage += u.chipValue("low50_rage")
		}
		if rage > 0 {
			n := b.gemGainRage(u, gemBonusRound(rage))
			targets = append(targets, GachaBattleTarget{UID: u.UID, RageDelta: n})
		}
		weak := joineryWeakest(team)
		if weak != nil && u.chipValue("weak_heal") > 0 {
			n := min(weak.MaxHP-weak.HP, equipmentHealingAmount(weak, float64(weak.MaxHP)*u.chipValue("weak_heal")/100))
			weak.HP += n
			if u.chipValue("weak_cleanse") > 0 {
				b.chipCleanse(weak)
			}
			targets = append(targets, GachaBattleTarget{UID: weak.UID, Heal: n})
		}
		if weak != nil && u.chipValue("share_regen") > 0 {
			n := min(weak.MaxHP-weak.HP, equipmentHealingAmount(weak, float64(u.MaxHP)*u.chipValue("regen")/100*u.chipValue("share_regen")/100))
			weak.HP += n
			targets = append(targets, GachaBattleTarget{UID: weak.UID, Heal: n})
		}
		if b.rounds%3 == 0 && u.chipValue("period_team_shield") > 0 {
			for _, v := range team {
				targets = append(targets, GachaBattleTarget{UID: v.UID, Shield: b.chipShield(v, u.chipValue("period_team_shield"))})
			}
		}
		if len(team) > 0 {
			low := team[0]
			for _, v := range team {
				if v.Rage < low.Rage {
					low = v
				}
			}
			if u.chipValue("weak_rage") > 0 {
				n := b.gemGainRage(low, gemBonusRound(u.chipValue("weak_rage")))
				targets = append(targets, GachaBattleTarget{UID: low.UID, RageDelta: n})
				low.chipState().NextDamage += u.chipValue("weak_next_damage")
			}
			if u.chipValue("random_rage") > 0 || u.chipValue("random_next_damage") > 0 {
				v := team[b.rng.IntN(len(team))]
				n := b.gemGainRage(v, gemBonusRound(u.chipValue("random_rage")))
				v.chipState().NextDamage += u.chipValue("random_next_damage")
				targets = append(targets, GachaBattleTarget{UID: v.UID, RageDelta: n})
			}
			if u.chipValue("team_next_damage") > 0 {
				for _, v := range team {
					v.chipState().NextDamage += u.chipValue("team_next_damage")
				}
			}
		}
		if len(targets) > 0 {
			b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: u.UID, SkillName: "芯片协议", Targets: targets})
		}
	}
}
func (u *gachaCombatUnit) chipState() *gachaChipCombat {
	if u.chip == nil {
		u.chip = &gachaChipCombat{Bonus: gachaGemBonus{}}
	}
	return u.chip
}
func (b *gachaCombat) chipCleanse(u *gachaCombatUnit) {
	if u.Joinery != nil {
		b.joineryCleanse(u, 1)
	} else if u.DotT > 0 {
		u.DotT, u.Dot, u.PoisonLayers = 0, 0, 0
	} else if u.StunT > 0 {
		u.StunT = 0
	} else if u.SilenceT > 0 {
		u.SilenceT = 0
	} else if u.DefBreakT > 0 {
		u.DefBreakT, u.DefBreak = 0, 0
	} else if u.SlowT > 0 {
		u.SlowT, u.Slow = 0, 0
	} else {
		b.cleanseEquipmentDebuff(u)
	}
}

func (b *gachaCombat) cleanseEquipmentDebuff(u *gachaCombatUnit) bool {
	for _, pair := range [][2]*int{{&u.HealCut, &u.HealCutT}, {&u.ShieldCut, &u.ShieldCutT}, {&u.CounterCut, &u.CounterCutT}} {
		if *pair[1] > 0 {
			*pair[0], *pair[1] = 0, 0
			return true
		}
	}
	if u.gem != nil && len(u.gem.Burns) > 0 {
		u.gem.Burns = u.gem.Burns[1:]
		return true
	}
	if u.gem != nil && u.gem.Vulnerable > 0 && u.gem.VulnerableUntil >= b.rounds {
		u.gem.Vulnerable, u.gem.VulnerableUntil = 0, 0
		return true
	}
	if u.curioAttackDown > 0 && b.rounds <= 2 {
		u.curioAttackDown = 0
		return true
	}
	return false
}
func (b *gachaCombat) chipBeforeAction(u *gachaCombatUnit) {
	if u.chip != nil {
		u.chip.RageBefore = u.Rage
		u.chip.ActionDamage, u.chip.NextDamage = u.chip.NextDamage, 0
		u.chip.ActionPulse = u.chip.PulseReady
		u.chip.ActionNormalCrit = u.chip.NormalCrit
	}
}
func (b *gachaCombat) chipCrit(src, dst *gachaCombatUnit, skill bool, rate float64) float64 {
	if src.chip == nil {
		return rate
	}
	c := src.chip
	if skill && c.Casts == 0 && src.chipValue("first_cast_crit") > 0 || !skill && c.ActionNormalCrit {
		return 100
	}
	if c.Actions == 0 {
		rate += src.chipValue("first_crit")
	}
	if dst.Shield > 0 || dst.HP*10 > dst.MaxHP*7 {
		rate += src.chipValue("conditional_crit")
	}
	return rate
}
func (b *gachaCombat) chipDamage(src, dst *gachaCombatUnit, skill, crit bool) float64 {
	bonus := src.chipValue("damage")
	if src.chip != nil {
		c := src.chip
		bonus += c.ActionDamage
		if c.Actions == 0 {
			bonus += src.chipValue("first_action")
		}
		if dst.Shield > 0 {
			bonus += src.chipValue("shield_damage")
		}
		if src.Spd > dst.Spd {
			bonus += src.chipValue("faster_damage")
			if skill {
				bonus += src.chipValue("faster_skill")
			}
		}
		if skill {
			bonus += c.ActionPulse
			if c.LastCast == b.rounds-1 {
				bonus += src.chipValue("successive_skill")
			}
			if c.LastCast != b.rounds {
				bonus += src.chipValue("round_first_skill")
			}
			if c.RageBefore > 80 {
				bonus += src.chipValue("charged_skill")
			}
		}
	}
	if dst.gem != nil && len(dst.gem.Burns) > 0 {
		bonus += src.chipValue("burn_damage")
		if skill {
			bonus += src.chipValue("burn_skill")
		}
	}
	for _, v := range b.gemTeam(src) {
		if v.Alive && v.Shield > 0 {
			bonus += v.chipValue("shield_team_atk")
		}
	}
	reduction := 0.0
	if skill {
		reduction += dst.chipValue("skill_guard")
	}
	if crit {
		reduction += dst.chipValue("crit_guard")
	}
	if dst.Shield > 0 {
		reduction += dst.chipValue("shield_absorb")
	}
	base := b.gemReduction(dst)
	return (1 + bonus/100) * min(1, max(.55, base-reduction/100)/base)
}
func (b *gachaCombat) chipExtra(src, dst *gachaCombatUnit, percent float64, power float64) {
	if percent <= 0 || dst == nil || !dst.Alive || !src.Alive || src.chip != nil && src.chip.Derived {
		return
	}
	c := src.chipState()
	g := src.gemState()
	priorDerived, priorFollowup, priorSkill := c.Derived, g.Followup, src.activeSkill
	c.Derived, g.Followup, src.activeSkill = true, true, nil
	defer func() { c.Derived, g.Followup, src.activeSkill = priorDerived, priorFollowup, priorSkill }()
	hit := b.damageOptions(src, dst, percent/100, 0, src.AtkType == "magic", power, true, false)
	b.record(GachaBattleEvent{Kind: "action", Wave: b.wave, Round: b.rounds, Src: src.UID, Passive: true, SkillName: "芯片追击", Targets: []GachaBattleTarget{hit}, DurationMS: 250})
}
func (b *gachaCombat) chipAfterHit(src, dst *gachaCombatUnit, hit *GachaBattleTarget, skill, hadShield bool) {
	if hit.Blocked || hit.Damage+hit.Absorbed == 0 {
		return
	}
	if dst.chip != nil && dst.Alive {
		c := dst.chip
		broken := hadShield && dst.Shield == 0
		c.Hits++
		c.RoundHits++
		c.CounterPending = true
		if c.Hits%3 == 0 && c.ShieldUses < 3 && dst.chipValue("hit_shield") > 0 {
			c.ShieldUses++
			hit.Shield += b.chipShield(dst, dst.chipValue("hit_shield"))
		}
		if broken {
			if c.BrokenUses < 2 && dst.chipValue("broken_new_shield") > 0 {
				c.BrokenUses++
				hit.Shield += b.chipShield(dst, dst.chipValue("broken_new_shield"))
			}
			reflected := min(src.HP, gemBonusRound(float64(dst.MaxHP)*dst.chipValue("broken_counter")/100*b.joineryReduction(src)*equipmentCounterMultiplier(dst)))
			src.HP -= reflected
			hit.Reflected += reflected
			b.joineryLethal(src)
			src.Alive = src.HP > 0
		}
	}
	if src.chip == nil || !src.Alive || src.chip.Derived {
		return
	}
	c := src.chip
	if hit.Crit {
		c.Crits++
		if boost := src.chipValue("crit_burn_boost"); boost > 0 {
			other := dst.chipState()
			other.BurnBoostRound, other.BurnBoost = b.rounds, max(other.BurnBoost, boost)
		}
		if c.Crits%2 == 0 {
			b.gemGainRage(src, gemBonusRound(src.chipValue("every2crit_rage")))
		}
		if src.chipValue("crit_next_normal") > 0 {
			c.NormalCrit = true
		}
		if dst.Alive {
			other := dst.gemState()
			for _, v := range []struct {
				key   string
				turns int
			}{{"vulnerable_short", 1}, {"vulnerable3", 3}} {
				if n := src.chipValue(v.key); n > 0 && b.chipDebuffAllowed(dst) {
					wasActive := other.Vulnerable > 0 && other.VulnerableUntil >= b.rounds
					other.Vulnerable = max(other.Vulnerable, n)
					other.VulnerableUntil = max(other.VulnerableUntil, b.rounds+v.turns)
					b.joineryNewDebuff(dst, wasActive)
				}
			}
		}
		extra := src.chipValue("crit_extra")
		if c.LastCrit != b.rounds {
			c.LastCrit = b.rounds
			extra += src.chipValue("round_crit_extra")
		}
		if skill && c.LastSkillCrit != b.rounds {
			c.LastSkillCrit = b.rounds
			extra += src.chipValue("skill_crit_extra")
			b.gemGainRage(src, gemBonusRound(src.chipValue("skill_crit_rage")))
		}
		b.chipExtra(src, dst, extra, 0)
		for _, v := range b.gemTeam(src) {
			if v == src || !v.Alive || v.chip == nil {
				continue
			}
			other := v.chip
			if other.AllyCritRound != b.rounds {
				other.AllyCritRound, other.AllyCritCount = b.rounds, 0
			}
			if other.AllyCritCount < 2 && v.chipValue("ally_crit_rage") > 0 {
				other.AllyCritCount++
				b.gemGainRage(v, 1)
			}
		}
	}
	if dst.Alive && skill && src.chipValue("burn") > 0 {
		layers := max(2, int(src.chipValue("burn_layers")))
		damage := gemBonusRound(src.effectiveAttack() * min(200, src.chipValue("burn")*(1+src.chipValue("burn_power")/100)) / 100)
		burn := gachaGemBurn{Damage: damage, Until: b.rounds + 2 + int(src.chipValue("burn_duration")), TickEnd: true, Source: src.UID, SourceSide: src.Side, Leech: src.chipValue("burn_leech"), TargetHP: src.chipValue("burn_target_hp"), HealBlock: src.chipValue("burn_heal_block"), Explode: src.chipValue("burn_explode")}
		b.addEquipmentBurn(dst, burn, layers)
	}
	if !skill && dst.gem != nil && len(dst.gem.Burns) > 0 {
		total := 0
		for _, v := range dst.gem.Burns {
			total += v.Damage
		}
		if dst.chip != nil && dst.chip.BurnBoostRound == b.rounds {
			total = gemBonusRound(float64(total) * (1 + dst.chip.BurnBoost/100))
		}
		b.chipExtra(src, dst, src.chipValue("burn_repeat"), float64(total))
	}
	if !dst.Alive {
		if skill && c.LastSkillKill != b.rounds {
			c.LastSkillKill = b.rounds
			b.gemGainRage(src, gemBonusRound(src.chipValue("skill_kill_once_rage")))
		}
		if skill && src.chipValue("kill_splash") > 0 {
			for _, v := range b.chipFoes(src) {
				if v.Alive {
					b.chipExtra(src, v, src.chipValue("kill_splash"), 0)
				}
			}
		}
		b.chipBurnExplosion(dst)
	}
}
func (b *gachaCombat) chipFoes(u *gachaCombatUnit) []*gachaCombatUnit {
	if u.Side == "enemy" {
		return b.allies
	}
	return b.waves[b.wave]
}
func (b *gachaCombat) chipAfterAction(u *gachaCombatUnit, e GachaBattleEvent) {
	if u.chip == nil || !u.Alive || e.Skipped {
		return
	}
	c := u.chip
	c.Actions++
	foes := gachaLivingUnits(b.chipFoes(u))
	target := gachaFormationTarget(u, foes)
	if e.Skill {
		c.PulseReady, c.ActionPulse = 0, 0
		c.Casts++
		if b.rounds%4 == 0 {
			b.gemGainRage(u, gemBonusRound(u.chipValue("four_cast_rage")))
			for _, v := range b.gemTeam(u) {
				if v.Alive {
					v.chipState().NextSpeedRound = b.rounds + 1
					v.chip.NextSpeed = u.chipValue("next_team_speed")
				}
			}
		}
		if c.Reset40 < int(u.chipValue("cast_reset40")) {
			c.Reset40++
			u.Rage = max(u.Rage, 40)
		}
		if c.Reset50 < int(u.chipValue("cast_reset50")) {
			c.Reset50++
			u.Rage = max(u.Rage, 50)
		}
		for _, v := range b.gemTeam(u) {
			b.gemGainRage(v, gemBonusRound(u.chipValue("team_cast_rage")))
		}
		extra := 0.0
		if c.Casts == 1 {
			extra += u.chipValue("first_cast_extra")
		}
		if c.LastRoundCast != b.rounds {
			c.LastRoundCast = b.rounds
			extra += u.chipValue("round_cast_extra")
		}
		b.chipExtra(u, target, extra, 0)
		if c.RepeatRound != b.rounds && u.chipValue("repeat_skill") > 0 && u.girl != nil {
			c.RepeatRound = b.rounds
			b.chipRepeatSkill(u, e)
		}
		c.LastCast = b.rounds
		if !c.ExtraAction && u.chipValue("extra_action") > 0 {
			c.ExtraAction = true
			b.act(u)
		}
	} else {
		if c.CounterPending {
			b.chipExtra(u, target, u.chipValue("hit_normal_defense"), float64(u.Def))
			c.CounterPending = false
		}
		if c.ExtraRound != b.rounds && c.ExtraNormals < int(max(4, u.chipValue("extra_normal_limit"))) && u.chipValue("extra_normal") > 0 {
			c.ExtraRound = b.rounds
			c.ExtraNormals++
			b.chipExtra(u, target, u.chipValue("extra_normal"), 0)
		}
	}
	b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: u.UID, SkillName: "芯片回路", Targets: []GachaBattleTarget{}})
}
func (b *gachaCombat) chipSupport(src, dst *gachaCombatUnit, heal int, result *GachaBattleTarget) {
	if src.chip == nil {
		return
	}
	c := src.chip
	if heal > 0 && src.chipValue("healed_guard") > 0 {
		dst.chipState().HealedGuardUntil = b.rounds
		dst.chip.HealedGuard = src.chipValue("healed_guard")
	}
	if c.SupportRound != b.rounds {
		c.SupportRound, c.SupportCount = b.rounds, 0
	}
	if c.SupportCount < 2 && (heal > 0 || result.Shield > 0) && src.chipValue("support_rage") > 0 {
		c.SupportCount++
		result.RageDelta += b.gemGainRage(dst, gemBonusRound(src.chipValue("support_rage")))
	}
	if src.chipValue("second_heal") > 0 && heal > 0 {
		team := gachaLivingUnits(b.gemTeam(src))
		slices.SortStableFunc(team, func(a, d *gachaCombatUnit) int { return a.HP*d.MaxHP - d.HP*a.MaxHP })
		if len(team) > 1 {
			v := team[1]
			n := min(v.MaxHP-v.HP, equipmentHealingAmount(v, float64(heal)*src.chipValue("second_heal")/100))
			v.HP += n
			b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: src.UID, SkillName: "共生", Targets: []GachaBattleTarget{{UID: v.UID, Heal: n}}})
		}
	}
}
func (b *gachaCombat) chipLethal(u *gachaCombatUnit) bool {
	if u.HP > 0 || u.gem != nil && u.gem.Rescued || u.Joinery != nil && u.Joinery.RescueUsed || b.gemImmortalUsed[u.Side] {
		return false
	}
	heal := 0.0
	retainOne := false
	for _, v := range b.gemTeam(u) {
		if v.Alive {
			heal = max(heal, v.chipValue("rescue_heal"))
			retainOne = retainOne || v.chipValue("rescue_one") > 0
		}
	}
	if heal <= 0 && !retainOne {
		return false
	}
	if b.gemImmortalUsed == nil {
		b.gemImmortalUsed = map[string]bool{}
	}
	b.gemImmortalUsed[u.Side] = true
	u.gemState().Rescued = true
	u.HP = max(1, gemBonusRound(float64(u.MaxHP)*heal/100))
	u.Alive = true
	b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: u.UID, SkillName: "生命之环", Targets: []GachaBattleTarget{{UID: u.UID, Rescued: true, HPSet: u.HP}}})
	return true
}
func (b *gachaCombat) chipGuard(u *gachaCombatUnit) float64 {
	value := 0.0
	if u.HP*10 < u.MaxHP*3 {
		value += u.chipValue("low_guard")
	}
	if b.rounds == 1 {
		value += u.chipValue("first_round_guard")
	}
	if u.chip != nil {
		if u.chip.HealedGuardUntil >= b.rounds {
			value += u.chip.HealedGuard
		}
		value += float64(min(6, u.chip.RoundHits))*u.chipValue("hit_guard") + float64(min(10, u.chip.Hits))*u.chipValue("rock_guard")
	}
	for _, v := range b.gemTeam(u) {
		if v.Alive && v.Shield > 0 {
			value += v.chipValue("shield_team_reduction")
		}
	}
	return value
}
func chipBurnHealMultiplier(u *gachaCombatUnit) float64 {
	block := 0.0
	if u.HealCutT > 0 {
		block = float64(min(80, max(0, u.HealCut)))
	}
	if u.gem != nil {
		for _, v := range u.gem.Burns {
			block = max(block, v.HealBlock)
		}
	}
	return math.Max(.2, 1-block/100)
}

func equipmentHealingAmount(target *gachaCombatUnit, amount float64) int {
	heal := max(0, gemBonusRound(amount*chipBurnHealMultiplier(target)))
	if target.DotT > 0 {
		heal /= 2
	}
	return heal
}

func (b *gachaCombat) chipDebuffAllowed(u *gachaCombatUnit) bool {
	return u.chipValue("debuff_immune") <= 0 || b.rng.Float64()*100 >= min(100, u.chipValue("debuff_immune"))
}

// Repeat the actual skill/variant through its original resolver. It is a derived
// cast, so it neither spends rage/pegs nor recursively triggers another repeat.
func (b *gachaCombat) chipRepeatSkill(u *gachaCombatUnit, original GachaBattleEvent) {
	team, foes := gachaLivingUnits(b.gemTeam(u)), gachaLivingUnits(b.chipFoes(u))
	if !u.Alive || len(foes) == 0 {
		return
	}
	c, g := u.chipState(), u.gemState()
	oldDerived, oldFollow := c.Derived, g.Followup
	c.Derived, g.Followup, c.RepeatScale = true, true, u.chipValue("repeat_skill")/100
	defer func() { c.Derived, g.Followup, c.RepeatScale = oldDerived, oldFollow, 0 }()
	var event GachaBattleEvent
	if u.girl.CombatProfile == "joinery" {
		event = b.castJoinery(u, team, foes, &original)
	} else {
		event = b.castStandardSkill(u, team, foes, u.girl.Skills.Skill)
	}
	event.Passive = true
	event.SkillName += " · 太初追加"
	b.record(event)
}

func (b *gachaCombat) chipBurnSource(burn gachaGemBurn) *gachaCombatUnit {
	for _, u := range append(append([]*gachaCombatUnit{}, b.allies...), b.waves[b.wave]...) {
		if u.UID == burn.Source && u.Side == burn.SourceSide {
			return u
		}
	}
	return nil
}
func (b *gachaCombat) chipBurnRoundEnd() {
	for _, target := range append(append([]*gachaCombatUnit{}, b.allies...), b.waves[b.wave]...) {
		if !target.Alive || target.gem == nil {
			continue
		}
		for _, burn := range slices.Clone(target.gem.Burns) {
			if !target.Alive || !burn.TickEnd || burn.Until < b.rounds {
				continue
			}
			raw := float64(burn.Damage) + float64(target.MaxHP)*burn.TargetHP/100
			if target.chip != nil && target.chip.BurnBoostRound == b.rounds {
				raw *= 1 + target.chip.BurnBoost/100
			}
			allowed := b.equipmentBurnBudget(target, raw, false)
			if allowed == 0 {
				continue
			}
			damage := min(target.HP, gemBonusRound(float64(allowed)*b.joineryReduction(target)))
			target.HP -= damage
			rescued := b.joineryLethal(target)
			target.Alive = target.HP > 0
			hit := GachaBattleTarget{UID: target.UID, Damage: damage, Rescued: rescued}
			if rescued {
				hit.HPSet = target.HP
			}
			source := b.chipBurnSource(burn)
			hits := []GachaBattleTarget{hit}
			if source != nil && source.Alive && burn.Leech > 0 {
				heal := min(source.MaxHP-source.HP, equipmentHealingAmount(source, float64(damage)*min(100, burn.Leech)/100))
				source.HP += heal
				hits = append(hits, GachaBattleTarget{UID: source.UID, Heal: heal})
			}
			b.record(GachaBattleEvent{Kind: "ailment", Wave: b.wave, Round: b.rounds, Src: burn.Source, SkillName: "芯片灼烧", Targets: hits})
			b.chipCheckTeamRescue(target)
			if !target.Alive {
				b.chipBurnExplosion(target)
			}
		}
		target.gem.Burns = slices.DeleteFunc(target.gem.Burns, func(v gachaGemBurn) bool { return v.TickEnd && v.Until <= b.rounds })
	}
}
func (b *gachaCombat) chipBurnExplosion(target *gachaCombatUnit) {
	if target.Alive || target.gem == nil {
		return
	}
	burns := target.gem.Burns
	target.gem.Burns = nil // Clear before recursion; each fallen unit explodes once.
	for _, burn := range burns {
		source := b.chipBurnSource(burn)
		if source == nil || burn.Explode <= 0 {
			continue
		}
		total := (float64(burn.Damage) + float64(target.MaxHP)*burn.TargetHP/100) * float64(max(0, burn.Until-b.rounds+1)) * burn.Explode / 100
		for _, foe := range b.chipFoes(source) {
			if !foe.Alive {
				continue
			}
			allowed := b.equipmentBurnBudget(foe, total, true)
			if allowed == 0 {
				continue
			}
			damage := min(foe.HP, gemBonusRound(float64(allowed)*b.joineryReduction(foe)))
			foe.HP -= damage
			rescued := b.joineryLethal(foe)
			foe.Alive = foe.HP > 0
			hit := GachaBattleTarget{UID: foe.UID, Damage: damage, Rescued: rescued}
			if rescued {
				hit.HPSet = foe.HP
			}
			b.record(GachaBattleEvent{Kind: "ailment", Wave: b.wave, Round: b.rounds, Src: source.UID, SkillName: "熔毁", Targets: []GachaBattleTarget{hit}})
			b.chipCheckTeamRescue(foe)
			if !foe.Alive {
				b.chipBurnExplosion(foe)
			}
		}
	}
}

// The threshold uses the original team maximum, including fallen members.
// Rescue heals living members and cannot revive a unit killed by the hit.
func (b *gachaCombat) chipCheckTeamRescue(target *gachaCombatUnit) {
	if b.chipTeamRescueUsed[target.Side] {
		return
	}
	team := b.gemTeam(target)
	hp, maximum := 0, 0
	var owner *gachaCombatUnit
	for _, u := range team {
		maximum += u.MaxHP
		if u.Alive {
			hp += u.HP
		}
		if u.Alive && u.chipValue("team_low_rescue") > 0 && (owner == nil || u.chipValue("team_low_rescue") > owner.chipValue("team_low_rescue")) {
			owner = u
		}
	}
	if owner == nil || maximum == 0 || hp*10 >= maximum*3 {
		return
	}
	if b.chipTeamRescueUsed == nil {
		b.chipTeamRescueUsed = map[string]bool{}
	}
	b.chipTeamRescueUsed[target.Side] = true
	hits := []GachaBattleTarget{}
	for _, u := range team {
		if !u.Alive {
			continue
		}
		heal := min(u.MaxHP-u.HP, equipmentHealingAmount(u, float64(u.MaxHP)*owner.chipValue("team_low_rescue")/100))
		u.HP += heal
		hits = append(hits, GachaBattleTarget{UID: u.UID, Heal: heal, Shield: b.chipShield(u, owner.chipValue("team_low_shield"))})
	}
	b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: owner.UID, SkillName: "天启", Targets: hits})
}
