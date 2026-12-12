package model_test

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func sweepCommand(id, day string, count int) model.GachaActionIntent {
	return model.GachaActionIntent{RequestID: uuid.NewString(), Action: "voyage_sweep", ItemID: &id, Count: &count, Choice: &day}
}

func requireGachaTestMail(t *testing.T, state *model.GachaGameState, id string) *model.GachaMailMessage {
	t.Helper()
	require.NotNil(t, state.Mailbox)
	var found []*model.GachaMailMessage
	for _, message := range state.Mailbox.Messages {
		if message.ID == id {
			found = append(found, message)
		}
	}
	require.Len(t, found, 1)
	return found[0]
}

func claimGachaTestMail(t *testing.T, userID int, message *model.GachaMailMessage, now time.Time) *model.GachaGameState {
	t.Helper()
	require.False(t, message.Claimed)
	claim := model.GachaActionIntent{Action: "mail_claim", RequestID: uuid.NewString(), ItemID: &message.ID}
	receipt, err := model.ApplyGachaAction(userID, claim, now)
	require.NoError(t, err)
	require.True(t, requireGachaTestMail(t, receipt.Save, message.ID).Claimed)
	return receipt.Save
}

func TestGachaVoyageSweepIntent(t *testing.T) {
	day := "2026-11-27"
	for _, point := range []string{"s1", "v1h1", "v1n1", "res_manifest"} {
		for _, count := range []int{1, 3} {
			require.NoError(t, model.ValidateGachaAction(sweepCommand(point, day, count)))
		}
	}
	for _, intent := range []model.GachaActionIntent{sweepCommand("r1", day, 1), sweepCommand("n1", day, 1), sweepCommand("weekly_boss", day, 1), sweepCommand("s1", "2026-11-31", 1), sweepCommand("s1", day, 0), sweepCommand("v1h1", day, 2), sweepCommand("v1n1", day, 4), sweepCommand("s1", day, 13)} {
		require.ErrorIs(t, model.ValidateGachaAction(intent), model.ErrGachaIntent)
	}
	require.NoError(t, model.ValidateGachaAction(sweepCommand("s1", day, 12)))
	intent := sweepCommand("s1", day, 1)
	intent.Choice = nil
	require.ErrorIs(t, model.ValidateGachaAction(intent), model.ErrGachaIntent)
	intent = sweepCommand("s1", day, 3)
	intent.Materials = map[string]int{"gold": 100}
	require.ErrorIs(t, model.ValidateGachaAction(intent), model.ErrGachaIntent)
}

func testGachaVoyageSweepDatabase(t *testing.T, clock time.Time) {
	t.Run("fixed_shards_are_exact_transactional_and_replay_safe", func(t *testing.T) {
		for _, stage := range []string{"s1", "v1h1", "v5h3", "v5n2"} {
			t.Run(stage, func(t *testing.T) {
				user := gachaUser(t)
				profile, err := model.GetGachaProfile(user.Id, clock)
				require.NoError(t, err)
				point, state := profile.Voyage.Stages[stage], profile.Save
				require.Len(t, point.CardShardDrops, 1)
				drop := point.CardShardDrops[0]
				card := strings.TrimPrefix(drop.Item, "shard:")
				state.Captain.Level, state.Stamina = 150, 120
				for id := range profile.Voyage.Stages {
					state.Cleared[id], state.Stars[id] = true, 3
				}
				if state.Girls[card] == nil {
					state.Girls[card] = &model.GachaOwnedGirl{}
				}
				state.Girls[card].Shards = 1_000_000_000 - drop.Amount*3 + 1
				seedGachaState(t, user.Id, state)
				before := gachaState(t, user.Id, clock)
				command := sweepCommand(stage, clock.In(time.FixedZone("Beijing", 8*3600)).Format("2006-01-02"), 3)
				_, err = model.ApplyGachaAction(user.Id, command, clock)
				require.ErrorIs(t, err, model.ErrGachaCapacity)
				requireGachaWireEqual(t, before, gachaState(t, user.Id, clock), "overflow rolls back every resource and attempt")
				state = gachaState(t, user.Id, clock)
				state.Girls[card].Shards = 17
				seedGachaState(t, user.Id, state)
				first, err := model.ApplyGachaAction(user.Id, command, clock)
				require.NoError(t, err)
				require.Equal(t, 17+drop.Amount*3, first.Save.Girls[card].Shards)
				require.Equal(t, state.Stamina-point.Cost*3, first.Save.Stamina)
				for id, own := range state.Girls {
					if id != card {
						require.Equal(t, own.Shards, first.Save.Girls[id].Shards, "no random second card: %s", id)
					}
				}
				retry, err := model.ApplyGachaAction(user.Id, command, clock)
				require.NoError(t, err)
				requireGachaWireEqual(t, first, retry, "retry cannot grant fixed fragments or charge stamina twice")
			})
		}
	})
	t.Run("all_twenty_advanced_materials_are_real_repeatable_ordinary_sweeps", func(t *testing.T) {
		for tier, color := range []string{"blue", "purple", "gold", "orange", "red"} {
			for node, suffixes := range [][]string{{"crystal"}, {"leaf"}, {"core", "sigil"}} {
				stage := fmt.Sprintf("v%ds%d", 7+tier*4, node+1)
				t.Run(stage, func(t *testing.T) {
					now := clock
					day := now.In(time.FixedZone("Beijing", 8*3600)).Format("2006-01-02")
					user := gachaUser(t)
					profile, err := model.GetGachaProfile(user.Id, now)
					require.NoError(t, err)
					point, state := profile.Voyage.Stages[stage], profile.Save
					require.NotNil(t, point)
					state.Captain.Level = 70 + tier*20
					state.Stamina = 120
					state.Cleared[stage], state.Stars[stage] = true, 3
					for _, gate := range point.Requires {
						state.Cleared[gate] = true
					}
					before := map[string]int{}
					for _, suffix := range suffixes {
						id := "break_" + color + "_" + suffix
						before[id] = state.Mats[id]
					}
					seedGachaState(t, user.Id, state)
					command := sweepCommand(stage, day, 3)
					receipt, err := model.ApplyGachaAction(user.Id, command, now)
					require.NoError(t, err)
					require.Equal(t, 105, receipt.Save.Stamina)
					require.Zero(t, receipt.Save.Daily.VoyageAttempts[stage])
					for id, initial := range before {
						drop := 1
						if node < 2 {
							drop = 2
						}
						require.Equal(t, initial+3*drop, receipt.Save.Mats[id])
					}
					replay, err := model.ApplyGachaAction(user.Id, command, now)
					require.NoError(t, err)
					requireGachaWireEqual(t, receipt, replay, "network retries cannot duplicate advanced materials")
					extra, err := model.ApplyGachaAction(user.Id, sweepCommand(stage, day, 1), now)
					require.NoError(t, err, "ordinary material routes have no three-attempt limit")
					require.Equal(t, 100, extra.Save.Stamina)
					require.Equal(t, state.Token, extra.Save.Token)
				})
			}
		}
	})
	t.Run("attempt_packs_are_quoted_per_stage_and_date_and_shared_with_manual_challenges", func(t *testing.T) {
		user := gachaUser(t)
		profile, err := model.GetGachaProfile(user.Id, clock)
		require.NoError(t, err)
		state := profile.Save
		state.Captain.Level, state.Stamina, state.Token = 80, 120, 1120
		for id := range profile.Voyage.Stages {
			state.Cleared[id], state.Stars[id] = true, 3
		}
		seedGachaState(t, user.Id, state)
		stage, other, day := "v5h3", "v5h2", state.Daily.Date
		buy := func(id string, ordinal int) model.GachaActionIntent {
			in := sweepCommand(id, day, ordinal)
			in.Action = "voyage_attempt_buy"
			return in
		}
		free, err := model.ApplyGachaAction(user.Id, sweepCommand(stage, day, 3), clock)
		require.NoError(t, err)
		require.Equal(t, 3, free.Save.Daily.VoyageAttempts[stage])
		require.Equal(t, 3*profile.Voyage.Stages[stage].WinQuota, free.Sweep.Quota)
		require.Equal(t, user.Quota+free.Sweep.Quota, *free.Sweep.WalletQuota)
		_, err = model.ApplyGachaAction(user.Id, sweepCommand(stage, day, 1), clock)
		require.ErrorIs(t, err, model.ErrGachaVoyageLimit)
		first := buy(stage, 1)
		purchase, err := model.ApplyGachaAction(user.Id, first, clock)
		require.NoError(t, err)
		require.Equal(t, 1100, purchase.Save.Token)
		require.Equal(t, free.Save.Stamina, purchase.Save.Stamina)
		retry, err := model.ApplyGachaAction(user.Id, first, clock)
		require.NoError(t, err)
		requireGachaWireEqual(t, purchase, retry)
		_, err = model.ApplyGachaAction(user.Id, buy(stage, 1), clock)
		require.ErrorIs(t, err, model.ErrGachaVoyagePurchase)
		run, err := model.StartGachaRun(user.Id, stage, uuid.NewString(), clock)
		require.NoError(t, err)
		require.Equal(t, 4, run.Save.Daily.VoyageAttempts[stage])
		_, err = model.FinishGachaRun(user.Id, run.ID, true, clock)
		require.NoError(t, err)
		for n := 2; n <= 10; n++ {
			purchase, err = model.ApplyGachaAction(user.Id, buy(stage, n), clock)
			require.NoError(t, err)
			require.Equal(t, 1120-10*n*(n+1), purchase.Save.Token)
		}
		_, err = model.ApplyGachaAction(user.Id, buy(stage, 11), clock)
		require.Error(t, err)
		purchase, err = model.ApplyGachaAction(user.Id, buy(other, 1), clock)
		require.NoError(t, err)
		require.Zero(t, purchase.Save.Token)
		_, err = model.ApplyGachaAction(user.Id, buy(other, 2), clock)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		_, err = model.ApplyGachaAction(user.Id, buy(other, 2), clock.AddDate(0, 0, 1))
		require.ErrorIs(t, err, model.ErrGachaSweepDate)
		next := gachaState(t, user.Id, clock.AddDate(0, 0, 1))
		require.Empty(t, next.Daily.VoyagePurchases)
		require.Empty(t, next.Daily.VoyageAttempts)
	})
	t.Run("legacy_story_dynamic_sweep_grants_the_displayed_loot_and_wallet_once", func(t *testing.T) {
		user := gachaUser(t)
		p, err := model.GetGachaProfile(user.Id, clock)
		require.NoError(t, err)
		s := p.Save
		s.Captain.Level = 50
		s.Stamina = 120
		s.Cleared["s1"], s.Stars["s1"] = true, 3
		seedGachaState(t, user.Id, s)
		point := p.Voyage.Stages["s1"]
		cmd := sweepCommand("s1", s.Daily.Date, 5)
		result, err := model.ApplyGachaAction(user.Id, cmd, clock)
		require.NoError(t, err)
		require.Equal(t, 5, result.Sweep.Count)
		require.Equal(t, s.Stamina-5*point.Cost, result.Save.Stamina)
		require.GreaterOrEqual(t, result.Save.Gold-s.Gold, 5*point.Gold[0])
		require.LessOrEqual(t, result.Save.Gold-s.Gold, 5*point.Gold[1])
		require.GreaterOrEqual(t, result.Save.Mats[point.MatKey]-s.Mats[point.MatKey], 5*point.Mat[0])
		require.Greater(t, result.Save.Token, s.Token)
		require.Greater(t, result.Save.Mats["forge_ore"], s.Mats["forge_ore"])
		require.Equal(t, user.Quota+5*point.WinQuota, *result.Sweep.WalletQuota)
		again, err := model.ApplyGachaAction(user.Id, cmd, clock)
		require.NoError(t, err)
		requireGachaWireEqual(t, result, again)
		var u model.User
		require.NoError(t, model.DB.First(&u, user.Id).Error)
		require.Equal(t, *result.Sweep.WalletQuota, u.Quota)
	})
	zone := time.FixedZone("Beijing", 8*3600)
	local := clock.In(zone)
	now := time.Date(local.Year(), local.Month(), local.Day(), 23, 56, 0, 0, zone)
	day := now.Format("2006-01-02")
	user := gachaUser(t)
	const stage = "res_manifest"
	profile, err := model.GetGachaProfile(user.Id, now)
	require.NoError(t, err)
	point := profile.Voyage.Stages[stage]
	require.NotNil(t, point)
	assert.Equal(t, point.Prize, point.SweepPrize)
	assert.NotEmpty(t, profile.Voyage.Stages["v1n1"].SweepPrize)
	assert.True(t, profile.Voyage.Stages["s1"].SweepEnabled)
	assert.Empty(t, profile.Voyage.Stages["s1"].SweepPrize)
	state := profile.Save
	state.Captain.Level = 5
	state.Cleared[stage], state.Stars[stage], state.MultiOn = true, 3, true
	seedGachaState(t, user.Id, state)
	_, err = model.ApplyGachaAction(user.Id, sweepCommand("res_manifest_lv70", day, 1), now)
	require.ErrorIs(t, err, model.ErrGachaLocked)
	state.Cleared["s1"], state.Stars[stage] = true, 2
	seedGachaState(t, user.Id, state)
	_, err = model.ApplyGachaAction(user.Id, sweepCommand(stage, day, 1), now)
	require.ErrorIs(t, err, model.ErrGachaSweepStars)
	state.Stars[stage] = 3
	seedGachaState(t, user.Id, state)
	run, err := model.StartGachaRun(user.Id, stage, uuid.NewString(), now)
	require.NoError(t, err)
	assert.Equal(t, state.Captain.XP+point.Cost, run.Save.Captain.XP)
	_, err = model.ApplyGachaAction(user.Id, sweepCommand(stage, day, 1), now)
	require.ErrorIs(t, err, model.ErrGachaRunState)
	abandoned, err := model.FinishGachaRun(user.Id, run.ID, true, now)
	require.NoError(t, err)
	assert.Equal(t, run.Save.Captain, abandoned.Save.Captain)
	_, err = model.ApplyGachaAction(user.Id, sweepCommand(stage, day, 3), now)
	require.ErrorIs(t, err, model.ErrGachaVoyageLimit)
	one := sweepCommand(stage, day, 1)
	first, err := model.ApplyGachaAction(user.Id, one, now)
	require.NoError(t, err)
	for _, prize := range point.Prize {
		assert.Equal(t, abandoned.Save.Mats[prize.Item]+prize.Amount, first.Save.Mats[prize.Item])
	}
	assert.Equal(t, abandoned.Save.Stamina-point.Cost, first.Save.Stamina)
	assert.Equal(t, 2, first.Save.Daily.VoyageAttempts[stage])
	assert.Equal(t, abandoned.Save.Captain.XP+point.Cost, first.Save.Captain.XP)
	assert.Equal(t, 1, first.Save.Daily.CaptainLog.Progress["voyage"])
	assert.Zero(t, first.Save.Daily.CaptainLog.Progress["drill"])
	assert.GreaterOrEqual(t, first.Save.Girls[state.Squad[0]].Exp, abandoned.Save.Girls[state.Squad[0]].Exp)
	assert.Equal(t, abandoned.Save.Multi, first.Save.Multi)
	assert.Equal(t, abandoned.Save.Token, first.Save.Token)
	assert.Equal(t, abandoned.Save.Stars, first.Save.Stars)
	replay, err := model.ApplyGachaAction(user.Id, one, now)
	require.NoError(t, err)
	assert.Equal(t, first.Revision, replay.Revision)
	assertGachaWireEqual(t, first.Save, replay.Save)
	assert.Nil(t, ladderPublicMail(first.Save, "action:"+one.RequestID), "a completed sweep is received directly")
	last, err := model.ApplyGachaAction(user.Id, sweepCommand(stage, day, 1), now)
	require.NoError(t, err)
	assert.Equal(t, 3, last.Save.Daily.VoyageAttempts[stage])
	_, err = model.StartGachaRun(user.Id, stage, uuid.NewString(), now)
	require.ErrorIs(t, err, model.ErrGachaVoyageLimit)
	var runs int64
	require.NoError(t, model.DB.Model(&model.GachaRun{}).Where("user_id = ?", user.Id).Count(&runs).Error)
	assert.EqualValues(t, 1, runs, "only the actual battle generated a report")
	var viewer model.User
	require.NoError(t, model.DB.Select("quota").First(&viewer, user.Id).Error)
	assert.Equal(t, user.Quota, viewer.Quota)

	tomorrow := now.Add(4 * time.Minute)
	nextDay := tomorrow.Format("2006-01-02")
	_, err = model.ApplyGachaAction(user.Id, sweepCommand(stage, day, 3), tomorrow)
	require.ErrorIs(t, err, model.ErrGachaSweepDate)
	unspent := gachaState(t, user.Id, tomorrow)
	assert.Zero(t, unspent.Daily.VoyageAttempts[stage])
	unspent.Mats[point.Prize[1].Item], unspent.Stamina = 1_000_000_000, 1
	seedGachaState(t, user.Id, unspent)
	_, err = model.ApplyGachaAction(user.Id, sweepCommand(stage, nextDay, 3), tomorrow)
	require.ErrorIs(t, err, model.ErrGachaFunds)
	unspent.Stamina = 120
	unspent.Activity = model.GachaRunActivity{Starts: 10, WindowStartedAt: tomorrow.UnixMilli()}
	seedGachaState(t, user.Id, unspent)
	_, err = model.ApplyGachaAction(user.Id, sweepCommand(stage, nextDay, 3), tomorrow)
	require.ErrorIs(t, err, model.ErrGachaSweepBurst)
	unchanged := gachaState(t, user.Id, tomorrow)
	assert.Equal(t, unspent.Activity, unchanged.Activity)
	assert.Equal(t, unspent.Stamina, unchanged.Stamina)
	assert.Equal(t, unspent.Captain, unchanged.Captain)
	unchanged.Activity.Starts = 9
	seedGachaState(t, user.Id, unchanged)
	batchCommand := sweepCommand(stage, nextDay, 3)
	batch, err := model.ApplyGachaAction(user.Id, batchCommand, tomorrow)
	require.ErrorIs(t, err, model.ErrGachaCapacity)
	rolledBack := gachaState(t, user.Id, tomorrow)
	assert.Equal(t, unchanged.Stamina, rolledBack.Stamina)
	assert.Equal(t, unchanged.Captain, rolledBack.Captain)
	assert.Equal(t, unchanged.Daily.VoyageAttempts, rolledBack.Daily.VoyageAttempts)
	assert.Equal(t, unchanged.Activity, rolledBack.Activity)
	rolledBack.Mats[point.Prize[1].Item] -= 3 * point.Prize[1].Amount
	seedGachaState(t, user.Id, rolledBack)
	batch, err = model.ApplyGachaAction(user.Id, batchCommand, tomorrow)
	require.NoError(t, err)
	assert.Equal(t, 3, batch.Save.Daily.VoyageAttempts[stage])
	assert.Equal(t, unchanged.Stamina-3*point.Cost, batch.Save.Stamina)
	assert.Equal(t, unchanged.Captain.XP+3*point.Cost, batch.Save.Captain.XP)
	assert.Equal(t, 1_000_000_000, batch.Save.Mats[point.Prize[1].Item])
	batchAgain, err := model.ApplyGachaAction(user.Id, batchCommand, tomorrow)
	require.NoError(t, err)
	assertGachaWireEqual(t, batch, batchAgain, "retry cannot charge stamina or award materials twice")
	assert.Greater(t, batch.Save.Activity.RestUntil, tomorrow.UnixMilli())
	batch.Save.Stars["s1"] = 3
	seedGachaState(t, user.Id, batch.Save)
	_, err = model.ApplyGachaAction(user.Id, sweepCommand("s1", nextDay, 1), tomorrow)
	require.ErrorIs(t, err, model.ErrGachaRest)
}
