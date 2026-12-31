package model_test

import (
	"strconv"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func runGachaMarketMatrix(t *testing.T, clock time.Time) {
	zone := time.FixedZone("Asia/Shanghai", 8*3600)
	local := clock.In(zone)
	day := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, zone)
	intent := func(action, item string) model.GachaActionIntent {
		return model.GachaActionIntent{RequestID: uuid.NewString(), Action: action, ItemID: &item}
	}
	t.Run("breakthrough_pack_capacity_and_replay", func(t *testing.T) {
		user := gachaVeteran(t, clock)
		state := gachaState(t, user.Id, clock)
		const box = "breakthrough_pack_90"
		act := intent("use_breakthrough_pack", box)
		act.Count = ptrTo(2)
		state.Mats[box], state.Mats["training_ink"], state.Mats["break_seal"] = 2, 0, 1_000_000_000
		seedGachaState(t, user.Id, state)
		_, err := model.ApplyGachaAction(user.Id, act, clock)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		require.Equal(t, state.Mats, gachaState(t, user.Id, clock).Mats)
		state.Mats["break_seal"] = 0
		seedGachaState(t, user.Id, state)
		out, err := model.ApplyGachaAction(user.Id, act, clock)
		require.NoError(t, err)
		require.Zero(t, out.Save.Mats[box])
		require.Equal(t, 11832, out.Save.Mats["training_ink"])
		replay, err := model.ApplyGachaAction(user.Id, act, clock)
		require.NoError(t, err)
		requireGachaWireEqual(t, out, replay)
		require.Equal(t, 270, gachaState(t, user.Id, clock).Mats["break_seal"])
		act.Count = ptrTo(101)
		require.ErrorIs(t, model.ValidateGachaAction(act), model.ErrGachaIntent)
		act.Count = ptrTo(1)
		act.ItemID = ptrTo("gear_material_box")
		require.ErrorIs(t, model.ValidateGachaAction(act), model.ErrGachaIntent)
	})
	t.Run("gear_material_box_whitelist_capacity_and_replay", func(t *testing.T) {
		user := gachaVeteran(t, clock)
		state := gachaState(t, user.Id, clock)
		const box = "gear_material_box"
		act := intent("use_gear_material_box", box)
		act.Count = ptrTo(100)
		state.Mats[box] = 100
		allowed := []string{"forge_ore", "gear_plate", "gear_thread"}
		for _, key := range allowed {
			state.Mats[key] = 1_000_000_000
		}
		seedGachaState(t, user.Id, state)
		_, err := model.ApplyGachaAction(user.Id, act, clock)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		require.Equal(t, 100, gachaState(t, user.Id, clock).Mats[box])
		for _, key := range allowed {
			state.Mats[key] = 0
		}
		seedGachaState(t, user.Id, state)
		out, err := model.ApplyGachaAction(user.Id, act, clock)
		require.NoError(t, err)
		require.Zero(t, out.Save.Mats[box])
		total := 0
		for _, key := range allowed {
			total += out.Save.Mats[key]
		}
		require.Equal(t, 100, total)
		replay, err := model.ApplyGachaAction(user.Id, act, clock)
		require.NoError(t, err)
		requireGachaWireEqual(t, out, replay)
		act.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(user.Id, act, clock)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		act.Count = ptrTo(101)
		require.ErrorIs(t, model.ValidateGachaAction(act), model.ErrGachaIntent)
		act.Count = ptrTo(1)
		choice := "stellar_core"
		act.Choice = &choice
		require.ErrorIs(t, model.ValidateGachaAction(act), model.ErrGachaIntent)
	})
	t.Run("bulk_purchases_are_atomic_and_share_stock_with_single_orders", func(t *testing.T) {
		user := gachaVeteran(t, local)
		state := gachaState(t, user.Id, local)
		state.Token, state.Stamina = 90, 60
		state.StaminaTs = local.UnixMilli()
		state.Daily.ShopBought = map[string]int{"mat_r": 17}
		state.Mats["arena_coin"] = 64
		seedGachaState(t, user.Id, state)
		order := func(id string, count int, slot int64) model.GachaActionIntent {
			i := intent("shop", id)
			quote := strconv.FormatInt(slot, 10)
			i.Choice, i.Count = &quote, &count
			return i
		}
		for _, count := range []int{-1, 0, 21} {
			require.ErrorIs(t, model.ValidateGachaAction(order("gold", count, state.Market.TokenSlot)), model.ErrGachaIntent)
		}
		_, err := model.ApplyGachaAction(user.Id, order("stamina_supply", 3, state.Market.TokenSlot), local)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		_, err = model.ApplyGachaAction(user.Id, order("multi", 2, state.Market.TokenSlot), local)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		_, err = model.ApplyGachaAction(user.Id, order("gold", 4, state.Market.TokenSlot), local)
		require.ErrorIs(t, err, model.ErrGachaShopLimit)
		before := gachaState(t, user.Id, local)
		require.Equal(t, state.Daily.ShopBought, before.Daily.ShopBought)
		require.Equal(t, state.Token, before.Token)
		require.Equal(t, state.Stamina, before.Stamina)
		require.Equal(t, state.Multi, before.Multi)
		require.Equal(t, state.Gold, before.Gold)
		purchase := order("gold", 3, state.Market.TokenSlot)
		first, err := model.ApplyGachaAction(user.Id, purchase, local)
		require.NoError(t, err)
		require.Equal(t, state.Gold+450*testGoldUnit, first.Save.Gold)
		require.Zero(t, first.Save.Token)
		require.Equal(t, 3, first.Save.Daily.ShopBought["gold"])
		replay, err := model.ApplyGachaAction(user.Id, purchase, local)
		require.NoError(t, err)
		requireGachaWireEqual(t, first, replay)
		packs, err := model.ApplyGachaAction(user.Id, order("arena_pack_30", 2, state.Market.Slot), local)
		require.NoError(t, err)
		require.Zero(t, packs.Save.Mats["arena_coin"])
		require.Equal(t, state.Mats["stamina_pack_30"]+2, packs.Save.Mats["stamina_pack_30"])
		require.Equal(t, 2, packs.Save.Market.Bought["arena_pack_30"])
		_, err = model.ApplyGachaAction(user.Id, intent("shop", "arena_pack_30"), local)
		require.ErrorIs(t, err, model.ErrGachaShopLimit)
	})
	t.Run("special_currency_stock_changes_at_09_14_21_not_midnight", func(t *testing.T) {
		start := day.Add(-2 * time.Hour)
		user := gachaVeteran(t, start)
		state := gachaState(t, user.Id, start)
		state.Token, state.Mats["arena_coin"] = 600, 1000
		seedGachaState(t, user.Id, state)
		for _, hour := range []int{9, 14, 21} {
			boundary := day.Add(time.Duration(hour) * time.Hour)
			bought, err := model.ApplyGachaAction(user.Id, intent("shop", "arena_lens"), start)
			require.NoError(t, err)
			assert.Equal(t, boundary.UnixMilli(), bought.Save.Market.Next)
			_, err = model.ApplyGachaAction(user.Id, intent("shop", "arena_lens"), boundary.Add(-time.Millisecond))
			require.ErrorIs(t, err, model.ErrGachaShopLimit)
			fresh := gachaState(t, user.Id, boundary)
			assert.Empty(t, fresh.Market.Bought)
			assert.Equal(t, boundary.UnixMilli(), fresh.Market.Slot)
			assert.Equal(t, bought.Save.Token, fresh.Token, "timed restock is free")
			start = boundary
		}
	})
	t.Run("natural_stamina_timer_after_packs_and_direct_purchases", func(t *testing.T) {
		for _, sample := range []struct {
			action, id string
			start, end int
		}{
			{"shop", "stamina_supply", 90, 120}, {"shop", "stamina_supply", 45, 75},
			{"use_stamina_pack", "stamina_pack_60", 90, 150}, {"use_stamina_pack", "stamina_pack_30", 30, 60},
		} {
			user := gachaVeteran(t, local)
			state := gachaState(t, user.Id, local)
			anchor := local.Add(-2 * time.Minute).UnixMilli()
			state.Stamina, state.StaminaTs, state.Token = sample.start, anchor, 100
			if sample.action == "use_stamina_pack" {
				state.Mats[sample.id] = 1
			}
			seedGachaState(t, user.Id, state)
			out, err := model.ApplyGachaAction(user.Id, intent(sample.action, sample.id), local)
			require.NoError(t, err)
			assert.Equal(t, sample.end, out.Save.Stamina)
			if sample.end >= state.StaminaMax {
				assert.Equal(t, local.UnixMilli(), out.Save.StaminaTs)
			} else {
				assert.Equal(t, anchor, out.Save.StaminaTs)
			}
		}
	})
	t.Run("token_purchase_quote_rejects_previous_day_without_charging", func(t *testing.T) {
		user := gachaVeteran(t, local)
		state := gachaState(t, user.Id, local)
		state.Token = 300
		seedGachaState(t, user.Id, state)
		period := strconv.FormatInt(state.Market.TokenSlot, 10)
		purchase := intent("shop", "gold")
		purchase.Choice = &period
		first, err := model.ApplyGachaAction(user.Id, purchase, local)
		require.NoError(t, err)
		next := time.UnixMilli(first.Save.Market.TokenNext)
		replay, err := model.ApplyGachaAction(user.Id, purchase, next)
		require.NoError(t, err)
		requireGachaWireEqual(t, first, replay)
		purchase.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(user.Id, purchase, next)
		require.ErrorIs(t, err, model.ErrGachaShopLimit)
		after := gachaState(t, user.Id, next)
		require.Equal(t, first.Save.Token, after.Token)
		require.Equal(t, first.Save.Gold, after.Gold)
		require.Empty(t, after.Daily.ShopBought)
		current := strconv.FormatInt(after.Market.TokenSlot, 10)
		purchase.Choice = &current
		accepted, err := model.ApplyGachaAction(user.Id, purchase, next)
		require.NoError(t, err)
		require.Equal(t, first.Save.Token-30, accepted.Save.Token)
		for _, invalid := range []string{"0", "-1", "1.5", "01000", "not-a-window"} {
			purchase.Choice = &invalid
			require.ErrorIs(t, model.ValidateGachaAction(purchase), model.ErrGachaIntent)
		}
	})
	t.Run("personal_currencies_packs_and_paid_restock", func(t *testing.T) {
		user, other := gachaVeteran(t, local), gachaVeteran(t, local)
		state := gachaState(t, user.Id, local)
		state.Token, state.Mats["arena_coin"], state.Mats["dungeon_coin"] = 100, 1000, 100
		seedGachaState(t, user.Id, state)
		profile, err := model.GetGachaProfile(user.Id, local)
		require.NoError(t, err)
		require.NotNil(t, profile.Market)
		for _, offer := range profile.Market.Offers {
			if value := profile.Market.Packs[offer.Resource]; value > 0 && offer.Shop == "dungeon" {
				for _, key := range profile.Voyage.Resources {
					point := profile.Voyage.Stages[key]
					for _, prize := range point.Prize {
						if prize.Item == "dungeon_coin" {
							assert.Less(t, value*prize.Amount, offer.Price*point.Cost)
						}
					}
				}
			}
		}
		balance := 1000
		for _, spec := range []struct {
			item        string
			value, cost int
		}{{"stamina_pack_30", 30, 32}, {"stamina_pack_60", 60, 62}, {"stamina_pack_120", 120, 120}} {
			offer := "arena_pack_" + strconv.Itoa(spec.value)
			command := intent("shop", offer)
			out, err := model.ApplyGachaAction(user.Id, command, local)
			require.NoError(t, err)
			balance -= spec.cost
			assert.Equal(t, balance, out.Save.Mats["arena_coin"])
			assert.Equal(t, 100, out.Save.Token)
			assert.Equal(t, 1, out.Save.Mats[spec.item])
			replay, err := model.ApplyGachaAction(user.Id, command, local)
			require.NoError(t, err)
			assert.Equal(t, out.Revision, replay.Revision)
			opened, err := model.ApplyGachaAction(user.Id, intent("use_stamina_pack", spec.item), local)
			require.NoError(t, err)
			assert.Equal(t, out.Save.Stamina+spec.value, opened.Save.Stamina)
			assert.Zero(t, opened.Save.Mats[spec.item])
			_, err = model.ApplyGachaAction(user.Id, intent("use_stamina_pack", spec.item), local)
			require.ErrorIs(t, err, model.ErrGachaFunds)
		}
		_, err = model.ApplyGachaAction(user.Id, intent("shop", "arena_pack_120"), local)
		require.ErrorIs(t, err, model.ErrGachaShopLimit)
		poor := gachaState(t, other.Id, local)
		assert.Empty(t, poor.Market.Bought)
		_, err = model.ApplyGachaAction(other.Id, intent("shop", "arena_pack_120"), local)
		require.ErrorIs(t, err, model.ErrGachaFunds, "another player has fresh stock but not the currency")
		before, err := model.ApplyGachaAction(user.Id, intent("shop", "dungeon_wash"), local)
		require.NoError(t, err)
		refresh := intent("shop_refresh", "arena")
		period := strconv.FormatInt(before.Save.Market.Slot, 10)
		refresh.Choice = &period
		restock, err := model.ApplyGachaAction(user.Id, refresh, local)
		require.NoError(t, err)
		assert.Equal(t, before.Save.Token-profile.Market.RefreshPrice, restock.Save.Token)
		assert.Equal(t, map[string]int{"dungeon_wash": 1}, restock.Save.Market.Bought)
		assert.Equal(t, before.Save.Mats["arena_coin"], restock.Save.Mats["arena_coin"])
		retry, err := model.ApplyGachaAction(user.Id, refresh, local)
		require.NoError(t, err)
		assert.Equal(t, restock.Revision, retry.Revision)
		refresh.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(user.Id, refresh, local)
		require.ErrorIs(t, err, model.ErrGachaShopLimit, "a full shelf cannot charge twice")
		dungeon := "dungeon"
		refresh.ItemID = &dungeon
		_, err = model.ApplyGachaAction(user.Id, refresh, time.UnixMilli(restock.Save.Market.Next))
		require.ErrorIs(t, err, model.ErrGachaShopLimit, "a stale confirmation cannot charge after a free reset")
	})
	t.Run("carry_stone_advancement_is_per_copy", func(t *testing.T) {
		user := gachaVeteran(t, local)
		state := gachaState(t, user.Id, local)
		state.Mats["arena_coin"] = 300
		state.Girls["c01"].Level = 50
		state.CarryInventory["keepsake_lens"] = 1
		seedGachaState(t, user.Id, state)
		for _, item := range []string{"arena_lens", "arena_stone_blue"} {
			_, err := model.ApplyGachaAction(user.Id, intent("shop", item), local)
			require.NoError(t, err)
		}
		equip := intent("carry_equip", "keepsake_lens")
		hero, partner := "c01", "c08"
		equip.GirlID = &hero
		worn, err := model.ApplyGachaAction(user.Id, equip, local)
		require.NoError(t, err)
		require.Equal(t, 1, worn.Save.CarryInventory["keepsake_lens"])
		upgrade := intent("carry_enhance", "carry_stone_blue")
		upgrade.GirlID = &hero
		up, err := model.ApplyGachaAction(user.Id, upgrade, local)
		require.NoError(t, err)
		assert.Equal(t, 60, up.Save.Girls[hero].CarryXP)
		assert.Greater(t, up.Save.Power, worn.Save.Power)
		retry, err := model.ApplyGachaAction(user.Id, upgrade, local)
		require.NoError(t, err)
		assert.Equal(t, up.Revision, retry.Revision)
		upgrade.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(user.Id, upgrade, local)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		removed, err := model.ApplyGachaAction(user.Id, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "carry_remove", GirlID: &hero}, local)
		require.NoError(t, err)
		assert.Zero(t, removed.Save.Girls[hero].CarryXP)
		assert.Equal(t, 2, removed.Save.CarryInventory["keepsake_lens"])
		assert.Equal(t, 1, removed.Save.CarryStoredXP["keepsake_lens"][60])
		equip.RequestID, equip.GirlID = uuid.NewString(), &partner
		transferred, err := model.ApplyGachaAction(user.Id, equip, local)
		require.NoError(t, err)
		assert.Equal(t, 60, transferred.Save.Girls[partner].CarryXP)
		assert.Empty(t, transferred.Save.CarryStoredXP["keepsake_lens"])
		equip.RequestID, equip.GirlID = uuid.NewString(), &hero
		second, err := model.ApplyGachaAction(user.Id, equip, local)
		require.NoError(t, err)
		assert.Zero(t, second.Save.Girls[hero].CarryXP)
	})
	t.Run("effort_stones_cover_training_not_breakthrough", func(t *testing.T) {
		user := gachaVeteran(t, local)
		profile, err := model.GetGachaProfile(user.Id, local)
		require.NoError(t, err)
		state := profile.Save
		perSession := profile.Training.EffortStages[0].Ink
		gold := profile.Training.EffortGoldBase
		state.Gold = 0
		state.Mats["effort_stone"], state.Mats["training_ink"] = 2*perSession, 2*perSession
		seedGachaState(t, user.Id, state)
		hero := "c01"
		train := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "effort_train_max", GirlID: &hero}
		_, err = model.ApplyGachaAction(user.Id, train, local)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		saved := gachaState(t, user.Id, local)
		assert.Equal(t, state.Mats, saved.Mats)
		saved.Gold = 3 * gold
		seedGachaState(t, user.Id, saved)
		out, err := model.ApplyGachaAction(user.Id, train, local)
		require.NoError(t, err)
		assert.Empty(t, out.Save.Daily.EffortSpent)
		assert.Zero(t, out.Save.Mats["effort_stone"])
		assert.Equal(t, 2*perSession, out.Save.Mats["training_ink"])
		assert.Equal(t, gold, out.Save.Gold)
		saved = out.Save
		saved.Mats["effort_stone"], saved.Mats["training_ink"], saved.Gold = 100, 0, 10000
		saved.Girls[hero].Level = 40
		seedGachaState(t, user.Id, saved)
		_, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "card_breakthrough", GirlID: &hero}, local)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		assert.Equal(t, 100, gachaState(t, user.Id, local).Mats["effort_stone"])
	})
	t.Run("unlimited_effort_two_materials_survive_reload_and_idempotent_retry", func(t *testing.T) {
		user := gachaVeteran(t, local)
		state := gachaState(t, user.Id, local)
		hero, material := "c01", "effort_advanced"
		state.Mats["training_ink"], state.Mats["effort_stone"], state.Mats[material] = 77, 50, 4
		state.Daily.EffortSpent = map[string]int{hero: 10}
		state.Gold = 10_000 * testGoldUnit
		seedGachaState(t, user.Id, state)
		for range 2 {
			read := gachaState(t, user.Id, local)
			assert.Equal(t, 50, read.Mats["effort_stone"])
			assert.Equal(t, 4, read.Mats[material])
			assert.Equal(t, 77, read.Mats["training_ink"])
		}
		train := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "effort_train_max", GirlID: &hero, ItemID: &material}
		out, err := model.ApplyGachaAction(user.Id, train, local)
		require.NoError(t, err)
		totalEffort := func(s *model.GachaGameState) int {
			n := 0
			for _, value := range s.Girls[hero].Training.Effort {
				assert.LessOrEqual(t, value, 160)
				n += value
			}
			return n
		}
		advancedGain := totalEffort(out.Save)
		assert.GreaterOrEqual(t, advancedGain, 4*35)
		assert.LessOrEqual(t, advancedGain, 4*49)
		assert.Equal(t, (10_000-4*450)*testGoldUnit, out.Save.Gold)
		assert.Zero(t, out.Save.Mats[material])
		assert.Equal(t, 50, out.Save.Mats["effort_stone"])
		assert.Equal(t, 77, out.Save.Mats["training_ink"])
		assert.Equal(t, 10, out.Save.Daily.EffortSpent[hero])
		replay, err := model.ApplyGachaAction(user.Id, train, local)
		require.NoError(t, err)
		assert.Equal(t, out.Save.Gold, replay.Save.Gold)
		assert.Equal(t, out.Save.Mats, replay.Save.Mats)
		material, train.RequestID = "effort_stone", uuid.NewString()
		out, err = model.ApplyGachaAction(user.Id, train, local)
		require.NoError(t, err)
		assert.GreaterOrEqual(t, totalEffort(out.Save)-advancedGain, 50*5)
		assert.LessOrEqual(t, totalEffort(out.Save)-advancedGain, 50*9)
		assert.Zero(t, out.Save.Mats[material], "all fifty ordinary sessions are allowed")
		assert.Equal(t, (10_000-4*450-50*150)*testGoldUnit, out.Save.Gold)
		persisted := gachaState(t, user.Id, local)
		assert.Equal(t, out.Save.Girls[hero].Training, persisted.Girls[hero].Training)
		assert.Equal(t, out.Save.Mats, persisted.Mats)
	})

}
