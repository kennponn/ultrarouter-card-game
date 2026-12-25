package model

import (
	"fmt"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGachaCleanupSlimReceiptsAndTTL(t *testing.T) {
	now := time.Date(2026, 12, 24, 18, 0, 0, 0, gameZone)
	runOnLockDecoupleDialects(t, func(t *testing.T, dialect string) {
		user := createLockDecoupleVeteran(t, "cleanup_player", now, 1000)
		seedLockDecouplePlayerState(t, user.Id, now, func(state *GachaGameState) {
			state.Gold = 20000
			state.Stamina = 120
			state.Cleared["s1"] = true
			state.Stars["s1"] = 3
			for idx := 1; idx <= 30; idx++ {
				id := fmt.Sprintf("c%02d", idx)
				if gachaGirl(id) != nil {
					state.Girls[id] = &GachaOwnedGirl{Star: 3, Level: 30}
				}
			}
		})

		var playerRow GachaPlayer
		require.NoError(t, DB.Select("state").Where("user_id = ?", user.Id).First(&playerRow).Error)
		fullStateLen := len(playerRow.State)
		require.Greater(t, fullStateLen, 1000)

		// 1. gacha_actions.result is stored slim (no embedded full GachaGameState)
		reqID := uuid.NewString()
		dayStr := gachaDay(now)
		intent := GachaActionIntent{RequestID: reqID, Action: "gold_draw", Choice: &dayStr, Count: lockDecoupleIntPtr(1)}
		first, err := ApplyGachaAction(user.Id, intent, now)
		require.NoError(t, err)
		require.NotNil(t, first.Save)

		var actionRow GachaAction
		require.NoError(t, DB.Where("user_id = ? AND request_id = ?", user.Id, reqID).First(&actionRow).Error)
		assert.Less(t, len(actionRow.Result), fullStateLen/2, "stored gacha_actions.result must omit full save")
		assert.Contains(t, string(actionRow.Result), `"receipt_slim":true`)
		assert.NotContains(t, string(actionRow.Result), `"girls":{`)

		// 2. Idempotent replay & GetGachaActionReceipt transparently hydrate save
		replay, err := ApplyGachaAction(user.Id, intent, now)
		require.NoError(t, err)
		require.NotNil(t, replay.Save)
		assert.Equal(t, first.Revision, replay.Revision)
		assert.Equal(t, first.Save.Gold, replay.Save.Gold)

		rawReceipt, err := GetGachaActionReceipt(user.Id, intent)
		require.NoError(t, err)
		var receipt GachaActionResult
		require.NoError(t, common.Unmarshal(rawReceipt, &receipt))
		require.NotNil(t, receipt.Save)
		assert.Equal(t, first.Revision, receipt.Revision)

		// 3. Reusing the same request_id with a different intent still returns ErrGachaReplay (409)
		reused := GachaActionIntent{RequestID: reqID, Action: "gold_draw", Choice: &dayStr, Count: lockDecoupleIntPtr(2)}
		_, err = ApplyGachaAction(user.Id, reused, now)
		require.ErrorIs(t, err, ErrGachaReplay)

		// 4. Legacy gacha_actions.result containing full save still decodes cleanly
		legacyReqID := uuid.NewString()
		legacyIntent := GachaActionIntent{RequestID: legacyReqID, Action: "gold_draw", Choice: &dayStr, Count: lockDecoupleIntPtr(1)}
		legacyHash, err := gachaIntentHash(legacyIntent)
		require.NoError(t, err)
		legacyPayload, err := common.Marshal(&GachaActionResult{
			Save:     first.Save,
			Revision: first.Revision,
			Drops:    []string{"legacy-drop"},
		})
		require.NoError(t, err)
		require.NoError(t, DB.Create(&GachaAction{
			UserID:     user.Id,
			RequestID:  legacyReqID,
			IntentHash: legacyHash,
			Result:     GachaDocument(legacyPayload),
			CreatedAt:  now.UnixMilli(),
		}).Error)
		rawLegacy, err := GetGachaActionReceipt(user.Id, legacyIntent)
		require.NoError(t, err)
		var legacyReceipt GachaActionResult
		require.NoError(t, common.Unmarshal(rawLegacy, &legacyReceipt))
		require.NotNil(t, legacyReceipt.Save)
		assert.Equal(t, []string{"legacy-drop"}, legacyReceipt.Drops)

		// 5. gacha_runs.result omits full GachaGameState while replay still hydrates Save
		started, err := StartGachaRun(user.Id, "s1", uuid.NewString(), now)
		require.NoError(t, err)
		finishAt := time.UnixMilli(started.ReadyAt).Add(time.Second)
		finished, err := FinishGachaRun(user.Id, started.ID, false, finishAt)
		require.NoError(t, err)
		require.NotNil(t, finished.Save)

		var runRow GachaRun
		require.NoError(t, DB.Where("id = ?", started.ID).First(&runRow).Error)
		assert.Contains(t, string(runRow.Result), `"receipt_slim":true`)
		assert.NotContains(t, string(runRow.Result), `"girls":{`)
		assert.Less(t, len(runRow.Result), fullStateLen*2, "stored gacha_runs.result must not embed full GachaGameState")

		finishedReplay, err := FinishGachaRun(user.Id, started.ID, false, finishAt)
		require.NoError(t, err)
		require.NotNil(t, finishedReplay.Save)
		assert.Equal(t, finished.Revision, finishedReplay.Revision)
		assert.Equal(t, finished.Win, finishedReplay.Win)

		// 5b. Legacy gacha_runs.result containing full save still replays cleanly
		legacyRunID := uuid.NewString()
		legacyRunPayload, err := common.Marshal(&GachaFinishResult{
			Win:      true,
			Stars:    3,
			Revision: finished.Revision,
			Drops:    []string{"legacy-run-drop"},
			Save:     finished.Save,
		})
		require.NoError(t, err)
		require.NoError(t, DB.Create(&GachaRun{
			ID:         legacyRunID,
			UserID:     user.Id,
			Stage:      "s1",
			Day:        gachaDay(now),
			Status:     "settled",
			StartedAt:  now.UnixMilli(),
			ExpireAt:   now.Add(time.Hour).UnixMilli(),
			FinishedAt: now.UnixMilli(),
			Result:     GachaDocument(legacyRunPayload),
		}).Error)
		legacyRunReplay, err := FinishGachaRun(user.Id, legacyRunID, false, finishAt)
		require.NoError(t, err)
		require.NotNil(t, legacyRunReplay.Save)
		assert.Equal(t, []string{"legacy-run-drop"}, legacyRunReplay.Drops)

		// 6. PurgeExpiredGachaActions deletes >7d rows in LIMIT batches and keeps <=7d rows (including exact cutoff)
		assert.True(t, DB.Migrator().HasIndex(&GachaAction{}, "idx_gacha_action_created_at"))
		cutoffTs := now.Add(-7 * 24 * time.Hour).UnixMilli()
		oldTs := now.Add(-8 * 24 * time.Hour).UnixMilli()
		freshTs := now.Add(-2 * 24 * time.Hour).UnixMilli()
		var seedActions []GachaAction
		for idx := 0; idx < 12; idx++ {
			seedActions = append(seedActions, GachaAction{
				UserID:     user.Id,
				RequestID:  fmt.Sprintf("expired-%03d-%s", idx, uuid.NewString()[:8]),
				IntentHash: "h",
				Result:     GachaDocument(`{"revision":1,"receipt_slim":true}`),
				CreatedAt:  oldTs - int64(idx*1000),
			})
		}
		for idx := 0; idx < 4; idx++ {
			seedActions = append(seedActions, GachaAction{
				UserID:     user.Id,
				RequestID:  fmt.Sprintf("recent-%03d-%s", idx, uuid.NewString()[:8]),
				IntentHash: "h",
				Result:     GachaDocument(`{"revision":1,"receipt_slim":true}`),
				CreatedAt:  freshTs + int64(idx*1000),
			})
		}
		boundaryReqID := fmt.Sprintf("boundary-%s", uuid.NewString()[:8])
		seedActions = append(seedActions, GachaAction{
			UserID:     user.Id,
			RequestID:  boundaryReqID,
			IntentHash: "h",
			Result:     GachaDocument(`{"revision":1,"receipt_slim":true}`),
			CreatedAt:  cutoffTs,
		})
		require.NoError(t, DB.Create(&seedActions).Error)

		deleted, err := PurgeExpiredGachaActions(DB, 7*24*time.Hour, 5, now)
		require.NoError(t, err)
		assert.Equal(t, int64(12), deleted)

		var remainingExpired int64
		require.NoError(t, DB.Model(&GachaAction{}).Where("user_id = ? AND created_at < ?", user.Id, now.Add(-7*24*time.Hour).UnixMilli()).Count(&remainingExpired).Error)
		assert.Zero(t, remainingExpired)

		var boundaryCount int64
		require.NoError(t, DB.Model(&GachaAction{}).Where("user_id = ? AND request_id = ?", user.Id, boundaryReqID).Count(&boundaryCount).Error)
		assert.Equal(t, int64(1), boundaryCount, "row at exact cutoff timestamp must be preserved")

		var remainingRecent int64
		require.NoError(t, DB.Model(&GachaAction{}).Where("user_id = ? AND created_at >= ?", user.Id, now.Add(-7*24*time.Hour).UnixMilli()).Count(&remainingRecent).Error)
		assert.GreaterOrEqual(t, remainingRecent, int64(6))

		// Running purge again is a safe no-op
		deletedAgain, err := PurgeExpiredGachaActions(DB, 7*24*time.Hour, 5, now)
		require.NoError(t, err)
		assert.Zero(t, deletedAgain)
	})
}
