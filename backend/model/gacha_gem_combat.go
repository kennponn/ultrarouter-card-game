package model

import (
	"math"
	"slices"
)

type gachaGemBurn struct {
	Damage, Until                       int
	TickEnd                             bool
	Source, SourceSide                  string
	Leech, TargetHP, HealBlock, Explode float64
}
type gachaGemCombat struct {
	Bonus            gachaGemBonus
	Armor            int
	Hit              bool
	Rescued          bool
	Casts            int
	RefundRound      int
	CritRageRound    int
	ExtraRound       int
	ExtraCount       int
	MeteorRound      int
	Meteor           bool
	QueuedNormal     float64
	QueuedSkill      float64
	ActionNormal     float64
	ActionSkill      float64
	CritThisAction   bool
	Followup         bool
	StoredRage       int
	Vulnerable       float64
	VulnerableUntil  int
	Burns            []gachaGemBurn
	BurnBudgetRound  int
	BurnBudgetUsed   int
	BlastBudgetRound int
	BlastBudgetUsed  int
}

// Equipment wearers share one budget per target and combat round. Reserve it
// before resolving damage so deaths and recursive explosions cannot reuse it.
func (b *gachaCombat) equipmentBurnBudget(target *gachaCombatUnit, amount float64, explosion bool) int {
	state := target.gemState()
	round, used, percent := &state.BurnBudgetRound, &state.BurnBudgetUsed, 24
	if explosion {
		round, used, percent = &state.BlastBudgetRound, &state.BlastBudgetUsed, 12
	}
	if *round != b.rounds {
		*round, *used = b.rounds, 0
	}
	allowed := max(0, min(gemBonusRound(amount), target.MaxHP*percent/100-*used))
	*used += allowed
	return allowed
}

func (u *gachaCombatUnit) gemValue(key string) float64 {
	if u.gem == nil {
		return 0
	}
	return u.gem.Bonus[key]
}
func (u *gachaCombatUnit) gemState() *gachaGemCombat {
	if u.gem == nil {
		u.gem = &gachaGemCombat{Bonus: gachaGemBonus{}}
	}
	return u.gem
}
func (b *gachaCombat) addEquipmentBurn(target *gachaCombatUnit, burn gachaGemBurn, limit int) {
	if !target.Alive || limit <= 0 || !b.chipDebuffAllowed(target) {
		return
	}
	state := target.gemState()
	wasBurning := len(state.Burns) > 0
	count, oldest := 0, -1
	for index, existing := range state.Burns {
		if existing.TickEnd != burn.TickEnd {
			continue
		}
		count++
		if oldest < 0 || existing.Until < state.Burns[oldest].Until {
			oldest = index
		}
	}
	if count < limit {
		state.Burns = append(state.Burns, burn)
	} else {
		state.Burns[oldest] = burn
	}
	b.joineryNewDebuff(target, wasBurning)
}
func applyGachaGemCombat(u *gachaCombatUnit, bonus gachaGemBonus) {
	if len(bonus) == 0 {
		return
	}
	u.gem = &gachaGemCombat{Bonus: bonus}
	u.skillBoost += bonus["skill"] / 100
	u.healBoost += bonus["heal"] / 100
	u.lifeSteal = min(u.starFactors.cap(.30), u.lifeSteal+bonus["leech"]/100)
	u.counter = min(u.starFactors.cap(1.50), u.counter+bonus["counter"]/100)
	u.Rage = min(100, u.Rage+gemBonusRound(bonus["rage"]))
	u.Shield = min(u.MaxHP*40/100, u.Shield+gemBonusRound(float64(u.MaxHP)*bonus["shield"]/100))
}
func (b *gachaCombat) gemTeam(u *gachaCombatUnit) []*gachaCombatUnit {
	if u.Side == "enemy" {
		if b.wave < 0 || b.wave >= len(b.waves) {
			return nil
		}
		return b.waves[b.wave]
	}
	return b.allies
}
func (b *gachaCombat) gemGainRage(u *gachaCombatUnit, n int) int {
	if n <= 0 || !u.Alive {
		return 0
	}
	bonus := u.gemValue("rage_gain") + u.curioValue("rage_gain")
	if b.rounds == 1 {
		bonus += u.chipValue("first_rage_gain")
	}
	if u.chip != nil && u.chip.GainRound != b.rounds {
		u.chip.GainRound = b.rounds
		n += gemBonusRound(u.chipValue("first_round_gain"))
	}
	if u.Rage < 30 {
		bonus += u.gemValue("low_rage_gain")
	}
	if u.Shield > 0 {
		bonus += u.gemValue("shield_rage_gain")
	}
	n = gemBonusRound(float64(n) * (1 + bonus/100))
	actual := min(100-u.Rage, n)
	u.Rage += actual
	if u.gemValue("rage_store") > 0 {
		u.gem.StoredRage = min(100, u.gem.StoredRage+gemBonusRound(float64(n-actual)*min(100, u.gemValue("rage_store"))/100))
	}
	return actual
}
func (b *gachaCombat) gemSpeed(u *gachaCombatUnit) float64 {
	bonus := 0.0
	if b.rounds == 1 {
		bonus = min(u.starFactors.cap(60), u.gemValue("first_speed"))
	}
	bonus += float64(min(5, b.rounds))*u.chipValue("speed_stack5") + float64(min(10, b.rounds))*u.chipValue("speed_stack10")
	if u.chip != nil && u.chip.NextSpeedRound == b.rounds {
		bonus += u.chip.NextSpeed
	}
	return float64(u.Spd*(100-u.Slow)) * (1 + min(u.starFactors.cap(60), bonus)/100)
}
func (b *gachaCombat) gemReduction(u *gachaCombatUnit) float64 {
	bonus := u.gemValue("reduction") + u.curioValue("reduction") + b.chipGuard(u)
	if u.Shield > 0 {
		bonus += u.gemValue("shield_reduction")
	}
	if u.gem != nil && !u.gem.Hit {
		bonus += u.gemValue("first_guard")
	}
	weak := joineryWeakest(gachaLivingUnits(b.gemTeam(u)))
	if weak == u {
		for _, friend := range b.gemTeam(u) {
			if friend.Alive {
				bonus += friend.gemValue("ally_guard")
			}
		}
	}
	return 1 - min(u.starFactors.cap(45), max(0, bonus))/100
}
func (b *gachaCombat) gemLethal(u *gachaCombatUnit) bool {
	if u.HP > 0 || u.gem != nil && u.gem.Rescued || u.Joinery != nil && u.Joinery.RescueUsed {
		return false
	}
	if b.gemImmortalUsed == nil {
		b.gemImmortalUsed = map[string]bool{}
	}
	if b.gemImmortalUsed[u.Side] {
		return false
	}
	shield := 0.0
	for _, friend := range b.gemTeam(u) {
		if friend.Alive {
			shield = max(shield, friend.gemValue("immortal"))
		}
	}
	if shield <= 0 {
		return b.chipLethal(u)
	}
	b.gemImmortalUsed[u.Side] = true
	u.gemState().Rescued = true
	u.HP = 1
	u.Alive = true
	added := equipmentShieldAmount(u, float64(u.MaxHP)*shield/100)
	u.Shield += added
	b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: u.UID, SkillName: "不灭", Targets: []GachaBattleTarget{{UID: u.UID, Rescued: true, HPSet: 1, Shield: added}}})
	return true
}
func (b *gachaCombat) gemRoundStart() {
	units := append(append([]*gachaCombatUnit{}, b.allies...), b.waves[b.wave]...)
	for _, u := range units {
		if !u.Alive || u.gem == nil {
			continue
		}
		g := u.gem
		if g.VulnerableUntil < b.rounds {
			g.Vulnerable = 0
		}
		aliveBurns := []gachaGemBurn{}
		for _, burn := range g.Burns {
			if burn.Until >= b.rounds {
				aliveBurns = append(aliveBurns, burn)
			}
		}
		g.Burns = aliveBurns
		for _, burn := range slices.Clone(g.Burns) {
			if !u.Alive || burn.TickEnd {
				continue
			}
			allowed := b.equipmentBurnBudget(u, float64(burn.Damage)+float64(u.MaxHP)*burn.TargetHP/100, false)
			if allowed == 0 {
				continue
			}
			damage := min(u.HP, gemBonusRound(float64(allowed)*b.joineryReduction(u)))
			u.HP -= damage
			rescued := b.joineryLethal(u)
			u.Alive = u.HP > 0
			hit := GachaBattleTarget{UID: u.UID, Damage: damage, Rescued: rescued}
			if rescued {
				hit.HPSet = u.HP
			}
			b.record(GachaBattleEvent{Kind: "ailment", Wave: b.wave, Round: b.rounds, Src: burn.Source, SkillName: "星阵灼烧", Targets: []GachaBattleTarget{hit}})
			b.chipCheckTeamRescue(u)
			if !u.Alive {
				b.chipBurnExplosion(u)
			}
		}
		g.Burns = slices.DeleteFunc(g.Burns, func(burn gachaGemBurn) bool { return !burn.TickEnd && burn.Until <= b.rounds })
		if !u.Alive {
			continue
		}
		stored := g.StoredRage
		g.StoredRage = 0
		u.Rage = min(100, u.Rage+stored)
		rage := b.gemGainRage(u, gemBonusRound(u.gemValue("round_rage")))
		heal := min(u.MaxHP-u.HP, equipmentHealingAmount(u, float64(u.MaxHP)*u.gemValue("regen")/100))
		u.HP += heal
		shield := max(0, min(u.MaxHP*15/100-u.Shield, equipmentShieldAmount(u, float64(u.MaxHP)*u.gemValue("round_shield")/100)))
		u.Shield += shield
		if heal > 0 || shield > 0 || rage > 0 || stored > 0 {
			b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: u.UID, SkillName: "宝石回响", Targets: []GachaBattleTarget{{UID: u.UID, Heal: heal, Shield: shield, RageDelta: rage}}})
		}
		if u.gemValue("ally_shield") > 0 {
			weak := joineryWeakest(gachaLivingUnits(b.gemTeam(u)))
			if weak != nil {
				n := equipmentShieldAmount(weak, float64(weak.MaxHP)*u.gemValue("ally_shield")/100)
				weak.Shield += n
				b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: u.UID, SkillName: "长青庇护", Targets: []GachaBattleTarget{{UID: weak.UID, Shield: n}}})
			}
		}
	}
}
func (b *gachaCombat) gemBeforeAction(u *gachaCombatUnit) {
	if u.gem == nil {
		return
	}
	g := u.gem
	g.CritThisAction = false
	g.ActionNormal, g.ActionSkill = g.QueuedNormal, g.QueuedSkill
	if g.Meteor {
		g.ActionNormal += u.gemValue("meteor")
	}
}
func (b *gachaCombat) gemDamageMultiplier(src, dst *gachaCombatUnit, skill bool) float64 {
	bonus := 0.0
	if dst.HP*100 < dst.MaxHP*30 {
		bonus += src.gemValue("execute")
		if skill {
			bonus += src.gemValue("execute_skill")
		}
	}
	if src.HP*2 < src.MaxHP {
		bonus += src.gemValue("low_damage") + src.gemValue("low_atk")
	}
	if dst.gem != nil {
		bonus += dst.gem.Vulnerable
	}
	if skill {
		if dst.HP*10 >= dst.MaxHP*7 {
			bonus += src.gemValue("high_skill")
		}
		if b.rounds == 1 {
			bonus += src.gemValue("first_skill")
		}
		if src.gem != nil {
			bonus += src.gem.ActionSkill
			if src.gem.Casts == 0 {
				bonus += src.gemValue("first_cast")
			}
		}
	}
	return 1 + bonus/100
}
func (b *gachaCombat) gemLifeSteal(src *gachaCombatUnit, crit bool) float64 {
	bonus := src.lifeSteal
	if crit {
		bonus += src.gemValue("crit_leech") / 100
		if src.chipValue("double_crit_leech") > 0 {
			bonus *= 2
		}
	}
	if src.HP*2 < src.MaxHP {
		bonus += src.gemValue("low_leech") / 100
		if src.gemValue("low_double_leech") > 0 {
			bonus *= 2
		}
	}
	if src.gem != nil || src.starFactors.Omega > 0 || src.starFactors.Tier > 0 {
		bonus = min(src.starFactors.cap(.3), bonus)
	}
	return bonus
}
func (b *gachaCombat) gemAfterHit(src, dst *gachaCombatUnit, hit *GachaBattleTarget, skill bool, hadShield bool) {
	if hit.Blocked || hit.Damage+hit.Absorbed == 0 {
		return
	}
	if dst.gem != nil {
		dst.gem.Hit = true
		if dst.gemValue("armor_stack") > 0 {
			dst.gem.Armor = min(5, dst.gem.Armor+1)
		}
		if dst.Alive {
			b.gemGainRage(dst, gemBonusRound(dst.gemValue("hit_rage")))
			if hadShield && dst.Shield == 0 && dst.gemValue("shield_break") > 0 {
				n := min(dst.MaxHP-dst.HP, equipmentHealingAmount(dst, float64(dst.MaxHP)*dst.gemValue("shield_break")/100))
				dst.HP += n
				hit.Heal += n
			}
		}
	}
	if src.gem == nil || !src.Alive || src.gem.Followup {
		return
	}
	g := src.gem
	if hit.Crit {
		g.CritThisAction = true
		g.QueuedNormal = max(g.QueuedNormal, src.gemValue("crit_follow"))
		g.QueuedSkill = max(g.QueuedSkill, src.gemValue("crit_next_skill"))
		b.gemGainRage(src, gemBonusRound(src.gemValue("crit_rage")))
		if g.CritRageRound != b.rounds {
			b.gemGainRage(src, gemBonusRound(src.gemValue("crit_round_rage")))
			g.CritRageRound = b.rounds
		}
		if dst.Alive && src.gemValue("vulnerable") > 0 && b.chipDebuffAllowed(dst) {
			other := dst.gemState()
			wasActive := other.Vulnerable > 0 && other.VulnerableUntil >= b.rounds
			other.Vulnerable = max(other.Vulnerable, src.gemValue("vulnerable"))
			other.VulnerableUntil = max(other.VulnerableUntil, b.rounds+2)
			b.joineryNewDebuff(dst, wasActive)
		}
	}
	if skill && dst.Alive && src.gemValue("burn") > 0 {
		burn := gachaGemBurn{Damage: gemBonusRound(src.effectiveAttack() * src.gemValue("burn") / 100), Until: b.rounds + 3, Source: src.UID, SourceSide: src.Side}
		b.addEquipmentBurn(dst, burn, 2)
	}
	if !dst.Alive {
		b.gemGainRage(src, gemBonusRound(src.gemValue("kill_rage")))
		n := min(src.MaxHP-src.HP, equipmentHealingAmount(src, float64(src.MaxHP)*src.gemValue("kill_heal")/100))
		src.HP += n
		hit.SelfHeal += n
		if skill {
			b.gemGainRage(src, gemBonusRound(src.gemValue("skill_kill_rage")))
			if src.gemValue("skill_kill_atk") > 0 {
				src.AtkUp = max(src.AtkUp, gemBonusRound(src.gemValue("skill_kill_atk")))
				src.AtkUpT = max(src.AtkUpT, 3)
			}
		}
	}
}
func (b *gachaCombat) gemSupport(src, dst *gachaCombatUnit, heal int, result *GachaBattleTarget) {
	if src.chip != nil && src.chip.RepeatScale > 0 {
		heal = gemBonusRound(float64(heal) * src.chip.RepeatScale)
	}
	bonus := dst.chipValue("heal_received")
	if dst == joineryWeakest(gachaLivingUnits(b.gemTeam(src))) {
		bonus += src.chipValue("weak_support")
	}
	heal = equipmentHealingAmount(dst, float64(heal)*(1+bonus/100))
	if dst.HP*2 < dst.MaxHP {
		heal = gemBonusRound(float64(heal) * (1 + dst.gemValue("low_heal")/100))
	}
	actual := min(dst.MaxHP-dst.HP, heal)
	result.Heal += actual
	dst.HP += actual
	rate := min(100, src.gemValue("overflow"))
	cap := src.gemValue("overflow_cap")
	if cap <= 0 {
		cap = 15
	}
	if rate > 0 && heal > actual {
		shield := max(0, min(gemBonusRound(float64(dst.MaxHP)*cap/100)-dst.Shield, equipmentShieldAmount(dst, float64(heal-actual)*rate/100)))
		dst.Shield += shield
		result.Shield += shield
	}
	if src.gemValue("heal_cleanse") > 0 && heal > 0 {
		b.chipCleanse(dst)
	}
	b.chipSupport(src, dst, heal, result)
}
func (b *gachaCombat) gemAfterAction(u *gachaCombatUnit, event GachaBattleEvent) {
	if u.gem == nil || !u.Alive || event.Skipped {
		return
	}
	g := u.gem
	foes := b.waves[b.wave]
	if u.Side == "enemy" {
		foes = b.allies
	}
	target := gachaFormationTarget(u, gachaLivingUnits(foes))
	extra := 0.0
	if event.Skill {
		if !g.CritThisAction {
			g.QueuedSkill = 0
		}
		if g.Casts == 0 {
			b.gemGainRage(u, gemBonusRound(u.gemValue("first_refund")))
		}
		g.Casts++
		if g.RefundRound != b.rounds {
			g.RefundRound = b.rounds
			b.gemGainRage(u, gemBonusRound(u.gemValue("cast_refund")))
			if u.gemValue("cast_team_shield") > 0 {
				targets := []GachaBattleTarget{}
				for _, friend := range gachaLivingUnits(b.gemTeam(u)) {
					shield := equipmentShieldAmount(friend, float64(friend.MaxHP)*u.gemValue("cast_team_shield")/100)
					friend.Shield += shield
					targets = append(targets, GachaBattleTarget{UID: friend.UID, Shield: shield})
				}
				b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: u.UID, SkillName: "命轨庇护", Targets: targets})
			}
		}
		extra = u.gemValue("starfall")
	} else {
		extra = u.gemValue("normal_extra") + g.ActionNormal
		if !g.CritThisAction {
			g.QueuedNormal = 0
		}
		b.gemGainRage(u, gemBonusRound(u.gemValue("normal_rage")))
		if u.gemValue("wind_rage") > 0 && b.rng.Float64() < .15 {
			b.gemGainRage(u, max(1, gemBonusRound(u.gemValue("wind_rage"))))
		}
		if g.Meteor {
			b.gemGainRage(u, gemBonusRound(u.gemValue("meteor_rage")))
			g.Meteor = false
		}
		if g.ExtraRound != b.rounds && g.ExtraCount < 4 && u.gemValue("extra_normal") > 0 {
			extra += u.gemValue("extra_normal")
			g.ExtraCount++
			g.ExtraRound = b.rounds
		}
	}
	if g.MeteorRound != b.rounds && u.gemValue("meteor") > 0 {
		g.MeteorRound = b.rounds
		g.Meteor = true
	}
	// Refunds and bonus rage must be represented even when there is no extra
	// attack or team shield; otherwise a final action's replay ends stale.
	b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: u.UID, SkillName: "宝石回响", Targets: []GachaBattleTarget{}})
	if target != nil && extra > 0 {
		g.Followup = true
		hit := b.damageOptions(u, target, extra/100, 0, u.AtkType == "magic", 0, true, false)
		g.Followup = false
		b.record(GachaBattleEvent{Kind: "action", Wave: b.wave, Round: b.rounds, Src: u.UID, Passive: true, SkillName: "宝石追击", Targets: []GachaBattleTarget{hit}, DurationMS: 250})
	}
	for _, hit := range event.Targets {
		if !u.Alive || !hit.Crit || u.gemValue("crit_scorch") <= 0 || b.rng.Float64() >= .25 {
			continue
		}
		for _, foe := range foes {
			if foe.UID == hit.UID && foe.Alive {
				g.Followup = true
				effect := b.damageOptions(u, foe, u.gemValue("crit_scorch")/100, 0, u.AtkType == "magic", 0, true, false)
				g.Followup = false
				b.record(GachaBattleEvent{Kind: "action", Wave: b.wave, Round: b.rounds, Src: u.UID, Passive: true, SkillName: "曜日灼痕", Targets: []GachaBattleTarget{effect}, DurationMS: 250})
			}
		}
	}
}

func gemArmorMultiplier(u *gachaCombatUnit) float64 {
	if u.gem == nil {
		return 1
	}
	return 1 + float64(u.gem.Armor)*u.gemValue("armor_stack")/100
}
func gemCritMultiplier(src, dst *gachaCombatUnit, skill bool) float64 {
	cd := float64(src.CD)
	if skill {
		cd += src.gemValue("skill_cd")
	}
	guard := min(100, max(0, dst.gemValue("crit_reduce")+dst.curioValue("crit_reduce")))
	return 1 + math.Max(0, cd)/100*(1-guard/100)
}
