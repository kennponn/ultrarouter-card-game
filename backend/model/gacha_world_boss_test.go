package model

import (
	"slices"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestGachaWorldBossNativeStats(t *testing.T) {
	for _, tc := range []struct {
		name              string
		hp                int64
		practice, phantom bool
		phase             int
	}{
		{"practice", 90_000, true, false, 1},
		{"mid", 40_000, false, false, 2},
		{"frenzy", 1, false, false, 3},
		{"phantom", 0, false, true, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ids := []string{"c08", "c06", "c01", "c12"}
			state := battleTestState(ids, 60, 5)
			before := battleTestState(slices.Clone(ids), 60, 5)
			r, err := simulateGachaWorldBoss(state, ids, 1, tc.hp, 100_000, tc.practice, tc.phantom)
			require.NoError(t, err)
			require.Equal(t, before, state)
			require.Equal(t, tc.phase, r.Boss.Phase)
			require.Equal(t, tc.phase == 3, r.FrenzyActive)
			require.Len(t, r.Wings, 2)
			require.NotEmpty(t, r.Order)
			require.Len(t, r.Stats.Cards[0], len(ids))
			require.Len(t, r.Stats.Cards[1], 1)
			total := r.Stats.Unattributed[0]
			for i, ally := range r.Allies {
				require.Equal(t, ids[i], ally.GirlID)
				require.Equal(t, r.Stats.Cards[0][i].Damage, ally.Damage)
				total += ally.Damage
			}
			require.Positive(t, total)
			require.Equal(t, total, r.TotalDamage)
			require.Equal(t, total, r.Events[len(r.Events)-1].TotalDamage)
			require.Equal(t, total, r.Stats.Cards[1][0].Taken)
			if tc.practice || tc.phantom {
				require.Equal(t, tc.hp, r.Boss.ServerEndHP)
			} else {
				require.Equal(t, max(int64(0), tc.hp-total), r.Boss.ServerEndHP)
			}
		})
	}
}

func TestGachaWorldBossFixedStats(t *testing.T) {
	one, wing := worldBossTarget(1, wbPhaseForPercent(100))
	require.Equal(t, 513, one.Atk)
	require.Equal(t, 318, one.Def)
	require.EqualValues(t, 67500, wing)
	high, large := worldBossTarget(10, wbPhaseForPercent(100))
	require.Greater(t, high.Atk, one.Atk)
	require.Greater(t, high.Def, one.Def)
	require.Greater(t, large, wing)
	phase, _ := worldBossTarget(1, wbPhaseForPercent(15))
	require.Greater(t, phase.Atk, one.Atk)
	require.Less(t, phase.Def, one.Def)
}
