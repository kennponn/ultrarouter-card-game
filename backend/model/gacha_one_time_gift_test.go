package model

import (
	"maps"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestGachaOneTimeGiftRewardsAndDurableConsumption(t *testing.T) {
	const id = "one-time-choice-supply-2026"
	launch := time.Date(2026, 12, 10, 0, 0, 0, 0, gameZone)
	state := newGachaState(launch)
	rewards := map[string]int{"stamina_pack_120": 30, "ssr_choice_chest": 30, "cultivation_choice_chest": 200, "sr_choice_chest": 100, "s_choice_chest": 200, "gold_pouch": 4}
	before := maps.Clone(state.Mats)
	gold, stamina := state.Gold, state.Stamina
	intent := mailTestIntent("redeem_code", "  starfrostgift  ")
	require.NoError(t, validateGachaMailIntent(intent))
	require.ErrorIs(t, applyGachaMail(1, state, intent, &GachaActionResult{}, launch.Add(-time.Second)), ErrGachaRedeemCode)
	require.Equal(t, before, state.Mats)
	require.False(t, state.Mailbox.Redeemed[id])

	receipt := &GachaActionResult{}
	require.NoError(t, applyGachaMail(1, state, intent, receipt, launch))
	expected := maps.Clone(before)
	for resource, amount := range rewards {
		expected[resource] += amount
	}
	require.Equal(t, expected, state.Mats)
	require.Equal(t, gold, state.Gold, "gold pouches stay in inventory")
	require.Equal(t, stamina, state.Stamina, "stamina packs stay in inventory")
	require.True(t, state.Mailbox.Redeemed[id])
	require.Empty(t, state.Mailbox.DailyRedeemed)

	require.NoError(t, applyGachaMail(1, state, mailTestIntent("mail_delete_read", ""), &GachaActionResult{}, launch))
	for _, when := range []time.Time{launch, launch.AddDate(0, 0, 1), launch.AddDate(1, 0, 0)} {
		require.ErrorIs(t, applyGachaMail(1, state, mailTestIntent("redeem_code", "STARFROSTGIFT"), &GachaActionResult{}, when), ErrGachaRedeemCode)
		require.Equal(t, expected, state.Mats)
	}
	other := newGachaState(launch)
	require.NoError(t, applyGachaMail(1, other, intent, &GachaActionResult{}, launch))
	require.True(t, other.Mailbox.Redeemed[id], "each account has its own eligibility")
}

func TestGachaOneTimeGiftCapacityFailureKeepsRewardsAndEligibility(t *testing.T) {
	launch := time.Date(2026, 12, 10, 0, 0, 0, 0, gameZone)
	rewards := map[string]int{"stamina_pack_120": 30, "ssr_choice_chest": 30, "cultivation_choice_chest": 200, "sr_choice_chest": 100, "s_choice_chest": 200, "gold_pouch": 4}
	for resource, amount := range rewards {
		t.Run(resource, func(t *testing.T) {
			state := newGachaState(launch)
			state.Mats[resource] = gachaMaxResource - amount + 1
			before := maps.Clone(state.Mats)
			receipt := &GachaActionResult{}
			intent := mailTestIntent("redeem_code", "STARFROSTGIFT")
			require.ErrorIs(t, applyGachaMail(1, state, intent, receipt, launch), ErrGachaCapacity)
			require.Equal(t, before, state.Mats, "no partial rewards when any item overflows")
			require.False(t, state.Mailbox.Redeemed["one-time-choice-supply-2026"])
			require.Empty(t, receipt.Drops)
			state.Mats[resource]--
			require.NoError(t, applyGachaMail(1, state, intent, receipt, launch))
			require.Equal(t, gachaMaxResource, state.Mats[resource])
			require.True(t, state.Mailbox.Redeemed["one-time-choice-supply-2026"])
		})
	}
}

func TestGachaOneTimeGiftPlayerEligibility(t *testing.T) {
	now := time.Date(2026, 12, 10, 0, 0, 0, 0, gameZone)
	state := newGachaState(now)
	before := maps.Clone(state.Mats)
	restricted := mailTestIntent("redeem_code", "  starfrostbeta  ")
	receipt := &GachaActionResult{}
	require.ErrorIs(t, applyGachaMail(1446, state, restricted, receipt, now), ErrGachaRedeemCode)
	require.Equal(t, before, state.Mats)
	require.Empty(t, state.Mailbox.Redeemed)
	require.Empty(t, receipt.Drops)
	require.NoError(t, applyGachaMail(1445, state, restricted, receipt, now))

	other := newGachaState(now)
	public := mailTestIntent("redeem_code", "STARFROSTGIFT")
	require.NoError(t, applyGachaMail(1446, other, public, &GachaActionResult{}, now))
	require.Equal(t, other.Mats, state.Mats)
	require.ErrorIs(t, applyGachaMail(1445, state, restricted, receipt, now.AddDate(0, 0, 1)), ErrGachaRedeemCode)
	require.NoError(t, applyGachaMail(1445, state, public, &GachaActionResult{}, now))
}
