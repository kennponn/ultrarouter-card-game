package model

import (
	"maps"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestGachaRevokedOneTimeGiftCodeStaysDisabled(t *testing.T) {
	const id = "voyage-2026"
	launch := time.Date(2026, 11, 27, 0, 0, 0, 0, gameZone)
	state := newGachaState(launch)
	before := maps.Clone(state.Mats)
	gold := state.Gold
	intent := mailTestIntent("redeem_code", "  voyagegift  ")
	require.NoError(t, validateGachaMailIntent(intent))
	require.ErrorIs(t, applyGachaMail(state, 1, intent, &GachaActionResult{}, launch.Add(-time.Second)), ErrGachaRedeemCode)
	require.False(t, state.Mailbox.Redeemed[id])
	for _, when := range []time.Time{launch, launch.AddDate(0, 0, 1), launch.AddDate(1, 0, 0)} {
		require.ErrorIs(t, applyGachaMail(state, 1, intent, &GachaActionResult{}, when), ErrGachaRedeemCode)
		require.Equal(t, before, state.Mats)
		require.Equal(t, gold, state.Gold)
		require.False(t, state.Mailbox.Redeemed[id])
	}
	require.Empty(t, state.Mailbox.DailyRedeemed)
	other := newGachaState(launch)
	require.ErrorIs(t, applyGachaMail(other, 2, intent, &GachaActionResult{}, launch), ErrGachaRedeemCode)
	require.Empty(t, other.Mailbox.Redeemed)
}

func TestGachaRevokedOneTimeGiftCodeDoesNotGrantAtCapacityBoundary(t *testing.T) {
	now := time.Date(2026, 11, 27, 0, 0, 0, 0, gameZone)
	for resource, amount := range map[string]int{"gear_rivet": 5, "training_ink": 2} {
		t.Run(resource, func(t *testing.T) {
			state := newGachaState(now)
			state.Mats[resource] = gachaMaxResource - amount + 1
			before := maps.Clone(state.Mats)
			gold := state.Gold
			receipt := &GachaActionResult{}
			intent := mailTestIntent("redeem_code", "VOYAGEGIFT")
			require.ErrorIs(t, applyGachaMail(state, 1, intent, receipt, now), ErrGachaRedeemCode)
			require.Equal(t, before, state.Mats)
			require.Equal(t, gold, state.Gold)
			require.False(t, state.Mailbox.Redeemed["voyage-2026"])
			require.Empty(t, receipt.Drops)
			state.Mats[resource]--
			require.ErrorIs(t, applyGachaMail(state, 1, intent, receipt, now), ErrGachaRedeemCode)
			require.Equal(t, before[resource]-1, state.Mats[resource])
			require.Equal(t, gold, state.Gold)
			require.False(t, state.Mailbox.Redeemed["voyage-2026"])
			require.Empty(t, receipt.Drops)
		})
	}
}
