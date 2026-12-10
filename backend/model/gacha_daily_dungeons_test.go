package model

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestGachaDailyDungeonTiersAndPrerequisites(t *testing.T) {
	require.Len(t, gachaVoyage.DailyGroups, 12)
	for _, group := range gachaVoyage.DailyGroups {
		require.Len(t, group.Stages, 10)
		state := newGachaState(time.Now())
		for index, id := range group.Stages {
			point := gachaVoyage.Stages[id]
			level := 60 + index*10
			require.Equal(t, level, point.EnemyLv)
			require.Equal(t, &point.GachaStage, gachaStage(id))
			require.NotNil(t, gachaDifficulty.issue(id))
			if index == 0 {
				require.Zero(t, point.CaptainMin)
				require.Contains(t, point.Name, "0–60")
				for _, captain := range []int{0, 1, 30, 59, 60, 61, 150} {
					state.Captain.Level = captain
					require.NoError(t, checkGachaVoyagePoint(state, point))
					encounter := gachaDailyEncounterStage(gachaStage(id), point, state)
					require.Equal(t, min(60, max(1, captain)), encounter.EnemyLv)
				}
				require.Equal(t, 60, point.EnemyLv)
			} else {
				require.Equal(t, level, point.CaptainMin)
				state.Captain.Level = level - 1
				require.ErrorIs(t, checkGachaVoyagePoint(state, point), ErrGachaLocked)
				state.Captain.Level = level
				prior := group.Stages[index-1]
				delete(state.Cleared, prior)
				state.Stars[prior] = 3
				require.ErrorIs(t, checkGachaVoyagePoint(state, point), ErrGachaLocked, "orphan stars cannot unlock a tier")
				state.Cleared[prior] = true
			}
			require.NoError(t, checkGachaVoyagePoint(state, point))
			state.Cleared[id] = true
			if group.Kind == "resources" {
				require.Equal(t, group.ID, point.AttemptKey)
				require.Equal(t, point.Prize, point.SweepPrize)
				require.GreaterOrEqual(t, point.Prize[0].Amount, gachaVoyage.Stages[group.Stages[0]].Prize[0].Amount)
			} else {
				require.Empty(t, point.SweepPrize)
				require.GreaterOrEqual(t, point.Essence[1], gachaVoyage.Stages[group.Stages[0]].Essence[1])
			}
		}
	}
	for i := 1; i <= 6; i++ {
		require.Zero(t, gachaVoyage.Stages[fmt.Sprintf("r%d", i)].CaptainMin)
		require.Equal(t, 100, gachaVoyage.Stages[fmt.Sprintf("n%d", i)].CaptainMin)
	}
}

func TestGachaDailyDungeonAttemptsAreSharedAcrossTiers(t *testing.T) {
	state := newGachaState(time.Now())
	state.Captain.Level = 70
	state.Cleared["res_manifest"] = true
	low, high := gachaVoyage.Stages["res_manifest"], gachaVoyage.Stages["res_manifest_lv70"]
	require.NoError(t, spendGachaVoyageAttempts(state, low, 2))
	require.ErrorIs(t, spendGachaVoyageAttempts(state, high, 3), ErrGachaVoyageLimit)
	require.Equal(t, 2, state.Daily.VoyageAttempts[low.ID])
	require.NoError(t, spendGachaVoyageAttempts(state, high, 1))
	require.ErrorIs(t, checkGachaVoyagePoint(state, low), ErrGachaVoyageLimit)
	require.ErrorIs(t, checkGachaVoyagePoint(state, high), ErrGachaVoyageLimit)
	require.Zero(t, state.Daily.VoyageAttempts[high.ID])
	require.NoError(t, checkGachaVoyagePoint(state, gachaVoyage.Stages["res_forge"]))
}
