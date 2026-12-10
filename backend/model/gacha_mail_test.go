package model

import (
	"encoding/json"
	"fmt"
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

	now := time.Date(2026, 12, 10, 0, 0, 0, 0, gameZone)
	state := newGachaState(now)
	receipt := &GachaActionResult{}
	for _, inactive := range []string{code, "STARFROST2026", "VOYAGEGIFT"} {
		require.ErrorIs(t, applyGachaMail(1, state, mailTestIntent("redeem_code", inactive), receipt, now), ErrGachaRedeemCode, inactive)
	}
	require.Empty(t, receipt.Drops)
	require.Empty(t, state.Mailbox.Redeemed)
	require.Empty(t, state.Mailbox.DailyRedeemed)
}

func TestGachaMailClaimAllIsAtomicAndUnreadAttachmentsCannotBeDeleted(t *testing.T) {
	now := time.Date(2026, 11, 27, 12, 0, 0, 0, gameZone)
	state := newGachaState(now)
	require.NoError(t, syncGachaCaptain(state))
	require.NoError(t, sendGachaMail(state, "first", "首封", "", map[string]int{"gold": 100}, 40, now))
	require.NoError(t, sendGachaMail(state, "second", "次封", "", map[string]int{"gold": 200, "forge_ore": 3}, 0, now))
	receipt := &GachaActionResult{}
	require.NoError(t, applyGachaMail(1, state, mailTestIntent("mail_read", "first"), receipt, now))
	require.NoError(t, applyGachaMail(1, state, mailTestIntent("mail_delete_read", ""), receipt, now))
	require.Len(t, state.Mailbox.Messages, 2)
	state.Gold = gachaMaxResource - 299
	assert.ErrorIs(t, applyGachaMail(1, state, mailTestIntent("mail_all", ""), receipt, now), ErrGachaCapacity)
	assert.Equal(t, gachaMaxResource-299, state.Gold)
	assert.Zero(t, state.Mats["forge_ore"])
	assert.False(t, state.Mailbox.Messages[0].Claimed)
	assert.Zero(t, state.Captain.XP)
	state.Gold = 0
	require.NoError(t, applyGachaMail(1, state, mailTestIntent("mail_all", ""), receipt, now))
	assert.Equal(t, 300, state.Gold)
	assert.Equal(t, 3, state.Mats["forge_ore"])
	assert.Equal(t, GachaCaptain{Level: 2, XP: 10}, *state.Captain)
	require.NoError(t, applyGachaMail(1, state, mailTestIntent("mail_delete_read", ""), receipt, now))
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
	require.NoError(t, applyGachaMail(1, state, mailTestIntent("mail_claim", id), &GachaActionResult{}, next))
	assert.Equal(t, before+50, state.Gold)
	require.NoError(t, applyGachaCaptainClaim(state, captainTestIntent(gachaDay(next), "captain_task", "rollcall"), &GachaActionResult{}, next))
	assert.Equal(t, before+100, state.Gold)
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
	assert.Equal(t, before+50, state.Gold)
	require.Len(t, state.Mailbox.Messages, 200)
	require.NoError(t, sendGachaMail(state, "ladder:daily:2026-11-27", "排名奖励", "", map[string]int{"token": 300}, 0, now))
	require.NoError(t, sendGachaMail(state, "ladder:best:1", "历史排名", "", map[string]int{"token": 2500}, 0, now))
	require.Len(t, state.Mailbox.Messages, 201)
	assert.Equal(t, 2800, state.Mailbox.Messages[200].Resources["token"])
	beforeToken := state.Token
	require.NoError(t, applyGachaMail(1, state, mailTestIntent("mail_all", ""), &GachaActionResult{}, now))
	assert.Equal(t, beforeToken+2800, state.Token)
	assert.Equal(t, before+250, state.Gold)
	assert.ErrorIs(t, applyGachaMail(1, state, mailTestIntent("mail_all", ""), &GachaActionResult{}, now), ErrGachaMailUnavailable)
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
	require.NoError(t, applyGachaMail(1, state, mailTestIntent("mail_claim", message.ID), &GachaActionResult{}, launch))
	require.Equal(t, token+300, state.Token)
	require.Equal(t, 5, state.Mats["limited_ticket"])
	require.Equal(t, 1, state.Mats["stamina_pack_120"])
	require.Equal(t, stamina, state.Stamina, "the stamina pack is not automatically spent")
	require.NoError(t, applyGachaMail(1, state, mailTestIntent("mail_delete_read", ""), &GachaActionResult{}, launch))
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
	require.NoError(t, applyGachaMail(1, state, mailTestIntent("mail_claim", id), &GachaActionResult{}, now))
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
	require.ErrorIs(t, applyGachaMail(1, state, mailTestIntent("mail_claim", id), &GachaActionResult{}, now), ErrGachaMailUnavailable)
	require.NoError(t, applyGachaMail(1, state, mailTestIntent("mail_delete_read", ""), &GachaActionResult{}, now))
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

func TestGachaChoiceSupplyCalendarAndDurableMarkers(t *testing.T) {
	beforeLaunch := time.Date(2026, 12, 8, 15, 59, 59, 0, time.UTC)
	launch := beforeLaunch.Add(time.Second)
	state := newGachaState(beforeLaunch)
	require.NoError(t, syncGachaCaptain(state))
	require.NoError(t, normalizeGachaProgression(state, beforeLaunch, DefaultGachaProgressionConfig()))
	daily := mailTestIntent("redeem_code", "  starfrostDaily  ")
	once := mailTestIntent("redeem_code", "STARFROSTSSR")
	for _, intent := range []GachaActionIntent{daily, once} {
		require.ErrorIs(t, applyGachaMail(1, state, intent, &GachaActionResult{}, beforeLaunch), ErrGachaRedeemCode)
	}
	stamina := state.Stamina
	require.NoError(t, applyGachaMail(1, state, daily, &GachaActionResult{}, launch))
	require.Equal(t, "2026-12-09", state.Mailbox.DailyRedeemed["daily-choice-supply-2026"])
	require.Equal(t, 1, state.Mats["ssr_choice_chest"])
	require.Equal(t, 3, state.Mats["stamina_pack_120"])
	require.Equal(t, 10, state.Mats["cultivation_choice_chest"])
	require.Equal(t, stamina, state.Stamina)
	require.ErrorIs(t, applyGachaMail(1, state, daily, &GachaActionResult{}, launch.Add(24*time.Hour-time.Second)), ErrGachaRedeemCode)
	require.NoError(t, applyGachaMail(1, state, once, &GachaActionResult{}, launch))
	require.Equal(t, 11, state.Mats["ssr_choice_chest"])
	require.True(t, state.Mailbox.Redeemed["ssr-choice-supply-2026"])
	require.NoError(t, applyGachaMail(1, state, mailTestIntent("mail_delete_read", ""), &GachaActionResult{}, launch))
	raw, err := json.Marshal(state)
	require.NoError(t, err)
	var restored GachaGameState
	require.NoError(t, json.Unmarshal(raw, &restored))
	require.ErrorIs(t, applyGachaMail(1, &restored, daily, &GachaActionResult{}, launch), ErrGachaRedeemCode)
	require.NoError(t, applyGachaMail(1, &restored, daily, &GachaActionResult{}, launch.Add(24*time.Hour)))
	require.Equal(t, 12, restored.Mats["ssr_choice_chest"])
	require.ErrorIs(t, applyGachaMail(1, &restored, once, &GachaActionResult{}, launch.Add(24*time.Hour)), ErrGachaRedeemCode)
	require.ErrorIs(t, applyGachaMail(1, &restored, daily, &GachaActionResult{}, launch), ErrGachaRedeemCode, "clock rollback must not reset a consumed day")
	for day := 2; day < 32; day++ {
		require.NoError(t, applyGachaMail(1, &restored, daily, &GachaActionResult{}, launch.AddDate(0, 0, day)))
	}
	require.Len(t, restored.Mailbox.DailyRedeemed, 1, "the ledger stores one date per activity, not one marker per day")
	require.Equal(t, 42, restored.Mats["ssr_choice_chest"])
}

func TestGachaChoiceSupplyCapacityDoesNotConsumeEligibility(t *testing.T) {
	now := time.Date(2026, 12, 9, 12, 0, 0, 0, gameZone)
	state := newGachaState(now)
	require.NoError(t, syncGachaMailbox(state))
	once := mailTestIntent("redeem_code", "STARFROSTSSR")
	state.Mats["cultivation_choice_chest"] = gachaMaxResource - 49
	before, err := json.Marshal(state)
	require.NoError(t, err)
	out := &GachaActionResult{}
	require.ErrorIs(t, applyGachaMail(1, state, once, out, now), ErrGachaCapacity)
	after, err := json.Marshal(state)
	require.NoError(t, err)
	require.JSONEq(t, string(before), string(after))
	require.Empty(t, out.Drops)
	state.Mats["cultivation_choice_chest"]--
	require.NoError(t, applyGachaMail(1, state, once, &GachaActionResult{}, now))
	require.Equal(t, gachaMaxResource, state.Mats["cultivation_choice_chest"])
	daily := mailTestIntent("redeem_code", "STARFROSTDAILY")
	require.ErrorIs(t, applyGachaMail(1, state, daily, &GachaActionResult{}, now), ErrGachaCapacity)
	require.NotContains(t, state.Mailbox.DailyRedeemed, "daily-choice-supply-2026")
	state.Mats["cultivation_choice_chest"] -= 10
	require.NoError(t, applyGachaMail(1, state, daily, &GachaActionResult{}, now))
	require.Equal(t, gachaMaxResource, state.Mats["cultivation_choice_chest"])
}
