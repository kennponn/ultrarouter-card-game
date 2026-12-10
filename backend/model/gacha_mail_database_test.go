package model_test

import (
	"fmt"
	"sync"
	"testing"
	"time"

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
	t.Run("daily_sr_cards", func(t *testing.T) {
		owner := gachaUser(t)
		when := time.Date(2026, 12, 9, 23, 59, 59, 0, now.Location())
		before := gachaState(t, owner.Id, when)
		resources := map[string]int{"stamina_pack_120": 3, "ssr_choice_chest": 5, "cultivation_choice_chest": 50, "sr_choice_chest": 20, "gold_pouch": 3}
		redeem := command("redeem_code", "starfrostsrdaily")
		first, err := model.ApplyGachaAction(owner.Id, redeem, when)
		require.NoError(t, err)
		for id, count := range resources {
			require.Equal(t, before.Mats[id]+count, first.Save.Mats[id], id)
		}
		_, err = model.ApplyGachaAction(owner.Id, redeem, when)
		require.NoError(t, err)
		_, err = model.ApplyGachaAction(owner.Id, command("redeem_code", "STARFROSTSRDAILY"), when)
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		other := gachaUser(t)
		_, err = model.ApplyGachaAction(other.Id, command("redeem_code", "STARFROSTSRDAILY"), when)
		require.NoError(t, err)
		second, err := model.ApplyGachaAction(owner.Id, command("redeem_code", "STARFROSTSRDAILY"), when.Add(time.Second))
		require.NoError(t, err)
		for id, count := range resources {
			require.Equal(t, before.Mats[id]+2*count, second.Save.Mats[id], id)
		}
		count := 2
		open := command("use_gold_pouch", "gold_pouch")
		open.Count = &count
		opened, err := model.ApplyGachaAction(owner.Id, open, when.Add(time.Second))
		require.NoError(t, err)
		require.Equal(t, second.Save.Gold+1_000_000, opened.Save.Gold)
		require.Equal(t, second.Save.Mats["gold_pouch"]-2, opened.Save.Mats["gold_pouch"])
		_, err = model.ApplyGachaAction(owner.Id, open, when.Add(time.Second))
		require.NoError(t, err)
		persisted := gachaState(t, owner.Id, when.Add(time.Second))
		require.Equal(t, opened.Save.Gold, persisted.Gold)
		persisted.Gold = maxResource - 499_999
		seedGachaState(t, owner.Id, persisted)
		open.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(owner.Id, open, when.Add(time.Second))
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		require.Equal(t, persisted.Mats["gold_pouch"], gachaState(t, owner.Id, when.Add(time.Second)).Mats["gold_pouch"])
	})
	t.Run("mobile_ui_maintenance_delivery_claim_retry_and_cleanup", func(t *testing.T) {
		const id = "system:maintenance:2026-12-09:mobile-ui"
		launch := time.Date(2026, 12, 9, 0, 0, 0, 0, now.Location())
		owner := gachaUser(t)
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
		owner := gachaUser(t)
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
	t.Run("mobile_ui_maintenance_full_inbox_defers_without_blocking_sync", func(t *testing.T) {
		const id = "system:maintenance:2026-12-09:mobile-ui"
		launch := time.Date(2026, 12, 9, 0, 0, 0, 0, now.Location())
		owner := gachaUser(t)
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
		owner := gachaUser(t)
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
		require.Len(t, state.Mailbox.Messages, 3)
		gold := 400 + rollcall.Resources["gold"]
		state.Gold = 1_000_000_000 - gold + 1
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
		assert.Equal(t, 1_000_000_000, paid.Save.Gold)
		assert.Equal(t, before.Stamina+30, paid.Save.Stamina)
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
		owner := gachaUser(t)
		state := gachaState(t, owner.Id, now)
		state.Gold, state.Mats["training_manual"] = maxResource, maxResource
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
		unpaid.Gold -= 150
		seedGachaState(t, owner.Id, unpaid)
		_, err = model.ApplyGachaAction(owner.Id, open, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid = gachaState(t, owner.Id, now)
		assert.False(t, unpaid.VoyageClaims[chestID])
		assert.Equal(t, maxResource-150, unpaid.Gold)
		assert.Equal(t, maxResource, unpaid.Mats["training_manual"])
		unpaid.Mats["training_manual"] -= 5
		seedGachaState(t, owner.Id, unpaid)
		paid, err := model.ApplyGachaAction(owner.Id, open, now)
		require.NoError(t, err)
		assert.True(t, paid.Save.VoyageClaims[chestID])
		assert.Equal(t, maxResource, paid.Save.Gold)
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
		owner := gachaUser(t)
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
	t.Run("daily_calendar_concurrency_receipt_replay_and_capacity_retry", func(t *testing.T) {
		owner := gachaUser(t)
		before := gachaState(t, owner.Id, now.Add(-time.Second))
		intent := command("STARFROSTDAILY")
		_, err := model.ApplyGachaAction(owner.Id, intent, now.Add(-time.Second))
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		paid, err := model.ApplyGachaAction(owner.Id, intent, now)
		require.NoError(t, err)
		rewards := map[string]int{"stamina_pack_120": 3, "gem_choice_chest_stellar": 1, "chip_choice_chest_origin": 1, "curio_choice_chest_apocalypse": 1, "ssr_choice_chest": 1, "cultivation_choice_chest": 10}
		for id, amount := range rewards {
			require.Equal(t, before.Mats[id]+amount, paid.Save.Mats[id], id)
		}
		replay, err := model.ApplyGachaAction(owner.Id, intent, now.Add(23*time.Hour))
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, replay)
		_, err = model.ApplyGachaAction(owner.Id, command("STARFROSTDAILY"), now.Add(24*time.Hour-time.Millisecond))
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		replay, err = model.ApplyGachaAction(owner.Id, intent, now.Add(24*time.Hour))
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, replay)
		require.Equal(t, paid.Save.Mats, gachaState(t, owner.Id, now.Add(24*time.Hour)).Mats)
		start, results := make(chan struct{}), make(chan error, 6)
		var workers sync.WaitGroup
		for range 6 {
			workers.Add(1)
			go func() {
				defer workers.Done()
				<-start
				_, err := model.ApplyGachaAction(owner.Id, command("STARFROSTDAILY"), now.Add(24*time.Hour))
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
		state := gachaState(t, owner.Id, now.Add(24*time.Hour))
		for id, amount := range rewards {
			require.Equal(t, before.Mats[id]+2*amount, state.Mats[id], id)
		}
		require.Len(t, state.Mailbox.DailyRedeemed, 1)
		state.Mats["cultivation_choice_chest"] = 1_000_000_000 - 9
		seedGachaState(t, owner.Id, state)
		next := command("STARFROSTDAILY")
		_, err = model.ApplyGachaAction(owner.Id, next, now.Add(48*time.Hour))
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid := gachaState(t, owner.Id, now.Add(48*time.Hour))
		require.Equal(t, state.Mats, unpaid.Mats)
		require.Equal(t, "2026-12-10", unpaid.Mailbox.DailyRedeemed["daily-choice-supply-2026"])
		unpaid.Mats["cultivation_choice_chest"]--
		seedGachaState(t, owner.Id, unpaid)
		last, err := model.ApplyGachaAction(owner.Id, next, now.Add(48*time.Hour))
		require.NoError(t, err)
		require.Equal(t, 1_000_000_000, last.Save.Mats["cultivation_choice_chest"])
		var user model.User
		require.NoError(t, model.DB.First(&user, owner.Id).Error)
		require.Equal(t, owner.Quota, user.Quota)
	})
	t.Run("one_time_supply_and_chests_have_exact_atomic_rewards", func(t *testing.T) {
		owner := gachaUser(t)
		before := gachaState(t, owner.Id, now)
		supply := command("STARFROSTSSR")
		paid, err := model.ApplyGachaAction(owner.Id, supply, now)
		require.NoError(t, err)
		require.Equal(t, before.Mats["ssr_choice_chest"]+10, paid.Save.Mats["ssr_choice_chest"])
		require.Equal(t, before.Mats["cultivation_choice_chest"]+50, paid.Save.Mats["cultivation_choice_chest"])
		require.Equal(t, before.Mats["stamina_pack_120"]+3, paid.Save.Mats["stamina_pack_120"])
		for _, id := range []string{"gem_choice_chest_stellar", "chip_choice_chest_origin", "curio_choice_chest_apocalypse"} {
			require.Equal(t, before.Mats[id]+10, paid.Save.Mats[id], id)
		}
		replay, err := model.ApplyGachaAction(owner.Id, supply, now)
		require.NoError(t, err)
		assertGachaWireEqual(t, paid, replay)
		_, err = model.ApplyGachaAction(owner.Id, command("STARFROSTSSR"), now.Add(24*time.Hour))
		require.ErrorIs(t, err, model.ErrGachaRedeemCode)
		state := gachaState(t, owner.Id, now.Add(24*time.Hour))
		require.Equal(t, paid.Save.Mats, state.Mats)
		delete(state.Girls, "c04")
		state.Mats["ssr_choice_chest"] = 2
		state.Mats["forge_ore"] = 1_000_000_000 - 49
		seedGachaState(t, owner.Id, state)
		item, choice := "ssr_choice_chest", "c04"
		open := model.GachaActionIntent{Action: "choice_chest_open", ItemID: &item, Choice: &choice, RequestID: uuid.NewString()}
		first, err := model.ApplyGachaAction(owner.Id, open, now.Add(24*time.Hour))
		require.NoError(t, err)
		require.True(t, first.Results[0].IsNew)
		require.Equal(t, 1, first.Save.Mats[item])
		replay, err = model.ApplyGachaAction(owner.Id, open, now.Add(24*time.Hour))
		require.NoError(t, err)
		assertGachaWireEqual(t, first, replay)
		open.RequestID = uuid.NewString()
		duplicate, err := model.ApplyGachaAction(owner.Id, open, now.Add(24*time.Hour))
		require.NoError(t, err)
		require.Equal(t, 80, duplicate.Results[0].Shards)
		require.Equal(t, first.Save.Girls["c04"].Shards+80, duplicate.Save.Girls["c04"].Shards)
		require.Zero(t, duplicate.Save.Mats[item])
		_, err = model.ApplyGachaAction(owner.Id, model.GachaActionIntent{Action: "choice_chest_open", ItemID: &item, Choice: &choice, RequestID: uuid.NewString()}, now.Add(24*time.Hour))
		require.ErrorIs(t, err, model.ErrGachaFunds)
		item, choice, quantity := "cultivation_choice_chest", "forge_ore", 50
		batch := model.GachaActionIntent{Action: "choice_chest_open", ItemID: &item, Choice: &choice, Count: &quantity, RequestID: uuid.NewString()}
		_, err = model.ApplyGachaAction(owner.Id, batch, now.Add(24*time.Hour))
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		unpaid := gachaState(t, owner.Id, now.Add(24*time.Hour))
		require.Equal(t, duplicate.Save.Mats, unpaid.Mats)
		unpaid.Mats["forge_ore"]--
		seedGachaState(t, owner.Id, unpaid)
		last, err := model.ApplyGachaAction(owner.Id, batch, now.Add(24*time.Hour))
		require.NoError(t, err)
		require.Equal(t, 1_000_000_000, last.Save.Mats["forge_ore"])
		require.Equal(t, unpaid.Mats[item]-50, last.Save.Mats[item])
		replay, err = model.ApplyGachaAction(owner.Id, batch, now.Add(24*time.Hour))
		require.NoError(t, err)
		assertGachaWireEqual(t, last, replay)
	})
}
