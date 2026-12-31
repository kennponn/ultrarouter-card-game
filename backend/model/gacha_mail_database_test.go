package model_test

import (
	"fmt"
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func testGachaMailDatabase(t *testing.T, _ time.Time) {
	const maxResource = 1_000_000_000
	now := time.Date(2026, 11, 27, 12, 0, 0, 0, time.FixedZone("Beijing", 8*3600))
	command := func(action, item string) model.GachaActionIntent {
		intent := model.GachaActionIntent{Action: action, RequestID: uuid.NewString()}
		if item != "" {
			intent.ItemID = &item
		}
		return intent
	}
	t.Run("welcome_only_on_insert_and_never_after_cleanup", func(t *testing.T) {
		const id = "welcome:v1"
		owner := gachaUserAtLevel(t, now, 1)
		state := gachaState(t, owner.Id, now)
		msg := requireGachaTestMail(t, state, id)
		require.Contains(t, msg.Body, "您好")
		require.Equal(t, map[string]int{"gold": 100000 * testGoldUnit, "permits": 50, "stamina_pack_120": 30}, msg.Resources)
		require.Equal(t, state.Mailbox, gachaState(t, owner.Id, now).Mailbox)
		in := command("mail_claim", id)
		out, err := model.ApplyGachaAction(owner.Id, in, now)
		require.NoError(t, err)
		require.Equal(t, state.Gold+100000*testGoldUnit, out.Save.Gold)
		require.Equal(t, state.Progression.Permits+50, out.Save.Progression.Permits)
		require.Equal(t, state.Mats["stamina_pack_120"]+30, out.Save.Mats["stamina_pack_120"])
		require.Equal(t, state.Stamina, out.Save.Stamina)
		retry, err := model.ApplyGachaAction(owner.Id, in, now)
		require.NoError(t, err)
		assertGachaWireEqual(t, out, retry)
		_, err = model.ApplyGachaAction(owner.Id, command("mail_delete_read", ""), now)
		require.NoError(t, err)
		state = gachaState(t, owner.Id, now.Add(time.Second))
		for _, m := range state.Mailbox.Messages {
			require.NotEqual(t, id, m.ID)
		}
		// An existing save predating the welcome letter has no message or marker.
		delete(state.Mailbox.Redeemed, id)
		seedGachaState(t, owner.Id, state)
		for _, m := range gachaState(t, owner.Id, now.Add(time.Minute)).Mailbox.Messages {
			require.NotEqual(t, id, m.ID)
		}
	})
	t.Run("old_gold_balance_inbox_outbox_and_investment_convert_once", func(t *testing.T) {
		user := gachaUserAtLevel(t, now, 1)
		legacy := gachaState(t, user.Id, now)
		require.Equal(t, 600, legacy.Gold)
		require.Equal(t, 2, legacy.GoldUnitVersion)
		card := legacy.Squad[0]
		legacy.Gold, legacy.GoldUnitVersion, legacy.CardInvestmentEdition = 100_009_999, 1, 2
		legacy.Girls[card].Investment = &model.GachaCardInvestment{Paid: map[string]int{"gold": 170_000}}
		legacy.Mailbox.Messages = append(legacy.Mailbox.Messages, &model.GachaMailMessage{
			ID: "old-inbox", CreatedAt: now.UnixMilli(), Resources: map[string]int{"gold": 230_000, "training_ink": 3},
		})
		seedGachaState(t, user.Id, legacy)
		require.NoError(t, model.DB.Create(&model.GachaCompetitionMail{
			UserID: user.Id, ID: "old-outbox", Title: "Old reward", SettledAt: now.UnixMilli(),
			Resources: model.GachaDocument(`{"gold":290000}`), GoldUnitVersion: 1,
		}).Error)
		upgraded := gachaState(t, user.Id, now)
		require.Equal(t, 2, upgraded.GoldUnitVersion)
		require.Equal(t, 10_000, upgraded.Gold)
		require.Equal(t, 17, upgraded.Girls[card].Investment.Paid["gold"])
		inbox, err := model.ApplyGachaAction(user.Id, command("mail_claim", "old-inbox"), now)
		require.NoError(t, err)
		require.Equal(t, 10_023, inbox.Save.Gold)
		require.Equal(t, legacy.Mats["training_ink"]+3, inbox.Save.Mats["training_ink"])
		outbox := command("mail_claim", "daily:competition:old-outbox")
		paid, err := model.ApplyGachaAction(user.Id, outbox, now)
		require.NoError(t, err)
		require.Equal(t, 10_052, paid.Save.Gold)
		replay, err := model.ApplyGachaAction(user.Id, outbox, now)
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, replay)
		require.Equal(t, paid.Save.Gold, gachaState(t, user.Id, now).Gold)
		var wallet model.User
		require.NoError(t, model.DB.First(&wallet, user.Id).Error)
		require.Equal(t, user.Quota, wallet.Quota)
	})
	t.Run("restored_unit_balance_without_marker_is_not_scaled_again", func(t *testing.T) {
		user := gachaUser(t)
		state := gachaState(t, user.Id, now)
		state.Gold, state.GoldUnitVersion = 600, 0
		state.CardInvestmentEdition = 3
		seedGachaState(t, user.Id, state)
		upgraded := gachaState(t, user.Id, now)
		require.Equal(t, 600, upgraded.Gold)
		require.Equal(t, 2, upgraded.GoldUnitVersion)
	})
	t.Run("unversioned_base_unit_preserves_balance_inbox_outbox_and_investment", func(t *testing.T) {
		user := gachaUserAtLevel(t, now, 1)
		state := gachaState(t, user.Id, now)
		state.Gold, state.GoldUnitVersion = 9_999, 0
		state.CardInvestmentEdition = 1
		card := state.Squad[0]
		state.Girls[card].Investment = &model.GachaCardInvestment{Paid: map[string]int{"gold": 17}}
		state.Mailbox.Messages = append(state.Mailbox.Messages, &model.GachaMailMessage{
			ID: "unversioned-inbox", CreatedAt: now.UnixMilli(), Resources: map[string]int{"gold": 23},
		})
		seedGachaState(t, user.Id, state)
		require.NoError(t, model.DB.Create(&model.GachaCompetitionMail{
			UserID: user.Id, ID: "unversioned-outbox", Title: "Old reward", SettledAt: now.UnixMilli(),
			Resources: model.GachaDocument(`{"gold":29,"gem_choice_chest_radiant":1}`),
		}).Error)
		for range 2 {
			upgraded := gachaState(t, user.Id, now)
			require.Equal(t, 9_999, upgraded.Gold)
			require.Equal(t, 2, upgraded.GoldUnitVersion)
			require.Equal(t, 17, upgraded.Girls[card].Investment.Paid["gold"])
		}
		inbox, err := model.ApplyGachaAction(user.Id, command("mail_claim", "unversioned-inbox"), now)
		require.NoError(t, err)
		require.Equal(t, 10_022, inbox.Save.Gold)
		outbox, err := model.ApplyGachaAction(user.Id, command("mail_claim", "daily:competition:unversioned-outbox"), now)
		require.NoError(t, err)
		require.Equal(t, 10_051, outbox.Save.Gold)
		require.Equal(t, state.Mats["gem_choice_chest_stellar"]+1, outbox.Save.Mats["gem_choice_chest_stellar"])
	})
	type attempt struct {
		user   int
		before *model.GachaGameState
		intent model.GachaActionIntent
		result *model.GachaActionResult
		err    error
	}
	raceForLastClaim := func(t *testing.T, code string, now time.Time) (attempt, attempt) {
		t.Helper()
		start, results := make(chan struct{}), make(chan attempt, 2)
		for range 2 {
			user := gachaUserAtLevel(t, now, 2).Id
			before := gachaState(t, user, now)
			go func() {
				<-start
				intent := command("redeem_code", code)
				result, err := model.ApplyGachaAction(user, intent, now)
				results <- attempt{user, before, intent, result, err}
			}()
		}
		close(start)
		winner, loser := <-results, <-results
		if winner.err != nil {
			winner, loser = loser, winner
		}
		require.NoError(t, winner.err)
		require.ErrorIs(t, loser.err, model.ErrGachaSoldOut)
		return winner, loser
	}
	t.Run("limited_stock_rolls_back_then_only_one_player_wins", func(t *testing.T) {
		const pack = "stamina_pack_30"
		id, code := uuid.NewString(), uuid.NewString()
		model.SetGachaLimitedTestCode(t, id, code)
		full := gachaUserAtLevel(t, now, 1).Id
		state := gachaState(t, full, now)
		state.Mats[pack] = maxResource
		seedGachaState(t, full, state)
		_, err := model.ApplyGachaAction(full, command("redeem_code", code), now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		require.Equal(t, state.Gold, gachaState(t, full, now).Gold)
		winner, loser := raceForLastClaim(t, code, now)
		require.False(t, model.HasStarPass(winner.result.Save))
		require.False(t, winner.result.StarPassGranted)
		require.Equal(t, winner.before.Gold+10_000, winner.result.Save.Gold)
		require.Equal(t, winner.before.Mats[pack]+1, winner.result.Save.Mats[pack])
		require.Equal(t, winner.before.Stamina, winner.result.Save.Stamina)
		unpaid := gachaState(t, loser.user, now)
		require.Equal(t, loser.before.Gold, unpaid.Gold)
		require.Equal(t, loser.before.Mats[pack], unpaid.Mats[pack])
		replay, err := model.ApplyGachaAction(winner.user, winner.intent, now)
		require.NoError(t, err)
		assertGachaWireEqual(t, winner.result, replay)
		_, err = model.ApplyGachaAction(winner.user, command("redeem_code", code), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		opened, err := model.ApplyGachaAction(winner.user, command("use_stamina_pack", pack), now)
		require.NoError(t, err)
		require.Equal(t, winner.before.Stamina+30, opened.Save.Stamina)
		require.Equal(t, winner.before.Mats[pack], opened.Save.Mats[pack])
		var stock model.GachaLimitedStock
		require.NoError(t, model.DB.Where("id = ?", id).First(&stock).Error)
		require.Equal(t, 1, stock.Claimed)
	})
	t.Run("star_pass_existing_accounts_keep_checkin_bonus", func(t *testing.T) {
		for _, owned := range []bool{true, false} {
			user := gachaUserAtLevel(t, now, 1).Id
			before := gachaState(t, user, now)
			bonus := 0
			if owned {
				before.Mailbox.Redeemed["limited:star_pass_unique"] = true
				seedGachaState(t, user, before)
				bonus = 2
			}
			require.Equal(t, owned, model.HasStarPass(gachaState(t, user, now)))
			response := gachaRequest(t, user, true, controller.ApplyGachaAction, command("redeem_code", uuid.NewString()))
			require.Equal(t, http.StatusConflict, response.Code)
			require.Contains(t, response.Body.String(), `"GACHA_REDEEM_CODE"`)

			claim := command("checkin_claim", before.Daily.Date)
			paid, err := model.ApplyGachaAction(user, claim, now)
			require.NoError(t, err)
			require.Equal(t, owned, model.HasStarPass(paid.Save))
			crit := 1
			for _, drop := range paid.Drops {
				if drop == "签到暴击！随机补给翻倍" {
					crit = 2
					break
				}
			}
			require.Equal(t, before.Gold+1000*testGoldUnit, paid.Save.Gold)
			rewards := paid.Save.Checkins[before.Daily.Date]
			require.Equal(t, 1000*testGoldUnit, rewards["gold"])
			require.Equal(t, 1, paid.Save.CheckinStreak)
			// Only the random part of the ore drop is affected by a critical roll.
			fixedOre := 0
			if owned {
				fixedOre = 100
				require.Equal(t, 1, rewards["breakthrough_pack_90"])
				require.GreaterOrEqual(t, rewards["forge_ore"], fixedOre)
			} else {
				require.NotContains(t, rewards, "breakthrough_pack_90")
			}
			for _, id := range []string{"breakthrough_pack_90", "forge_ore"} {
				require.Equal(t, before.Mats[id]+rewards[id], paid.Save.Mats[id], id)
			}
			for id, qty := range map[string]int{
				"stellar_core": 15, "gem_choice_chest_stellar": 5, "chip_choice_chest_origin": 5, "curio_choice_chest_apocalypse": 5,
				"gear_material_box": 150, "gem_xp_3": 100, "chip_xp_3": 100, "curio_xp_3": 100,
				"season_ssr_choice": 10, "season_sr_choice": 20, "season_s_choice": 20,
				"astral_treatise": 50,
				"potential_xp_2": 30,
			} {
				if owned {
					require.GreaterOrEqual(t, rewards[id], qty)
				} else if id != "gear_material_box" {
					require.NotContains(t, rewards, id)
				}
				require.Equal(t, before.Mats[id]+rewards[id], paid.Save.Mats[id])
			}
			randomCount := 0
			for id, amount := range rewards {
				switch id {
				case "gold", "breakthrough_pack_90", "stellar_core", "gem_choice_chest_stellar", "chip_choice_chest_origin", "curio_choice_chest_apocalypse",
				"gem_xp_3", "chip_xp_3", "curio_xp_3", "season_ssr_choice", "season_sr_choice", "season_s_choice", "astral_treatise", "potential_xp_2":
					continue
				case "gear_material_box":
					if owned {
						amount -= 150
						if amount == 0 {
							continue
						}
					}
					require.Equal(t, (1+bonus)*crit, amount)
				case "forge_ore":
					amount -= fixedOre
					if amount == 0 {
						continue
					}
					require.Equal(t, (5+bonus)*crit, amount)
				case "chip_xp_1", "gem_xp_1", "curio_xp_1", "training_ink", "training_manual", "gear_rivet":
					require.Equal(t, (5+bonus)*crit, amount)
				default:
					require.Equal(t, (1+bonus)*crit, amount)
				}
				randomCount++
				if id == "permits" {
					require.Equal(t, before.Progression.Permits+amount, paid.Save.Progression.Permits)
				} else {
					require.Equal(t, before.Mats[id]+rewards[id], paid.Save.Mats[id])
				}
			}
			require.Equal(t, 1, randomCount)
			replay, err := model.ApplyGachaAction(user, claim, now)
			require.NoError(t, err)
			assertGachaWireEqual(t, paid, replay)
			_, err = model.ApplyGachaAction(user, command("checkin_claim", before.Daily.Date), now)
			require.ErrorIs(t, err, model.ErrGachaCheckin)
			tomorrow := now.AddDate(0, 0, 1)
			next := gachaState(t, user, tomorrow)
			require.Equal(t, 1, next.CheckinStreak)
			require.Equal(t, 25*testGoldUnit, next.Daily.CheckinBonus)
			second, err := model.ApplyGachaAction(user, command("checkin_claim", next.Daily.Date), tomorrow)
			require.NoError(t, err)
			require.Equal(t, 2, second.Save.CheckinStreak)
			require.Equal(t, paid.Save.Gold+1025*testGoldUnit, second.Save.Gold)
			if owned {
				secondRewards := second.Save.Checkins[next.Daily.Date]
				require.GreaterOrEqual(t, secondRewards["gear_material_box"], 153)
				for id, qty := range map[string]int{
					"gem_xp_3": 102, "chip_xp_3": 102, "curio_xp_3": 102, "stellar_core": 15,
					"season_ssr_choice": 10, "season_sr_choice": 20, "season_s_choice": 20,
					"astral_treatise": 51,
					"potential_xp_2": 30,
				} {
					require.Equal(t, qty, secondRewards[id], id)
					require.Equal(t, paid.Save.Mats[id]+qty, second.Save.Mats[id], id)
				}
			}
			restored := gachaState(t, user, now.AddDate(1, 0, 0))
			require.Zero(t, restored.CheckinStreak)
			require.Equal(t, owned, model.HasStarPass(restored))
			require.Equal(t, second.Save.Gold, restored.Gold)
		}
	})
	t.Run("equipment_chest_inventory_replay", func(t *testing.T) {
		user := gachaUserAtLevel(t, now, 2).Id
		state := gachaState(t, user, now)
		require.False(t, model.HasStarPass(state))
		slot := 6
		for _, test := range []struct {
			id, choice, prefix string
			count              *int
		}{
			{"gem_choice_chest_stellar", "ruby", "g2:ruby:stellar:", nil},
			{"chip_choice_chest_origin", "quantum", "c4:quantum:origin:6:", &slot},
			{"curio_choice_chest_apocalypse", "01", "c2:01:apocalypse:", nil},
		} {
			state.Mats[test.id] = 1
			seedGachaState(t, user, state)
			in := command("choice_chest_open", test.id)
			in.Choice, in.Count = &test.choice, test.count
			out, err := model.ApplyGachaAction(user, in, now)
			require.NoError(t, err)
			require.Len(t, out.ArtifactLoot, 1)
			key := out.ArtifactLoot[0].ItemID
			require.Contains(t, key, test.prefix)
			replay, err := model.ApplyGachaAction(user, in, now)
			require.NoError(t, err)
			assertGachaWireEqual(t, out, replay)
			state = gachaState(t, user, now)
			require.Zero(t, state.Mats[test.id])
			require.Equal(t, 1, state.GemInventory[key]+state.ChipInventory[key]+state.CurioInventory[key])
		}
	})
	t.Run("online_rewards_skip_gaps_and_reset_at_midnight", func(t *testing.T) {
		user := gachaUserAtLevel(t, now, 1).Id
		before := gachaState(t, user, now)
		claim := command("online_claim", now.Format(time.DateOnly))
		minutes := 10
		claim.Count = &minutes
		at := now.Add(time.Hour)
		view, err := model.GachaOnlinePresence(user, at)
		require.NoError(t, err)
		require.Zero(t, view.Minutes)
		_, err = model.ApplyGachaAction(user, claim, at)
		require.ErrorIs(t, err, model.ErrGachaOnlineClaim)
		for minute := 1; minute <= minutes; minute++ {
			at = at.Add(time.Minute)
			for range 2 {
				view, err = model.GachaOnlinePresence(user, at)
				require.NoError(t, err)
				require.Equal(t, minute, view.Minutes)
			}
		}
		claim.RequestID = uuid.NewString()
		paid, err := model.ApplyGachaAction(user, claim, at)
		require.NoError(t, err)
		require.Equal(t, before.Gold+50*testGoldUnit, paid.Save.Gold)
		require.Equal(t, before.Mats["mat_r"]+1, paid.Save.Mats["mat_r"])
		replay, err := model.ApplyGachaAction(user, claim, at)
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, replay)
		claim.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(user, claim, at)
		require.ErrorIs(t, err, model.ErrGachaOnlineClaim)
		midnight := now.Add(12 * time.Hour)
		_, err = model.GachaOnlinePresence(user, midnight.Add(-30*time.Second))
		require.NoError(t, err)
		view, err = model.GachaOnlinePresence(user, midnight.Add(30*time.Second))
		require.NoError(t, err)
		require.Zero(t, view.Minutes)
		require.Empty(t, gachaState(t, user, midnight.Add(time.Minute)).Daily.OnlineClaimed)
	})
	t.Run("removed_daily_code_is_rejected", func(t *testing.T) {
		when := time.Date(2026, 12, 9, 23, 59, 59, 0, now.Location())
		owner := gachaUserAtLevel(t, when, 1)
		before := gachaState(t, owner.Id, when)
		redeem := command("redeem_code", "starfrostsrdaily")
		_, err := model.ApplyGachaAction(owner.Id, redeem, when)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		after := gachaState(t, owner.Id, when)
		require.Equal(t, before.Mats, after.Mats)
		require.Equal(t, before.Gold, after.Gold)
		require.Equal(t, before.Mailbox.DailyRedeemed, after.Mailbox.DailyRedeemed)
		other := gachaUserAtLevel(t, when, 1)
		_, err = model.ApplyGachaAction(other.Id, command("redeem_code", "STARFROSTSRDAILY"), when)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
	})
	t.Run("mobile_ui_maintenance_delivery_claim_retry_and_cleanup", func(t *testing.T) {
		const id = "system:maintenance:2026-12-09:mobile-ui"
		launch := time.Date(2026, 12, 9, 0, 0, 0, 0, now.Location())
		owner := gachaUserAtLevel(t, launch.Add(-time.Second), 1)
		before := gachaState(t, owner.Id, launch.Add(-time.Second))
		before.Mailbox.Redeemed["system:update:2026-12-08"] = true
		seedGachaState(t, owner.Id, before)
		state := gachaState(t, owner.Id, launch)
		message := requireGachaTestMail(t, state, id)
		require.Equal(t, map[string]int{"stamina_pack_120": 1, "gem_xp_1": 10, "chip_xp_1": 10, "curio_xp_1": 10, "limited_ticket": 5, "permits": 10}, message.Resources)
		require.True(t, state.Mailbox.Redeemed[id])
		require.Equal(t, before.Mats, state.Mats)
		require.Equal(t, before.Progression.Permits, state.Progression.Permits)
		reloaded := gachaState(t, owner.Id, launch)
		require.Equal(t, state.Mailbox, reloaded.Mailbox, "delivery and receipt must persist together")
		claim := command("mail_claim", id)
		state.Mats["gem_xp_1"] = maxResource - 9
		seedGachaState(t, owner.Id, state)
		_, err := model.ApplyGachaAction(owner.Id, claim, launch)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid := gachaState(t, owner.Id, launch)
		require.Equal(t, state.Mats, unpaid.Mats)
		require.Equal(t, state.Progression.Permits, unpaid.Progression.Permits)
		require.False(t, requireGachaTestMail(t, unpaid, id).Claimed)
		unpaid.Mats["gem_xp_1"]--
		seedGachaState(t, owner.Id, unpaid)
		paid, err := model.ApplyGachaAction(owner.Id, claim, launch)
		require.NoError(t, err)
		for resource, amount := range message.Resources {
			if resource == "permits" {
				require.Equal(t, unpaid.Progression.Permits+amount, paid.Save.Progression.Permits)
			} else {
				require.Equal(t, unpaid.Mats[resource]+amount, paid.Save.Mats[resource], resource)
			}
		}
		require.Equal(t, unpaid.Stamina, paid.Save.Stamina)
		again, err := model.ApplyGachaAction(owner.Id, claim, launch)
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, again)
		_, err = model.ApplyGachaAction(owner.Id, command("mail_claim", id), launch)
		require.ErrorIs(t, err, model.ErrGachaMailUnavailable)
		_, err = model.ApplyGachaAction(owner.Id, command("mail_delete_read", ""), launch)
		require.NoError(t, err)
		cleaned := gachaState(t, owner.Id, launch.Add(time.Second))
		require.True(t, cleaned.Mailbox.Redeemed[id])
		for _, m := range cleaned.Mailbox.Messages {
			require.NotEqual(t, id, m.ID, "deleting claimed mail must not redeliver it")
		}
		require.Equal(t, paid.Save.Mats, cleaned.Mats)
		require.Equal(t, paid.Save.Progression.Permits, cleaned.Progression.Permits)
	})
	t.Run("shop_ui_maintenance_existing_and_new_accounts", func(t *testing.T) {
		const id = "system:maintenance:2026-12-10:shop-ui"
		const previous = "system:maintenance:2026-12-09:mobile-ui"
		launch := time.Date(2026, 12, 10, 0, 0, 0, 0, now.Location())
		attachments := map[string]int{"limited_ticket": 5, "permits": 10, "stamina_pack_120": 3, "gem_xp_1": 10, "chip_xp_1": 10, "curio_xp_1": 10}
		owner := gachaUserAtLevel(t, launch.Add(-time.Second), 1)
		before := gachaState(t, owner.Id, launch.Add(-time.Second))
		require.True(t, before.Mailbox.Redeemed[previous])
		require.False(t, before.Mailbox.Redeemed[id])
		state := gachaState(t, owner.Id, launch)
		message := requireGachaTestMail(t, state, id)
		require.Equal(t, attachments, message.Resources)
		require.False(t, message.Claimed)
		require.Contains(t, message.Body, "各10个")
		require.Equal(t, before.Mats, state.Mats)
		require.Equal(t, before.Progression.Permits, state.Progression.Permits)
		claim := command("mail_claim", id)
		paid, err := model.ApplyGachaAction(owner.Id, claim, launch)
		require.NoError(t, err)
		require.Equal(t, before.Progression.Permits+10, paid.Save.Progression.Permits)
		require.Equal(t, before.Stamina, paid.Save.Stamina)
		for key, amount := range attachments {
			if key != "permits" {
				require.Equal(t, before.Mats[key]+amount, paid.Save.Mats[key], key)
			}
		}
		retry, err := model.ApplyGachaAction(owner.Id, claim, launch)
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, retry)
		_, err = model.ApplyGachaAction(owner.Id, command("mail_claim", id), launch)
		require.ErrorIs(t, err, model.ErrGachaMailUnavailable)
		_, err = model.ApplyGachaAction(owner.Id, command("mail_delete_read", ""), launch)
		require.NoError(t, err)
		later := gachaState(t, owner.Id, launch.AddDate(0, 0, 1))
		require.True(t, later.Mailbox.Redeemed[id])
		for _, mail := range later.Mailbox.Messages {
			require.NotEqual(t, id, mail.ID)
		}
		other := gachaUser(t)
		fresh := gachaState(t, other.Id, launch.AddDate(0, 0, 1))
		require.Equal(t, attachments, requireGachaTestMail(t, fresh, id).Resources)
		require.Equal(t, fresh.Mailbox, gachaState(t, other.Id, launch.AddDate(0, 0, 1)).Mailbox)
	})
	t.Run("harbor_expansion_update_existing_and_new_accounts", func(t *testing.T) {
		const id = "system:update:2026-12-22:harbor-expansion"
		const previous = "system:maintenance:2026-12-10:shop-ui"
		launch := time.Date(2026, 12, 22, 0, 0, 0, 0, now.Location())
		attachments := map[string]int{
			"limited_ticket":    5,
			"gold":              10_000 * testGoldUnit,
			"gear_material_box": 1,
			"stamina_pack_120":  1,
		}
		owner := gachaUserAtLevel(t, launch.Add(-time.Second), 1)
		before := gachaState(t, owner.Id, launch.Add(-time.Second))
		require.True(t, before.Mailbox.Redeemed[previous])
		require.False(t, before.Mailbox.Redeemed[id])
		state := gachaState(t, owner.Id, launch)
		message := requireGachaTestMail(t, state, id)
		require.Equal(t, attachments, message.Resources)
		require.False(t, message.Claimed)
		require.Contains(t, message.Body, "装备强化随机礼包×1")
		require.Equal(t, before.Gold, state.Gold)
		require.Equal(t, before.Mats, state.Mats)
		claim := command("mail_claim", id)
		paid, err := model.ApplyGachaAction(owner.Id, claim, launch)
		require.NoError(t, err)
		require.Equal(t, before.Gold+10_000*testGoldUnit, paid.Save.Gold)
		require.Equal(t, before.Stamina, paid.Save.Stamina)
		for key, amount := range attachments {
			if key != "gold" {
				require.Equal(t, before.Mats[key]+amount, paid.Save.Mats[key], key)
			}
		}
		retry, err := model.ApplyGachaAction(owner.Id, claim, launch)
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, retry)
		_, err = model.ApplyGachaAction(owner.Id, command("mail_claim", id), launch)
		require.ErrorIs(t, err, model.ErrGachaMailUnavailable)
		_, err = model.ApplyGachaAction(owner.Id, command("mail_delete_read", ""), launch)
		require.NoError(t, err)
		later := gachaState(t, owner.Id, launch.AddDate(0, 0, 1))
		require.True(t, later.Mailbox.Redeemed[id])
		for _, mail := range later.Mailbox.Messages {
			require.NotEqual(t, id, mail.ID)
		}
		other := gachaUser(t)
		fresh := gachaState(t, other.Id, launch.AddDate(0, 0, 1))
		require.Equal(t, attachments, requireGachaTestMail(t, fresh, id).Resources)
		require.Equal(t, fresh.Mailbox, gachaState(t, other.Id, launch.AddDate(0, 0, 1)).Mailbox)
	})
	t.Run("mobile_ui_maintenance_full_inbox_defers_without_blocking_sync", func(t *testing.T) {
		const id = "system:maintenance:2026-12-09:mobile-ui"
		launch := time.Date(2026, 12, 9, 0, 0, 0, 0, now.Location())
		owner := gachaUserAtLevel(t, launch.Add(-time.Second), 1)
		state := gachaState(t, owner.Id, launch.Add(-time.Second))
		state.Mailbox.Redeemed["system:update:2026-12-08"] = true
		state.Mailbox.Messages = []*model.GachaMailMessage{}
		for i := range 200 {
			state.Mailbox.Messages = append(state.Mailbox.Messages, &model.GachaMailMessage{
				ID: fmt.Sprintf("pending:%d", i), Title: "Pending reward", CreatedAt: launch.UnixMilli(),
				Resources: map[string]int{"gold": 1},
			})
		}
		seedGachaState(t, owner.Id, state)
		full := gachaState(t, owner.Id, launch)
		require.Len(t, full.Mailbox.Messages, 200)
		require.False(t, full.Mailbox.Redeemed[id])
		_, err := model.ApplyGachaAction(owner.Id, command("mail_claim", "pending:0"), launch)
		require.NoError(t, err)
		delivered := gachaState(t, owner.Id, launch.Add(time.Second))
		require.Len(t, delivered.Mailbox.Messages, 201)
		require.True(t, delivered.Mailbox.Redeemed[id])
		require.False(t, requireGachaTestMail(t, delivered, id).Claimed)
		require.Equal(t, delivered.Mailbox, gachaState(t, owner.Id, launch.Add(time.Second)).Mailbox)
	})
	t.Run("claim_all_capacity_rollback_and_retry", func(t *testing.T) {
		owner := gachaUserAtLevel(t, now, 1)
		before := gachaState(t, owner.Id, now)
		// A pre-upgrade automatic daily attachment remains claimable; new daily
		// tasks are collected immediately through captain_task instead.
		before.Mailbox.Messages = append(before.Mailbox.Messages, &model.GachaMailMessage{ID: "daily:2026-11-27:rollcall", Title: "旧版港口点名", Sender: "星霜港航务署", CreatedAt: now.UnixMilli(), Resources: map[string]int{"gold": 50}, CaptainXP: 40})
		before.Daily.CaptainLog.Claimed["rollcall"] = true
		seedGachaState(t, owner.Id, before)
		rollcall := requireGachaTestMail(t, before, "daily:2026-11-27:rollcall")
		require.Positive(t, rollcall.CaptainXP)
		before.Mailbox.Messages = append(before.Mailbox.Messages,
			&model.GachaMailMessage{ID: "mail:test-first", Title: "测试邮件一", Sender: "测试", CreatedAt: now.UnixMilli(), Resources: map[string]int{"gold": 300, "stamina": 30, "field_notes": 2}},
			&model.GachaMailMessage{ID: "mail:test-second", Title: "测试邮件二", Sender: "测试", CreatedAt: now.UnixMilli(), Resources: map[string]int{"gold": 100, "training_ink": 2, "gear_rivet": 5}})
		seedGachaState(t, owner.Id, before)
		state := gachaState(t, owner.Id, now)
		require.Len(t, state.Mailbox.Messages, 4)
		gold := 100_400 + rollcall.Resources["gold"]
		state.Gold = 1_000_000_000_000_000 - gold + 1
		seedGachaState(t, owner.Id, state)
		all := command("mail_all", "")
		_, err := model.ApplyGachaAction(owner.Id, all, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid := gachaState(t, owner.Id, now)
		assert.Equal(t, state.Gold, unpaid.Gold)
		assert.Equal(t, state.Stamina, unpaid.Stamina)
		assert.Equal(t, state.Mats, unpaid.Mats)
		assert.Equal(t, state.Captain, unpaid.Captain)
		assert.Equal(t, state.Mailbox, unpaid.Mailbox)
		unpaid.Gold--
		seedGachaState(t, owner.Id, unpaid)
		paid, err := model.ApplyGachaAction(owner.Id, all, now)
		require.NoError(t, err)
		assert.Equal(t, 1_000_000_000_000_000, paid.Save.Gold)
		assert.Equal(t, before.Stamina+30+12, paid.Save.Stamina)
		for id, amount := range map[string]int{"field_notes": 2, "training_ink": 2, "gear_rivet": 5} {
			assert.Equal(t, before.Mats[id]+amount, paid.Save.Mats[id], id)
		}
		assert.Equal(t, &model.GachaCaptain{Level: 2, XP: 10}, paid.Save.Captain, "40 stored captain XP crosses the current 30-XP first level")
		for _, message := range paid.Save.Mailbox.Messages {
			assert.True(t, message.Claimed)
			assert.True(t, message.Read)
		}
		again, err := model.ApplyGachaAction(owner.Id, all, now)
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, again)
		_, err = model.ApplyGachaAction(owner.Id, command("mail_all", ""), now)
		require.ErrorIs(t, err, model.ErrGachaMailUnavailable)
	})
	t.Run("star_chest_capacity_rolls_back_claim_until_resources_fit", func(t *testing.T) {
		owner := gachaUserAtLevel(t, now, 2)
		state := gachaState(t, owner.Id, now)
		state.Gold, state.Mats["training_manual"] = 1_000_000_000_000_000, maxResource
		state.Cleared["s1"], state.Cleared["s5"], state.Cleared["s2"] = true, true, true
		state.Stars["s1"], state.Stars["s5"], state.Stars["s2"] = 3, 3, 2
		seedGachaState(t, owner.Id, state)
		const chestID = "c1-story-1"
		open := command("voyage_chest", chestID)
		_, err := model.ApplyGachaAction(owner.Id, open, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid := gachaState(t, owner.Id, now)
		assert.False(t, unpaid.VoyageClaims[chestID])
		assert.Equal(t, state.Gold, unpaid.Gold)
		assert.Equal(t, state.Mats, unpaid.Mats)
		unpaid.Gold -= 150 * testGoldUnit
		seedGachaState(t, owner.Id, unpaid)
		_, err = model.ApplyGachaAction(owner.Id, open, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid = gachaState(t, owner.Id, now)
		assert.False(t, unpaid.VoyageClaims[chestID])
		assert.Equal(t, 1_000_000_000_000_000-150*testGoldUnit, unpaid.Gold)
		assert.Equal(t, maxResource, unpaid.Mats["training_manual"])
		unpaid.Mats["training_manual"] -= 5
		seedGachaState(t, owner.Id, unpaid)
		paid, err := model.ApplyGachaAction(owner.Id, open, now)
		require.NoError(t, err)
		assert.True(t, paid.Save.VoyageClaims[chestID])
		assert.Equal(t, 1_000_000_000_000_000, paid.Save.Gold)
		assert.Equal(t, maxResource, paid.Save.Mats["training_manual"])
		again, err := model.ApplyGachaAction(owner.Id, open, now)
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, again)
		_, err = model.ApplyGachaAction(owner.Id, command("voyage_chest", chestID), now)
		require.ErrorIs(t, err, model.ErrGachaVoyageChest)
	})
	t.Run("sweep_capacity_failure_preserves_stamina_and_daily_attempts", func(t *testing.T) {
		const stage = "res_manifest"
		owner := gachaUser(t)
		state := gachaState(t, owner.Id, now)
		state.Cleared["s1"], state.Cleared[stage], state.Stars[stage] = true, true, 3
		state.Captain.Level, state.Mats["field_notes"] = 60, maxResource
		seedGachaState(t, owner.Id, state)
		sweep := sweepCommand(stage, "2026-11-27", 3)
		sent, err := model.ApplyGachaAction(owner.Id, sweep, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid := gachaState(t, owner.Id, now)
		assert.Equal(t, state.Stamina, unpaid.Stamina)
		assert.Equal(t, state.Captain, unpaid.Captain)
		assert.Equal(t, state.Mats, unpaid.Mats)
		assert.Equal(t, state.Daily.VoyageAttempts, unpaid.Daily.VoyageAttempts)
		unpaid.Mats["field_notes"] -= 6
		seedGachaState(t, owner.Id, unpaid)
		sent, err = model.ApplyGachaAction(owner.Id, sweep, now)
		require.NoError(t, err)
		assert.Equal(t, state.Stamina-18, sent.Save.Stamina)
		assert.Equal(t, state.Captain.XP+18, sent.Save.Captain.XP)
		assert.Equal(t, 3, sent.Save.Daily.VoyageAttempts[stage])
		assert.Equal(t, maxResource, sent.Save.Mats["field_notes"])
		assert.Equal(t, state.Mats["training_manual"]+3, sent.Save.Mats["training_manual"])
		again, err := model.ApplyGachaAction(owner.Id, sweep, now)
		require.NoError(t, err)
		assertGachaWireEqual(t, sent, again)
		unpaid = gachaState(t, owner.Id, now)
		assert.Equal(t, sent.Save.Stamina, unpaid.Stamina)
		assert.Equal(t, sent.Save.Captain, unpaid.Captain)
		assert.Equal(t, sent.Save.Daily.VoyageAttempts, unpaid.Daily.VoyageAttempts)
		var battles int64
		require.NoError(t, model.DB.Model(&model.GachaRun{}).Where("user_id = ?", owner.Id).Count(&battles).Error)
		assert.Zero(t, battles)
	})
	t.Run("winning_resource_battle_capacity_is_atomic_and_finish_retries_once", func(t *testing.T) {
		const stage = "res_manifest"
		owner := gachaUser(t)
		state := gachaState(t, owner.Id, now)
		strongGachaState(state)
		state.Cleared["s1"], state.Mats["field_notes"] = true, maxResource
		seedGachaState(t, owner.Id, state)
		run, err := model.StartGachaRun(owner.Id, stage, uuid.NewString(), now)
		require.NoError(t, err)
		require.True(t, run.Result.Win)
		assert.Equal(t, state.Stamina-6, run.Save.Stamina)
		assert.Equal(t, state.Captain.XP+6, run.Save.Captain.XP)
		finishAt := time.UnixMilli(run.ReadyAt + 1)
		out, err := model.FinishGachaRun(owner.Id, run.ID, false, finishAt)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid := gachaState(t, owner.Id, finishAt)
		assert.Equal(t, state.Mats, unpaid.Mats)
		assert.Equal(t, run.Save.Stamina, unpaid.Stamina)
		assert.Equal(t, run.Save.Captain, unpaid.Captain)
		var record model.GachaRun
		require.NoError(t, model.DB.First(&record, "id = ?", run.ID).Error)
		assert.Equal(t, "running", record.Status)
		unpaid.Mats["field_notes"] -= 2
		seedGachaState(t, owner.Id, unpaid)
		out, err = model.FinishGachaRun(owner.Id, run.ID, false, finishAt)
		require.NoError(t, err)
		require.True(t, out.Win)
		assert.True(t, out.Save.Cleared[stage])
		assert.Equal(t, run.Save.Stamina, out.Save.Stamina)
		assert.Equal(t, run.Save.Captain, out.Save.Captain)
		assert.Equal(t, maxResource, out.Save.Mats["field_notes"])
		assert.Equal(t, state.Mats["training_manual"]+1, out.Save.Mats["training_manual"])
		assert.Zero(t, out.Quota)
		assert.Equal(t, owner.Quota, out.WalletQuota)
		again, err := model.FinishGachaRun(owner.Id, run.ID, false, finishAt)
		require.NoError(t, err)
		assertGachaWireEqual(t, out, again)
		unpaid = gachaState(t, owner.Id, finishAt)
		assert.Equal(t, out.Save.Mats, unpaid.Mats)
		assert.Equal(t, out.Save.Mailbox, unpaid.Mailbox)
	})
	t.Run("receiving_earned_shards_preserves_them_until_manual_synthesis", func(t *testing.T) {
		owner := gachaUserAtLevel(t, now, 7)
		state := gachaState(t, owner.Id, now)
		cardID := "c23"
		require.Nil(t, state.Girls[cardID])
		state.Girls[cardID] = &model.GachaOwnedGirl{Shards: 49, Gems: make([]string, 3)}
		week := &state.Progression.Weeks[0]
		week.Completed, week.Activities, week.Rules.ShardsPerWeek = 5, []string{"training", "wish"}, 2
		seedGachaState(t, owner.Id, state)
		weekly := command("weekly_claim", week.Week)
		weekly.GirlID = &cardID
		sent, err := model.ApplyGachaAction(owner.Id, weekly, now)
		require.NoError(t, err)
		before := sent.Save.Girls[cardID]
		assert.Zero(t, before.Star)
		assert.Zero(t, before.Level)
		assert.Equal(t, 51, before.Shards)
		again, err := model.ApplyGachaAction(owner.Id, weekly, now)
		require.NoError(t, err)
		assertGachaWireEqual(t, sent, again)
		weekly.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(owner.Id, weekly, now)
		require.Error(t, err)
		assert.Equal(t, before, gachaState(t, owner.Id, now).Girls[cardID])
		combine := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "shard_unlock", GirlID: &cardID}
		out, err := model.ApplyGachaAction(owner.Id, combine, now)
		require.NoError(t, err)
		assert.Equal(t, 2, out.Save.Girls[cardID].Star)
		assert.Equal(t, 1, out.Save.Girls[cardID].Level)
		assert.Equal(t, 1, out.Save.Girls[cardID].Shards)
	})
}

func testGachaChoiceSupplyDatabase(t *testing.T) {
	now := time.Date(2026, 12, 9, 0, 0, 0, 0, time.FixedZone("Beijing", 8*3600))
	command := func(code string) model.GachaActionIntent {
		return model.GachaActionIntent{Action: "redeem_code", ItemID: &code, RequestID: uuid.NewString()}
	}
	t.Run("removed_daily_code_is_rejected", func(t *testing.T) {
		owner := gachaUserAtLevel(t, now.Add(-time.Second), 1)
		before := gachaState(t, owner.Id, now.Add(-time.Second))
		intent := command("STARFROSTDAILY")
		for _, at := range []time.Time{now.Add(-time.Second), now, now.Add(24 * time.Hour)} {
			_, err := model.ApplyGachaAction(owner.Id, intent, at)
			require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		}
		after := gachaState(t, owner.Id, now.Add(24*time.Hour))
		require.Equal(t, before.Mats, after.Mats)
		require.Equal(t, before.Gold, after.Gold)
		require.Equal(t, before.Mailbox.DailyRedeemed, after.Mailbox.DailyRedeemed)
	})
	t.Run("account_targeted_daily_gold_supply_and_chests_have_exact_atomic_rewards", func(t *testing.T) {
		const code = "CATALOG-FIXTURE"
		now := time.Date(2026, 12, 11, 23, 59, 59, 0, now.Location())
		owner := gachaUserAtLevel(t, now, 2)
		model.SetGachaHarborSupplyTestRecipient(t, owner.Id)
		other := gachaUserAtLevel(t, now, 1)
		before := gachaState(t, owner.Id, now)
		otherBefore := gachaState(t, other.Id, now)
		legacyCode := fmt.Sprintf("STARFROST%dDAILY", owner.Id)
		supply := command(legacyCode)
		paid, err := model.ApplyGachaAction(owner.Id, supply, now)
		require.NoError(t, err)
		require.Equal(t, before.Gold+testGoldUnit, paid.Save.Gold)
		require.Equal(t, before.Mats, paid.Save.Mats)
		_, err = model.ApplyGachaAction(other.Id, supply, now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		_, err = model.ApplyGachaAction(other.Id, command(code), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		_, err = model.ApplyGachaAction(other.Id, command(fmt.Sprintf("STARFROST%dDAILY", other.Id)), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		otherAfter := gachaState(t, other.Id, now)
		require.Equal(t, otherBefore.Mats, otherAfter.Mats)
		require.Equal(t, otherBefore.Gold, otherAfter.Gold)
		require.Equal(t, otherBefore.Mailbox.DailyRedeemed, otherAfter.Mailbox.DailyRedeemed)
		_, err = model.ApplyGachaAction(owner.Id, command(code), now)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		tomorrow := now.Add(time.Second)
		replay, err := model.ApplyGachaAction(owner.Id, supply, tomorrow)
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, replay)
		next, err := model.ApplyGachaAction(owner.Id, command(code), tomorrow)
		require.NoError(t, err)
		state := gachaState(t, owner.Id, tomorrow)
		require.Equal(t, paid.Save.Gold+testGoldUnit, state.Gold)
		require.Equal(t, paid.Save.Mats, state.Mats)
		require.Equal(t, "2026-12-12", next.Save.Mailbox.DailyRedeemed[fmt.Sprintf("daily-choice-supply-account-%d", owner.Id)])
		chest, material, quantity := "cultivation_choice_chest", "forge_ore", 50
		delete(state.Girls, "c16")
		state.Mats["ssr_choice_chest"] = 2
		state.Mats[chest] = quantity
		state.Mats[material] = 1_000_000_000 - quantity + 1
		seedGachaState(t, owner.Id, state)
		item, choice := "ssr_choice_chest", "c16"
		open := model.GachaActionIntent{Action: "choice_chest_open", ItemID: &item, Choice: &choice, RequestID: uuid.NewString()}
		first, err := model.ApplyGachaAction(owner.Id, open, tomorrow)
		require.NoError(t, err)
		require.Equal(t, []model.GachaPullResult{{GirlID: choice, Shards: 1}}, first.Results)
		require.Equal(t, 1, first.Save.Girls[choice].Shards)
		require.Zero(t, first.Save.Girls[choice].Star)
		require.Equal(t, 1, first.Save.Mats[item])
		replay, err = model.ApplyGachaAction(owner.Id, open, tomorrow)
		require.NoError(t, err)
		assertGachaWireEqual(t, first, replay)
		open.RequestID = uuid.NewString()
		duplicate, err := model.ApplyGachaAction(owner.Id, open, tomorrow)
		require.NoError(t, err)
		require.Equal(t, 1, duplicate.Results[0].Shards)
		require.Equal(t, 2, duplicate.Save.Girls[choice].Shards)
		require.Zero(t, duplicate.Save.Girls[choice].Star)
		require.Zero(t, duplicate.Save.Mats[item])
		_, err = model.ApplyGachaAction(owner.Id, model.GachaActionIntent{Action: "choice_chest_open", ItemID: &item, Choice: &choice, RequestID: uuid.NewString()}, tomorrow)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		batch := model.GachaActionIntent{Action: "choice_chest_open", ItemID: &chest, Choice: &material, Count: &quantity, RequestID: uuid.NewString()}
		_, err = model.ApplyGachaAction(owner.Id, batch, tomorrow)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid := gachaState(t, owner.Id, tomorrow)
		require.Equal(t, duplicate.Save.Mats, unpaid.Mats)
		unpaid.Mats[material]--
		seedGachaState(t, owner.Id, unpaid)
		last, err := model.ApplyGachaAction(owner.Id, batch, tomorrow)
		require.NoError(t, err)
		require.Equal(t, 1_000_000_000, last.Save.Mats[material])
		require.Equal(t, unpaid.Mats[chest]-quantity, last.Save.Mats[chest])
		replay, err = model.ApplyGachaAction(owner.Id, batch, tomorrow)
		require.NoError(t, err)
		assertGachaWireEqual(t, last, replay)

		start, results := make(chan struct{}), make(chan error, 6)
		var workers sync.WaitGroup
		concurrentAt := tomorrow.Add(24 * time.Hour)
		for range 6 {
			workers.Add(1)
			go func() {
				defer workers.Done()
				<-start
				_, err := model.ApplyGachaAction(owner.Id, command(code), concurrentAt)
				results <- err
			}()
		}
		close(start)
		workers.Wait()
		close(results)
		successes := 0
		for err := range results {
			if err == nil {
				successes++
			} else {
				require.ErrorIs(t, err, model.ErrGachaRedeemCode)
			}
		}
		require.Equal(t, 1, successes)
		concurrent := gachaState(t, owner.Id, concurrentAt)
		require.Equal(t, last.Save.Gold+testGoldUnit, concurrent.Gold)
		require.Equal(t, last.Save.Mats, concurrent.Mats)
		require.Equal(t, "2026-12-13", concurrent.Mailbox.DailyRedeemed[fmt.Sprintf("daily-choice-supply-account-%d", owner.Id)])
	})
}
