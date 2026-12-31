package model

import (
	"hash/fnv"
	"math"
	"slices"
	"strconv"
)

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
	ehp := (hp+float64(max(0, u.Shield)))*(2-mitigation) + 2*(def+sd)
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
	points := func(value float64) int {
		return int(math.Round(30000 * math.Log1p(value/15000)))
	}
	r := GachaPowerRating{Offense: points(offense), Survival: points(survival), Initiative: points(initiative), Utility: points(utility), Stats: GachaStats{HP: u.MaxHP, Atk: u.Atk, Def: u.Def, SpAtk: int(sa), SpDef: int(sd), Spd: u.Spd, CR: u.CR, CD: u.CD, EHR: u.EHR, Res: u.Res}}
	r.Total = r.Offense + r.Survival + r.Initiative + r.Utility
	return r
}

func refreshGachaPowerRatings(state *GachaGameState) error {
	state.CardPower = map[string]GachaPowerRating{}
	state.SquadPower = map[string]GachaPowerRating{}
	if err := refreshGachaSquadPower(state); err != nil {
		return err
	}
	recomputed := 0
	for id, own := range state.Girls {
		if !gachaCardOwned(own) {
			continue
		}
		rating, err := computeSingleGachaCardPower(state, id, own)
		if err != nil {
			return err
		}
		state.CardPower[id] = rating
		recomputed++
	}
	state.lastPowerRecomputed = recomputed
	state.ClearPowerDirty()
	state.powerGlobalHash = gachaGlobalPowerHash(state)
	state.powerHashSet = true
	return nil
}

func refreshGachaSquadPower(state *GachaGameState) error {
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
	return nil
}

func computeSingleGachaCardPower(state *GachaGameState, id string, own *GachaOwnedGirl) (GachaPowerRating, error) {
	solo := *state
	solo.Squad = []string{id}
	units, err := gachaSquadUnits(&solo, "ally", "a")
	if err != nil {
		return GachaPowerRating{}, err
	}
	rating := gachaPowerRating(units[0])
	ledger := chipEquippedBonus(own, units[0].starFactors.B)
	if len(ledger.Flat) > 0 {
		ledger.Bonus.add(chipTeamBonus(&solo), 1)
		rating.Chips = &ledger
	}
	return rating, nil
}

func (s *GachaGameState) MarkGirlPowerDirty(id string) {
	if s == nil || id == "" {
		return
	}
	if s.dirtyPowerGirls == nil {
		s.dirtyPowerGirls = map[string]struct{}{}
	}
	s.dirtyPowerGirls[id] = struct{}{}
}

func (s *GachaGameState) MarkAllPowerDirty() {
	if s == nil {
		return
	}
	s.powerDirtyAll = true
}

func (s *GachaGameState) MarkSquadPowerDirty() {
	if s == nil {
		return
	}
	s.squadPowerDirty = true
}

func (s *GachaGameState) HasPowerDirty() bool {
	if s == nil {
		return false
	}
	return s.powerDirtyAll || s.squadPowerDirty || len(s.dirtyPowerGirls) > 0
}

func (s *GachaGameState) ClearPowerDirty() {
	if s == nil {
		return
	}
	s.powerDirtyAll = false
	s.squadPowerDirty = false
	if len(s.dirtyPowerGirls) > 0 {
		clear(s.dirtyPowerGirls)
	}
}

func (s *GachaGameState) LastPowerRecomputedCount() int {
	if s == nil {
		return 0
	}
	return s.lastPowerRecomputed
}

func gachaGlobalPowerHash(state *GachaGameState) uint64 {
	hasher := fnv.New64a()
	writeStr := func(v string) {
		_, _ = hasher.Write([]byte(v))
		_, _ = hasher.Write([]byte{0})
	}
	writeInt := func(v int) {
		writeStr(strconv.Itoa(v))
	}
	writeBool := func(v bool) {
		if v {
			_, _ = hasher.Write([]byte{1})
		} else {
			_, _ = hasher.Write([]byte{0})
		}
	}
	writeInt(state.ReformEdition)
	writeInt(state.CardInvestmentEdition)
	writeBool(state.previousReform)
	writeBool(state.previousStarGrowth)
	writeBool(state.previousBalance)
	writeBool(state.previousPrimaryGrowth)
	writeBool(state.previousEquipmentGrowth)
	writeBool(state.previousRankGrowth)
	writeBool(state.previousTalent)
	writeBool(state.previousArtifactGrowth)
	writeBool(state.legacyArenaStats)
	writeStr(state.BattleBuff)
	writeBool(state.GemProtectionActive)
	writeInt(state.Daily.GuildTreeBP)
	if !state.legacyArenaStats {
		coll := state.collection()
		writeInt(coll.flat.HP)
		writeInt(coll.flat.Atk)
		writeInt(coll.flat.Def)
		writeInt(coll.flat.Spd)
		bondKeys := make([]string, 0, len(coll.bonds))
		for k := range coll.bonds {
			bondKeys = append(bondKeys, k)
		}
		slices.Sort(bondKeys)
		for _, k := range bondKeys {
			b := coll.bonds[k]
			writeStr(k)
			writeInt(b.HP)
			writeInt(b.Atk)
			writeInt(b.Def)
		}
	}
	return hasher.Sum64()
}

func gachaCapturePowerBaseline(state *GachaGameState) {
	if state == nil {
		return
	}
	state.powerGlobalHash = gachaGlobalPowerHash(state)
	state.powerHashSet = true
}

func refreshGachaCardPowerIncremental(state *GachaGameState) error {
	if state == nil {
		return nil
	}
	currentGlobal := gachaGlobalPowerHash(state)
	if state.CardPower == nil || state.powerDirtyAll || !state.powerHashSet || currentGlobal != state.powerGlobalHash {
		return refreshGachaPowerRatings(state)
	}
	recomputed := 0
	for id := range state.CardPower {
		if !gachaCardOwned(state.Girls[id]) {
			delete(state.CardPower, id)
		}
	}
	for id, own := range state.Girls {
		if !gachaCardOwned(own) {
			continue
		}
		if _, ok := state.CardPower[id]; !ok {
			state.MarkGirlPowerDirty(id)
		}
	}
	squadNeedsRefresh := state.squadPowerDirty || state.SquadPower == nil || len(state.SquadPower) != len(state.Squad)
	if !squadNeedsRefresh {
		for _, id := range state.Squad {
			if _, ok := state.SquadPower[id]; !ok {
				squadNeedsRefresh = true
				break
			}
			if _, dirty := state.dirtyPowerGirls[id]; dirty {
				squadNeedsRefresh = true
				break
			}
		}
	}
	for id := range state.dirtyPowerGirls {
		own := state.Girls[id]
		if !gachaCardOwned(own) {
			delete(state.CardPower, id)
			continue
		}
		rating, err := computeSingleGachaCardPower(state, id, own)
		if err != nil {
			return err
		}
		state.CardPower[id] = rating
		recomputed++
	}
	if squadNeedsRefresh {
		if err := refreshGachaSquadPower(state); err != nil {
			return err
		}
	}
	state.lastPowerRecomputed = recomputed
	state.ClearPowerDirty()
	state.powerGlobalHash = currentGlobal
	state.powerHashSet = true
	return nil
}

func markGachaPowerDirtyBeforeAction(state *GachaGameState, intent GachaActionIntent) {
	if state == nil || intent.ItemID == nil || *intent.ItemID == "" {
		return
	}
	itemID := *intent.ItemID
	switch intent.Action {
	case "sigil_equip", "sigil_remove":
		for id, own := range state.Girls {
			if own != nil && own.Sigil == itemID {
				state.MarkGirlPowerDirty(id)
			}
		}
	case "curio_equip", "curio_remove", "curio_handover", "curio_feed", "curio_rank", "curio_ascend", "curio_reforge", "curio_transcode", "curio_unseal", "curio_reseal", "curio_resonate":
		for id, own := range state.Girls {
			if own != nil && own.Curio == itemID {
				state.MarkGirlPowerDirty(id)
			}
		}
	}
}

func markGachaPowerDirtyForAction(state *GachaGameState, intent GachaActionIntent) {
	if state == nil {
		return
	}
	switch intent.Action {
	case "checkin_claim", "online_claim",
		"mail_read", "mail_claim", "mail_all", "mail_delete_read", "redeem_code",
		"captain_task", "captain_supply", "captain_chest",
		"shop", "shop_refresh", "use_stamina_pack", "use_gold_pouch", "use_gear_material_box", "use_breakthrough_pack",
		"token_exchange", "voyage_chest", "voyage_sweep", "voyage_attempt_buy",
		"daily_contract_claim", "contract_claim", "contract_sign", "contract_resign",
		"contract_exclusive_sign", "contract_order_reroll", "contract_letter_claim",
		"contract_fragment_exchange", "contract_triple_claim", "dispatch_contract_claim",
		"contract_preview", "awakening_preview", "trial_diagnosis", "contract_shop", "contract_style",
		"whale_start", "whale_sail", "whale_sell", "whale_abandon",
		"almanac_claim", "almanac_focus", "almanac_wish", "almanac_trial", "almanac_style",
		"seven_day_track", "seven_day_claim", "seven_day_claim_all", "seven_day_trial", "seven_day_supply_buy", "seven_day_wish_set",
		"cipher_guess", "cipher_practice", "festival_play", "festival_album",
		"case_open", "case_step", "case_close",
		"adventure_start", "adventure_reset", "adventure_fight", "adventure_sweep", "adventure_buy",
		"world_pull", "world_chest", "world_rank",
		"multi", "mode_squad", "expedition_route",
		"shard_decompose", "card_recycle_copy", "skill_buy",
		"sigil_salvage", "sigil_salvage_low", "sigil_craft",
		"draw_gems", "draw_chips", "convert_tickets", "salvage_dust",
		"gem2_salvage", "gem2_smelt", "gem2_exchange",
		"chip4_salvage", "chip4_convert", "chip4_cancel", "chip4_exchange", "chip4_draw",
		"curio_draw", "curio_salvage", "curio_choose",
		"carry_craft", "carry_fuse",
		"gold_draw", "summon_chest", "summon_choice", "choice_chest_open",
		"dual_prepare", "dual_replace", "dual_fight", "progression_config",
		"guild_notice", "guild_settings", "guild_request", "guild_request_cancel", "guild_request_review",
		"guild_supply", "guild_beacon", "guild_create", "guild_join", "guild_leave", "guild_kick", "guild_role", "guild_transfer":
		return
	case "squad", "team_select":
		state.MarkSquadPowerDirty()
		return
	case "level", "star", "card_feed", "card_breakthrough",
		"effort_train", "effort_train_max", "effort_promote",
		"talent", "skill_point", "skill_auto",
		"gear_upgrade", "gear_auto", "gear_star", "weapon_upgrade",
		"gem_socket", "gem_equip", "gem_remove",
		"chip_equip", "chip_remove", "chip_lock",
		"carry_equip", "carry_remove", "carry_enhance",
		"secondary_train", "secondary_branch", "secondary_select",
		"vigil_bind", "vigil_ascend", "vigil_refocus", "vigil_ground", "vigil_stance",
		"rune_craft", "rune_feed", "rune_rank",
		"curio_equip", "curio_remove", "curio_handover",
		"sigil_equip", "sigil_remove",
		"card_rebirth", "card_dismantle":
		if intent.GirlID != nil && *intent.GirlID != "" {
			state.MarkGirlPowerDirty(*intent.GirlID)
			return
		}
		if !state.HasPowerDirty() {
			state.MarkAllPowerDirty()
		}
	default:
		state.MarkAllPowerDirty()
	}
}
