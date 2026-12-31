package model

import (
	"maps"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestGachaSummonDuplicateUnlockCost(t *testing.T) {
	for _, rarity := range []string{"B", "A", "R", "S", "SR", "SSR"} {
		t.Run(rarity, func(t *testing.T) {
			girl, err := pickGachaSourceGirlWithCommon(rarity, "summon", "", nil, func(int) (int, error) { return 0, nil })
			require.NoError(t, err)
			own := &GachaOwnedGirl{Shards: 7}
			state := &GachaGameState{Girls: map[string]*GachaOwnedGirl{girl.ID: own}}
			first, err := grantGachaWholeCard(state, girl, "summon")
			require.NoError(t, err)
			require.True(t, first.IsNew)
			require.Equal(t, 7, own.Shards)
			need := gachaCatalog.Rarity[rarity].ShardToUnlock
			for i := 1; i <= 2; i++ {
				dup, err := grantGachaWholeCard(state, girl, "summon")
				require.NoError(t, err)
				require.Equal(t, GachaPullResult{GirlID: girl.ID, Dup: true, Shards: need}, dup)
				require.Equal(t, 7+i*need, own.Shards)
				require.Zero(t, own.Copies)
			}
			own.Shards = gachaMaxResource - need + 1
			_, err = grantGachaWholeCard(state, girl, "summon")
			require.ErrorIs(t, err, ErrGachaCapacity)
			require.Equal(t, gachaMaxResource-need+1, own.Shards)
		})
	}
}

func TestGoldSummonEveryPercentAndCandidate(t *testing.T) {
	counts := map[string]int{}
	for roll := range 100 {
		var rarity string
		candidates := 1
		for i := 0; i < candidates; i++ {
			first := true
			girl, err := pickGoldSummonGirl(func(n int) (int, error) {
				if first {
					first = false
					require.Equal(t, 100, n)
					return roll, nil
				}
				candidates = n
				return i, nil
			})
			require.NoError(t, err)
			if i == 0 {
				rarity = girl.Rarity
				counts[rarity]++
			}
			require.Equal(t, rarity, girl.Rarity)
			require.True(t, gachaCardHasSource(girl, "summon"))
		}
	}
	require.Equal(t, map[string]int{"B": 55, "A": 38, "R": 5, "S": 2}, counts)
	choice, n := "gold", 1
	in := GachaActionIntent{RequestID: "11111111-1111-4111-8111-111111111111", Action: "gacha", Choice: &choice, Count: &n}
	require.ErrorIs(t, ValidateGachaAction(in), ErrGachaIntent)
	n = 10
	require.NoError(t, ValidateGachaAction(in))
	choice = "other"
	require.ErrorIs(t, ValidateGachaAction(in), ErrGachaIntent)
}

func TestGachaCardShopRotatesShardsAndRejectsWorldSourceChanges(t *testing.T) {
	now := time.Date(2026, 12, 3, 10, 0, 0, 0, gameZone)
	state := newGachaState(now)
	require.NoError(t, syncGachaMarket(state, now))
	first := slices.Clone(state.Market.Cards)
	require.Len(t, first, 14)
	require.NoError(t, syncGachaMarket(state, now.Add(time.Hour)))
	require.Equal(t, first, state.Market.Cards)
	grades := map[string]bool{}
	shown := []string{}
	for _, offer := range gachaMarketView(state.Market).Offers {
		if offer.Shop != "card" {
			continue
		}
		require.NotContains(t, shown, offer.ID)
		shown = append(shown, offer.ID)
		girl := gachaGirl(offer.Resource)
		require.True(t, gachaCardShopEligible(girl))
		grades[girl.Rarity] = true
		if girl.Rarity == "S" {
			for _, current := range gachaMarketView(state.Market).Offers {
				if current.ID == offer.ID {
					offer = current
					break
				}
			}
			if state.Market.CardSExtra {
				require.Equal(t, 8, offer.Price)
			} else {
				require.Equal(t, 7, offer.Price)
			}
		}
		state.Mats[offer.Currency] = offer.Price
		require.NoError(t, buyGachaShopItem(state, offer.ID, 1, now))
		require.False(t, gachaCardOwned(state.Girls[girl.ID]))
		require.Equal(t, 5, state.Girls[girl.ID].Shards)
		require.Zero(t, state.Mats[offer.Currency])
		require.ErrorIs(t, buyGachaShopItem(state, offer.ID, 1, now), ErrGachaShopLimit)
	}
	require.Equal(t, first, shown)
	require.Equal(t, map[string]bool{"B": true, "A": true, "R": true, "S": true, "SR": true}, grades)
	for _, offer := range gachaCardOffers() {
		if !slices.Contains(first, offer.ID) {
			state.Mats[offer.Currency] = offer.Price
			require.ErrorIs(t, buyGachaShopItem(state, offer.ID, 1, now), ErrGachaCardSource)
			require.Equal(t, offer.Price, state.Mats[offer.Currency])
			break
		}
	}
	state.Token = 100
	state.Market.Bought["dungeon_wash"] = 1
	shop, slot := "card", strconv.FormatInt(state.Market.CardSlot, 10)
	refresh := GachaActionIntent{Action: "shop_refresh", ItemID: &shop, Choice: &slot}
	require.NoError(t, applyGachaMarketIntent(state, refresh, &GachaActionResult{}, now))
	require.Equal(t, 78, state.Token)
	require.Equal(t, map[string]int{"dungeon_wash": 1}, state.Market.Bought)
	require.ErrorIs(t, applyGachaMarketIntent(state, refresh, &GachaActionResult{}, now), ErrGachaShopLimit)
	require.ErrorIs(t, applyGachaMarketIntent(state, GachaActionIntent{Action: "shop", ItemID: &first[0], Choice: &slot}, &GachaActionResult{}, now), ErrGachaShopLimit)
	require.Equal(t, 78, state.Token)
	require.Equal(t, 23, gachaMarketView(state.Market).CardRefreshPrice)
	slot = strconv.FormatInt(state.Market.CardSlot, 10)
	require.NoError(t, applyGachaMarketIntent(state, refresh, &GachaActionResult{}, now))
	require.Equal(t, 55, state.Token)
	next := state.Market.Next
	require.NoError(t, syncGachaMarket(state, time.UnixMilli(next)))
	require.Greater(t, state.Market.CardSlot, next)
	require.Len(t, state.Market.Cards, 14)
	require.Empty(t, state.Market.Bought)
	left, err := drawGachaCardShelf(func(int) (int, error) { return 0, nil })
	require.NoError(t, err)
	right, err := drawGachaCardShelf(func(n int) (int, error) { return n - 1, nil })
	require.NoError(t, err)
	require.NotEqual(t, left, right)

	t.Run("world_source_blocks_new_and_already_published_offers", func(t *testing.T) {
		girl := gachaGirl("c11")
		require.NotNil(t, girl)
		priorSources := girl.Sources
		girl.Sources = append(slices.Clone(priorSources), "world")
		t.Cleanup(func() { girl.Sources = priorSources })
		for _, offer := range gachaCardOffers() {
			require.NotEqual(t, girl.ID, offer.Resource, "a world card cannot enter a regenerated shelf")
		}
		offer := gachaShopItem("card_offer_" + girl.ID)
		require.NotNil(t, offer, "exercise the stale published offer as well as shelf filtering")
		state := newGachaState(now)
		state.Market = GachaMarketStock{Cards: []string{offer.ID}, Bought: map[string]int{}}
		state.Mats[cardStone("SR")] = offer.Price
		before, err := common.Marshal(state)
		require.NoError(t, err)
		require.ErrorIs(t, buyGachaShopItem(state, offer.ID, 1, now), ErrGachaCardSource)
		after, err := common.Marshal(state)
		require.NoError(t, err)
		require.Equal(t, before, after, "a rejected purchase preserves cards, stones, inventory and daily state")
	})
}

func TestGachaCardStoneOffersRejectCrossQualityAndDiscountedStaleQuotes(t *testing.T) {
	now := time.Date(2026, 12, 4, 10, 0, 0, 0, gameZone)
	for _, offer := range gachaCardOffers() {
		girl := gachaGirl(offer.Resource)
		require.NotNil(t, girl, "stone conversion offers are not published")
		require.Equal(t, cardStone(girl.Rarity), offer.Currency)
		require.Equal(t, 5, offer.Amount)
		require.Greater(t, offer.Price*gachaCatalog.Rarity[girl.Rarity].ShardToUnlock, gachaCardExchange.StoneYield[girl.Rarity]*offer.Amount)
	}
	prior := gachaMarket.Offers
	t.Cleanup(func() { gachaMarket.Offers = prior })
	for _, offer := range []GachaShopItem{
		{ID: "stale_stone_trade", Shop: "card", Resource: "card_stone_sr", Currency: "card_stone_r", Amount: 3, Price: 12, Limit: 8},
		{ID: "wrong_quality_card", Shop: "card", Resource: "c11", Currency: "card_stone_s", Amount: 5, Price: 20, Limit: 1},
		{ID: "lossless_card", Shop: "card", Resource: "c11", Currency: "card_stone_sr", Amount: 5, Price: 4, Limit: 1},
		{ID: "retired_whole_card", Shop: "card", Resource: "c11", Currency: "card_stone_sr", Amount: 1, Price: 60, Limit: 1},
	} {
		t.Run(offer.ID, func(t *testing.T) {
			gachaMarket.Offers = append(slices.Clone(prior), offer)
			state := newGachaState(now)
			state.Market.Cards = []string{offer.ID}
			state.Mats[offer.Currency] = 100
			before, err := common.Marshal(state)
			require.NoError(t, err)
			require.ErrorIs(t, buyGachaShopItem(state, offer.ID, 1, now), ErrGachaCardSource)
			after, err := common.Marshal(state)
			require.NoError(t, err)
			require.Equal(t, before, after)
		})
	}
}

func TestGachaCardInvestmentRejectsInvalidRefundsAndClaims(t *testing.T) {
	for _, resource := range []string{"stamina", "multi", "permits", "summon_sr_choice", "card_stone_sr", "arena_coin", "shard:c06", "evidence:missing", "break_blue_fake", "break_mythic_crystal", "unknown"} {
		t.Run(resource, func(t *testing.T) {
			state := newGachaState(time.Now())
			state.Girls["c01"].Investment = &GachaCardInvestment{Paid: map[string]int{resource: 1}}
			require.ErrorIs(t, initializeGachaInvestments(state), ErrGachaRunState)
		})
	}
	for _, amount := range []int{-1, 0, gachaMaxGold + 1} {
		state := newGachaState(time.Now())
		state.Girls["c01"].Investment = &GachaCardInvestment{Paid: map[string]int{"gold": amount}}
		require.ErrorIs(t, initializeGachaInvestments(state), ErrGachaRunState)
	}
	state := newGachaState(time.Now())
	state.Girls["c01"].Star, state.Girls["c01"].Level = 0, 0
	state.Girls["c01"].Investment = &GachaCardInvestment{Paid: map[string]int{"gold": 1}}
	require.ErrorIs(t, initializeGachaInvestments(state), ErrGachaRunState)
	for _, pair := range [][2]int{{-1, 0}, {gachaMaxResource + 1, 0}, {0, -1}, {0, 1}, {99, 4}, {109, 5}, {gachaMaxResource, gachaMaxResource}} {
		state = newGachaState(time.Now())
		state.TotalPull, state.SummonChests = pair[0], pair[1]
		require.ErrorIs(t, initializeGachaInvestments(state), ErrGachaRunState, "%v", pair)
	}
	for _, pair := range [][2]int{{0, 0}, {10, 1}, {100, 4}, {110, 5}, {200, 8}} {
		state = newGachaState(time.Now())
		state.TotalPull, state.SummonChests = pair[0], pair[1]
		require.NoError(t, initializeGachaInvestments(state), "%v", pair)
	}
}

func TestGachaCardRebirthPreservesDailyQuotasThroughReacquisition(t *testing.T) {
	now := time.Date(2026, 12, 2, 1, 0, 0, 0, time.UTC)
	state, id, path := newGachaState(now), "c01", "lantern"
	own := state.Girls[id]
	own.Vigil = &GachaVigil{Path: path}
	state.Daily.VigilMarks = map[string]int{id: gachaVigil.DailyLimit}
	state.Daily.EffortSpent = map[string]int{id: 10}
	for _, dismantle := range []bool{false, true} {
		if dismantle {
			// Production dismantling requires the card to leave every preset.
			setGachaActiveSquad(state, []string{"c08", "c06", "c12"})
		}
		require.NoError(t, resetGachaCard(state, gachaGirl(id), own, &GachaActionResult{}, dismantle))
		require.NoError(t, validateGachaBuildState(state))
		require.Equal(t, gachaVigil.DailyLimit, state.Daily.VigilMarks[id])
		require.Equal(t, 10, state.Daily.EffortSpent[id])
		if dismantle {
			_, err := grantGachaExchangeCard(state, gachaGirl(id))
			require.NoError(t, err)
		}
		require.NoError(t, applyGachaVigil(state, GachaActionIntent{Action: "vigil_bind", GirlID: &id, Choice: &path}, &GachaActionResult{}))
		snapshot := &GachaRunSnapshot{Squad: []string{id}}
		issueGachaVigil(state, snapshot)
		settleGachaVigil(state, &GachaStage{ID: "s1"}, snapshot, &GachaBattleReport{}, &GachaFinishResult{Win: true})
		require.Zero(t, own.Vigil.Marks, "rebinding cannot earn beyond the account's daily quota")
	}
	regenGachaState(state, now.Add(24*time.Hour))
	require.Empty(t, state.Daily.VigilMarks)
	require.Empty(t, state.Daily.EffortSpent)
}

func TestGachaCardRebirthRefundsConsumedBooksAndSkillPoints(t *testing.T) {
	now, id := time.Now(), "c01"
	state := newGachaState(now)
	state.Captain.Level = 2
	state.Mats["field_notes"] = 100
	intent := GachaActionIntent{Action: "card_feed", GirlID: &id, Materials: map[string]int{"field_notes": 100}}
	before := beginGachaCardSpend(state, intent)
	require.NoError(t, applyGachaFeed(state, intent, &GachaActionResult{}))
	require.NoError(t, before.record(state, intent))
	require.Equal(t, map[string]int{"field_notes": 1}, state.Girls[id].Investment.Paid)
	require.NoError(t, resetGachaCard(state, gachaGirl(id), state.Girls[id], &GachaActionResult{}, false))
	require.Equal(t, 100, state.Mats["field_notes"], "unconsumed books are never refunded a second time")
	require.ErrorIs(t, resetGachaCard(state, gachaGirl(id), state.Girls[id], &GachaActionResult{}, false), ErrGachaCultivationLocked)

	state.Captain.Level, state.Girls[id].Level = 10, 10
	state.SkillPool.Points, state.Mats["skill_credit"] = 2, 1
	state.Gold = 5000 * gachaGoldUnit
	line := "normal"
	intent = GachaActionIntent{Action: "skill_auto", GirlID: &id, Choice: &line}
	before = beginGachaCardSpend(state, intent)
	require.NoError(t, applyGachaSkillAction(state, intent, &GachaActionResult{}, now))
	require.NoError(t, before.record(state, intent))
	require.Equal(t, 3, state.Girls[id].Investment.Paid["skill_credit"])
	require.NoError(t, resetGachaCard(state, gachaGirl(id), state.Girls[id], &GachaActionResult{}, false))
	require.Equal(t, 3, state.Mats["skill_credit"]+state.SkillPool.Points)
	require.Equal(t, 5000*gachaGoldUnit, state.Gold)
}

func TestGachaCardRebirthConvertsOldGoldBeforeNewSpending(t *testing.T) {
	state, id := newGachaState(time.Now()), "c01"
	// Only edition 2 recorded payments in units of 1/10,000 gold.
	state.CardInvestmentEdition = 2
	own := state.Girls[id]
	own.Investment = &GachaCardInvestment{Paid: map[string]int{"gold": 5_000_000, "field_notes": 2}}
	gold, books := state.Gold, state.Mats["field_notes"]
	require.NoError(t, initializeGachaInvestments(state))
	require.Equal(t, gachaInvestmentEdition, state.CardInvestmentEdition)
	require.Equal(t, map[string]int{"gold": 500, "field_notes": 2}, own.Investment.Paid)
	intent := GachaActionIntent{Action: "talent", GirlID: &id}
	before := beginGachaCardSpend(state, intent)
	state.Gold -= 500 * gachaGoldUnit
	require.NoError(t, before.record(state, intent))
	require.NoError(t, initializeGachaInvestments(state))
	require.Equal(t, 1000, own.Investment.Paid["gold"])
	out := &GachaActionResult{}
	require.NoError(t, resetGachaCard(state, gachaGirl(id), own, out, false))
	require.Contains(t, out.Drops, "金币 +1000")
	require.Equal(t, gold+500, state.Gold)
	require.Equal(t, books+2, state.Mats["field_notes"])
	require.ErrorIs(t, resetGachaCard(state, gachaGirl(id), own, out, false), ErrGachaCultivationLocked)
}

func TestGachaInvestmentGoldRoundingAndValidation(t *testing.T) {
	state := newGachaState(time.Now())
	state.CardInvestmentEdition = 2
	state.Girls["c01"].Investment = &GachaCardInvestment{Paid: map[string]int{"gold": 99, "field_notes": 1}}
	state.Girls["c08"].Investment = &GachaCardInvestment{Paid: map[string]int{"gold": gachaMaxGold + 1}}
	require.ErrorIs(t, initializeGachaInvestments(state), ErrGachaRunState)
	require.Equal(t, 2, state.CardInvestmentEdition)
	require.Equal(t, 99, state.Girls["c01"].Investment.Paid["gold"])
	state.Girls["c08"].Investment.Paid["gold"] = 19_999
	for range 2 {
		require.NoError(t, initializeGachaInvestments(state))
		require.Equal(t, map[string]int{"field_notes": 1}, state.Girls["c01"].Investment.Paid)
		require.Equal(t, 1, state.Girls["c08"].Investment.Paid["gold"])
	}
}

func TestGachaCardRebirthPreflightsEntireRefund(t *testing.T) {
	t.Run("pending_chip_forge", func(t *testing.T) {
		state, id := newGachaState(time.Now()), "c01"
		own := state.Girls[id]
		own.Level = 2
		own.Investment = &GachaCardInvestment{Paid: map[string]int{"gold": 20}}
		state.ChipForge = &GachaChipForge{GirlID: id, Slot: 1}
		gold := state.Gold
		for _, dismantle := range []bool{true, false} {
			require.ErrorIs(t, resetGachaCard(state, gachaGirl(id), own, &GachaActionResult{}, dismantle), ErrGachaCultivationLocked)
			require.Equal(t, gold, state.Gold)
			require.Equal(t, 2, own.Level)
		}
	})
	for _, overflow := range []string{"resource", "gem", "carry"} {
		t.Run(overflow, func(t *testing.T) {
			state, id := newGachaState(time.Now()), "c01"
			own := state.Girls[id]
			own.Level = 2
			own.Investment = &GachaCardInvestment{Paid: map[string]int{"gold": 20, "evidence:echo": 1}}
			state.Casebook = &GachaCasebook{Evidence: map[string]int{"echo": 0}}
			switch overflow {
			case "resource":
				state.Casebook.Evidence["echo"] = gachaMaxResource
			case "gem":
				own.Gems = []string{"ruby", "ruby"}
				state.GemInventory["ruby"] = gachaMaxResource - 1
			case "carry":
				own.Carry = "keepsake_lens"
				state.CarryInventory = map[string]int{own.Carry: gachaMaxResource}
			}
			before, err := common.Marshal(state)
			require.NoError(t, err)
			out := &GachaActionResult{}
			require.ErrorIs(t, resetGachaCard(state, gachaGirl(id), own, out, false), ErrGachaCapacity)
			after, err := common.Marshal(state)
			require.NoError(t, err)
			require.Equal(t, before, after)
			require.Empty(t, out.Drops)
		})
	}
}

func TestGachaCardLegacyConversionCannotBeReapplied(t *testing.T) {
	state, id := newGachaState(time.Now()), "c01"
	state.CardInvestmentEdition = 0
	state.Girls[id].WeaponLevel = 1
	state.Girls[id].Sockets = 1
	require.NoError(t, initializeGachaInvestments(state))
	paid := maps.Clone(state.Girls[id].Investment.Paid)
	require.Equal(t, gachaReformLegacy.Cultivation.Artifacts.GemSockets[0].Gold*gachaGoldUnit, paid["gold"])
	require.Equal(t, gachaEquipment.LevelCosts[0], paid["forge_ore"])
	require.NoError(t, initializeGachaInvestments(state))
	require.Equal(t, paid, state.Girls[id].Investment.Paid)
	state.CardInvestmentEdition = 0
	require.ErrorIs(t, initializeGachaInvestments(state), ErrGachaRunState, "a ledger cannot also be treated as a pre-ledger save")
	state.CardInvestmentEdition = gachaInvestmentEdition
	require.NoError(t, resetGachaCard(state, gachaGirl(id), state.Girls[id], &GachaActionResult{}, false))
	require.NoError(t, initializeGachaInvestments(state))
	require.Empty(t, state.Girls[id].Investment.Paid)
}

func TestGachaCardLegacyRanksNeverInventColoredBreakthroughSpending(t *testing.T) {
	state, id := newGachaState(time.Now()), "c01"
	state.CardInvestmentEdition = 0
	state.Captain.Level = 150
	own := state.Girls[id]
	own.Level = 150
	own.Training = &GachaCardTraining{Grade: 6, Plus: 5}
	require.NoError(t, initializeGachaInvestments(state))
	require.Positive(t, own.Investment.Paid["training_ink"], "legacy costs remain conservatively reconstructable")
	for _, tier := range gachaTraining.BreakMaterials {
		for material := range tier.Materials {
			require.Zero(t, own.Investment.Paid[material], material)
			require.Zero(t, state.Mats[material], material)
		}
	}
	require.NoError(t, resetGachaCard(state, gachaGirl(id), own, &GachaActionResult{}, false))
	for _, tier := range gachaTraining.BreakMaterials {
		for material := range tier.Materials {
			require.Zero(t, state.Mats[material], "unpaid new materials cannot enter the account by rebirthing an old card")
		}
	}
}

func TestGachaCardAdvancedBreakthroughRequiresCurrentLevelWithoutPartialSpending(t *testing.T) {
	// The five material tiers now span red, azure, violet and stellar nodes.
	// Keep testing each exact 70/90/110/130/150 boundary after that expansion.
	nodes := [][2]int{{6, 0}, {6, 4}, {7, 2}, {8, 2}, {9, 2}}
	require.Len(t, gachaTraining.BreakMaterials, len(nodes))
	for step, tier := range gachaTraining.BreakMaterials {
		t.Run(tier.Color, func(t *testing.T) {
			grade, plus := nodes[step][0], nodes[step][1]
			require.Equal(t, tier.Level, gachaTraining.Grades[grade].PlusLevels[plus])
			state, id := newGachaState(time.Date(2026, 12, 3, 10, 0, 0, 0, gameZone)), "c01"
			state.Captain.Level = gachaCatalog.Growth.MaxLevel
			state.Gold, state.Token = 100_000*gachaGoldUnit, 321
			state.Mats["training_ink"], state.Mats["break_seal"] = 99_999, 999
			for _, stockTier := range gachaTraining.BreakMaterials {
				for material, amount := range stockTier.Materials {
					state.Mats[material] = amount
				}
			}
			own := state.Girls[id]
			own.Level, own.PeakLevel, own.Exp = tier.Level-1, tier.Level, 50
			own.Training = &GachaCardTraining{Grade: grade, Plus: plus}
			require.True(t, validGachaCardTraining(own), "already earned breakthrough progress remains valid")
			intent := GachaActionIntent{Action: "card_breakthrough", GirlID: &id}
			before, err := common.Marshal(state)
			require.NoError(t, err)
			out := &GachaActionResult{}
			require.ErrorIs(t, applyGachaTrainingAction(state, intent, out), ErrGachaCultivationLocked,
				"current level must meet this node even if the card reached that level in the past")
			after, err := common.Marshal(state)
			require.NoError(t, err)
			require.Equal(t, before, after, "rejection cannot change any balance, ledger, training rank or daily progress")
			require.Empty(t, out.Drops)

			own.Level = tier.Level
			require.NoError(t, applyGachaTrainingAction(state, intent, &GachaActionResult{}))
			require.Equal(t, plus+1, own.Training.Plus, "the exact level boundary opens this breakthrough")
			require.Equal(t, tier.Level, own.Level)
			require.Equal(t, 50, own.Exp)
			for material := range tier.Materials {
				require.Zero(t, state.Mats[material], "success consumes the four configured materials")
			}
		})
	}
}

func TestGachaCardRebirthReturnsEnhancedCarryWithoutRefundingItTwice(t *testing.T) {
	state, id := newGachaState(time.Now()), "c01"
	own := state.Girls[id]
	own.Level, own.Carry, own.CarryXP = 2, "keepsake_lens", 100
	state.CarryInventory = map[string]int{}
	require.NoError(t, resetGachaCard(state, gachaGirl(id), own, &GachaActionResult{}, false))
	require.Equal(t, 1, state.CarryInventory["keepsake_lens"])
	require.Equal(t, 1, state.CarryStoredXP["keepsake_lens"][100])
	require.Zero(t, state.Mats["carry_stone_green"])
	require.Empty(t, own.Carry)
}
