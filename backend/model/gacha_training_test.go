package model

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func trainingTestIntent(action, choice string) GachaActionIntent {
	id := "c01"
	intent := GachaActionIntent{Action: action, GirlID: &id, RequestID: uuid.NewString()}
	if choice != "" {
		intent.Choice = &choice
	}
	return intent
}

func TestBreakthroughPack90ExactlyFundsRedPlusFive(t *testing.T) {
	state := battleTestState([]string{"c01"}, 90, gachaInitialStars(gachaGirl("c01")))
	state.Gold = 1_000_000 * gachaGoldUnit
	id, count := gachaBreakthroughPack90, 1
	state.Mats = map[string]int{id: count}
	in := GachaActionIntent{Action: "use_breakthrough_pack", ItemID: &id, Count: &count, RequestID: uuid.NewString()}
	require.NoError(t, ValidateGachaAction(in))
	require.NoError(t, applyGachaMarketIntent(state, in, &GachaActionResult{}, time.Now()))
	require.Equal(t, map[string]int{
		id: 0, "training_ink": 5916, "break_seal": 135,
		"break_blue_crystal": 72, "break_blue_leaf": 72, "break_blue_core": 48, "break_blue_sigil": 48,
		"break_purple_crystal": 24, "break_purple_leaf": 24, "break_purple_core": 16, "break_purple_sigil": 16,
	}, state.Mats)
	require.ErrorIs(t, applyGachaMarketIntent(state, in, &GachaActionResult{}, time.Now()), ErrGachaFunds)
	for range 29 {
		require.NoError(t, applyGachaTrainingAction(state, trainingTestIntent("card_breakthrough", ""), &GachaActionResult{}))
	}
	require.Equal(t, 6, state.Girls["c01"].Training.Grade)
	require.Equal(t, 5, state.Girls["c01"].Training.Plus)
	for key, amount := range state.Mats {
		require.Zero(t, amount, key)
	}
	require.ErrorIs(t, applyGachaTrainingAction(state, trainingTestIntent("card_breakthrough", ""), &GachaActionResult{}), ErrGachaCultivationLocked)
}

func TestGachaTrainingAllGradeStepsAndNoPartialSpending(t *testing.T) {
	state := battleTestState([]string{"c01"}, 60, 12)
	state.Gold = 1_000_000 * gachaGoldUnit
	state.Mats["training_ink"], state.Mats["break_seal"] = 99999, 999
	for _, tier := range gachaTraining.BreakMaterials {
		for id, amount := range tier.Materials {
			state.Mats[id] = amount * 17
		}
	}
	own := state.Girls["c01"]
	factors := state.starFactors("c01", own)
	own.Exp = 325
	own.Awakening, own.Branch = 3, GachaAwakeningBranches("c01")[0].ID
	intent := trainingTestIntent("card_breakthrough", "")
	completed := 0
	for index, grade := range gachaTraining.Grades {
		require.Len(t, grade.PlusLevels, grade.MaxPlus)
		for step := 1; step <= grade.MaxPlus; step++ {
			for own.Level < grade.PlusLevels[step-1] {
				_, err := trainGachaLevel(own, gachaLevelCost(own.Level), gachaCatalog.Growth.MaxLevel)
				require.NoError(t, err)
			}
			level, xp := own.Level, own.Exp
			ink, seals := state.Mats["training_ink"], state.Mats["break_seal"]
			require.NoError(t, applyGachaTrainingAction(state, intent, &GachaActionResult{}))
			trained := state.Girls["c01"].Training
			assert.Equal(t, index, trained.Grade)
			assert.Equal(t, step, trained.Plus)
			assert.Equal(t, level, own.Level)
			assert.Equal(t, xp, own.Exp)
			assert.Equal(t, ink-gachaStarBreakCost(8+4*completed+completed*(completed+1)/2, factors), state.Mats["training_ink"])
			completed++
			assert.Equal(t, seals-completed/3, state.Mats["break_seal"])
		}
		if index+1 < len(gachaTraining.Grades) {
			ink, seals := state.Mats["training_ink"], state.Mats["break_seal"]
			next := gachaTraining.Grades[index+1]
			if own.Level < next.Level {
				require.ErrorIs(t, applyGachaTrainingAction(state, intent, &GachaActionResult{}), ErrGachaCultivationLocked)
				for own.Level < next.Level {
					_, err := trainGachaLevel(own, gachaLevelCost(own.Level), gachaCatalog.Growth.MaxLevel)
					require.NoError(t, err)
				}
			}
			state.Mats["break_seal"] = (completed+1)/3 - 1
			require.ErrorIs(t, applyGachaTrainingAction(state, intent, &GachaActionResult{}), ErrGachaFunds)
			assert.Equal(t, ink, state.Mats["training_ink"])
			assert.Equal(t, index, state.Girls["c01"].Training.Grade)
			assert.GreaterOrEqual(t, own.Level, next.Level)
			state.Mats["break_seal"] = seals
			level, xp := own.Level, own.Exp
			require.NoError(t, applyGachaTrainingAction(state, intent, &GachaActionResult{}))
			assert.Equal(t, index+1, state.Girls["c01"].Training.Grade)
			assert.Zero(t, state.Girls["c01"].Training.Plus)
			assert.Equal(t, level, own.Level)
			assert.Equal(t, xp, own.Exp)
			assert.Zero(t, own.PeakLevel)
			assert.Equal(t, 12, own.Star)
			assert.Equal(t, 3, own.Awakening)
			require.True(t, validGachaCultivationState(own))
			assert.Equal(t, ink-gachaStarBreakCost(8+4*completed+completed*(completed+1)/2, factors), state.Mats["training_ink"])
			completed++
			assert.Equal(t, seals-completed/3, state.Mats["break_seal"])
		}
	}
	require.ErrorIs(t, applyGachaTrainingAction(state, intent, &GachaActionResult{}), ErrGachaCultivationLocked)
	for _, tier := range gachaTraining.BreakMaterials {
		for id := range tier.Materials {
			assert.Less(t, state.Mats[id], tier.Materials[id]*17, "each late tier must spend its recipe: %s", id)
		}
	}
	own.Level, own.PeakLevel = 60, 0
	for _, bad := range []GachaCardTraining{{Grade: -1}, {Grade: 7}, {Plus: 3}, {Stage: -1}, {Stage: 1}, {Effort: map[string]int{"hp": 161}}, {Skills: map[string]int{"rage": gachaCatalog.Growth.MaxLevel + 1}}, {Skills: map[string]int{"extra": 1}}} {
		state.Girls["c01"].Training = &bad
		assert.False(t, validGachaCardTraining(state.Girls["c01"]))
	}
}

func TestGachaTrainingGoldIsRequiredBeforeAnyMaterialOrProgressIsSpent(t *testing.T) {
	state := battleTestState([]string{"c01"}, 20, 2)
	state.Mats["training_ink"] = 30
	state.Gold = gachaStarBreakCost(gachaTraining.BreakCost.GoldBase, state.starFactors("c01", state.Girls["c01"])) - 1
	intent := trainingTestIntent("card_breakthrough", "")
	require.ErrorIs(t, applyGachaTrainingAction(state, intent, &GachaActionResult{}), ErrGachaFunds)
	require.Equal(t, 30, state.Mats["training_ink"])
	require.Nil(t, state.Girls["c01"].Training)
	state.Gold++
	require.NoError(t, applyGachaTrainingAction(state, intent, &GachaActionResult{}))
	require.Zero(t, state.Gold)
	require.Equal(t, 1, state.Girls["c01"].Training.Plus)
	state.Mats["effort_stone"] = 30
	state.Gold = 3*gachaTraining.EffortGoldBase - 1
	require.NoError(t, applyGachaTrainingAction(state, trainingTestIntent("effort_train_max", ""), &GachaActionResult{}))
	require.Empty(t, state.Daily.EffortSpent)
	require.Equal(t, gachaTraining.EffortGoldBase-1, state.Gold)
	require.ErrorIs(t, applyGachaTrainingAction(state, trainingTestIntent("effort_train", ""), &GachaActionResult{}), ErrGachaFunds)
	require.Empty(t, state.Daily.EffortSpent)
}

func TestGachaGreenToBlueNeedsCurrentLevelNotStars(t *testing.T) {
	state := battleTestState([]string{"c01"}, 19, 1)
	own := state.Girls["c01"]
	own.PeakLevel, own.Exp = 64, 75
	own.Training = &GachaCardTraining{Grade: 1, Plus: 2, Skills: map[string]int{"normal": 7}}
	state.Mats["training_ink"], state.Mats["break_seal"] = 43, 2
	intent := trainingTestIntent("card_breakthrough", "")
	require.ErrorIs(t, applyGachaTrainingAction(state, intent, &GachaActionResult{}), ErrGachaCultivationLocked)
	assert.Equal(t, 43, state.Mats["training_ink"])
	own.Level = 20
	state.Mats["training_ink"]--
	require.ErrorIs(t, applyGachaTrainingAction(state, intent, &GachaActionResult{}), ErrGachaFunds)
	assert.Equal(t, 2, state.Mats["break_seal"])
	assert.Equal(t, 75, own.Exp)
	state.Mats["training_ink"]++
	require.NoError(t, applyGachaTrainingAction(state, intent, &GachaActionResult{}))
	assert.Equal(t, 2, own.Training.Grade)
	assert.Zero(t, own.Training.Plus)
	assert.Equal(t, 20, own.Level)
	assert.Equal(t, 75, own.Exp)
	assert.Equal(t, 7, own.Training.Skills["normal"])
	assert.Equal(t, 64, own.PeakLevel)
	assert.Zero(t, state.Mats["training_ink"])
	assert.Zero(t, state.Mats["break_seal"])
	assert.True(t, validGachaCardTraining(own))
}

func TestGachaTrainingIntentAndEffortFloors(t *testing.T) {
	for _, action := range []struct{ key, choice string }{{"card_breakthrough", ""}, {"effort_train", ""}, {"effort_train_max", ""}, {"effort_promote", ""}, {"skill_point", "rage"}} {
		intent := trainingTestIntent(action.key, action.choice)
		require.NoError(t, ValidateGachaAction(intent))
		bad := intent
		count := 1
		bad.Count = &count
		assert.ErrorIs(t, ValidateGachaAction(bad), ErrGachaIntent)
		bad = intent
		bad.Choice = &intent.Action
		assert.ErrorIs(t, ValidateGachaAction(bad), ErrGachaIntent)
		bad = intent
		bad.ItemID = &intent.Action
		assert.ErrorIs(t, ValidateGachaAction(bad), ErrGachaIntent)
	}
	state := battleTestState([]string{"c01"}, 40, 3)
	own := state.Girls["c01"]
	state.Mats["training_ink"], state.Mats["effort_stone"], state.Mats["break_seal"], state.Gold = 17, 160, 1, 160*gachaTraining.EffortGoldBase
	normalizeGachaTeams(state)
	state.Daily.EffortSpent = map[string]int{"c01": 1000}
	require.NoError(t, validateGachaBuildState(state), "the training fixture must be a valid persisted build")
	require.ErrorIs(t, applyGachaTrainingAction(state, trainingTestIntent("effort_promote", ""), &GachaActionResult{}), ErrGachaCultivationLocked)
	require.NoError(t, applyGachaTrainingActionWithRandom(state, trainingTestIntent("effort_train_max", ""), &GachaActionResult{}, func(n int) (int, error) { return n - 1, nil }))
	require.Equal(t, 1000, state.Daily.EffortSpent["c01"], "legacy daily counter is preserved, never enforced or incremented")
	require.NoError(t, validateGachaBuildState(state), "legacy counters above ten cannot block training or saving")
	require.NoError(t, applyGachaTrainingAction(state, trainingTestIntent("effort_promote", ""), &GachaActionResult{}))
	assert.Equal(t, 1, own.Training.Stage)
	for _, stat := range gachaTraining.EffortStats {
		assert.Equal(t, 160, own.Training.Effort[stat.ID])
	}
	assert.Equal(t, 17, state.Mats["training_ink"])
	assert.Zero(t, state.Mats["effort_stone"])
	assert.Zero(t, state.Mats["break_seal"])
	assert.Zero(t, state.Gold)
	require.ErrorIs(t, applyGachaTrainingAction(state, trainingTestIntent("effort_train", ""), &GachaActionResult{}), ErrGachaFunds)
	assert.Equal(t, 160, own.Training.Effort["spd"])
}

func TestGachaEffortOldCapPromotionAndNewPrices(t *testing.T) {
	require.Len(t, gachaTraining.EffortStages, 200)
	require.Equal(t, 150*gachaGoldUnit, gachaTraining.EffortGoldBase)
	require.Equal(t, 50*gachaGoldUnit, gachaTraining.EffortGoldStep)
	for index, stage := range gachaTraining.EffortStages {
		if index >= 12 {
			require.Equal(t, 33000+(index-11)*1200, stage.Cap)
			require.Equal(t, 8+(index-12)/12+(index-12)/24, stage.Ink)
		}
	}
	state := battleTestState([]string{"c01"}, 40, 3)
	own := state.Girls["c01"]
	own.Training = &GachaCardTraining{Stage: 149, Effort: map[string]int{}}
	for _, stat := range gachaTraining.EffortStats {
		own.Training.Effort[stat.ID] = 198600
	}
	require.True(t, validGachaCardTraining(own))
	state.Mats["break_seal"] = 310
	promote := trainingTestIntent("effort_promote", "")
	require.ErrorIs(t, applyGachaTrainingAction(state, promote, &GachaActionResult{}), ErrGachaFunds)
	require.Equal(t, 149, own.Training.Stage)
	state.Mats["break_seal"]++
	before := beginGachaCardSpend(state, promote)
	require.NoError(t, applyGachaTrainingAction(state, promote, &GachaActionResult{}))
	require.NoError(t, before.record(state, promote))
	require.Equal(t, 150, own.Training.Stage)
	require.Zero(t, state.Mats["break_seal"])
	for _, stat := range gachaTraining.EffortStats {
		require.Equal(t, 198600, own.Training.Effort[stat.ID])
	}
	train := trainingTestIntent("effort_train_max", "")
	state.Gold = 7650 * gachaGoldUnit
	state.Mats["effort_stone"] = 23
	require.ErrorIs(t, applyGachaTrainingAction(state, train, &GachaActionResult{}), ErrGachaFunds)
	require.Equal(t, 7650*gachaGoldUnit, state.Gold)
	state.Mats["effort_stone"]++
	before = beginGachaCardSpend(state, train)
	require.NoError(t, applyGachaTrainingAction(state, train, &GachaActionResult{}))
	require.NoError(t, before.record(state, train))
	require.Zero(t, state.Gold)
	require.Zero(t, state.Mats["effort_stone"])
	require.NoError(t, resetGachaCard(state, gachaGirl("c01"), own, &GachaActionResult{}, false))
	require.Equal(t, 7650*gachaGoldUnit, state.Gold)
	require.Equal(t, 24, state.Mats["effort_stone"])
	require.Equal(t, 311, state.Mats["break_seal"])
}

func TestGachaEffortRebirthPreservesPaidPrices(test *testing.T) {
	state := battleTestState([]string{"c01"}, 40, 3)
	state.CardInvestmentEdition = gachaInvestmentEdition
	card := state.Girls["c01"]
	card.Training = &GachaCardTraining{Effort: map[string]int{"hp": 7}}
	card.Investment = &GachaCardInvestment{Paid: map[string]int{"gold": 105 * gachaGoldUnit, "effort_stone": 1}}
	require.NoError(test, initializeGachaInvestments(state))
	state.Gold, state.Mats["effort_stone"] = 150*gachaGoldUnit, 1
	intent := trainingTestIntent("effort_train", "")
	before := beginGachaCardSpend(state, intent)
	require.NoError(test, applyGachaTrainingAction(state, intent, &GachaActionResult{}))
	require.NoError(test, before.record(state, intent))
	require.Zero(test, state.Gold)
	require.Equal(test, 255*gachaGoldUnit, card.Investment.Paid["gold"])
	require.NoError(test, resetGachaCard(state, gachaGirl("c01"), card, &GachaActionResult{}, false))
	require.ErrorIs(test, resetGachaCard(state, gachaGirl("c01"), card, &GachaActionResult{}, false), ErrGachaCultivationLocked)
	require.Equal(test, 255*gachaGoldUnit, state.Gold)
	require.Equal(test, 2, state.Mats["effort_stone"])
}

func TestGachaEffortFinalStageStopsAtCap(t *testing.T) {
	state := battleTestState([]string{"c01"}, 40, 3)
	own := state.Girls["c01"]
	own.Training = &GachaCardTraining{Stage: 199, Effort: map[string]int{}}
	for _, stat := range gachaTraining.EffortStats {
		own.Training.Effort[stat.ID] = 258600
	}
	own.Training.Effort["res"]--
	train := trainingTestIntent("effort_train_max", "")
	material := "effort_advanced"
	train.ItemID = &material
	state.Mats[material], state.Gold = 60, 2*30300*gachaGoldUnit
	require.NoError(t, applyGachaTrainingAction(state, train, &GachaActionResult{}))
	require.Equal(t, 258600, own.Training.Effort["res"])
	require.True(t, validGachaCardTraining(own))
	require.ErrorIs(t, applyGachaTrainingAction(state, train, &GachaActionResult{}), ErrGachaCultivationLocked)
	require.ErrorIs(t, applyGachaTrainingAction(state, trainingTestIntent("effort_promote", ""), &GachaActionResult{}), ErrGachaCultivationLocked)
	require.Equal(t, 30, state.Mats[material])
	require.Equal(t, 30300*gachaGoldUnit, state.Gold)
	own.Training.Effort["res"]++
	require.False(t, validGachaCardTraining(own))
	own.Training.Effort["res"]--
	own.Training.Stage++
	require.False(t, validGachaCardTraining(own))
}

func TestGachaTrainingAffectsRealAttacksAndOldRostersStayFrozen(t *testing.T) {
	state := battleTestState([]string{"c01"}, 60, 4)
	state.previousTraining = true
	own := state.Girls["c01"]
	own.Training = &GachaCardTraining{Grade: 1, Plus: 2, Effort: map[string]int{"hp": 2, "atk": 2, "def": 2, "spd": 2, "res": 2}, Skills: map[string]int{"normal": 4, "rage": 4, "passive": 4}}
	for _, side := range []string{"ally", "enemy"} {
		state.previousMastery = false
		fresh, err := gachaSquadUnits(state, side, "a")
		require.NoError(t, err)
		state.previousMastery = true
		old, err := gachaSquadUnits(state, side, "a")
		require.NoError(t, err)
		assert.Greater(t, fresh[0].MaxHP, old[0].MaxHP)
		assert.Greater(t, fresh[0].Atk, old[0].Atk)
		assert.Equal(t, old[0].Spd+1, fresh[0].Spd)
		assert.Equal(t, old[0].Res+1, fresh[0].Res)
		assert.InDelta(t, old[0].girl.Skills.Normal.Mult*1.16, fresh[0].girl.Skills.Normal.Mult, 0.00001)
		assert.InDelta(t, old[0].girl.Skills.Skill.Mult*1.16, fresh[0].girl.Skills.Skill.Mult, 0.00001)
		assert.Zero(t, old[0].castRefund)
		assert.Equal(t, 8, fresh[0].castRefund)
	}
	state.previousMastery = false
	allies, err := gachaSquadUnits(state, "ally", "a")
	require.NoError(t, err)
	enemies, err := gachaSquadUnits(state, "enemy", "e")
	require.NoError(t, err)
	combat := &gachaCombat{allies: allies, waves: [][]*gachaCombatUnit{enemies}, rng: battleTestRNG(), formula: gachaCatalog.Formula, report: &GachaBattleReport{}, pvp: true}
	allies[0].Rage = 0
	combat.act(allies[0])
	assert.Equal(t, gachaCatalog.Formula.RagePerNormal+12, allies[0].Rage)
	allies[0].Rage = gachaCatalog.Formula.RageMax
	combat.act(allies[0])
	assert.Equal(t, 8, allies[0].Rage)
	require.Len(t, combat.report.Events, 2)
	assert.False(t, combat.report.Events[0].Skill)
	assert.True(t, combat.report.Events[1].Skill)
}

func TestGachaSkillClockDoesNotBankTimeAtCapacityOrOnClockRollback(t *testing.T) {
	base := time.Unix(1000, 0)
	state := newGachaState(base)
	state.SkillPool, state.Daily.SkillSpent = nil, 4
	require.NoError(t, regenGachaSkillPool(state, base))
	assert.Equal(t, 16, state.SkillPool.Points)
	state.SkillPool.Points = 0
	for _, check := range []struct {
		elapsed time.Duration
		points  int
		anchor  time.Duration
	}{{19999 * time.Millisecond, 0, 0}, {20 * time.Second, 1, 20 * time.Second}, {61 * time.Second, 3, 60 * time.Second}, {23 * time.Second, 3, 60 * time.Second}, {time.Hour, 20, time.Hour}} {
		require.NoError(t, regenGachaSkillPool(state, base.Add(check.elapsed)))
		assert.Equal(t, check.points, state.SkillPool.Points)
		assert.Equal(t, base.Add(check.anchor).UnixMilli(), state.SkillPool.TickAt)
	}
	state.Gold = gachaTraining.SkillPool.UpgradeGoldBase
	require.NoError(t, applyGachaSkillAction(state, trainingTestIntent("skill_point", "normal"), &GachaActionResult{}, base.Add(2*time.Hour)))
	require.NoError(t, regenGachaSkillPool(state, base.Add(2*time.Hour+19*time.Second)))
	assert.Equal(t, 19, state.SkillPool.Points)
	require.NoError(t, regenGachaSkillPool(state, base.Add(2*time.Hour+20*time.Second)))
	assert.Equal(t, 20, state.SkillPool.Points)
	state.SkillPool.Points = 21
	require.ErrorIs(t, regenGachaSkillPool(state, base), ErrGachaRunState)
}

func TestGachaSkillLevelZeroThroughMaximumAndRestoredCombat(t *testing.T) {
	state := battleTestState([]string{"c01"}, gachaCatalog.Growth.MaxLevel, 4)
	own := state.Girls["c01"]
	maxLevel := own.Level
	require.Greater(t, maxLevel, 120)
	own.PeakLevel = maxLevel
	own.Training = &GachaCardTraining{Grade: 1, Skills: map[string]int{"normal": maxLevel - 1, "rage": maxLevel, "passive": maxLevel}}
	state.SkillPool = &GachaSkillPool{Points: 7}
	state.Gold = gachaTraining.SkillPool.UpgradeGoldBase + gachaTraining.SkillPool.UpgradeGoldStep*(maxLevel-1)
	base := time.Unix(2000, 0)
	intent := trainingTestIntent("skill_auto", "normal")
	require.NoError(t, applyGachaSkillAction(state, intent, &GachaActionResult{}, base))
	assert.Equal(t, maxLevel, own.Training.Skills["normal"])
	assert.Equal(t, 6, state.SkillPool.Points)
	assert.Zero(t, state.Gold)
	assert.False(t, validGachaSkillRanks(own, false))
	for _, level := range []int{0, 1, 11, maxLevel} {
		own.Level, own.Exp = level, 0
		require.NoError(t, func() error { _, err := gachaSquadUnits(state, "enemy", "e"); return err }())
		units, err := gachaSquadUnits(state, "ally", "a")
		require.NoError(t, err)
		assert.InDelta(t, gachaGirl("c01").Skills.Normal.Mult*(1+float64(level)*0.005), units[0].girl.Skills.Normal.Mult, 0.00001)
		assert.Equal(t, level/5, units[0].castRefund)
		assert.Equal(t, level/4, units[0].rageBonus)
		require.ErrorIs(t, applyGachaSkillAction(state, intent, &GachaActionResult{}, base), ErrGachaCultivationLocked)
		assert.Equal(t, maxLevel, own.Training.Skills["normal"])
	}
	own.Training.Skills["normal"]++
	assert.False(t, validGachaSkillRanks(own, true))
}

func TestGachaAdvancedEffortCostsClampAndFailureAtomicity(t *testing.T) {
	state := battleTestState([]string{"c01"}, 40, 3)
	own := state.Girls["c01"]
	state.Daily.EffortSpent = map[string]int{"c01": 10}
	state.Mats["effort_stone"], state.Mats["training_ink"], state.Mats["effort_advanced"] = 100, 100, 4
	state.Gold = 12 * gachaTraining.EffortGoldBase
	intent := trainingTestIntent("effort_train_max", "")
	material := "effort_advanced"
	intent.ItemID = &material
	require.NoError(t, ValidateGachaAction(intent))
	require.NoError(t, applyGachaTrainingActionWithRandom(state, intent, &GachaActionResult{}, func(n int) (int, error) { return n - 1, nil }))
	assert.Equal(t, 140, own.Training.Effort["res"])
	assert.Zero(t, own.Training.Effort["hp"])
	assert.Zero(t, state.Gold)
	assert.Zero(t, state.Mats[material])
	assert.Equal(t, 100, state.Mats["effort_stone"])
	assert.Equal(t, 100, state.Mats["training_ink"])
	assert.Equal(t, 10, state.Daily.EffortSpent["c01"])
	intent.Action = "effort_train"
	state.Gold = 10000
	require.ErrorIs(t, applyGachaTrainingAction(state, intent, &GachaActionResult{}), ErrGachaFunds)
	assert.Zero(t, own.Training.Effort["atk"])
	assert.Equal(t, 10000, state.Gold)
	material = "training_ink"
	require.ErrorIs(t, ValidateGachaAction(intent), ErrGachaIntent)
}

func TestGachaEffortConversionLossAndRandomTargets(t *testing.T) {
	for _, material := range gachaTraining.EffortMaterials {
		for _, high := range []bool{false, true} {
			state := battleTestState([]string{"c01"}, 40, 3)
			state.Mats[material.ID], state.Gold = 1, 1000*gachaGoldUnit
			intent := trainingTestIntent("effort_train", "")
			intent.ItemID = &material.ID
			random := func(n int) (int, error) {
				if high {
					return n - 1, nil
				}
				return 0, nil
			}
			require.NoError(t, applyGachaTrainingActionWithRandom(state, intent, &GachaActionResult{}, random))
			raw := gachaTraining.EffortStages[0].Gain * material.GainMultiplier
			expected, target := raw-1, "hp"
			if high {
				expected, target = raw-raw*material.MaxLossPercent/100, "res"
			}
			assert.Equal(t, gachaStarEffortGain(expected, state.starFactors("c01", state.Girls["c01"])), state.Girls["c01"].Training.Effort[target])
			assert.Less(t, expected, raw)
			assert.GreaterOrEqual(t, expected*100, raw*(100-material.MaxLossPercent))
			assert.Zero(t, state.Mats[material.ID])
		}
	}
	// A client cannot steer the random target by including an old stat choice.
	assert.ErrorIs(t, ValidateGachaAction(trainingTestIntent("effort_train", "atk")), ErrGachaIntent)
}

func TestGachaEffortRedistributesOverflowAndStopsBeforeExtraCosts(t *testing.T) {
	state := battleTestState([]string{"c01"}, 40, 3)
	own := state.Girls["c01"]
	own.Training = &GachaCardTraining{Effort: map[string]int{"hp": 159, "atk": 154, "def": 160, "spd": 160, "res": 160}}
	state.Mats["effort_stone"], state.Mats["break_seal"], state.Gold = 20, 1, 10000*gachaGoldUnit
	out := &GachaActionResult{}
	require.ErrorIs(t, applyGachaTrainingAction(state, trainingTestIntent("effort_promote", ""), out), ErrGachaCultivationLocked)
	require.NoError(t, applyGachaTrainingActionWithRandom(state, trainingTestIntent("effort_train_max", ""), out, func(n int) (int, error) { return 0, nil }))
	for _, stat := range gachaTraining.EffortStats {
		assert.Equal(t, 160, own.Training.Effort[stat.ID])
	}
	assert.Equal(t, 19, state.Mats["effort_stone"])
	assert.Equal(t, 10000*gachaGoldUnit-gachaTraining.EffortGoldBase, state.Gold)
	assert.Contains(t, out.Drops[0], "属性条 +7")
	assert.Contains(t, out.Drops[0], "全满溢出 2")
	require.ErrorIs(t, applyGachaTrainingAction(state, trainingTestIntent("effort_train", ""), &GachaActionResult{}), ErrGachaCultivationLocked)
	require.NoError(t, applyGachaTrainingAction(state, trainingTestIntent("effort_promote", ""), &GachaActionResult{}))
	assert.Equal(t, 1, own.Training.Stage)
	for _, stat := range gachaTraining.EffortStats {
		assert.Equal(t, 160, own.Training.Effort[stat.ID])
	}
}

func TestGachaEffortRandomFailureDoesNotPartiallySpendOrModifyBars(t *testing.T) {
	state := battleTestState([]string{"c01"}, 40, 3)
	own := state.Girls["c01"]
	own.Training = &GachaCardTraining{Effort: map[string]int{"hp": 1}}
	state.Mats["effort_stone"], state.Gold = 2, 1000*gachaGoldUnit
	failure, calls := errors.New("random unavailable"), 0
	out := &GachaActionResult{}
	err := applyGachaTrainingActionWithRandom(state, trainingTestIntent("effort_train_max", ""), out, func(n int) (int, error) {
		calls++
		if calls == 3 {
			return 0, failure
		}
		return 0, nil
	})
	require.ErrorIs(t, err, failure)
	assert.Equal(t, map[string]int{"hp": 1}, own.Training.Effort)
	assert.Equal(t, 2, state.Mats["effort_stone"])
	assert.Equal(t, 1000*gachaGoldUnit, state.Gold)
	assert.Empty(t, out.Drops)
}

func TestGachaEffortSourcesAwardBothMaterials(t *testing.T) {
	for _, kind := range []string{"campaign", "campaign_boss", "rift", "nightmare"} {
		assert.Positive(t, gachaTraining.Drops[kind]["effort_stone"])
	}
	assert.Equal(t, 1, gachaTraining.Drops["rift"]["effort_advanced"])
	assert.Equal(t, 2, gachaTraining.Drops["nightmare"]["effort_advanced"])
}
