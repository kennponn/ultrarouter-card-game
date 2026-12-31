package model

import (
	"encoding/json"
	"fmt"
	"maps"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func mailTestIntent(action, id string) GachaActionIntent {
	intent := GachaActionIntent{Action: action, RequestID: uuid.NewString()}
	if id != "" {
		intent.ItemID = &id
	}
	return intent
}

func TestGachaRedeemCodeLengthAndCatalogLookup(t *testing.T) {
	code := strings.Repeat("X", 40)
	intent := mailTestIntent("redeem_code", code)
	require.NoError(t, ValidateGachaAction(intent))
	require.ErrorIs(t, ValidateGachaAction(mailTestIntent("redeem_code", code+"X")), ErrGachaIntent)
	for _, prefix := range []string{gachaLegacyGiftPrefix, gachaSealedGiftPrefix} {
		require.NoError(t, ValidateGachaAction(mailTestIntent("redeem_code", prefix+code)))
		require.ErrorIs(t, ValidateGachaAction(mailTestIntent("redeem_code", prefix+strings.Repeat("X", gachaRedeemCodeLimit))), ErrGachaIntent)
	}

	now := time.Date(2026, 12, 10, 0, 0, 0, 0, gameZone)
	state := newGachaState(now)
	receipt := &GachaActionResult{}
	require.ErrorIs(t, applyGachaMail(state, 1, intent, receipt, now), ErrGachaRedeemCode)
	require.Empty(t, receipt.Drops)
	require.Empty(t, state.Mailbox.Redeemed)
	require.Empty(t, state.Mailbox.DailyRedeemed)
	for _, legacy := range []string{"STARFROST2026", "VOYAGEGIFT"} {
		intent := mailTestIntent("redeem_code", legacy)
		require.ErrorIs(t, applyGachaMail(state, 1, intent, &GachaActionResult{}, now), ErrGachaRedeemCode)
		require.Empty(t, state.Mailbox.Redeemed)
		require.Empty(t, state.Mailbox.DailyRedeemed)
	}
}

func TestGachaWelcomeAfterFirstClear(t *testing.T) {
	now := time.Now()
	for _, action := range []string{"mail_claim", "mail_all"} {
		state := newGachaState(now)
		state.Progression = &GachaProgressionState{}
		require.NoError(t, syncGachaCaptain(state))
		require.NoError(t, sendGachaMail(state, "welcome:v1", "启航赠礼", "", map[string]int{"permits": 50}, 0, now))
		msg := state.Mailbox.Messages[0]
		first := gachaVoyage.Chapters[0].Routes["story"][0]
		state.Captain.XP = gachaVoyage.Stages[first].Cost
		require.NoError(t, syncGachaMailbox(state))
		require.Zero(t, msg.CaptainXP)
		state.Cleared[first] = true
		require.NoError(t, syncGachaMailbox(state))
		require.Equal(t, gachaCaptainCost(1)+gachaCaptainCost(2)-state.Captain.XP, msg.CaptainXP)
		intent := mailTestIntent(action, "")
		if action == "mail_claim" {
			intent.ItemID = &msg.ID
		}
		require.NoError(t, applyGachaMail(state, 1, intent, &GachaActionResult{}, now))
		require.Equal(t, 50, state.Progression.Permits)
		require.Equal(t, gachaFeatureLevels["gacha"], state.Captain.Level)
		require.Zero(t, state.Captain.XP)
		require.NoError(t, checkGachaAccess(state, GachaActionIntent{Action: "gacha"}))
		require.ErrorIs(t, applyGachaMail(state, 1, intent, &GachaActionResult{}, now), ErrGachaMailUnavailable)
		msg.CaptainXP, state.Captain.Level = 0, 1
		require.NoError(t, syncGachaMailbox(state))
		require.Zero(t, msg.CaptainXP)
	}
}

func TestGachaMailClaimAllIsAtomicAndUnreadAttachmentsCannotBeDeleted(t *testing.T) {
	now := time.Date(2026, 11, 27, 12, 0, 0, 0, gameZone)
	state := newGachaState(now)
	require.NoError(t, syncGachaCaptain(state))
	require.NoError(t, sendGachaMail(state, "first", "首封", "", map[string]int{"gold": 100}, 40, now))
	require.NoError(t, sendGachaMail(state, "second", "次封", "", map[string]int{"gold": 200, "forge_ore": 3}, 0, now))
	receipt := &GachaActionResult{}
	require.NoError(t, applyGachaMail(state, 1, mailTestIntent("mail_read", "first"), receipt, now))
	require.NoError(t, applyGachaMail(state, 1, mailTestIntent("mail_delete_read", ""), receipt, now))
	require.Len(t, state.Mailbox.Messages, 2)
	state.Gold = gachaMaxGold - 299
	assert.ErrorIs(t, applyGachaMail(state, 1, mailTestIntent("mail_all", ""), receipt, now), ErrGachaCapacity)
	assert.Equal(t, gachaMaxGold-299, state.Gold)
	assert.Zero(t, state.Mats["forge_ore"])
	assert.False(t, state.Mailbox.Messages[0].Claimed)
	assert.Zero(t, state.Captain.XP)
	state.Gold = 0
	require.NoError(t, applyGachaMail(state, 1, mailTestIntent("mail_all", ""), receipt, now))
	assert.Equal(t, 300, state.Gold)
	assert.Equal(t, 3, state.Mats["forge_ore"])
	assert.Equal(t, GachaCaptain{Level: 2, XP: 10}, *state.Captain)
	require.NoError(t, applyGachaMail(state, 1, mailTestIntent("mail_delete_read", ""), receipt, now))
	assert.Empty(t, state.Mailbox.Messages)
}

func TestGachaLegacyDailyMailSurvivesDirectClaimUpgrade(t *testing.T) {
	now := time.Date(2026, 11, 27, 12, 0, 0, 0, gameZone)
	state := newGachaState(now)
	require.NoError(t, syncGachaCaptain(state))
	id := "daily:" + gachaDay(now) + ":rollcall"
	require.NoError(t, sendGachaMail(state, id, "旧任务奖励", "", map[string]int{"gold": 50}, 40, now))
	state.Daily.CaptainLog.Claimed["rollcall"] = true
	before := state.Gold
	require.ErrorIs(t, applyGachaCaptainClaim(state, captainTestIntent(gachaDay(now), "captain_task", "rollcall"), &GachaActionResult{}, now), ErrGachaCaptainClaim)
	next := now.AddDate(0, 0, 1)
	regenGachaState(state, next)
	require.NoError(t, syncGachaCaptain(state))
	require.NoError(t, applyGachaMail(state, 1, mailTestIntent("mail_claim", id), &GachaActionResult{}, next))
	assert.Equal(t, before+50, state.Gold)
	require.NoError(t, applyGachaCaptainClaim(state, captainTestIntent(gachaDay(next), "captain_task", "rollcall"), &GachaActionResult{}, next))
	assert.Equal(t, before+50+50*gachaGoldUnit, state.Gold)
	require.Len(t, state.Mailbox.Messages, 1)
}

func TestGachaRankingOverflowAndDirectClaimsAreIndependent(t *testing.T) {
	now := time.Date(2026, 11, 27, 12, 0, 0, 0, gameZone)
	state := newGachaState(now)
	require.NoError(t, syncGachaCaptain(state))
	for index := range 200 {
		require.NoError(t, sendGachaMail(state, fmt.Sprintf("pending-%d", index), "附件", "", map[string]int{"gold": 1}, 0, now))
	}
	assert.ErrorIs(t, sendGachaMail(state, "overflow", "未发放", "", map[string]int{"gold": 1}, 0, now), ErrGachaMailboxFull)
	before := state.Gold
	require.NoError(t, applyGachaCaptainClaim(state, captainTestIntent(gachaDay(now), "captain_task", "rollcall"), &GachaActionResult{}, now))
	assert.Equal(t, before+50*gachaGoldUnit, state.Gold)
	require.Len(t, state.Mailbox.Messages, 200)
	require.NoError(t, sendGachaMail(state, "ladder:daily:2026-11-27", "排名奖励", "", map[string]int{"token": 300}, 0, now))
	require.NoError(t, sendGachaMail(state, "ladder:best:1", "历史排名", "", map[string]int{"token": 2500}, 0, now))
	require.Len(t, state.Mailbox.Messages, 201)
	assert.Equal(t, 2800, state.Mailbox.Messages[200].Resources["token"])
	beforeToken := state.Token
	require.NoError(t, applyGachaMail(state, 1, mailTestIntent("mail_all", ""), &GachaActionResult{}, now))
	assert.Equal(t, beforeToken+2800, state.Token)
	assert.Equal(t, before+200+50*gachaGoldUnit, state.Gold)
	assert.ErrorIs(t, applyGachaMail(state, 1, mailTestIntent("mail_all", ""), &GachaActionResult{}, now), ErrGachaMailUnavailable)
}

func TestGachaWorldBossMailOverflowPreservesRewards(t *testing.T) {
	now := time.Date(2026, 12, 23, 12, 0, 0, 0, gameZone)
	state := newGachaState(now)
	for index := range 200 {
		require.NoError(t, sendGachaMail(state, fmt.Sprintf("pending-%d", index), "pending", "", map[string]int{"gold": 1}, 0, now))
	}
	require.NoError(t, sendGachaMail(state, "wb_dawn_2026-12-23", "assist", "", map[string]int{"token": 30}, 0, now))
	require.NoError(t, sendGachaMail(state, "wb_rank_2026-12-23", "rank", "", map[string]int{"token": 40}, 0, now))
	require.Len(t, state.Mailbox.Messages, 201)
	require.Equal(t, "system:overflow", state.Mailbox.Messages[200].ID)
	require.Equal(t, 70, state.Mailbox.Messages[200].Resources["token"])
}

func TestGachaUpdateAnnouncementIsDeliveredOnceAndClaimedThroughMailbox(t *testing.T) {
	beforeLaunch := time.Date(2026, 12, 7, 23, 59, 59, 0, gameZone)
	launch := beforeLaunch.Add(time.Second)
	state := newGachaState(beforeLaunch)
	require.NoError(t, syncGachaCaptain(state))
	require.NoError(t, syncGachaMailbox(state))
	delivered, err := syncGachaUpdateMailbox(state, beforeLaunch)
	require.NoError(t, err)
	require.False(t, delivered)
	require.Empty(t, state.Mailbox.Messages)
	gold, token, stamina := state.Gold, state.Token, state.Stamina
	delivered, err = syncGachaUpdateMailbox(state, launch)
	require.NoError(t, err)
	require.True(t, delivered)
	require.Len(t, state.Mailbox.Messages, 1)
	message := state.Mailbox.Messages[0]
	require.Equal(t, "system:update:2026-12-08", message.ID)
	require.Equal(t, map[string]int{"limited_ticket": 5, "stamina_pack_120": 1, "token": 300}, message.Resources)
	require.True(t, state.Mailbox.Redeemed[message.ID])
	require.Equal(t, gold, state.Gold)
	require.Equal(t, token, state.Token)
	require.Equal(t, stamina, state.Stamina)
	delivered, err = syncGachaUpdateMailbox(state, launch)
	require.NoError(t, err)
	require.False(t, delivered)
	require.NoError(t, applyGachaMail(state, 1, mailTestIntent("mail_claim", message.ID), &GachaActionResult{}, launch))
	require.Equal(t, token+300, state.Token)
	require.Equal(t, 5, state.Mats["limited_ticket"])
	require.Equal(t, 1, state.Mats["stamina_pack_120"])
	require.Equal(t, stamina, state.Stamina, "the stamina pack is not automatically spent")
	require.NoError(t, applyGachaMail(state, 1, mailTestIntent("mail_delete_read", ""), &GachaActionResult{}, launch))
	require.Empty(t, state.Mailbox.Messages)
	delivered, err = syncGachaUpdateMailbox(state, launch.AddDate(0, 0, 30))
	require.NoError(t, err)
	require.False(t, delivered)
	require.Empty(t, state.Mailbox.Messages)
	require.Equal(t, token+300, state.Token)
}

func TestGachaUpdateAnnouncementDefersFullInboxAndIncludesNewAccounts(t *testing.T) {
	now := time.Date(2026, 12, 9, 10, 0, 0, 0, gameZone)
	state := newGachaState(now)
	require.NoError(t, syncGachaMailbox(state))
	for i := range 200 {
		require.NoError(t, sendGachaMail(state, fmt.Sprintf("existing:%d", i), "Existing", "",
			map[string]int{"gold": 1}, 0, now))
	}
	delivered, err := syncGachaUpdateMailbox(state, now)
	require.NoError(t, err)
	require.False(t, delivered)
	require.False(t, state.Mailbox.Redeemed["system:update:2026-12-08"])
	require.Len(t, state.Mailbox.Messages, 200)
	state.Mailbox.Messages = state.Mailbox.Messages[1:]
	delivered, err = syncGachaUpdateMailbox(state, now)
	require.NoError(t, err)
	require.True(t, delivered)
	require.Len(t, state.Mailbox.Messages, 200)
	fresh := newGachaState(now.AddDate(0, 0, 1))
	delivered, err = syncGachaUpdateMailbox(fresh, now.AddDate(0, 0, 1))
	require.NoError(t, err)
	require.True(t, delivered)
	require.Len(t, fresh.Mailbox.Messages, 1)
}

func TestGachaMobileUIMaintenanceMailDateRewardsAndDurableReceipt(t *testing.T) {
	const id = "system:maintenance:2026-12-09:mobile-ui"
	beforeLaunch := time.Date(2026, 12, 8, 23, 59, 59, 0, gameZone)
	now := beforeLaunch.Add(time.Second)
	state := newGachaState(beforeLaunch)
	require.NoError(t, syncGachaCaptain(state))
	require.NoError(t, normalizeGachaProgression(state, beforeLaunch, DefaultGachaProgressionConfig()))
	delivered, err := syncGachaMobileUIMaintenanceMailbox(state, beforeLaunch)
	require.NoError(t, err)
	require.False(t, delivered)
	require.NoError(t, syncGachaMailbox(state))
	state.Mailbox.Redeemed["system:update:2026-12-08"] = true
	stamina, permits := state.Stamina, state.Progression.Permits
	delivered, err = syncGachaMobileUIMaintenanceMailbox(state, now)
	require.NoError(t, err)
	require.True(t, delivered)
	require.Len(t, state.Mailbox.Messages, 1)
	message := state.Mailbox.Messages[0]
	require.Equal(t, id, message.ID)
	require.Contains(t, message.Body, "歉意")
	require.Equal(t, map[string]int{"stamina_pack_120": 1, "gem_xp_1": 10, "chip_xp_1": 10, "curio_xp_1": 10, "limited_ticket": 5, "permits": 10}, message.Resources)
	require.True(t, state.Mailbox.Redeemed[id])
	require.Equal(t, permits, state.Progression.Permits)
	for resource := range message.Resources {
		require.Zero(t, state.Mats[resource], "delivery must not claim attachments")
	}
	delivered, err = syncGachaMobileUIMaintenanceMailbox(state, now)
	require.NoError(t, err)
	require.False(t, delivered)
	require.NoError(t, applyGachaMail(state, 1, mailTestIntent("mail_claim", id), &GachaActionResult{}, now))
	for resource, amount := range message.Resources {
		balance, ok := gachaMailResource(state, resource)
		require.True(t, ok)
		if resource == "permits" {
			require.Equal(t, permits+amount, balance)
		} else {
			require.Equal(t, amount, balance, resource)
		}
	}
	require.Equal(t, stamina, state.Stamina, "the 120 stamina pack stays in inventory")
	require.ErrorIs(t, applyGachaMail(state, 1, mailTestIntent("mail_claim", id), &GachaActionResult{}, now), ErrGachaMailUnavailable)
	require.NoError(t, applyGachaMail(state, 1, mailTestIntent("mail_delete_read", ""), &GachaActionResult{}, now))
	require.Empty(t, state.Mailbox.Messages)
	delivered, err = syncGachaMobileUIMaintenanceMailbox(state, now.AddDate(0, 0, 30))
	require.NoError(t, err)
	require.False(t, delivered)
	require.Empty(t, state.Mailbox.Messages)
}

func TestGachaMobileUIMaintenanceMailRetriesFullInboxAndRepairsReceipt(t *testing.T) {
	const id = "system:maintenance:2026-12-09:mobile-ui"
	now := time.Date(2026, 12, 9, 12, 0, 0, 0, gameZone)
	state := newGachaState(now)
	for i := range 200 {
		require.NoError(t, sendGachaMail(state, fmt.Sprintf("pending:%d", i), "附件", "", map[string]int{"gold": 1}, 0, now))
	}
	delivered, err := syncGachaMobileUIMaintenanceMailbox(state, now)
	require.NoError(t, err)
	require.False(t, delivered)
	require.False(t, state.Mailbox.Redeemed[id])
	require.Len(t, state.Mailbox.Messages, 200)
	state.Mailbox.Messages[0].Claimed = true
	delivered, err = syncGachaMobileUIMaintenanceMailbox(state, now)
	require.NoError(t, err)
	require.True(t, delivered)
	require.Len(t, state.Mailbox.Messages, 201)
	delete(state.Mailbox.Redeemed, id)
	delivered, err = syncGachaMobileUIMaintenanceMailbox(state, now)
	require.NoError(t, err)
	require.True(t, delivered)
	require.True(t, state.Mailbox.Redeemed[id])
	require.Len(t, state.Mailbox.Messages, 201, "restore a missing receipt without sending another copy")
	fresh := newGachaState(now.AddDate(0, 0, 1))
	delivered, err = syncGachaMobileUIMaintenanceMailbox(fresh, now.AddDate(0, 0, 1))
	require.NoError(t, err)
	require.True(t, delivered)
	require.Len(t, fresh.Mailbox.Messages, 1)
}

func TestGachaHarborExpansionUpdateMailDeliveryClaimAndDeferral(t *testing.T) {
	const id = "system:update:2026-12-22:harbor-expansion"
	beforeLaunch := time.Date(2026, 12, 21, 23, 59, 59, 0, gameZone)
	launch := beforeLaunch.Add(time.Second)
	state := newGachaState(beforeLaunch)
	require.NoError(t, syncGachaCaptain(state))
	require.NoError(t, syncGachaMailbox(state))

	delivered, err := syncGachaHarborExpansionMailbox(state, beforeLaunch)
	require.NoError(t, err)
	require.False(t, delivered)
	require.Empty(t, state.Mailbox.Messages)

	beforeGold, beforeStamina := state.Gold, state.Stamina
	delivered, err = syncGachaHarborExpansionMailbox(state, launch)
	require.NoError(t, err)
	require.True(t, delivered)
	require.Len(t, state.Mailbox.Messages, 1)
	message := state.Mailbox.Messages[0]
	require.Equal(t, id, message.ID)
	require.Contains(t, message.Body, "葬星讨伐")
	require.Contains(t, message.Body, "鲸背灯市")
	require.Contains(t, message.Body, "七日挑战")
	require.Contains(t, message.Body, "同舟归港")
	require.Contains(t, message.Body, "第十三声钟")
	require.Equal(t, map[string]int{
		"limited_ticket":    5,
		"gold":              10_000 * gachaGoldUnit,
		"gear_material_box": 1,
		"stamina_pack_120":  1,
	}, message.Resources)
	require.True(t, state.Mailbox.Redeemed[id])
	require.Equal(t, beforeGold, state.Gold)
	require.Equal(t, beforeStamina, state.Stamina)

	delivered, err = syncGachaHarborExpansionMailbox(state, launch)
	require.NoError(t, err)
	require.False(t, delivered)

	require.NoError(t, applyGachaMail(state, 1, mailTestIntent("mail_claim", id), &GachaActionResult{}, launch))
	require.Equal(t, beforeGold+10_000*gachaGoldUnit, state.Gold)
	require.Equal(t, 5, state.Mats["limited_ticket"])
	require.Equal(t, 1, state.Mats["gear_material_box"])
	require.Equal(t, 1, state.Mats["stamina_pack_120"])
	require.Equal(t, beforeStamina, state.Stamina)
	require.ErrorIs(t, applyGachaMail(state, 1, mailTestIntent("mail_claim", id), &GachaActionResult{}, launch), ErrGachaMailUnavailable)

	require.NoError(t, applyGachaMail(state, 1, mailTestIntent("mail_delete_read", ""), &GachaActionResult{}, launch))
	require.Empty(t, state.Mailbox.Messages)
	delivered, err = syncGachaHarborExpansionMailbox(state, launch.AddDate(0, 0, 30))
	require.NoError(t, err)
	require.False(t, delivered)
	require.Empty(t, state.Mailbox.Messages)

	full := newGachaState(launch)
	for i := range 200 {
		require.NoError(t, sendGachaMail(full, fmt.Sprintf("pending:%d", i), "附件", "", map[string]int{"gold": 1}, 0, launch))
	}
	delivered, err = syncGachaHarborExpansionMailbox(full, launch)
	require.NoError(t, err)
	require.False(t, delivered)
	require.False(t, full.Mailbox.Redeemed[id])
	full.Mailbox.Messages[0].Claimed = true
	delivered, err = syncGachaHarborExpansionMailbox(full, launch)
	require.NoError(t, err)
	require.True(t, delivered)
	require.Len(t, full.Mailbox.Messages, 201)
}

func TestGachaChoiceSupplyCalendarAndDurableMarkers(t *testing.T) {
	const owner = 1
	SetGachaHarborSupplyTestRecipient(t, owner)
	launch := time.Date(2026, 12, 11, 0, 0, 0, 0, gameZone)
	beforeLaunch := launch.Add(-time.Second)
	state := newGachaState(beforeLaunch)
	require.NoError(t, syncGachaCaptain(state))
	require.NoError(t, normalizeGachaProgression(state, beforeLaunch, DefaultGachaProgressionConfig()))
	daily := mailTestIntent("redeem_code", "  catalog-fixture  ")
	require.ErrorIs(t, applyGachaMail(state, owner, daily, &GachaActionResult{}, beforeLaunch), ErrGachaRedeemCode)
	gold := state.Gold
	beforeMats := maps.Clone(state.Mats)
	require.NoError(t, applyGachaMail(state, owner, daily, &GachaActionResult{}, launch))
	require.Equal(t, "2026-12-11", state.Mailbox.DailyRedeemed[gachaSupplyLegacyID(owner)])
	require.Equal(t, gold+gachaGoldUnit, state.Gold)
	require.Equal(t, beforeMats, state.Mats)
	require.ErrorIs(t, applyGachaMail(state, owner, daily, &GachaActionResult{}, launch.Add(24*time.Hour-time.Second)), ErrGachaRedeemCode)
	require.ErrorIs(t, applyGachaMail(state, owner, mailTestIntent("redeem_code", "STARFROSTDAILY"), &GachaActionResult{}, launch), ErrGachaRedeemCode)
	raw, err := json.Marshal(state)
	require.NoError(t, err)
	var restored GachaGameState
	require.NoError(t, json.Unmarshal(raw, &restored))
	require.ErrorIs(t, applyGachaMail(&restored, owner, daily, &GachaActionResult{}, launch), ErrGachaRedeemCode)
	require.NoError(t, applyGachaMail(&restored, owner, daily, &GachaActionResult{}, launch.Add(24*time.Hour)))
	require.Equal(t, gold+2*gachaGoldUnit, restored.Gold)
	require.Equal(t, beforeMats, restored.Mats)
	require.ErrorIs(t, applyGachaMail(&restored, owner, daily, &GachaActionResult{}, launch), ErrGachaRedeemCode, "clock rollback must not reset a consumed day")
	for day := 2; day < 32; day++ {
		require.NoError(t, applyGachaMail(&restored, owner, daily, &GachaActionResult{}, launch.AddDate(0, 0, day)))
	}
	require.Len(t, restored.Mailbox.DailyRedeemed, 1, "the ledger stores one date per activity, not one marker per day")
	require.Equal(t, gold+32*gachaGoldUnit, restored.Gold)
}

func SetGachaLimitedTestCode(t *testing.T, id, code string) {
	t.Helper()
	prior := gachaLimitedCodes
	data := fmt.Sprintf(`[{"id":%q,"code":%q,"starts":"2026-11-27","ends":"2026-11-27","stock":1,"exact_gold":true,"resources":{"gold":10000,"stamina_pack_30":1}}]`, id, code)
	gachaLimitedCodes = loadGachaLimitedCodes([]byte(data))
	t.Cleanup(func() { gachaLimitedCodes = prior })
}

func TestGachaLimitedGoldUnits(t *testing.T) {
	SetGachaLimitedTestCode(t, uuid.NewString(), "test-exact")
	require.Equal(t, map[string]int{"gold": 10_000, "stamina_pack_30": 1}, gachaLimitedCodes["TEST-EXACT"].Resources)
	codes := loadGachaLimitedCodes([]byte(`[{"id":"scaled","code":"test-scaled","starts":"2026-11-27","ends":"2026-11-27","stock":1,"resources":{"gold":10000}}]`))
	require.Equal(t, 10_000*gachaGoldUnit, codes["TEST-SCALED"].Resources["gold"])
}

func TestGachaStarPassOnlyFromExistingReceipt(t *testing.T) {
	require.False(t, HasStarPass(nil))
	state := &GachaGameState{}
	require.False(t, HasStarPass(state))
	state.Mailbox = &GachaMailbox{Redeemed: map[string]bool{"star_pass_unique": true}}
	require.False(t, HasStarPass(state))
	state.Mailbox.Redeemed["limited:star_pass_unique"] = true
	require.True(t, HasStarPass(state))
	require.Panics(t, func() {
		loadGachaLimitedCodes([]byte(`[{"id":"star_pass_unique","code":"test","stock":2,"starts":"2026-01-01","ends":"2026-12-31","resources":{"gold":1}}]`))
	})
	for _, owned := range []bool{false, true} {
		s := newGachaState(time.Now())
		require.NoError(t, syncGachaMailbox(s))
		s.Mailbox.Redeemed[gachaStarPassMarker] = owned
		out := &GachaActionResult{}
		intent := mailTestIntent("redeem_code", "  test-star-pass  ")
		require.ErrorIs(t, redeemGachaMail(nil, s, 1, intent, out, time.Now()), ErrGachaRedeemCode)
		require.Equal(t, owned, HasStarPass(s))
		require.False(t, out.StarPassGranted)
	}
}

// Use an isolated test account for both unit and database redemption tests.
// These tests run serially and restore the release recipient on return.
func SetGachaHarborSupplyTestRecipient(t *testing.T, userID int) {
	t.Helper()
	previous := gachaHarborSupplyRecipient
	catalog := gachaGiftCodes
	gachaHarborSupplyRecipient = gachaSupplyAccountRef(userID)
	gachaGiftCodes = []gachaGiftCode{{
		ID: gachaHarborSupplyID, Code: "CATALOG-FIXTURE", Daily: true,
		Starts: "2026-12-11", Ends: "9999-12-31", Resources: map[string]int{"gold": gachaGoldUnit},
	}}
	t.Cleanup(func() {
		gachaHarborSupplyRecipient = previous
		gachaGiftCodes = catalog
	})
}

func TestGachaChoiceSupplyUnregisteredHarborGift(t *testing.T) {
	const owner = 73
	SetGachaHarborSupplyTestRecipient(t, owner)
	catalog := gachaGiftCodes
	t.Cleanup(func() { gachaGiftCodes = catalog })
	gift := gachaGiftCode{ID: "harbor-festival", Code: "FESTIVAL", Starts: "2026-12-11", Ends: "2026-12-31", Resources: map[string]int{"gold": 1}}
	gachaGiftCodes = []gachaGiftCode{gift}
	now := time.Date(2026, 12, 11, 12, 0, 0, 0, gameZone)
	state := newGachaState(now)
	before := state.Gold
	require.ErrorIs(t, applyGachaMail(state, owner, mailTestIntent("redeem_code", gift.Code), &GachaActionResult{}, now), ErrGachaRedeemCode)
	require.Equal(t, before, state.Gold)
	require.Empty(t, state.Mailbox.Redeemed)
}

func TestGachaChoiceSupplyTargetAccount(t *testing.T) {
	const owner = 73
	SetGachaHarborSupplyTestRecipient(t, owner)
	giftID := fmt.Sprintf("daily-choice-supply-account-%d", owner)
	launch := time.Date(2026, 12, 10, 16, 0, 0, 0, time.UTC) // Midnight in Beijing.
	state := newGachaState(launch)
	before := maps.Clone(state.Mats)
	gold, stamina := state.Gold, state.Stamina
	intent := mailTestIntent("redeem_code", "  catalog-fixture  ")
	require.ErrorIs(t, applyGachaMail(state, owner, intent, &GachaActionResult{}, launch.Add(-time.Second)), ErrGachaRedeemCode)
	for _, other := range []int{0, owner - 1, owner + 1} {
		receipt := &GachaActionResult{}
		require.ErrorIs(t, applyGachaMail(state, other, intent, receipt, launch), ErrGachaRedeemCode)
		require.Empty(t, receipt.Drops)
	}
	require.Equal(t, before, state.Mats)
	require.NotContains(t, state.Mailbox.DailyRedeemed, giftID)

	legacy := mailTestIntent("redeem_code", fmt.Sprintf("STARFROST%dDAILY", owner))
	require.ErrorIs(t, applyGachaMail(state, owner+1, legacy, &GachaActionResult{}, launch), ErrGachaRedeemCode)
	require.NoError(t, applyGachaMail(state, owner, legacy, &GachaActionResult{}, launch))
	require.Equal(t, before, state.Mats)
	require.Equal(t, gold+gachaGoldUnit, state.Gold)
	require.Equal(t, stamina, state.Stamina)
	require.Equal(t, "2026-12-11", state.Mailbox.DailyRedeemed[giftID])
	require.ErrorIs(t, applyGachaMail(state, owner, intent, &GachaActionResult{}, launch.Add(24*time.Hour-time.Second)), ErrGachaRedeemCode)
	require.NoError(t, applyGachaMail(state, owner, intent, &GachaActionResult{}, launch.Add(24*time.Hour)))
	require.Equal(t, before, state.Mats)
	require.Equal(t, gold+2*gachaGoldUnit, state.Gold)
	require.Equal(t, "2026-12-12", state.Mailbox.DailyRedeemed[giftID])
}

func TestGachaChoiceSupplyCapacityDoesNotConsumeEligibility(t *testing.T) {
	now := time.Date(2026, 12, 11, 12, 0, 0, 0, gameZone)
	state := newGachaState(now)
	require.NoError(t, syncGachaMailbox(state))
	const owner = 73
	SetGachaHarborSupplyTestRecipient(t, owner)
	exclusive := mailTestIntent("redeem_code", "CATALOG-FIXTURE")
	state.Gold = gachaMaxGold
	before, err := json.Marshal(state)
	require.NoError(t, err)
	out := &GachaActionResult{}
	require.ErrorIs(t, applyGachaMail(state, owner, exclusive, out, now), ErrGachaCapacity)
	after, err := json.Marshal(state)
	require.NoError(t, err)
	require.JSONEq(t, string(before), string(after))
	require.Empty(t, out.Drops)
	state.Gold -= gachaGoldUnit
	require.NoError(t, applyGachaMail(state, owner, exclusive, &GachaActionResult{}, now))
	require.Equal(t, gachaMaxGold, state.Gold)
	daily := mailTestIntent("redeem_code", "STARFROSTDAILY")
	require.ErrorIs(t, applyGachaMail(state, owner, daily, &GachaActionResult{}, now), ErrGachaRedeemCode)
	require.Equal(t, gachaDay(now), state.Mailbox.DailyRedeemed[gachaSupplyLegacyID(owner)])
	require.ErrorIs(t, applyGachaMail(state, owner, exclusive, &GachaActionResult{}, now), ErrGachaRedeemCode)
	state.Gold -= gachaGoldUnit
	require.NoError(t, applyGachaMail(state, owner, exclusive, &GachaActionResult{}, now.Add(24*time.Hour)))
	require.Equal(t, gachaMaxGold, state.Gold)
	require.Equal(t, gachaDay(now.Add(24*time.Hour)), state.Mailbox.DailyRedeemed[gachaSupplyLegacyID(owner)])
}
