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

func TestGachaPatchDiffAndRoundtrip(t *testing.T) {
	now := time.Date(2026, 12, 24, 15, 0, 0, 0, gameZone)

	makeLargeState := func() *GachaGameState {
		state := &GachaGameState{
			Gold:        10000,
			Token:       250,
			Stamina:     120,
			StaminaTs:   now.UnixMilli(),
			FirstVoyage: false,
			Daily:       GachaGameDaily{Date: gachaDay(now)},
			Captain:     &GachaCaptain{Level: 80, XP: 120},
			Girls:       map[string]*GachaOwnedGirl{},
			CardPower:   map[string]GachaPowerRating{},
			SquadPower:  map[string]GachaPowerRating{},
			Sigils:      map[string]*GachaSigil{},
			Mats:        map[string]int{"mat_r": 100, "mat_sr": 50, "forge_ore": 40},
			Cleared:     map[string]bool{"s1": true, "s2": true},
			Stars:       map[string]int{"s1": 3, "s2": 3},
			Squad:       []string{"c01", "c02"},
			Mailbox: &GachaMailbox{
				Messages: []*GachaMailMessage{
					{ID: "mail-1", Title: "Reward 1", Body: "Claimable"},
					{ID: "mail-2", Title: "Reward 2", Body: "Claimable"},
					{ID: "mail-3", Title: "Reward 3", Body: "Keep me"},
				},
			},
		}
		for idx := 1; idx <= 80; idx++ {
			id := fmt.Sprintf("c%02d", idx)
			state.Girls[id] = &GachaOwnedGirl{Star: 3, Level: 40, Shards: 20}
			state.CardPower[id] = GachaPowerRating{Total: 12000 + idx*100}
			state.Sigils[fmt.Sprintf("sig_%03d", idx)] = &GachaSigil{
				ID:      fmt.Sprintf("sig_%03d", idx),
				Family:  "atk",
				Quality: 2,
				Affixes: map[string]int{"atk": 5, "cr": 3},
			}
		}
		return state
	}

	t.Run("partial_map_update_and_deletions_roundtrip_100_percent", func(t *testing.T) {
		before := makeLargeState()
		rawBefore, err := common.Marshal(before)
		require.NoError(t, err)
		var after GachaGameState
		require.NoError(t, common.Unmarshal(rawBefore, &after))

		after.Gold -= 500
		after.Stamina -= 10
		after.Girls["c01"].Level = 45
		after.CardPower["c01"] = GachaPowerRating{Total: 18500}
		delete(after.Girls, "c80")
		delete(after.CardPower, "c80")
		delete(after.Sigils, "sig_080")
		delete(after.Mats, "forge_ore")
		after.Mats["mat_r"] = 120
		after.Mailbox.Messages = []*GachaMailMessage{
			{ID: "mail-3", Title: "Reward 3", Body: "Keep me"},
		}

		diff, err := ComputeGachaStatePatch(before, &after)
		require.NoError(t, err)
		require.False(t, diff.FullSave)
		require.NotNil(t, diff.Deleted)
		assert.Equal(t, []string{"c80"}, diff.Deleted.GirlIDs)
		assert.Equal(t, []string{"c80"}, diff.Deleted.CardPowerIDs)
		assert.Equal(t, []string{"sig_080"}, diff.Deleted.SigilIDs)
		assert.Equal(t, []string{"mail-1", "mail-2"}, diff.Deleted.MailboxIDs)
		assert.Equal(t, []string{"forge_ore"}, diff.Deleted.MapKeys["mats"])

		applied, err := ApplyGachaStatePatchToState(before, diff.Patch, diff.Deleted)
		require.NoError(t, err)
		wantBytes, err := common.Marshal(&after)
		require.NoError(t, err)
		gotBytes, err := common.Marshal(applied)
		require.NoError(t, err)
		assert.JSONEq(t, string(wantBytes), string(gotBytes))

		patchBytes, err := common.Marshal(diff)
		require.NoError(t, err)
		assert.Less(t, len(patchBytes)*5, len(wantBytes), "delta patch must be much smaller than full state")
	})

	t.Run("cross_day_and_first_voyage_force_full_save", func(t *testing.T) {
		before := makeLargeState()
		rawBefore, err := common.Marshal(before)
		require.NoError(t, err)
		var crossDay GachaGameState
		require.NoError(t, common.Unmarshal(rawBefore, &crossDay))
		crossDay.Daily.Date = gachaDay(now.AddDate(0, 0, 1))

		diff, err := ComputeGachaStatePatch(before, &crossDay)
		require.NoError(t, err)
		assert.True(t, diff.FullSave)

		var voyageChange GachaGameState
		require.NoError(t, common.Unmarshal(rawBefore, &voyageChange))
		voyageChange.FirstVoyage = true
		diff2, err := ComputeGachaStatePatch(before, &voyageChange)
		require.NoError(t, err)
		assert.True(t, diff2.FullSave)
	})
}

func TestGachaPatchActionAndRunEnvelope(t *testing.T) {
	now := time.Date(2026, 12, 24, 16, 0, 0, 0, gameZone)
	runOnLockDecoupleDialects(t, func(t *testing.T, dialect string) {
		user := createLockDecoupleVeteran(t, "patch_player", now, 1000)
		sigilID := "sigil_0123456789abcdef0123456789abcdef"
		mailClaimID := "mail_patch_claim_1"
		mailKeepID := "mail_patch_keep_2"
		expMatID := gachaTraining.Experience.Materials[0].ID
		targetGirlID := "c01"
		seedLockDecouplePlayerState(t, user.Id, now, func(state *GachaGameState) {
			state.Gold = 500000
			state.Token = 500
			state.Stamina = 120
			state.Mats["mat_r"] = 500
			state.Mats["mat_sr"] = 500
			state.Mats["mat_ssr"] = 500
			state.Mats[expMatID] = 50
			if state.Progression != nil {
				state.Progression.Permits = 50
			}
			state.Cleared["s1"] = true
			state.Stars["s1"] = 3
			for idx := 1; idx <= 55; idx++ {
				id := fmt.Sprintf("c%02d", idx)
				if gachaGirl(id) != nil {
					state.Girls[id] = &GachaOwnedGirl{Star: 2, Level: 20, Shards: 400}
				}
			}
			if state.Sigils == nil {
				state.Sigils = map[string]*GachaSigil{}
			}
			state.Sigils[sigilID] = &GachaSigil{
				ID:      sigilID,
				Family:  "ember",
				Quality: 2,
				Affixes: map[string]int{"atk": 6, "cr": 4},
			}
			for idx := 1; idx <= 30; idx++ {
				extraSigilID := fmt.Sprintf("sigil_%032x", idx+100)
				state.Sigils[extraSigilID] = &GachaSigil{
					ID:      extraSigilID,
					Family:  "tide",
					Quality: 1,
					Affixes: map[string]int{"hp": 5, "def": 5},
				}
			}
			if state.Mailbox == nil {
				state.Mailbox = &GachaMailbox{}
			}
			state.Mailbox.Messages = append(state.Mailbox.Messages,
				&GachaMailMessage{
					ID:        mailClaimID,
					Title:     "Patch Test Mail",
					Body:      "Claimable reward",
					Sender:    "system",
					CreatedAt: now.UnixMilli(),
					Resources: map[string]int{"gold": 100},
				},
				&GachaMailMessage{
					ID:        mailKeepID,
					Title:     "Keep Mail",
					Body:      "Unread mail kept",
					Sender:    "system",
					CreatedAt: now.UnixMilli(),
				},
			)
		})

		profile, _, _, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", true, now)
		require.NoError(t, err)
		currentState := profile.Save
		currentRev := profile.Revision
		fullProfileBytes, err := common.Marshal(currentState)
		require.NoError(t, err)

		assertDeltaAction := func(name string, intent GachaActionIntent) *GachaActionResult {
			t.Helper()
			prevState := currentState
			prevRev := currentRev
			patched, err := ApplyGachaActionWithOptions(user.Id, intent, GachaPatchOptions{
				Enabled:      true,
				BaseRevision: prevRev,
				HasBaseRev:   true,
			}, now)
			require.NoError(t, err, "action %s failed", name)
			require.NotNil(t, patched.FullSave, "action %s missing full_save flag", name)
			require.False(t, *patched.FullSave, "action %s should emit delta patch", name)
			require.Nil(t, patched.Save, "action %s must omit full save", name)
			require.NotNil(t, patched.BaseRevision, "action %s missing base_revision", name)
			require.Equal(t, prevRev, *patched.BaseRevision, "action %s base_revision", name)
			require.Equal(t, prevRev+1, patched.Revision, "action %s revision", name)
			require.NotEmpty(t, patched.ETag, "action %s etag", name)

			wireBytes, err := common.Marshal(patched)
			require.NoError(t, err)
			assert.LessOrEqual(t, len(wireBytes), 10*1024, "action %s delta wire payload must stay <= 10 KiB (got %d)", name, len(wireBytes))
			assert.Less(t, len(wireBytes), len(fullProfileBytes), "action %s delta payload must be smaller than full save", name)

			merged, err := ApplyGachaStatePatchToState(prevState, patched.Patch, patched.Deleted)
			require.NoError(t, err, "action %s patch apply failed", name)
			latest, _, _, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", true, now)
			require.NoError(t, err)
			wantBytes, err := common.Marshal(latest.Save)
			require.NoError(t, err)
			gotBytes, err := common.Marshal(merged)
			require.NoError(t, err)
			assert.JSONEq(t, string(wantBytes), string(gotBytes), "action %s merged state must equal authoritative state 100%%", name)

			currentState = merged
			currentRev = patched.Revision
			return patched
		}

		// 1. Traverse all common write actions and verify 100% patch equivalence & <= 10 KiB wire size:
		//    抽卡 (gold_draw + gacha), 升级 (card_feed), 升星 (star), 穿脱装备 (sigil_equip + sigil_remove),
		//    领邮件/删已读 (mail_claim + mail_delete_read), 买材料 (shop), 签到 (checkin_claim).
		dayStr := gachaDay(now)
		goldDrawIntent := GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "gold_draw",
			Choice:    &dayStr,
			Count:     lockDecoupleIntPtr(1),
		}
		assertDeltaAction("gold_draw", goldDrawIntent)

		assertDeltaAction("gacha_draw_1", GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "gacha",
			Count:     lockDecoupleIntPtr(1),
		})

		assertDeltaAction("card_feed", GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "card_feed",
			GirlID:    &targetGirlID,
			Materials: map[string]int{expMatID: 2},
		})

		assertDeltaAction("star_promote", GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "star",
			GirlID:    &targetGirlID,
		})

		assertDeltaAction("sigil_equip", GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "sigil_equip",
			GirlID:    &targetGirlID,
			ItemID:    &sigilID,
		})

		assertDeltaAction("sigil_remove", GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "sigil_remove",
			GirlID:    &targetGirlID,
		})

		assertDeltaAction("mail_claim", GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "mail_claim",
			ItemID:    &mailClaimID,
		})

		delMailRes := assertDeltaAction("mail_delete_read", GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "mail_delete_read",
		})
		require.NotNil(t, delMailRes.Deleted)
		assert.Contains(t, delMailRes.Deleted.MailboxIDs, mailClaimID)

		shopMatItem := "mat_r"
		shopSlot := fmt.Sprintf("%d", currentState.Market.TokenSlot)
		assertDeltaAction("shop_buy_material", GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "shop",
			ItemID:    &shopMatItem,
			Choice:    &shopSlot,
		})

		assertDeltaAction("checkin_claim", GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "checkin_claim",
			ItemID:    &dayStr,
		})

		// Verify a typical upgrade/reward action shrinks wire payload by >= 90% vs full save
		multiOff := true
		tinyRes := assertDeltaAction("toggle_multi", GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "multi",
			Enabled:   &multiOff,
		})
		tinyWireBytes, err := common.Marshal(tinyRes)
		require.NoError(t, err)
		assert.LessOrEqual(t, len(tinyWireBytes)*10, len(fullProfileBytes), "delta patch should shrink wire payload by >= 90%% (patch=%d full=%d)", len(tinyWireBytes), len(fullProfileBytes))

		// 2. Backwards compatibility: clients without X-Gacha-Patch still get full save
		multiBack := false
		legacyRes, err := ApplyGachaActionWithOptions(user.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "multi",
			Enabled:   &multiBack,
		}, GachaPatchOptions{Enabled: false}, now)
		require.NoError(t, err)
		require.Nil(t, legacyRes.FullSave)
		require.Nil(t, legacyRes.Patch)
		require.NotNil(t, legacyRes.Save)
		currentState = legacyRes.Save
		currentRev = legacyRes.Revision

		// 3. Idempotent replay safely falls back to full_save: true (afterRev == beforeRev)
		replayed, err := ApplyGachaActionWithOptions(user.Id, goldDrawIntent, GachaPatchOptions{
			Enabled:      true,
			BaseRevision: currentRev,
			HasBaseRev:   true,
		}, now)
		require.NoError(t, err)
		require.NotNil(t, replayed.FullSave)
		require.True(t, *replayed.FullSave)
		require.NotNil(t, replayed.Save)

		// 4. Base revision mismatch safely falls back to full_save: true
		shopItem := "gold"
		drawIntent := GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "shop",
			ItemID:    &shopItem,
			Choice:    &shopSlot,
		}
		mismatchRes, err := ApplyGachaActionWithOptions(user.Id, drawIntent, GachaPatchOptions{
			Enabled:      true,
			BaseRevision: currentRev - 2, // stale
			HasBaseRev:   true,
		}, now)
		require.NoError(t, err)
		require.NotNil(t, mismatchRes.FullSave)
		require.True(t, *mismatchRes.FullSave)
		require.NotNil(t, mismatchRes.Save)

		// 5. StartGachaRunWithOptions & FinishGachaRunWithOptions return compact delta patches
		beforeRun, _, _, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", true, now)
		require.NoError(t, err)
		started, err := StartGachaRunWithOptions(user.Id, "s1", uuid.NewString(), GachaPatchOptions{
			Enabled:      true,
			BaseRevision: beforeRun.Revision,
			HasBaseRev:   true,
		}, now)
		require.NoError(t, err)
		require.NotNil(t, started.FullSave)
		require.False(t, *started.FullSave)
		require.Nil(t, started.Save)
		require.NotEmpty(t, started.ETag)
		afterStartState, err := ApplyGachaStatePatchToState(beforeRun.Save, started.Patch, started.Deleted)
		require.NoError(t, err)

		finishAt := time.UnixMilli(started.ReadyAt).Add(time.Second)
		finished, err := FinishGachaRunWithOptions(user.Id, started.ID, false, GachaPatchOptions{
			Enabled:      true,
			BaseRevision: started.Revision,
			HasBaseRev:   true,
		}, finishAt)
		require.NoError(t, err)
		require.NotNil(t, finished.FullSave)
		require.False(t, *finished.FullSave)
		require.Nil(t, finished.Save)
		require.NotEmpty(t, finished.ETag)
		afterFinishState, err := ApplyGachaStatePatchToState(afterStartState, finished.Patch, finished.Deleted)
		require.NoError(t, err)
		latestAfterFinish, _, _, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", true, finishAt)
		require.NoError(t, err)
		wantFinishBytes, err := common.Marshal(latestAfterFinish.Save)
		require.NoError(t, err)
		gotFinishBytes, err := common.Marshal(afterFinishState)
		require.NoError(t, err)
		assert.JSONEq(t, string(wantFinishBytes), string(gotFinishBytes))
	})
}
