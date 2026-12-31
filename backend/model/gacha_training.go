package model

import (
	_ "embed"
	"fmt"
	"maps"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
)

type GachaBreakGrade struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	MaxPlus    int    `json:"max_plus"`
	Level      int    `json:"level"`
	PlusLevels []int  `json:"plus_levels"`
}

type GachaBreakCost struct {
	GoldBase     int `json:"gold_base"`
	GoldStep     int `json:"gold_step"`
	InkBase      int `json:"ink_base"`
	InkStep      int `json:"ink_step"`
	SealInterval int `json:"seal_interval"`
}

type GachaBreakMaterialTier struct {
	Level     int            `json:"level"`
	Color     string         `json:"color"`
	Materials map[string]int `json:"materials"`
}

type GachaEffortStage struct {
	Name  string `json:"name"`
	Cap   int    `json:"cap"`
	Gain  int    `json:"gain"`
	Ink   int    `json:"ink"`
	Seals int    `json:"seals"`
}

type GachaEffortMaterial struct {
	ID             string `json:"id"`
	GainMultiplier int    `json:"gain_multiplier"`
	GoldMultiplier int    `json:"gold_multiplier"`
	MaxLossPercent int    `json:"max_loss_percent"`
}

type GachaEffortStat struct {
	EarlyStep int    `json:"early_step"`
	EarlyGain int    `json:"early_gain"`
	ID        string `json:"id"`
	Name      string `json:"name"`
	Step      int    `json:"step"`
	Gain      int    `json:"gain"`
}

type GachaTrainingRules struct {
	EffortMaterials []GachaEffortMaterial     `json:"effort_materials"`
	Experience      GachaExperienceRules      `json:"experience"`
	EffortDaily     int                       `json:"effort_daily"`
	EffortGoldBase  int                       `json:"effort_gold_base"`
	EffortGoldStep  int                       `json:"effort_gold_step"`
	EffortKnee      int                       `json:"effort_knee"`
	SkillPool       GachaSkillPoolRules       `json:"skill_pool"`
	Grades          []GachaBreakGrade         `json:"grades"`
	BreakPercent    int                       `json:"break_percent"`
	BreakCost       GachaBreakCost            `json:"break_cost"`
	BreakMaterials  []GachaBreakMaterialTier  `json:"break_materials"`
	EffortStages    []GachaEffortStage        `json:"effort_stages"`
	EffortStats     []GachaEffortStat         `json:"effort_stats"`
	SkillDaily      int                       `json:"skill_daily"`
	SkillLevels     []int                     `json:"skill_levels"`
	SkillGold       []int                     `json:"skill_gold"`
	NormalPercent   int                       `json:"normal_percent"`
	RagePercent     int                       `json:"rage_percent"`
	CastRefund      int                       `json:"cast_refund"`
	NormalRage      int                       `json:"normal_rage"`
	Drops           map[string]map[string]int `json:"drops"`
}

type GachaSkillPoolRules struct {
	Capacity        int `json:"capacity"`
	IntervalSeconds int `json:"interval_seconds"`
	BuyGold         int `json:"buy_gold"`
	UpgradeGoldBase int `json:"upgrade_gold_base"`
	UpgradeGoldStep int `json:"upgrade_gold_step"`
	NormalBPS       int `json:"normal_bps"`
	RageBPS         int `json:"rage_bps"`
	CastRefundEvery int `json:"cast_refund_every"`
	NormalRageEvery int `json:"normal_rage_every"`
}

type GachaSkillPool struct {
	Points int   `json:"points"`
	TickAt int64 `json:"tick_at"`
}

type GachaCardTraining struct {
	Grade  int            `json:"grade,omitempty"`
	Plus   int            `json:"plus,omitempty"`
	Stage  int            `json:"stage,omitempty"`
	Effort map[string]int `json:"effort,omitempty"`
	Skills map[string]int `json:"skills,omitempty"`
}

//go:embed catalogs/gacha_training.json
var gachaTrainingJSON []byte

var gachaTraining = func() GachaTrainingRules {
	var rules GachaTrainingRules
	if err := common.Unmarshal(gachaTrainingJSON, &rules); err != nil {
		panic(err)
	}
	if rules.EffortGoldBase < 1 || rules.EffortGoldStep < 0 || rules.BreakCost.GoldBase < 1 || rules.BreakCost.GoldStep < 0 || rules.SkillPool.UpgradeGoldBase < 1 || rules.SkillPool.UpgradeGoldStep < 0 {
		panic("invalid training gold prices")
	}
	if len(rules.EffortMaterials) != 2 || rules.EffortDaily != 0 || rules.EffortMaterials[0] != (GachaEffortMaterial{"effort_stone", 1, 1, 50}) || rules.EffortMaterials[1] != (GachaEffortMaterial{"effort_advanced", 5, 3, 30}) {
		panic("invalid effort material rules")
	}
	if len(rules.BreakMaterials) != 5 || len(rules.Grades) != 10 || len(rules.Grades[6].PlusLevels) != 5 {
		panic("invalid advanced breakthrough tiers")
	}
	seen := map[string]bool{}
	for index, tier := range rules.BreakMaterials {
		if tier.Level != 70+index*20 || tier.Color != []string{"blue", "purple", "gold", "orange", "red"}[index] || len(tier.Materials) != 4 {
			panic("invalid advanced breakthrough material tier")
		}
		for _, suffix := range []string{"crystal", "leaf", "core", "sigil"} {
			id := "break_" + tier.Color + "_" + suffix
			if tier.Materials[id] < 1 || tier.Materials[id] > gachaMaxResource || seen[id] {
				panic("invalid advanced breakthrough material")
			}
			seen[id] = true
		}
	}
	rules.EffortGoldBase *= gachaGoldUnit
	rules.EffortGoldStep *= gachaGoldUnit
	rules.BreakCost.GoldBase *= gachaGoldUnit
	rules.BreakCost.GoldStep *= gachaGoldUnit
	rules.SkillPool.BuyGold *= gachaGoldUnit
	rules.SkillPool.UpgradeGoldBase *= gachaGoldUnit
	rules.SkillPool.UpgradeGoldStep *= gachaGoldUnit
	for index := range rules.SkillGold {
		rules.SkillGold[index] *= gachaGoldUnit
	}
	return rules
}()

const gachaBreakthroughPack90 = "breakthrough_pack_90"

func gachaBreakBaseCost(completed int) (ink, seals int) {
	cost := gachaTraining.BreakCost
	return cost.InkBase + cost.InkStep*completed + completed*(completed+1)/2, (completed + 1) / cost.SealInterval
}

// Walk the same ordered grade transitions as card_breakthrough. Starting white +0
// is free. A pack covers the undiscounted materials, excluding gold and XP.
func gachaBreakthroughMaterialsThrough(level int) map[string]int {
	items := map[string]int{}
	completed := 0
	for index, grade := range gachaTraining.Grades {
		for plus := 0; plus <= grade.MaxPlus; plus++ {
			if index == 0 && plus == 0 {
				continue
			}
			required := grade.Level
			if plus > 0 {
				required = grade.PlusLevels[plus-1]
			}
			if required > level {
				return items
			}
			ink, seals := gachaBreakBaseCost(completed)
			items["training_ink"] += ink
			items["break_seal"] += seals
			for id, amount := range gachaBreakMaterials(index, plus) {
				items[id] += amount
			}
			completed++
		}
	}
	return items
}

func gachaBreakMaterials(grade, plus int) map[string]int {
	if grade < 6 || grade >= len(gachaTraining.Grades) || plus < 0 || plus > gachaTraining.Grades[grade].MaxPlus {
		return nil
	}
	level := gachaTraining.Grades[grade].Level
	if plus > 0 {
		level = gachaTraining.Grades[grade].PlusLevels[plus-1]
	}
	var materials map[string]int
	for _, tier := range gachaTraining.BreakMaterials {
		if level >= tier.Level {
			materials = tier.Materials
		}
	}
	return materials
}

func gachaTrainingStat(id string) *GachaEffortStat {
	for index := range gachaTraining.EffortStats {
		if stat := &gachaTraining.EffortStats[index]; stat.ID == id {
			return stat
		}
	}
	return nil
}

func gachaSkillLine(id string) bool { return id == "normal" || id == "rage" || id == "passive" }

func regenGachaSkillPool(state *GachaGameState, now time.Time) error {
	rules, nowMS := gachaTraining.SkillPool, now.UnixMilli()
	if state.Daily.SkillSpent < 0 || state.Daily.SkillSpent > gachaTraining.SkillDaily {
		return ErrGachaRunState
	}
	pool := state.SkillPool
	if pool == nil {
		state.SkillPool = &GachaSkillPool{Points: rules.Capacity - state.Daily.SkillSpent, TickAt: nowMS}
		state.Daily.SkillSpent = 0
		return nil
	}
	if pool.Points < 0 || pool.Points > rules.Capacity || pool.TickAt < 0 || state.Daily.SkillSpent != 0 {
		return ErrGachaRunState
	}
	if nowMS <= pool.TickAt {
		return nil
	}
	if pool.Points == rules.Capacity {
		pool.TickAt = nowMS
		return nil
	}
	interval := int64(rules.IntervalSeconds) * 1000
	ticks := min((nowMS-pool.TickAt)/interval, int64(rules.Capacity-pool.Points))
	pool.Points += int(ticks)
	pool.TickAt += ticks * interval
	if pool.Points == rules.Capacity {
		pool.TickAt = nowMS
	}
	return nil
}

func validateGachaSkillIntent(intent GachaActionIntent) error {
	if intent.ItemID != nil || intent.Enabled != nil || intent.Squad != nil || intent.Config != nil || intent.Materials != nil || intent.OpponentID != nil || intent.StakeE != nil || intent.QueueID != nil || intent.RoomID != nil {
		return ErrGachaIntent
	}
	switch intent.Action {
	case "skill_buy":
		if intent.GirlID == nil && intent.Choice == nil && intent.Count != nil && *intent.Count >= 1 && *intent.Count <= gachaTraining.SkillPool.Capacity {
			return nil
		}
	case "skill_point", "skill_auto":
		if intent.Count == nil && intent.GirlID != nil && gachaGirl(*intent.GirlID) != nil && intent.Choice != nil && gachaSkillLine(*intent.Choice) {
			return nil
		}
	}
	return ErrGachaIntent
}

func applyGachaSkillAction(state *GachaGameState, intent GachaActionIntent, result *GachaActionResult, now time.Time) error {
	if err := validateGachaSkillIntent(intent); err != nil {
		return err
	}
	rules, pool := gachaTraining.SkillPool, state.SkillPool
	if pool == nil || pool.Points < 0 || pool.Points > rules.Capacity {
		return ErrGachaRunState
	}
	if intent.Action == "skill_buy" {
		count := *intent.Count
		if count > rules.Capacity-pool.Points {
			return ErrGachaCapacity
		}
		cost := count * rules.BuyGold
		if state.Gold < cost {
			return ErrGachaFunds
		}
		state.Gold -= cost
		pool.Points += count
		if pool.Points == rules.Capacity {
			pool.TickAt = max(pool.TickAt, now.UnixMilli())
		}
		result.Drops = append(result.Drops, fmt.Sprintf("购买 %d 技能点 · 消耗 %d 金币", count, cost))
		return nil
	}
	own := state.Girls[*intent.GirlID]
	if !gachaCardOwned(own) || !validGachaCardTraining(own) {
		return ErrGachaCultivationLocked
	}
	line := *intent.Choice
	trained := own.Training
	starting := 0
	if trained != nil {
		starting = trained.Skills[line]
	}
	if starting >= own.Level {
		return ErrGachaCultivationLocked
	}
	credit := state.Mats["skill_credit"]
	limit := min(own.Level-starting, pool.Points+credit)
	if intent.Action == "skill_point" {
		limit = min(limit, 1)
	}
	count, cost := 0, 0
	for count < limit {
		next := rules.UpgradeGoldBase + rules.UpgradeGoldStep*(starting+count)
		if next > state.Gold-cost {
			break
		}
		count++
		cost += next
	}
	if count == 0 {
		return ErrGachaFunds
	}
	if trained == nil {
		trained = &GachaCardTraining{}
		own.Training = trained
	}
	if trained.Skills == nil {
		trained.Skills = make(map[string]int, 3)
	}
	if pool.Points == rules.Capacity {
		pool.TickAt = max(pool.TickAt, now.UnixMilli())
	}
	trained.Skills[line] = starting + count
	usedCredit := min(credit, count)
	if usedCredit > 0 {
		state.Mats["skill_credit"] -= usedCredit
	}
	pool.Points -= count - usedCredit
	state.Gold -= cost
	advanceGachaCaptainTaskBy(state, "skill", count)
	name := map[string]string{"normal": "普攻", "rage": "怒气技", "passive": "回怒"}[line]
	result.Drops = append(result.Drops, fmt.Sprintf("%s研修 %d → %d 级 · %d 技能点 · %d 金币", name, starting, starting+count, count, cost))
	return nil
}

func validGachaCardTraining(own *GachaOwnedGirl) bool {
	return validGachaCardTrainingFor(own, true)
}

func validGachaCardTrainingFor(own *GachaOwnedGirl, advanced bool) bool {
	trained := own.Training
	if trained == nil {
		return true
	}
	if !gachaCardOwned(own) || trained.Grade < 0 || trained.Grade >= len(gachaTraining.Grades) || !validGachaEffort(trained, advanced) {
		return false
	}
	grade := gachaTraining.Grades[trained.Grade]
	if trained.Plus < 0 || trained.Plus > grade.MaxPlus || gachaPeakLevel(own) < grade.Level {
		return false
	}
	return validGachaSkillRanks(own, advanced)
}

func validGachaEffort(trained *GachaCardTraining, advanced bool) bool {
	if trained.Stage < 0 || trained.Stage >= len(gachaTraining.EffortStages) || !advanced && trained.Stage >= 6 {
		return false
	}
	for key := range trained.Effort {
		if gachaTrainingStat(key) == nil {
			return false
		}
	}
	floor, ceiling := 0, gachaTraining.EffortStages[trained.Stage].Cap
	if !advanced {
		floor, ceiling = trained.Stage*2, trained.Stage*2+2
	} else if trained.Stage > 0 {
		floor = gachaTraining.EffortStages[trained.Stage-1].Cap
	}
	for _, stat := range gachaTraining.EffortStats {
		if value := trained.Effort[stat.ID]; value < floor || value > ceiling {
			return false
		}
	}
	return true
}

func migrateGachaEffort(state *GachaGameState) error {
	if state.EffortVersion == 1 {
		return nil
	}
	if state.EffortVersion != 0 || len(state.Daily.EffortSpent) != 0 {
		return ErrGachaRunState
	}
	for _, own := range state.Girls {
		if own == nil || own.Training != nil && !validGachaCardTrainingFor(own, false) {
			return ErrGachaRunState
		}
	}
	for _, own := range state.Girls {
		trained := own.Training
		if trained == nil {
			continue
		}
		floor := 0
		if trained.Stage > 0 {
			floor = gachaTraining.EffortStages[trained.Stage-1].Cap
		}
		span := gachaTraining.EffortStages[trained.Stage].Cap - floor
		for stat, old := range trained.Effort {
			trained.Effort[stat] = floor + (old-trained.Stage*2)*span/2
		}
	}
	state.EffortVersion = 1
	return nil
}

func validGachaSkillRanks(own *GachaOwnedGirl, advanced bool) bool {
	if own.Training == nil {
		return true
	}
	for key, level := range own.Training.Skills {
		if !gachaSkillLine(key) || level < 0 {
			return false
		}
		if advanced {
			if level > gachaPeakLevel(own) || level > gachaCatalog.Growth.MaxLevel {
				return false
			}
		} else if level > len(gachaTraining.SkillLevels) || level > 0 && own.Level < gachaTraining.SkillLevels[level-1] {
			return false
		}
	}
	return true
}

func gachaEffortMaterial(itemID *string) *GachaEffortMaterial {
	id := "effort_stone"
	if itemID != nil {
		id = *itemID
	}
	for index := range gachaTraining.EffortMaterials {
		if gachaTraining.EffortMaterials[index].ID == id {
			return &gachaTraining.EffortMaterials[index]
		}
	}
	return nil
}

func validateGachaTrainingIntent(intent GachaActionIntent) error {
	if intent.GirlID == nil || gachaGirl(*intent.GirlID) == nil || intent.Count != nil || intent.Enabled != nil || intent.Squad != nil || intent.Config != nil || intent.Materials != nil || intent.OpponentID != nil || intent.StakeE != nil || intent.QueueID != nil || intent.RoomID != nil {
		return ErrGachaIntent
	}
	switch intent.Action {
	case "effort_train", "effort_train_max":
		if intent.Choice == nil && gachaEffortMaterial(intent.ItemID) != nil {
			return nil
		}
	case "card_breakthrough", "effort_promote":
		if intent.Choice == nil && intent.ItemID == nil {
			return nil
		}
	}
	return ErrGachaIntent
}

func applyGachaTrainingAction(state *GachaGameState, intent GachaActionIntent, result *GachaActionResult) error {
	return applyGachaTrainingActionWithRandom(state, intent, result, gachaRandom)
}

func applyGachaTrainingActionWithRandom(state *GachaGameState, intent GachaActionIntent, result *GachaActionResult, random func(int) (int, error)) error {
	if err := validateGachaTrainingIntent(intent); err != nil {
		return err
	}
	own := state.Girls[*intent.GirlID]
	if !gachaCardOwned(own) || !validGachaCardTraining(own) {
		return ErrGachaCultivationLocked
	}
	starFactors := state.starFactors(*intent.GirlID, own)
	trained := GachaCardTraining{}
	if own.Training != nil {
		trained = *own.Training
	}
	stage := gachaTraining.EffortStages[trained.Stage]
	ink, seals, gold, materialCost := 0, 0, 0, 0
	materialID := ""
	var breakthroughMaterials map[string]int
	var receipt string
	sessions := 0
	switch intent.Action {
	case "card_breakthrough":
		grade := gachaTraining.Grades[trained.Grade]
		completed := trained.Plus
		for _, previous := range gachaTraining.Grades[:trained.Grade] {
			completed += previous.MaxPlus + 1
		}
		cost := gachaTraining.BreakCost
		gold = cost.GoldBase + cost.GoldStep*completed
		ink, seals = gachaBreakBaseCost(completed)
		gold = gachaStarBreakCost(gold, starFactors)
		ink = gachaStarBreakCost(ink, starFactors)
		var requiredLevel int
		if trained.Plus < grade.MaxPlus {
			requiredLevel = grade.PlusLevels[trained.Plus]
			trained.Plus++
		} else {
			if trained.Grade+1 >= len(gachaTraining.Grades) {
				return ErrGachaCultivationLocked
			}
			grade = gachaTraining.Grades[trained.Grade+1]
			requiredLevel = grade.Level
			trained.Grade++
			trained.Plus = 0
		}
		if own.Level < requiredLevel {
			return ErrGachaCultivationLocked
		}
		breakthroughMaterials = gachaBreakMaterials(trained.Grade, trained.Plus)
		receipt = fmt.Sprintf("卡牌突破至%s +%d · 研训墨 −%d", grade.Name, trained.Plus, ink)
		if seals > 0 {
			receipt += fmt.Sprintf(" · 晋阶章 −%d", seals)
		}
	case "effort_train", "effort_train_max":
		remaining := 0
		for _, stat := range gachaTraining.EffortStats {
			remaining += stage.Cap - trained.Effort[stat.ID]
		}
		if remaining == 0 {
			return ErrGachaCultivationLocked
		}
		material := gachaEffortMaterial(intent.ItemID)
		materialID = material.ID
		rawGain := stage.Gain * material.GainMultiplier
		maxLoss := rawGain * material.MaxLossPercent / 100
		minGain := gachaStarEffortGain(rawGain-maxLoss, starFactors)
		perSession := (gachaTraining.EffortGoldBase + gachaTraining.EffortGoldStep*trained.Stage) * material.GoldMultiplier
		limit := min((remaining+minGain-1)/minGain, state.Mats[materialID]/stage.Ink, state.Gold/perSession)
		if limit < 1 {
			return ErrGachaFunds
		}
		if intent.Action == "effort_train" {
			limit = 1
		}
		trained.Effort = maps.Clone(trained.Effort)
		if trained.Effort == nil {
			trained.Effort = map[string]int{}
		}
		converted, lost, applied := 0, 0, 0
		for sessions < limit && remaining > 0 {
			roll, err := random(maxLoss)
			if err != nil {
				return err
			}
			if roll < 0 || roll >= maxLoss {
				return ErrGachaRunState
			}
			loss := roll + 1
			gain := gachaStarEffortGain(rawGain-loss, starFactors)
			converted += gain
			lost += loss
			// Redistribute overflow so a full bar never absorbs another session.
			for gain > 0 && remaining > 0 {
				open := make([]string, 0, len(gachaTraining.EffortStats))
				for _, stat := range gachaTraining.EffortStats {
					if trained.Effort[stat.ID] < stage.Cap {
						open = append(open, stat.ID)
					}
				}
				index, err := random(len(open))
				if err != nil {
					return err
				}
				if index < 0 || index >= len(open) {
					return ErrGachaRunState
				}
				key := open[index]
				amount := min(gain, stage.Cap-trained.Effort[key])
				trained.Effort[key] += amount
				gain -= amount
				remaining -= amount
				applied += amount
			}
			sessions++
		}
		materialCost, gold = stage.Ink*sessions, perSession*sessions
		receipt = fmt.Sprintf("随机培养 %d 次 · 属性条 +%d · 转换损耗 %d", sessions, applied, lost)
		if converted > applied {
			receipt += fmt.Sprintf(" · 全满溢出 %d", converted-applied)
		}
	case "effort_promote":
		if trained.Stage+1 >= len(gachaTraining.EffortStages) {
			return ErrGachaCultivationLocked
		}
		for _, stat := range gachaTraining.EffortStats {
			if trained.Effort[stat.ID] != stage.Cap {
				return ErrGachaCultivationLocked
			}
		}
		trained.Stage++
		next := gachaTraining.EffortStages[trained.Stage]
		seals = next.Seals
		receipt = "努力值晋段：" + next.Name
	}
	if state.Mats["training_ink"] < ink || state.Mats["break_seal"] < seals || state.Gold < gold || materialCost > 0 && state.Mats[materialID] < materialCost {
		return ErrGachaFunds
	}
	for id, amount := range breakthroughMaterials {
		if state.Mats[id] < amount {
			return ErrGachaFunds
		}
	}
	for _, id := range slices.Sorted(maps.Keys(breakthroughMaterials)) {
		amount := breakthroughMaterials[id]
		state.Mats[id] -= amount
		receipt += fmt.Sprintf(" · %s −%d", gachaItems.Items[id].Name, amount)
	}
	if materialCost > 0 {
		state.Mats[materialID] -= materialCost
		receipt += fmt.Sprintf(" · %s −%d", gachaItems.Items[materialID].Name, materialCost)
	}
	if gold > 0 {
		state.Gold -= gold
		receipt += fmt.Sprintf(" · 金币 −%d", gold)
	}
	if ink > 0 {
		state.Mats["training_ink"] -= ink
		if sessions > 0 {
			receipt += fmt.Sprintf(" · 研训墨 −%d", ink)
		}
	}
	if seals > 0 {
		state.Mats["break_seal"] -= seals
	}
	own.Training = &trained
	result.Drops = append(result.Drops, receipt)
	return nil
}

func gachaTrainingBonuses(trained *GachaCardTraining, advanced bool) (int, GachaStats) {
	return gachaTrainingBonusesFor(trained, advanced, true)
}

func gachaTrainingBonusesFor(trained *GachaCardTraining, advanced, reform bool) (int, GachaStats) {
	rules := gachaTraining
	if !reform {
		rules = gachaReformLegacy.Training
	}
	var flat GachaStats
	if trained == nil {
		return 0, flat
	}
	steps := trained.Plus
	for _, grade := range rules.Grades[:trained.Grade] {
		steps += grade.MaxPlus + 1
	}
	for _, stat := range rules.EffortStats {
		value := trained.Effort[stat.ID]
		gain := min(value, rules.EffortKnee)/stat.EarlyStep*stat.EarlyGain + max(0, value-rules.EffortKnee)/stat.Step*stat.Gain
		if !advanced {
			switch stat.ID {
			case "hp":
				gain = value * 18
			case "atk":
				gain = value * 3
			case "def":
				gain = value * 2
			default:
				gain = value / 2
			}
		}
		switch stat.ID {
		case "hp":
			flat.HP = gain
		case "atk":
			flat.Atk = gain
		case "def":
			flat.Def = gain
		case "spd":
			flat.Spd = gain
		case "res":
			flat.Res = gain
		}
	}
	extra := 0
	if reform {
		extra = 3 * gachaReformBreakSteps(trained)
	}
	return steps*rules.BreakPercent + extra, flat
}

func applyGachaSkillTraining(unit *gachaCombatUnit, trained *GachaCardTraining, advanced bool, growth ...gachaStarFactors) {
	if trained == nil {
		return
	}
	normal, rage, passive := trained.Skills["normal"], trained.Skills["rage"], trained.Skills["passive"]
	normalBonus, rageBonus := float64(normal*gachaTraining.NormalPercent)/100, float64(rage*gachaTraining.RagePercent)/100
	refund, extra := rage*gachaTraining.CastRefund, passive*gachaTraining.NormalRage
	if advanced {
		rules := gachaTraining.SkillPool
		normal, rage, passive = min(normal, unit.Level), min(rage, unit.Level), min(passive, unit.Level)
		normalBonus, rageBonus = float64(normal*rules.NormalBPS)/10000, float64(rage*rules.RageBPS)/10000
		refund, extra = rage/rules.CastRefundEvery, passive/rules.NormalRageEvery
	}
	if len(growth) > 0 {
		normalBonus *= growth[0].A
		rageBonus *= growth[0].A
	}
	unit.girl.Skills.Normal.Mult *= 1 + normalBonus
	boost := 1 + rageBonus
	for _, skill := range []*GachaSkill{&unit.girl.Skills.Skill, unit.baseRageSkill} {
		if skill != nil {
			skill.Mult *= boost
			skill.HealMult *= boost
			skill.ShieldMult *= boost
			skill.LowHPShield *= boost
		}
	}
	unit.castRefund = refund
	unit.rageBonus += extra
}

func awardGachaTrainingLoot(state *GachaGameState, stage *GachaStage, result *GachaFinishResult) error {
	drops := gachaTraining.Drops[gachaMaterialStageKind(stage)]
	for id, amount := range drops {
		if state.Mats[id] > gachaMaxResource-amount {
			return ErrGachaCapacity
		}
	}
	for _, id := range slices.Sorted(maps.Keys(drops)) {
		state.Mats[id] += drops[id]
		result.Drops = append(result.Drops, fmt.Sprintf("%s x%d", gachaItems.Items[id].Name, drops[id]))
	}
	return nil
}
