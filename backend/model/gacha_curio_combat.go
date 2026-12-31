package model

import (
	"math"
	"slices"
)

type gachaCurioCombat struct {
	Item                  gachaCurio
	Bonus                 gachaGemBonus
	Uses                  map[int]int
	First                 bool
	Started               bool
	Borrowed, BorrowRound int
	TriggerRound          map[string]int
	Team                  *gachaCurioTeam
}
type gachaCurioTeam struct {
	Bonus          gachaGemBonus
	LastNormal     *gachaCombatUnit
	LastNormalMult float64
	Round          int
}

func (u *gachaCombatUnit) curioValue(key string) float64 {
	if u.curio == nil {
		return 0
	}
	return u.curio.Bonus[key]
}
func curioAwake(i gachaCurio) bool {
	return curioQuality(i.Quality) >= 7 && (gachaCurios.Templates[i.Template].Seal != "wax" || i.Open)
}
func curioEffectScale(i gachaCurio) float64 {
	q := curioQuality(i.Quality)
	if q < 7 {
		return 0
	}
	t := gachaCurios.Templates[i.Template]
	seal := 1.0
	if t.Handover {
		seal = 1.1
	}
	if t.Seal == "register" {
		seal = 1.15
	}
	if t.Seal == "wax" {
		seal = 1.6
	}
	board := 1.0
	if t.Annex {
		board = .8
	}
	return []float64{1, 1.25, 1.5}[q-7] * seal * board * (1 + .2*float64(i.Level-1)/149) * curioMilestone(i.Rank) * (1 + .03*float64((i.Rank/5+1)/2))
}
func curioCostScale(i gachaCurio) float64 {
	q := curioQuality(i.Quality)
	if q < 7 {
		return 0
	}
	floor := .15
	if q == 9 {
		floor = .1
	}
	board := 1.0
	if gachaCurios.Templates[i.Template].Annex {
		board = .7
	}
	return max(floor, []float64{1, .7, .5}[q-7]*board*math.Pow(.96, float64(i.Rank/10)))
}
func curioAdd(dst, src gachaGemBonus, factor float64) {
	for k, v := range src {
		dst[k] += v * factor
	}
}
func curioCap(b gachaGemBonus, growth ...gachaStarFactors) {
	f := gachaStarGrowth("", 0, 1, false)
	if len(growth) > 0 {
		f = growth[0]
	}
	for _, k := range []string{"hp", "atk", "def", "reduction"} {
		b[k] = min(f.cap(45), b[k])
	}
	b["cr"] = min(f.cap(20), b["cr"])
	b["spd"] = min(f.cap(60), b["spd"])
	b["leech"] = min(f.cap(30), b["leech"])
}

// Threshold quality is the Nth highest among actual equipped pieces, including
// duplicate templates; archive completeness requires distinct named members.
func curioTeamBonus(s *GachaGameState) gachaGemBonus {
	b := gachaGemBonus{}
	items := []gachaCurio{}
	for _, id := range s.Squad {
		if own := s.Girls[id]; own != nil {
			if i, ok := parseGachaCurio(own.Curio); ok {
				items = append(items, i)
			}
		}
	}
	threshold := func(group []gachaCurio, n int) int {
		qs := []int{}
		for _, i := range group {
			qs = append(qs, curioQuality(i.Quality))
		}
		slices.Sort(qs)
		if len(qs) < n {
			return -1
		}
		return qs[len(qs)-n]
	}
	add := func(group []gachaCurio, n int, bonus gachaGemBonus, archive bool) int {
		q := threshold(group, n)
		if q < 3 {
			return q
		}
		k := gachaCurios.Qualities[q].K
		if archive {
			k *= 1.25
		}
		curioAdd(b, bonus, k)
		return q
	}
	mechanism := func(q int) float64 {
		if q < 7 {
			return 0
		}
		return []float64{1, 1.3, 1.6}[q-7]
	}
	halls := map[string][]string{"stage": {"04", "09", "10", "15", "16", "19", "20"}, "forest": {"07", "14", "20"}, "sea": {"06", "11", "18"}, "wood": {"01", "17"}, "port": {"02", "08"}, "odd": {"03", "05", "12", "13"}}
	for _, hall := range []string{"stage", "forest", "sea", "wood", "port", "odd"} {
		members := halls[hall]
		group := []gachaCurio{}
		seen := map[string]bool{}
		for _, i := range items {
			if slices.Contains(members, i.Template) {
				group = append(group, i)
				seen[i.Template] = true
			}
		}
		// 20 is optional for stage/forest archive, and may contribute to both halls.
		required := members
		if hall == "stage" || hall == "forest" {
			required = members[:len(members)-1]
		}
		archive := true
		for _, id := range required {
			if !seen[id] {
				archive = false
			}
		}
		switch hall {
		case "stage":
			add(group, 2, gachaGemBonus{"rage_gain": 4}, archive)
			q := add(group, 3, gachaGemBonus{"atk": 3}, archive)
			if q >= 7 {
				b["repeat_every"] = 4
				b["repeat"] = 25 * mechanism(q)
			}
			q = add(group, 4, gachaGemBonus{"cd": 4}, archive)
			if q >= 7 {
				b["repeat_every"] = 3
				b["repeat"] = 25 * mechanism(q)
				b["repeat_buff"] = 6 * mechanism(q)
			}
		case "forest":
			add(group, 2, gachaGemBonus{"regen": 1.2}, archive)
			q := add(group, 3, gachaGemBonus{"hp": 4}, archive)
			b["forest_shield"] = 6 * mechanism(q)
		case "sea":
			add(group, 2, gachaGemBonus{"cr": 3}, archive)
			q := add(group, 3, gachaGemBonus{"half_damage": 8}, archive)
			b["sea_kill_rage"] = 5 * mechanism(q)
		case "wood":
			add(group, 2, gachaGemBonus{"def": 5, "shield": 3}, archive)
		case "port":
			add(group, 2, gachaGemBonus{"reduction": 2.5, "rage": 8}, archive)
		case "odd":
			add(group, 2, gachaGemBonus{"rage": 6}, archive)
			q := add(group, 3, gachaGemBonus{"spd": 3}, archive)
			b["enemy_atk_down"] = 5 * mechanism(q)
			q = add(group, 4, gachaGemBonus{"atk": 3, "hp": 3}, archive)
			if q >= 7 {
				b["first_boost"] = .25
			}
		}
	}
	// Stable automatic priority, at most two active protocols.
	active := 0
	for _, kind := range []string{"main", "annex", "public", "wax", "register"} {
		group := []gachaCurio{}
		for _, i := range items {
			t := gachaCurios.Templates[i.Template]
			if kind == "main" && !t.Annex || kind == "annex" && t.Annex || kind == t.Seal {
				group = append(group, i)
			}
		}
		n := 3
		if kind == "wax" || kind == "register" {
			n = 2
		}
		q := threshold(group, n)
		if q < 3 || active == 2 {
			continue
		}
		active++
		switch kind {
		case "main":
			add(group, 3, gachaGemBonus{"atk": 4}, false)
			add(group, 5, gachaGemBonus{"cd": 5}, false)
		case "annex":
			add(group, 3, gachaGemBonus{"hp": 5}, false)
			add(group, 5, gachaGemBonus{"spd": 3}, false)
		case "public":
			add(group, 3, gachaGemBonus{"hp": 3}, false)
			if q >= 7 {
				b["cost_cut"] = .1
			}
		case "wax":
			add(group, 2, gachaGemBonus{"atk": 3}, false)
			if q >= 7 {
				for _, i := range group {
					if i.Open {
						b["rage"] += 10
						break
					}
				}
			}
		case "register":
			add(group, 2, gachaGemBonus{"cr": 3}, false)
			if q >= 7 {
				b["register_boost"] = .1
			}
		}
	}
	q := curioQuality(s.CurioResonance)
	if s.CurioResonance == "" {
		for n := 9; n >= 3; n-- {
			if threshold(items, 2) >= n {
				q = n
				break
			}
		}
	}
	if q >= 3 {
		count := 0
		for _, i := range items {
			if curioQuality(i.Quality) >= q {
				count++
			}
		}
		k := gachaCurios.Qualities[q].K
		if count >= 2 {
			b["hp"] += 3 * k
		}
		if count >= 3 {
			b["atk"] += 3 * k
		}
		if count >= 4 {
			b["def"] += 3 * k
			b["cd"] += 4 * k
		}
	}
	for k, v := range b {
		if v == 0 {
			delete(b, k)
		}
	}
	return b
}
func curioEquippedBonus(own *GachaOwnedGirl, team gachaGemBonus, growth ...gachaStarFactors) (gachaGemBonus, gachaGemBonus) {
	flat, bonus := gachaGemBonus{}, gachaGemBonus{}
	factors := gachaStarGrowth("", 0, 1, false)
	if len(growth) > 0 {
		factors = growth[0]
	}
	curioAdd(bonus, team, 1)
	if i, ok := parseGachaCurio(own.Curio); ok {
		f, p := curioBonusesFor(i, own.previousEquipmentGrowth, own.previousRankGrowth)
		flat.add(f, factors.B)
		curioAdd(bonus, gachaStarBonus(p, factors.B), 1)
	}
	curioCap(bonus, factors)
	return flat, bonus
}
func applyGachaCurioCombat(u *gachaCombatUnit, own *GachaOwnedGirl, bonus gachaGemBonus, team *gachaCurioTeam) {
	i, _ := parseGachaCurio(own.Curio)
	if i.Template == "" && len(team.Bonus) == 0 {
		return
	}
	u.curio = &gachaCurioCombat{Item: i, Bonus: bonus, Uses: map[int]int{}, TriggerRound: map[string]int{}, Team: team}
	u.skillBoost += bonus["skill"] / 100
	u.healBoost += bonus["heal"] / 100
	u.lifeSteal = min(u.starFactors.cap(.3), u.lifeSteal+bonus["leech"]/100)
	u.counter += bonus["counter"] / 100
	u.Rage = min(100, u.Rage+gemBonusRound(bonus["rage"]))
	u.Shield += gemBonusRound(float64(u.MaxHP) * bonus["shield"] / 100)
}
func (b *gachaCombat) curioFoes(u *gachaCombatUnit) []*gachaCombatUnit {
	if u.Side == "enemy" {
		return b.allies
	}
	return b.waves[b.wave]
}
func (b *gachaCombat) curioShield(u *gachaCombatUnit, value float64) int {
	n := max(0, min(equipmentShieldAmount(u, float64(u.MaxHP)*min(40, value)/100), u.MaxHP*40/100-u.Shield))
	u.Shield += n
	return n
}
func (b *gachaCombat) curioEffect(u *gachaCombatUnit, e GachaCurioEffect, value float64) []GachaBattleTarget {
	targets := []*gachaCombatUnit{u}
	if e.Target == "enemy" || e.Target == "enemy_shield" || e.Target == "enemy_weak" {
		foes := gachaLivingUnits(b.curioFoes(u))
		v := gachaFormationTarget(u, foes)
		if e.Target == "enemy_weak" {
			v = joineryWeakest(foes)
		}
		if e.Target == "enemy_shield" {
			for _, foe := range foes {
				if v == nil || foe.Shield > v.Shield {
					v = foe
				}
			}
		}
		targets = nil
		if v != nil {
			targets = append(targets, v)
		}
	}
	if e.Target == "team" {
		targets = gachaLivingUnits(b.gemTeam(u))
	}
	if e.Target == "weak" {
		targets = nil
		if v := joineryWeakest(gachaLivingUnits(b.gemTeam(u))); v != nil {
			targets = append(targets, v)
		}
	}
	result := []GachaBattleTarget{}
	for _, v := range targets {
		hit := GachaBattleTarget{UID: v.UID}
		switch e.Kind {
		case "shield_strip":
			hit.ShieldRemoved = b.equipmentStripShield(v, value)
		case "heal_cut", "shield_cut", "counter_cut":
			b.equipmentCut(v, e.Kind, value, e.Turns)
		case "heal":
			hit.Heal = max(0, min(v.MaxHP-v.HP, equipmentHealingAmount(v, float64(v.MaxHP)*min(40, value)/100)))
			v.HP += hit.Heal
		case "shield":
			hit.Shield = b.curioShield(v, value)
		case "rage":
			hit.RageDelta = b.gemGainRage(v, gemBonusRound(value))
		case "atk":
			v.AtkUp = max(v.AtkUp, gemBonusRound(min(40, value)))
			v.AtkUpT = max(v.AtkUpT, e.Turns)
		case "def":
			v.DefUp = max(v.DefUp, gemBonusRound(min(40, value)))
			v.DefUpT = max(v.DefUpT, e.Turns)
		case "cleanse":
			b.chipCleanse(v)
		case "rescue":
			v.HP = max(1, gemBonusRound(float64(v.MaxHP)*min(40, value)/100))
			v.Alive = true
			v.gemState().Rescued = true
			hit.Rescued = true
			hit.HPSet = v.HP
		case "repeat":
			if target := gachaFormationTarget(u, gachaLivingUnits(b.curioFoes(u))); target != nil {
				derived, skill := b.curioDerived, u.activeSkill
				b.curioDerived = true
				u.activeSkill = nil // Copies cannot replay the original skill's debuffs or rage drain.
				hit = b.damageOptions(u, target, min(100, value)/100, 0, u.AtkType == "magic", 0, true, false)
				b.curioDerived, u.activeSkill = derived, skill
			}
		case "borrow":
			c := u.curio
			if c.BorrowRound != b.rounds {
				c.BorrowRound = b.rounds
				c.Borrowed = 0
			}
			amount := min(15-c.Borrowed, 100-u.Rage, gemBonusRound(value))
			for _, friend := range b.gemTeam(u) {
				if friend == u || !friend.Alive {
					continue
				}
				n := max(0, min(amount, friend.Rage))
				friend.Rage -= n
				u.Rage += n
				amount -= n
				c.Borrowed += n
				hit.RageDelta += n
				if amount == 0 {
					break
				}
			}
		}
		result = append(result, hit)
	}
	return result
}
func (b *gachaCombat) curioTrigger(u *gachaCombatUnit, trigger string) bool {
	c := u.curio
	if c == nil || b.curioDerived && trigger != "lethal" || !curioAwake(c.Item) || (!u.Alive && trigger != "lethal") {
		return false
	}
	if c.TriggerRound[trigger] == b.rounds+1 {
		return false
	} // Once per round per trigger, including multi-hit skills.
	i := c.Item
	t := gachaCurios.Templates[i.Template]
	q := curioQuality(i.Quality)
	effects := []int{}
	for n, e := range t.Effects {
		limit := e.Charges
		if limit > 0 && e.Kind != "rescue" {
			limit++
		}
		if q >= e.Tier && e.Trigger == trigger && (e.Every <= 1 || b.rounds%e.Every == 0) && (limit == 0 || c.Uses[n] < limit) {
			effects = append(effects, n)
		}
	}
	if len(effects) == 0 {
		return false
	}
	c.TriggerRound[trigger] = b.rounds + 1
	scale := curioEffectScale(i)
	if u.starFactors.B > 0 {
		scale *= u.starFactors.B
	}
	if !c.First {
		if q >= 8 {
			scale *= 1.5
		}
		scale *= 1 + c.Bonus["first_boost"]
	}
	if t.Seal == "register" {
		scale *= 1 + c.Bonus["register_boost"]
	}
	cost := t.Cost * curioCostScale(i) * (1 - c.Bonus["cost_cut"])
	if t.CostKind == "benefit_loss" {
		scale *= 1 - min(100, cost)/100
	}
	hits := []GachaBattleTarget{}
	for _, n := range effects {
		if !u.Alive && trigger != "lethal" {
			break
		}
		e := t.Effects[n]
		value := e.Value * scale
		if e.Tier == 9 {
			value *= 1.2
		}
		c.Uses[n]++
		hits = append(hits, b.curioEffect(u, e, value)...)
	}
	c.First = true
	if t.CostKind == "hp" {
		n := max(0, min(u.HP-1, gemBonusRound(float64(u.MaxHP)*cost/100)))
		u.HP -= n
		hits = append(hits, GachaBattleTarget{UID: u.UID, Damage: n, Cost: true})
	}
	if t.CostKind == "rage" {
		n := min(u.Rage, gemBonusRound(cost))
		u.Rage -= n
		hits = append(hits, GachaBattleTarget{UID: u.UID, RageDelta: -n})
	}
	b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: u.UID, SkillName: t.Name + " · 觉醒", Targets: hits})
	return true
}
func (b *gachaCombat) curioLethal(u *gachaCombatUnit) bool {
	if u.HP > 0 || u.gem != nil && u.gem.Rescued || u.Joinery != nil && u.Joinery.RescueUsed {
		return false
	}
	return b.curioTrigger(u, "lethal")
}
func (b *gachaCombat) curioRoundStart() {
	for _, team := range [][]*gachaCombatUnit{b.allies, b.waves[b.wave]} {
		for _, u := range team {
			if !u.Alive || u.curio == nil {
				continue
			}
			c := u.curio
			if !c.Started {
				c.Started = true
				b.curioTrigger(u, "start")
			}
			hits := b.curioEffect(u, GachaCurioEffect{Kind: "heal"}, c.Bonus["regen"])
			if b.rounds <= 9 && b.rounds%3 == 0 {
				hits = append(hits, b.curioEffect(u, GachaCurioEffect{Kind: "shield"}, c.Bonus["forest_shield"])...)
			}
			if c.Bonus["regen"] > 0 || c.Bonus["forest_shield"] > 0 && b.rounds <= 9 && b.rounds%3 == 0 {
				b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: u.UID, SkillName: "馆风 · 季候", Targets: hits})
			}
			shared := c.Team
			if shared != nil && shared.Round != b.rounds {
				shared.Round = b.rounds
				if b.rounds == 1 && c.Bonus["enemy_atk_down"] > 0 {
					for _, foe := range b.curioFoes(u) {
						if foe.Alive && b.chipDebuffAllowed(foe) {
							foe.curioAttackDown = min(40, c.Bonus["enemy_atk_down"])
						}
					}
				}
				if every := int(c.Bonus["repeat_every"]); every > 0 && b.rounds%every == 0 && shared.LastNormal != nil && shared.LastNormal.Alive {
					hits := b.curioEffect(shared.LastNormal, GachaCurioEffect{Kind: "repeat"}, c.Bonus["repeat"]*shared.LastNormalMult)
					for _, friend := range team {
						friend.curioNextNormal = c.Bonus["repeat_buff"]
					}
					b.record(GachaBattleEvent{Kind: "action", Wave: b.wave, Round: b.rounds, Src: shared.LastNormal.UID, Passive: true, SkillName: "馆风 · 重演", Targets: hits, DurationMS: 250})
				}
				for _, id := range []string{"08", "09", "20"} {
					pair := []*gachaCombatUnit{}
					for _, friend := range team {
						if friend.Alive && friend.curio != nil && friend.curio.Item.Template == id && curioAwake(friend.curio.Item) {
							pair = append(pair, friend)
						}
					}
					for n := 0; n+1 < len(pair); n += 2 {
						quality := min(curioQuality(pair[n].curio.Item.Quality), curioQuality(pair[n+1].curio.Item.Quality))
						for _, friend := range pair[n : n+2] {
							kind, value := "rage", 5.0
							if id == "09" {
								kind, value = "shield", 3
							}
							if id == "20" {
								kind, value = "heal", 2
							}
							hits := b.curioEffect(friend, GachaCurioEffect{Kind: kind}, value*gachaCurios.Qualities[quality].K*1.25)
							b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: friend.UID, SkillName: "奇物 · 双生", Targets: hits})
						}
					}
				}
			}
			b.curioTrigger(u, "round")
		}
	}
}
func (b *gachaCombat) curioAfterAction(u *gachaCombatUnit, event GachaBattleEvent) {
	if event.Skipped || !u.Alive {
		return
	}
	trigger := "normal"
	if event.Skill {
		trigger = "skill"
	} else {
		u.curioNextNormal = 0
		if u.curio != nil && u.curio.Team != nil {
			u.curio.Team.LastNormal = u
			u.curio.Team.LastNormalMult = 1
			if u.girl != nil && u.girl.Skills.Normal.Mult > 0 {
				u.curio.Team.LastNormalMult = u.girl.Skills.Normal.Mult
			}
		}
	}
	b.curioTrigger(u, trigger)
}
