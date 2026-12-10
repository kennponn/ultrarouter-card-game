package model_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func runGachaAdventureMatrix(t *testing.T, now time.Time) {
	t.Run("adventure_fifteen_islands_snapshot_reset_sweep_and_duplicate_delivery", func(t *testing.T) {
		require.NoError(t, model.InitializeGachaLadder(now))
		user := gachaUser(t)
		state := gachaState(t, user.Id, now)
		strongGachaState(state)
		seedGachaState(t, user.Id, state)
		quote := func() string {
			d := state.Daily.Adventure
			if d == nil {
				return state.Daily.Date + "/0/0"
			}
			return fmt.Sprintf("%s/%d/%d", state.Daily.Date, d.Round, d.Turn)
		}
		action := func(name string) model.GachaActionIntent {
			q := quote()
			return model.GachaActionIntent{Action: "adventure_" + name, RequestID: uuid.NewString(), Choice: &q}
		}
		apply := func(in model.GachaActionIntent) *model.GachaActionResult {
			out, err := model.ApplyGachaAction(user.Id, in, now)
			require.NoError(t, err)
			state = out.Save
			return out
		}
		apply(action("start"))
		d := state.Daily.Adventure
		require.Len(t, d.Route, 15)
		require.Len(t, d.Opponents, 15)
		for _, index := range d.Route[:12] {
			require.Greater(t, d.Opponents[index].Rank, d.OwnRank)
		}
		for i := 1; i < len(d.Route); i++ {
			require.Less(t, d.Opponents[d.Route[i]].Rank, d.Opponents[d.Route[i-1]].Rank)
		}
		_, err := model.ApplyGachaAction(user.Id, action("sweep"), now)
		require.ErrorIs(t, err, model.ErrGachaAdventure)
		for i := 1; i <= 15; i++ {
			intent := action("fight")
			out := apply(intent)
			require.True(t, out.Adventure.Report.Win, "island %d", i)
			require.Equal(t, i, state.Daily.Adventure.Cleared)
			priorCoins, revision := state.Mats["adventure_coin"], out.Revision
			replayed := apply(intent)
			require.Equal(t, revision, replayed.Revision)
			require.Equal(t, priorCoins, replayed.Save.Mats["adventure_coin"])
			if i == 1 {
				intent.RequestID = uuid.NewString()
				_, err = model.ApplyGachaAction(user.Id, intent, now)
				require.ErrorIs(t, err, model.ErrGachaAdventure)
			}
		}
		require.True(t, state.Daily.Adventure.FirstClear)
		coins := state.Mats["adventure_coin"]
		apply(action("reset"))
		require.Empty(t, state.Daily.Adventure.Crew)
		_, err = model.ApplyGachaAction(user.Id, action("reset"), now)
		require.ErrorIs(t, err, model.ErrGachaAdventure)
		sweep := action("sweep")
		out := apply(sweep)
		require.Equal(t, 15, out.Adventure.Count)
		require.GreaterOrEqual(t, state.Mats["adventure_coin"]-coins, 420)
		require.LessOrEqual(t, state.Mats["adventure_coin"]-coins, 480)
		require.Equal(t, out.Revision, apply(sweep).Revision)
		fresh := gachaState(t, user.Id, now.AddDate(0, 0, 1))
		require.Nil(t, fresh.Daily.Adventure)
		require.Equal(t, state.Mats["adventure_coin"], fresh.Mats["adventure_coin"])
	})
	t.Run("adventure_ladder_climbs_from_below_through_island_twelve", func(t *testing.T) {
		require.NoError(t, model.InitializeGachaLadder(now))
		for _, rank := range []int{1, 2, 20} {
			user := gachaUser(t)
			state := gachaState(t, user.Id, now)
			var entry model.GachaLadderEntry
			require.NoError(t, model.DB.Where("position = ?", rank).First(&entry).Error)
			require.NoError(t, model.DB.Model(&entry).Update("id", user.Id).Error)
			out, err := model.ApplyGachaAction(user.Id, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "adventure_start", Choice: ptrTo(state.Daily.Date + "/0/0")}, now)
			require.NoError(t, model.DB.Model(&model.GachaLadderEntry{}).Where("id = ?", user.Id).Update("id", entry.ID).Error)
			require.NoError(t, err)
			d := out.Save.Daily.Adventure
			require.Equal(t, rank, d.OwnRank)
			require.Equal(t, rank == 1, d.Champion)
			for i, index := range d.Route {
				opponent := d.Opponents[index]
				require.False(t, opponent.Practice)
				if i < 12 || rank == 1 {
					require.Greater(t, opponent.Rank, rank)
				}
				if i > 0 {
					require.Less(t, opponent.Rank, d.Opponents[d.Route[i-1]].Rank)
				}
			}
			require.Equal(t, map[int]int{1: 2, 2: 1, 20: 17}[rank], d.Opponents[d.Route[14]].Rank)
		}
	})
}
