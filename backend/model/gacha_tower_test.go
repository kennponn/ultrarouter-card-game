package model

import (
	"fmt"
	"slices"
	"testing"
	"time"
)

func TestTowerReinforcementBandsAndBothEffortMaterials(t *testing.T) {
	for floor := 1; floor <= 500; floor++ {
		maxTier := 1
		if floor >= 75 {
			maxTier = 2
		}
		if floor >= 150 {
			maxTier = 3
		}
		pool := towerChestPool(floor)
		if len(pool) != 2+maxTier*3 || !slices.Contains(pool, "effort_stone") || !slices.Contains(pool, "effort_advanced") {
			t.Fatal("invalid effort and reinforcement pool", floor, pool)
		}
		for _, family := range []string{"gem", "chip", "curio"} {
			for tier := 1; tier <= 3; tier++ {
				id := fmt.Sprintf("%s_xp_%d", family, tier)
				if slices.Contains(pool, id) != (tier <= maxTier) {
					t.Fatal("wrong tier available", floor, id)
				}
			}
		}
		if floor%5 != 0 {
			continue
		}
		for index, id := range pool {
			prizes, err := towerChest(floor, func(n int) (int, error) {
				if n != len(pool) {
					t.Fatal("random used unfiltered pool", floor, n)
				}
				return index, nil
			})
			if err != nil || prizes[id] <= 0 || prizes["gold"] <= 0 || len(prizes) != 2 {
				t.Fatal("wrong chest prize", floor, prizes, err)
			}
		}
	}
}

func TestTowerFirstClearAndRankingRespectFloorThresholds(t *testing.T) {
	now := time.Now()
	for _, floor := range []int{50, 100, 150, 250, 350, 450, 500} {
		state := newGachaState(now)
		if err := syncGachaTower(state, now); err != nil {
			t.Fatal(err)
		}
		state.Tower.Best = floor
		round := "1"
		if err := applyTowerState(state, GachaActionIntent{Action: "tower_claim", Count: &floor, Choice: &round}, &GachaActionResult{}, now); err != nil {
			t.Fatal(err)
		}
		if state.Mats["effort_stone"] <= 0 || state.Mats["effort_advanced"] <= 0 {
			t.Fatal("missing first-clear effort materials", floor)
		}
		maxTier := 1
		if floor >= 75 {
			maxTier = 2
		}
		if floor >= 150 {
			maxTier = 3
		}
		ranking := towerReward(1, floor)
		for _, family := range []string{"gem", "chip", "curio"} {
			for tier := 1; tier <= 3; tier++ {
				id := fmt.Sprintf("%s_xp_%d", family, tier)
				if (state.Mats[id] > 0) != (tier == maxTier) || (ranking[id] > 0) != (tier == maxTier) {
					t.Fatal("first clear or ranking bypassed threshold", floor, id)
				}
			}
		}
	}
	if towerReward(1, 0) != nil || towerReward(0, 75) != nil {
		t.Fatal("ineligible ranking received rewards")
	}
}

func TestTowerFinalRewardBudgetAndCurioChoiceShops(t *testing.T) {
	for n, rank := range []int{1, 2, 3, 4, 11, 51, 101, 501} {
		got := towerReward(rank, 150)
		if got["limited_ticket"] != []int{10, 8, 6, 5, 4, 3, 2, 1}[n] {
			t.Fatal("unexpected rank ticket budget", rank, got["limited_ticket"])
		}
		wantStones := []int{100, 30, 20, 15, 10, 4, 2, 1}[n]
		for _, id := range []string{"gem_xp_3", "chip_xp_3", "curio_xp_3"} {
			if got[id] != wantStones {
				t.Fatal("unexpected rank stone budget", rank, id, got[id])
			}
		}
		if got["gear_material_box"] != []int{150, 50, 30, 20, 10, 2, 1, 1}[n] {
			t.Fatal("unexpected rank gear box budget", rank, got["gear_material_box"])
		}
	}
	for _, item := range []struct {
		id, resource string
		price        int
	}{{"tower_curio_orange", "curio_choice_chest_orange", 60000}, {"tower_curio_red", "curio_choice_chest_red", 300000}} {
		now := time.Now()
		s := newGachaState(now)
		if err := syncGachaTower(s, now); err != nil {
			t.Fatal(err)
		}
		s.Mats["trial_coin"] = item.price
		s.Mats[item.resource] = 0
		round, count := fmt.Sprint(s.Tower.Round), 1
		intent := GachaActionIntent{Action: "tower_shop", ItemID: &item.id, Choice: &round, Count: &count}
		if err := applyTowerState(s, intent, &GachaActionResult{}, now); err != nil {
			t.Fatal(err)
		}
		if s.Mats["trial_coin"] != 0 || s.Mats[item.resource] != 1 {
			t.Fatal("choice shop did not exchange exactly one box", item.id)
		}
		if err := applyTowerState(s, intent, &GachaActionResult{}, now); err != ErrGachaShopLimit {
			t.Fatal("choice shop allowed buying past its limit", err)
		}
	}
}

func TestTowerChestRejectsInvalidFloorAndRandomIndex(t *testing.T) {
	for _, floor := range []int{0, 4, 74, 501} {
		if _, err := towerChest(floor, func(int) (int, error) { t.Fatal("invalid floor drew rewards"); return 0, nil }); err != ErrGachaIntent {
			t.Fatal("invalid chest floor", floor, err)
		}
	}
	for _, index := range []int{-1, len(towerChestPool(75))} {
		if _, err := towerChest(75, func(int) (int, error) { return index, nil }); err != ErrGachaRunState {
			t.Fatal("invalid reward index accepted", index, err)
		}
	}
}

func TestTowerEconomyAndFloors(t *testing.T) {
	total := 0
	for i := 1; i <= 500; i++ {
		total += towerCoin(i)
		stage := towerStage(i)
		if stage.EnemyLv < 1 || stage.EnemyLv > 200 || stage.Waves != 1 {
			t.Fatal("invalid stage", i)
		}
		if i == 110 && total != 1450 {
			t.Fatal("110-floor income", total)
		}
	}
	if total != 19000 {
		t.Fatal("500-floor income", total)
	}
	if towerStage(501).ID != "" {
		t.Fatal("generated floor 501")
	}
	for _, r := range gachaTowerRules.Rewards {
		if r.Tickets < 1 {
			t.Fatal("daily minimum ticket reward")
		}
	}
}
func TestTowerResetUsesLastRoundAndSweepPaysOnce(t *testing.T) {
	now := time.Date(2026, 12, 5, 12, 0, 0, 0, gameZone)
	s := newGachaState(now)
	if err := syncGachaTower(s, now); err != nil {
		t.Fatal(err)
	}
	shelf := slices.Clone(s.Tower.ShopShards)
	s.Tower.Cleared = 90
	s.Tower.Path = []string{"ward", "ward", "ward", "ward", "ward", "ward", "ward", "ward"}
	s.Tower.Best = 150
	count, round := 90, "1"
	out := &GachaActionResult{}
	reset := GachaActionIntent{Action: "tower_reset", Count: &count, Choice: &round}
	if err := applyTowerState(s, reset, out, now); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(shelf, s.Tower.ShopShards) {
		t.Fatal("tower reset rerolled the weekly shop")
	}
	if s.Tower.Cleared != 0 || s.Tower.SweepTarget != 90 || s.Tower.Best != 150 || s.Tower.Round != 2 {
		t.Fatal("incorrect reset")
	}
	round = "2"
	if err := applyTowerState(s, reset, &GachaActionResult{}, now); err != ErrGachaTower {
		t.Fatal("second reset allowed", err)
	}
	sweep := GachaActionIntent{Action: "tower_sweep", Count: &count, Choice: &round}
	if err := applyTowerState(s, sweep, &GachaActionResult{}, now); err != nil {
		t.Fatal(err)
	}
	coins := s.Mats["trial_coin"]
	if coins != 1100 || s.Tower.Locked != nil || len(s.Tower.Chests) != 18 || s.Tower.Cleared != 90 {
		t.Fatal("sweep result invalid")
	}
	if err := applyTowerState(s, sweep, &GachaActionResult{}, now); err != ErrGachaTower || s.Mats["trial_coin"] != coins {
		t.Fatal("sweep paid twice")
	}
	if err := syncGachaTower(s, now.AddDate(0, 0, 1)); err != nil || s.Tower.Cleared != 90 {
		t.Fatal("midnight reset progress")
	}
}

func TestTowerRoutesAreLockedAndAdjacent(t *testing.T) {
	run := &GachaTowerState{DesignVersion: gachaTowerDesign.Version}
	if err := towerRouteChoice(run, "edge:blade"); err != nil {
		t.Fatal(err)
	}
	if err := towerRouteChoice(run, "spring:blade"); err != ErrGachaTower {
		t.Fatal("changed oath", err)
	}
	if err := towerRouteChoice(run, "edge:ward"); err != ErrGachaTower {
		t.Fatal("changed committed node", err)
	}
	run.Cleared = 5
	if err := towerRouteChoice(run, "edge:flow"); err != ErrGachaTower {
		t.Fatal("jumped lane", err)
	}
	if err := towerRouteChoice(run, "edge:ward"); err != nil {
		t.Fatal(err)
	}
	if len(run.Path) != 2 || run.Path[1] != "ward" {
		t.Fatal("route was not retained")
	}
}

func TestTowerLegacyProgressCannotSweepNewDifficulty(t *testing.T) {
	now := time.Date(2026, 12, 6, 12, 0, 0, 0, gameZone)
	s := newGachaState(now)
	s.Tower = &GachaTowerState{Version: 1, Round: 1, Cleared: 200, Best: 250, Chests: map[int]bool{}, Claims: map[int]bool{}, Bought: map[string]int{}}
	if err := syncGachaTower(s, now); err != nil {
		t.Fatal(err)
	}
	if s.Tower.DesignVersion != "tower-legacy" {
		t.Fatal("old run incorrectly calibrated")
	}
	count, round := 200, "1"
	if err := applyTowerState(s, GachaActionIntent{Action: "tower_reset", Count: &count, Choice: &round}, &GachaActionResult{}, now); err != nil {
		t.Fatal(err)
	}
	if s.Tower.Best != 250 || s.Tower.SweepAvailable || s.Tower.SweepTarget != 0 || s.Tower.DesignVersion != gachaTowerDesign.Version {
		t.Fatal("legacy rewards or new-version sweep invalid")
	}
}
func TestTowerFirstClearClaimIsPermanent(t *testing.T) {
	now := time.Now()
	s := newGachaState(now)
	if err := syncGachaTower(s, now); err != nil {
		t.Fatal(err)
	}
	s.Tower.Best = 50
	count, round := 50, "1"
	in := GachaActionIntent{Action: "tower_claim", Count: &count, Choice: &round}
	if err := applyTowerState(s, in, &GachaActionResult{}, now); err != nil {
		t.Fatal(err)
	}
	tickets := s.Mats["limited_ticket"]
	if tickets != 0 {
		t.Fatal("milestone ticket count", tickets)
	}
	if err := applyTowerState(s, in, &GachaActionResult{}, now); err != ErrGachaTower || s.Mats["limited_ticket"] != tickets {
		t.Fatal("first clear paid twice")
	}
}

func TestTowerHistoryOnlyEveryFiftyAndLegacyClaimsRemain(t *testing.T) {
	now := time.Now()
	s := newGachaState(now)
	if err := syncGachaTower(s, now); err != nil {
		t.Fatal(err)
	}
	s.Tower.Best = 500
	s.Tower.Claims[5], s.Tower.Claims[50] = true, true
	round := "1"
	for _, floor := range []int{0, 5, 45, 55, 75, 495, 501} {
		in := GachaActionIntent{Action: "tower_claim", Count: &floor, Choice: &round}
		if validateGachaTowerIntent(in) != ErrGachaIntent {
			t.Fatal("invalid claim accepted", floor)
		}
		if err := applyTowerState(s, in, &GachaActionResult{}, now); err != ErrGachaTower {
			t.Fatal("invalid claim paid", floor, err)
		}
	}
	for floor := 50; floor <= 500; floor += 50 {
		in := GachaActionIntent{Action: "tower_claim", Count: &floor, Choice: &round}
		if err := validateGachaTowerIntent(in); err != nil {
			t.Fatal(err)
		}
		err := applyTowerState(s, in, &GachaActionResult{}, now)
		if floor == 50 {
			if err != ErrGachaTower {
				t.Fatal("legacy reward paid twice")
			}
			continue
		}
		if err != nil {
			t.Fatal(err)
		}
		if towerHistoryReward(floor)["limited_ticket"] != 0 {
			t.Fatal("ticket in history reward")
		}
	}
	if !s.Tower.Claims[5] || s.Mats["limited_ticket"] != 0 {
		t.Fatal("legacy claims or ticket balance changed")
	}
}

func TestTowerChallengeChestsPayOnceWithoutClaimingHistory(t *testing.T) {
	now := time.Now()
	s := newGachaState(now)
	if err := syncGachaTower(s, now); err != nil {
		t.Fatal(err)
	}
	s.Tower.Cleared, s.Tower.Best = 50, 50
	before := s.Gold
	out := &GachaActionResult{}
	if err := awardTowerChests(s, 50, out, now); err != nil {
		t.Fatal(err)
	}
	if s.Gold-before != 5000*gachaGoldUnit || len(s.Tower.Chests) != 10 || len(s.Tower.Claims) != 0 || len(out.Drops) == 0 {
		t.Fatal("round rewards mixed with history", s.Tower)
	}
	paid := s.Gold
	if err := awardTowerChests(s, 50, &GachaActionResult{}, now); err != nil || s.Gold != paid {
		t.Fatal("challenge chests paid twice", err)
	}
}
