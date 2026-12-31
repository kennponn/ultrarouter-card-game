package model

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestCalendarCheckinDayAndMonth(t *testing.T) {
	now := time.Date(2028, 2, 28, 15, 59, 59, 0, time.UTC)
	s := newGachaState(now)
	require.NoError(t, normalizeGachaProgression(s, now, DefaultGachaProgressionConfig()))
	day := s.Daily.Date
	in := GachaActionIntent{RequestID: uuid.NewString(), Action: "checkin_claim", ItemID: &day}
	require.NoError(t, ValidateGachaAction(in))
	count := 1
	in.Count = &count
	require.ErrorIs(t, ValidateGachaAction(in), ErrGachaIntent)
	in.Count, in.ItemID = nil, nil
	require.ErrorIs(t, ValidateGachaAction(in), ErrGachaIntent)
	for _, reward := range gachaCheckinRewards {
		_, ok := gachaMailResource(s, reward.ID)
		require.True(t, ok)
		setGachaMailResource(s, reward.ID, gachaMaxResource)
	}
	before := s.Gold
	out := &GachaActionResult{}
	require.ErrorIs(t, claimGachaCheckin(s, day, out, now), ErrGachaCapacity)
	require.Equal(t, before, s.Gold)
	require.Empty(t, s.Checkins)
	for _, reward := range gachaCheckinRewards {
		setGachaMailResource(s, reward.ID, 0)
	}
	rewardRoll := 0
	reward, ok := gachaCheckinRewardAt(rewardRoll)
	require.True(t, ok)
	require.NoError(t, claimGachaCheckinWithRolls(s, day, out, now, rewardRoll, gachaCheckinCritChance))
	require.Len(t, s.Checkins[day], 2)
	require.Equal(t, before+1000*gachaGoldUnit, s.Gold)
	require.Equal(t, reward.Amount, s.Checkins[day][reward.ID])
	require.Len(t, out.Drops, 2)
	require.ErrorIs(t, claimGachaCheckin(s, day, out, now), ErrGachaCheckin)
	now = now.Add(time.Second)
	regenGachaState(s, now)
	require.Equal(t, "2028-02-29", s.Daily.Date)
	require.ErrorIs(t, claimGachaCheckin(s, day, out, now), ErrGachaCheckin)
	require.NoError(t, claimGachaCheckin(s, s.Daily.Date, out, now))
	require.Len(t, s.Checkins, 2)
	regenGachaState(s, now.AddDate(0, 0, 1))
	require.Empty(t, s.Checkins)
}

func TestCheckinRewardRatesAndCriticalDouble(t *testing.T) {
	totalWeight := 0
	weights := make(map[string]int, len(gachaCheckinRewards))
	for _, reward := range gachaCheckinRewards {
		totalWeight += reward.Weight
		weights[reward.ID] = reward.Weight
		_, ok := gachaMailResource(newGachaState(time.Now()), reward.ID)
		require.True(t, ok, reward.ID)
	}
	require.Equal(t, gachaCheckinRewardRollRange, totalWeight)
	require.Equal(t, map[string]int{
		"chip_xp_1": 1208, "gem_xp_1": 1207, "curio_xp_1": 1207, "training_ink": 1207,
		"forge_ore": 1207, "training_manual": 1207, "gear_rivet": 1207, "gear_material_box": 700,
		"limited_ticket": 50, "permits": 200, "gem_ticket": 200, "chip_ticket": 200, "curio_ticket": 200,
	}, weights)
	require.Less(t, weights["limited_ticket"]*100, totalWeight, "limited ticket must stay under 1%%")
	for _, id := range []string{"permits", "gem_ticket", "chip_ticket", "curio_ticket"} {
		require.Less(t, weights[id]*100, 3*totalWeight, id+" must stay under 3%")
	}
	roll := 0
	for _, expected := range gachaCheckinRewards {
		first, ok := gachaCheckinRewardAt(roll)
		require.True(t, ok)
		require.Equal(t, expected.ID, first.ID)
		last, ok := gachaCheckinRewardAt(roll + expected.Weight - 1)
		require.True(t, ok)
		require.Equal(t, expected.ID, last.ID)
		roll += expected.Weight
	}
	_, ok := gachaCheckinRewardAt(-1)
	require.False(t, ok)
	_, ok = gachaCheckinRewardAt(gachaCheckinRewardRollRange)
	require.False(t, ok)

	findRoll := func(id string) int {
		roll := 0
		for _, reward := range gachaCheckinRewards {
			if reward.ID == id {
				return roll
			}
			roll += reward.Weight
		}
		t.Fatalf("missing check-in reward %q", id)
		return 0
	}
	tests := []struct {
		name       string
		rewardID   string
		starPass   bool
		critRoll   int
		wantAmount int
	}{
		{name: "star pass ore critical", rewardID: "forge_ore", starPass: true, critRoll: 0, wantAmount: 114},
		{name: "common", rewardID: "chip_xp_1", critRoll: 10, wantAmount: 5},
		{name: "star pass common", rewardID: "gem_xp_1", starPass: true, critRoll: 10, wantAmount: 7},
		{name: "star pass adds two vouchers", rewardID: "limited_ticket", starPass: true, critRoll: 10, wantAmount: 3},
		{name: "critical doubles pass voucher", rewardID: "curio_ticket", starPass: true, critRoll: gachaCheckinCritChance - 1, wantAmount: 6},
		{name: "ordinary equipment material box", rewardID: "gear_material_box", critRoll: 10, wantAmount: 1},
		{name: "equipment bonus", rewardID: "gear_material_box", starPass: true, critRoll: 10, wantAmount: 153},
		{name: "equipment critical", rewardID: "gear_material_box", starPass: true, critRoll: 0, wantAmount: 156},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			now := time.Date(2028, 2, 28, 15, 59, 59, 0, time.UTC)
			state := newGachaState(now)
			require.NoError(t, normalizeGachaProgression(state, now, DefaultGachaProgressionConfig()))
			require.NoError(t, syncGachaMailbox(state))
			day := state.Daily.Date
			if test.starPass {
				state.Mailbox.Redeemed[gachaStarPassMarker] = true
			}
			beforeGold := state.Gold
			out := &GachaActionResult{}
			require.NoError(t, claimGachaCheckinWithRolls(state, day, out, now, findRoll(test.rewardID), test.critRoll))
			require.Equal(t, beforeGold+1000*gachaGoldUnit, state.Gold)
			require.Equal(t, test.wantAmount, state.Checkins[day][test.rewardID])
			if test.starPass {
				require.Equal(t, 1, state.Checkins[day][gachaBreakthroughPack90])
				require.Equal(t, 1, state.Mats[gachaBreakthroughPack90])
				if test.rewardID != "forge_ore" {
					require.Equal(t, 100, state.Checkins[day]["forge_ore"])
				}
			} else {
				require.NotContains(t, state.Checkins[day], gachaBreakthroughPack90)
				require.NotContains(t, state.Checkins[day], "forge_ore")
			}
			for id, want := range map[string]int{
				"stellar_core": 15, "gem_choice_chest_stellar": 5, "chip_choice_chest_origin": 5, "curio_choice_chest_apocalypse": 5,
				"gem_xp_3": 100, "chip_xp_3": 100, "curio_xp_3": 100,
				"season_ssr_choice": 10, "season_sr_choice": 20, "season_s_choice": 20,
				"astral_treatise": 50,
				"potential_xp_2":  30,
			} {
				if test.starPass {
					require.Equal(t, want, state.Checkins[day][id], id)
					require.Equal(t, want, state.Mats[id], id)
				} else {
					require.NotContains(t, state.Checkins[day], id)
					require.Zero(t, state.Mats[id])
				}
			}
			if test.rewardID != "gear_material_box" {
				if test.starPass {
					require.Equal(t, 150, state.Mats["gear_material_box"])
				} else {
					require.Zero(t, state.Mats["gear_material_box"])
				}
			}
			if test.critRoll < gachaCheckinCritChance {
				require.Equal(t, gachaCheckinCritMessage, out.Drops[0])
			} else {
				require.NotContains(t, out.Drops, gachaCheckinCritMessage)
			}
		})
	}
}

func TestCheckinStreakAcrossMonths(t *testing.T) {
	start := time.Date(2027, 12, 30, 23, 59, 59, 0, gameZone)
	for _, owned := range []bool{false, true} {
		s := newGachaState(start)
		s.Mailbox = &GachaMailbox{Redeemed: map[string]bool{gachaStarPassMarker: owned}}
		gearBoxTotal := 0
		stellarCoreTotal := 0
		chestTotal := 0
		upgradeTotal := 0
		potentialTotal := 0
		for day := 1; day <= 100; day++ {
			at := start.AddDate(0, 0, day-1)
			regenGachaState(s, at)
			regenGachaState(s, at)
			if at.Day() == 1 {
				require.Empty(t, s.Checkins)
			}
			before := s.Gold
			preview := s.Daily.CheckinBonus
			require.NoError(t, claimGachaCheckinWithRolls(s, s.Daily.Date, &GachaActionResult{}, at, 0, 0))
			require.Equal(t, day, s.CheckinStreak)
			require.Equal(t, before+gachaCheckinGold+preview, s.Gold)
			require.ErrorIs(t, claimGachaCheckin(s, s.Daily.Date, &GachaActionResult{}, at), ErrGachaCheckin)
			if day == 2 {
				require.Equal(t, 25*gachaGoldUnit, preview)
			}
			if day == 21 || day > 21 && !owned {
				require.Equal(t, 500*gachaGoldUnit, preview)
			}
			if day == 100 && owned {
				require.Equal(t, 658*gachaGoldUnit, preview)
			}
			if owned {
				rewards := s.Checkins[s.Daily.Date]
				gearBoxAmount := 150 + int(int64(150)*int64(preview)/int64(gachaCheckinGold))
				gearBoxTotal += gearBoxAmount
				stellarCoreAmount := 15 + int(int64(15)*int64(preview)/int64(gachaCheckinGold))
				stellarCoreTotal += stellarCoreAmount
				chestAmount := 5 + (preview/gachaGoldUnit+199)/200
				chestTotal += chestAmount
				upgradeAmount := 100 + preview/gachaGoldUnit/10
				upgradeTotal += upgradeAmount
				potentialAmount := 30 + int(int64(30)*int64(preview)/int64(gachaCheckinGold))
				potentialTotal += potentialAmount
				require.Equal(t, 1, rewards[gachaBreakthroughPack90])
				require.Equal(t, 100, rewards["forge_ore"])
				require.Equal(t, gearBoxAmount, rewards["gear_material_box"])
				require.Equal(t, gearBoxTotal, s.Mats["gear_material_box"])
				for _, id := range []string{"gem_xp_3", "chip_xp_3", "curio_xp_3"} {
					require.Equal(t, upgradeAmount, rewards[id], id)
					require.Equal(t, upgradeTotal, s.Mats[id], id)
				}
				require.Equal(t, 10+preview/gachaGoldUnit/100, rewards["season_ssr_choice"])
				require.Equal(t, 20+preview/gachaGoldUnit/50, rewards["season_sr_choice"])
				require.Equal(t, 20+preview/gachaGoldUnit/50, rewards["season_s_choice"])
				require.Equal(t, 50+preview/gachaGoldUnit/20, rewards["astral_treatise"])
				require.Equal(t, potentialAmount, rewards["potential_xp_2"])
				require.Equal(t, potentialTotal, s.Mats["potential_xp_2"])
				require.Equal(t, stellarCoreAmount, rewards["stellar_core"])
				require.Equal(t, stellarCoreTotal, s.Mats["stellar_core"])
				for _, id := range gachaCheckinChests {
					require.Equal(t, chestAmount, rewards[id], id)
					require.Equal(t, chestTotal, s.Mats[id], id)
				}
			}
		}
		next := start.AddDate(0, 0, 101)
		regenGachaState(s, next)
		require.Zero(t, s.CheckinStreak)
		require.Zero(t, s.Daily.CheckinBonus)
		require.NoError(t, claimGachaCheckinWithRolls(s, s.Daily.Date, &GachaActionResult{}, next, 0, 0))
		require.Equal(t, 1, s.CheckinStreak)
		require.Equal(t, gachaCheckinGold, s.Checkins[s.Daily.Date]["gold"])
		if owned {
			for id, want := range map[string]int{
				"gear_material_box": 150, "stellar_core": 15,
				"gem_choice_chest_stellar": 5, "chip_choice_chest_origin": 5, "curio_choice_chest_apocalypse": 5,
				"gem_xp_3": 100, "chip_xp_3": 100, "curio_xp_3": 100,
				"season_ssr_choice": 10, "season_sr_choice": 20, "season_s_choice": 20,
				"astral_treatise": 50,
				"potential_xp_2":  30,
			} {
				require.Equal(t, want, s.Checkins[s.Daily.Date][id], id)
			}
		}
	}
}

func TestCheckinLegacyHistoryAndCapacity(t *testing.T) {
	now := time.Date(2028, 3, 1, 0, 0, 0, 0, gameZone)
	s := newGachaState(now.Add(-time.Second))
	s.Mailbox = &GachaMailbox{Redeemed: map[string]bool{gachaStarPassMarker: true}}
	s.Checkins = map[string]map[string]int{
		"2028-02-26": {"gold": 200},
		"2028-02-28": {"gold": 1000},
		"2028-02-29": {"gold": 1000},
	}
	regenGachaState(s, now)
	require.Empty(t, s.Checkins)
	require.Equal(t, 2, s.CheckinStreak)
	require.Equal(t, 50*gachaGoldUnit, s.Daily.CheckinBonus)
	gold := s.Gold
	claim := func() error {
		return claimGachaCheckinWithRolls(s, s.Daily.Date, &GachaActionResult{}, now, 0, 0)
	}
	for id, qty := range map[string]int{
		"stellar_core": 15, "gem_choice_chest_stellar": 6, "chip_choice_chest_origin": 6, "curio_choice_chest_apocalypse": 6,
		gachaBreakthroughPack90: 1, "forge_ore": 100,
		"gear_material_box": 157, "gem_xp_3": 105, "chip_xp_3": 105, "curio_xp_3": 105,
		"season_ssr_choice": 10, "season_sr_choice": 21, "season_s_choice": 21,
		"astral_treatise": 52,
		"potential_xp_2":  31,
	} {
		s.Mats[id] = gachaMaxResource - qty + 1
		require.ErrorIs(t, claim(), ErrGachaCapacity)
		require.Equal(t, gold, s.Gold)
		require.Empty(t, s.Checkins)
		require.Equal(t, 2, s.CheckinStreak)
		require.Equal(t, "2028-02-29", s.LastCheckin)
		s.Mats[id] = 0
	}
	require.NoError(t, claim())
	require.Equal(t, 3, s.CheckinStreak)
	require.Equal(t, gold+1050*gachaGoldUnit, s.Gold)
}

func TestCalendarGoldRebateBoundariesAndRefund(t *testing.T) {
	start := time.Date(2026, 12, 15, 16, 0, 0, 0, time.UTC)
	s := newGachaState(start.Add(-time.Second))
	out := &GachaActionResult{}
	require.NoError(t, applyGachaGoldRebate(s, 50, out))
	require.Zero(t, s.Daily.GoldSpent)
	regenGachaState(s, start)
	before := s.Gold
	for _, n := range []int{45, 1} {
		s.Gold -= n
		require.NoError(t, applyGachaGoldRebate(s, n, out))
	}
	require.Equal(t, 46, s.Daily.GoldSpent)
	require.Equal(t, before-23, s.Gold)
	id := "c01"
	in := GachaActionIntent{Action: "skill_point", GirlID: &id}
	spend := beginGachaCardSpend(s, in)
	s.Gold -= 100
	require.NoError(t, applyGachaGoldRebate(s, 100, out))
	require.NoError(t, spend.record(s, in))
	require.Equal(t, 50, s.Girls[id].Investment.Paid["gold"])
	regenGachaState(s, start.Add(24*time.Hour))
	require.NoError(t, applyGachaGoldRebate(s, 200, &GachaActionResult{}))
	require.Zero(t, s.Daily.GoldSpent)
	require.Equal(t, before-73, s.Gold)
}

func TestCalendarLotteryCountsCostOnce(t *testing.T) {
	s := newGachaState(time.Date(2026, 12, 16, 0, 0, 0, 0, gameZone))
	n := 1
	in := GachaActionIntent{Action: "gold_draw", Choice: &s.Daily.Date, Count: &n}
	s.Gold = gachaMaxGold - 96_000
	require.ErrorIs(t, applyGachaGoldDraw(s, in, &GachaActionResult{}), ErrGachaCapacity)
	require.Zero(t, s.Daily.GoldSpent)
	s.Gold = 5000
	out := &GachaActionResult{}
	require.NoError(t, applyGachaGoldDraw(s, in, out))
	require.Equal(t, 5000, s.Daily.GoldSpent)
	require.Equal(t, 2500, out.GoldDraw.Rebate)
	require.Equal(t, s.Gold, out.GoldDraw.Prize+2500)
	require.Equal(t, s.Gold-5000, out.GoldDraw.Net)
	require.Equal(t, *out.GoldDraw, s.GoldDrawHistory[0])
}
