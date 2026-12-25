package model_test

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func runGachaWorldMatrix(t *testing.T) {
	t.Run("world_new_edition_single_hero_and_doubled_prizes_persist", func(t *testing.T) {
		now := time.Date(2030, 1, 7, 0, 0, 0, 0, time.FixedZone("Beijing", 8*3600))
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		state.Mats["limited_ticket"] = 51
		seedGachaState(t, user.Id, state)
		view, err := model.GetGachaWorld(user.Id, now)
		require.NoError(t, err)
		require.Equal(t, 2, view.Edition)
		require.Equal(t, 51, view.RankMinPoints)
		require.Equal(t, "xs141", view.Hero)
		require.Equal(t, []string{"xs078", "xs080", "xs082", "xs040", "xs042", "xs137", "xs049", "xs141", "xs052", "xs121", "xs123"}, view.Rotation)
		require.Equal(t, 18, view.ShardPercent)
		require.Equal(t, 80, view.Tiers[0].Shards)
		require.Equal(t, []model.GachaWorldCardOdds{{Rarity: "SSR", BasisPoints: 10}, {Rarity: "SR", BasisPoints: 800}, {Rarity: "S", BasisPoints: 3000}, {Rarity: "R", BasisPoints: 4390}}, view.CardOdds)
		count := 10
		draw := model.GachaActionIntent{Action: "world_pull", ItemID: &view.SeasonKey, Count: &count, RequestID: uuid.NewString()}
		result, err := model.ApplyGachaAction(user.Id, draw, now)
		require.NoError(t, err)
		require.Len(t, result.Drops, 10)
		view, err = model.GetGachaWorld(user.Id, now)
		require.NoError(t, err)
		require.Equal(t, 2, view.Me.Edition)
		require.Equal(t, 10, view.Me.Points)
		require.Empty(t, view.Board, "ten draws do not qualify for the ranking")
		for _, amount := range []int{10, 10, 10, 10, 1} {
			result, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "world_pull", ItemID: &view.SeasonKey, Count: &amount, RequestID: uuid.NewString()}, now)
			require.NoError(t, err)
		}
		view, err = model.GetGachaWorld(user.Id, now)
		require.NoError(t, err)
		require.Equal(t, 51, view.Me.Points)
		require.Len(t, view.Board, 1)
		before := 0
		if own := result.Save.Girls[view.Hero]; own != nil {
			before = own.Shards
			require.Zero(t, own.Star)
		}
		count = 8
		claim := model.GachaActionIntent{Action: "world_chest", ItemID: &view.SeasonKey, Count: &count, RequestID: uuid.NewString()}
		chest, err := model.ApplyGachaAction(user.Id, claim, now)
		require.NoError(t, err)
		require.NotNil(t, chest.Save.Girls[view.Hero])
		require.Equal(t, before+6, chest.Save.Girls[view.Hero].Shards)
		require.Equal(t, 2, chest.Save.Mats["limited_ticket"])
		replay, err := model.ApplyGachaAction(user.Id, claim, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, chest, replay)
		next := now.AddDate(0, 0, 7)
		rolled, err := model.GetGachaWorld(user.Id, next)
		require.NoError(t, err)
		require.Equal(t, "xs052", rolled.Hero)
		require.Len(t, rolled.Unclaimed, 1)
		require.Equal(t, 80, rolled.Unclaimed[0].PrizeShards)
		rank := model.GachaActionIntent{Action: "world_rank", ItemID: &view.SeasonKey, RequestID: uuid.NewString()}
		paid, err := model.ApplyGachaAction(user.Id, rank, next)
		require.NoError(t, err)
		require.Equal(t, before+6+80, paid.Save.Girls[view.Hero].Shards)
		require.Zero(t, paid.Save.Girls[view.Hero].Star)
		replay, err = model.ApplyGachaAction(user.Id, rank, next)
		require.NoError(t, err)
		requireGachaWireEqual(t, paid, replay)
	})

	t.Run("xs039_synthesis_persists_five_stars_and_immutable_battle", func(t *testing.T) {
		now := time.Date(2026, 11, 30, 10, 0, 0, 0, time.FixedZone("Beijing", 8*3600))
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		state.Girls["xs039"] = &model.GachaOwnedGirl{Shards: 80}
		seedGachaState(t, user.Id, state)
		id := "xs039"
		intent := model.GachaActionIntent{Action: "shard_unlock", GirlID: &id, RequestID: uuid.NewString()}
		first, err := model.ApplyGachaAction(user.Id, intent, now)
		require.NoError(t, err)
		require.Equal(t, 5, first.Save.Girls[id].Star)
		require.Zero(t, first.Save.Girls[id].Shards)
		replay, err := model.ApplyGachaAction(user.Id, intent, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, first, replay)
		intent.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(user.Id, intent, now)
		require.Error(t, err)
		require.Equal(t, 5, gachaState(t, user.Id, now).Girls[id].Star)
		team := []string{id}
		_, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "squad", Squad: &team, RequestID: uuid.NewString()}, now)
		require.NoError(t, err)
		run, err := model.StartGachaRun(user.Id, "s1", uuid.NewString(), now)
		require.NoError(t, err)
		require.NotNil(t, run.Result.Allies[0].Joinery)
		profile, err := model.GetGachaProfile(user.Id, now.Add(time.Second))
		require.NoError(t, err)
		require.NotNil(t, profile.ActiveRun)
		require.Equal(t, run.Result, profile.ActiveRun.Result, "database reload must retain pulses, positions and every event")
		require.Equal(t, team, profile.Save.Squad, "battle swaps cannot edit account formation")
		doneAt := time.UnixMilli(run.ReadyAt).Add(time.Second)
		finished, err := model.FinishGachaRun(user.Id, run.ID, false, doneAt)
		require.NoError(t, err)
		again, err := model.FinishGachaRun(user.Id, run.ID, false, doneAt)
		require.NoError(t, err)
		requireGachaWireEqual(t, finished, again)
		require.Equal(t, 5, gachaState(t, user.Id, doneAt).Girls[id].Star)
	})
	t.Run("world_ticket_replay_week_close_top20_and_permanent_prizes", func(t *testing.T) {
		zone := time.FixedZone("Beijing", 8*3600)
		monday := time.Date(2028, 1, 3, 0, 0, 0, 0, zone)
		closeAt, next := monday.AddDate(0, 0, 5), monday.AddDate(0, 0, 7)
		user := gachaVeteran(t, monday)
		state := gachaState(t, user.Id, monday)
		state.Token, state.Gold, state.Progression.Permits = 5000, 5000, 5000
		seedGachaState(t, user.Id, state)
		tables := []any{&model.GachaWorldEntry{}, &model.GachaWorldSeason{}}
		require.NoError(t, model.DB.Migrator().DropTable(tables...))
		require.NoError(t, model.DB.AutoMigrate(tables...))
		recorder := &gachaSchemaRecorder{}
		require.NoError(t, model.DB.Session(&gorm.Session{Logger: recorder}).AutoMigrate(tables...))
		require.Empty(t, recorder.ddl)
		view, err := model.GetGachaWorld(user.Id, monday)
		require.NoError(t, err)
		require.True(t, view.Open)
		require.Empty(t, view.Board)
		require.Equal(t, monday.Format("2006-01-02"), view.SeasonKey)
		pinned := view.GachaWorldSeason
		pinned.Hero, pinned.Edition = "c03", 1
		if pinned.Hero == view.Hero {
			pinned.Hero = "c15"
		}
		require.NoError(t, model.DB.Create(&pinned).Error)
		view, err = model.GetGachaWorld(user.Id, monday)
		require.NoError(t, err)
		require.Equal(t, pinned.Hero, view.Hero)
		command := func(action string, count int) model.GachaActionIntent {
			intent := model.GachaActionIntent{Action: action, RequestID: uuid.NewString(), ItemID: &view.SeasonKey}
			if count != 0 {
				intent.Count = &count
			}
			return intent
		}
		draw := command("world_pull", 10)
		_, err = model.ApplyGachaAction(user.Id, draw, monday)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		state.Mats["limited_ticket"] = 60
		seedGachaState(t, user.Id, state)
		callback := "world-rollback-" + uuid.NewString()
		failure := errors.New("isolated receipt failure")
		require.NoError(t, model.DB.Callback().Create().Before("gorm:create").Register(callback, func(tx *gorm.DB) {
			if action, ok := tx.Statement.Dest.(*model.GachaAction); ok && action.RequestID == draw.RequestID {
				tx.AddError(failure)
			}
		}))
		_, err = model.ApplyGachaAction(user.Id, draw, monday)
		require.NoError(t, model.DB.Callback().Create().Remove(callback))
		require.ErrorIs(t, err, failure)
		require.Equal(t, 60, gachaState(t, user.Id, monday).Mats["limited_ticket"])
		empty, err := model.GetGachaWorld(user.Id, monday)
		require.NoError(t, err)
		require.Empty(t, empty.Board)
		type attempt struct {
			out *model.GachaActionResult
			err error
		}
		start, replies := make(chan struct{}), make(chan attempt, 2)
		for range 2 {
			go func() {
				<-start
				out, err := model.ApplyGachaAction(user.Id, draw, monday)
				replies <- attempt{out, err}
			}()
		}
		close(start)
		first, second := <-replies, <-replies
		require.NoError(t, first.err)
		require.NoError(t, second.err)
		requireGachaWireEqual(t, first.out, second.out)
		result := first.out
		require.Len(t, result.Drops, 10)
		require.Equal(t, 50, result.Save.Mats["limited_ticket"])
		require.Equal(t, 5000, result.Save.Token)
		require.Equal(t, 5000, result.Save.Gold)
		require.Equal(t, 5000, result.Save.Progression.Permits)
		retry, err := model.ApplyGachaAction(user.Id, draw, monday)
		require.NoError(t, err)
		requireGachaWireEqual(t, result, retry)
		reused := command("world_pull", 1)
		reused.RequestID = draw.RequestID
		_, err = model.ApplyGachaAction(user.Id, reused, monday)
		require.ErrorIs(t, err, model.ErrGachaReplay)
		latest := result
		for range 5 {
			latest, err = model.ApplyGachaAction(user.Id, command("world_pull", 10), monday)
			require.NoError(t, err)
		}
		require.Zero(t, latest.Save.Mats["limited_ticket"])
		low := 0
		for index := range 20 {
			rival := gachaUserAtLevel(t, monday, 42)
			points := 51
			if index < 2 {
				points = 70 - index
			}
			row := model.GachaWorldEntry{SeasonKey: view.SeasonKey, UserID: rival.Id, Hero: view.Hero, Name: fmt.Sprintf("航海员 %02d", index), Points: points, ReachedAt: monday.UnixMilli()}
			require.NoError(t, model.DB.Create(&row).Error)
			low = rival.Id
		}
		live, err := model.GetGachaWorld(user.Id, closeAt.Add(-time.Minute))
		require.NoError(t, err)
		require.Len(t, live.Board, 20)
		require.True(t, live.Board[2].Self)
		require.Equal(t, pinned.Hero, live.Hero)
		require.Equal(t, pinned.Edition, live.Edition)
		require.Equal(t, 60, live.Me.Points)
		_, err = model.ApplyGachaAction(user.Id, command("world_rank", 0), closeAt.Add(-time.Minute))
		require.ErrorIs(t, err, model.ErrGachaWorldReward)
		continued, err := model.ApplyGachaAction(user.Id, draw, closeAt)
		require.NoError(t, err)
		requireGachaSlimReceiptReplayEqual(t, result, continued)
		require.Zero(t, continued.Save.Mats["limited_ticket"])
		_, err = model.ApplyGachaAction(user.Id, command("world_pull", 1), closeAt)
		require.ErrorIs(t, err, model.ErrGachaWorldClosed)
		closed, err := model.GetGachaWorld(user.Id, closeAt)
		require.NoError(t, err)
		require.False(t, closed.Open)
		require.True(t, closed.Settled)
		require.Equal(t, 3, closed.Me.FinalRank)
		require.Equal(t, 15, closed.Me.PrizeShards)
		require.NoError(t, model.SettleGachaWorld(context.Background(), closeAt))
		_, err = model.ApplyGachaAction(low, command("world_rank", 0), closeAt)
		require.ErrorIs(t, err, model.ErrGachaWorldReward)
		rolled, err := model.GetGachaWorld(user.Id, next)
		require.NoError(t, err)
		require.Len(t, rolled.Unclaimed, 1)
		require.NotEqual(t, view.SeasonKey, rolled.SeasonKey)
		require.Empty(t, rolled.Board)
		require.Equal(t, closed.Board, rolled.PreviousBoard)
		var before int
		if own := latest.Save.Girls[view.Hero]; own != nil {
			before = own.Shards
		}
		for _, claim := range []model.GachaActionIntent{command("world_chest", 3), command("world_chest", 8), command("world_chest", 16), command("world_chest", 30), command("world_chest", 50), command("world_rank", 0)} {
			paid, err := model.ApplyGachaAction(user.Id, claim, next)
			require.NoError(t, err)
			again, err := model.ApplyGachaAction(user.Id, claim, next)
			require.NoError(t, err)
			requireGachaWireEqual(t, paid, again)
			claim.RequestID = uuid.NewString()
			_, err = model.ApplyGachaAction(user.Id, claim, next)
			require.ErrorIs(t, err, model.ErrGachaWorldReward)
		}
		state = gachaState(t, user.Id, next)
		require.Equal(t, before+2+3+5+7+10+15, state.Girls[view.Hero].Shards)
		require.Equal(t, 6, state.Mats["limited_ticket"])
		rolled, err = model.GetGachaWorld(user.Id, next)
		require.NoError(t, err)
		require.Empty(t, rolled.Unclaimed)
		_, err = model.ApplyGachaAction(user.Id, command("world_pull", 1), next)
		require.ErrorIs(t, err, model.ErrGachaWorldClosed)
	})
	t.Run("world_live_minimum_applies_to_open_editions_and_settlement_without_blocking_chests", func(t *testing.T) {
		for _, edition := range []int{1, 2} {
			t.Run(fmt.Sprintf("edition_%d", edition), func(t *testing.T) {
				monday := time.Date(2030, 2, 4, 0, 0, 0, 0, time.FixedZone("Beijing", 8*3600)).AddDate(0, 0, 7*(edition-1))
				closeAt := monday.AddDate(0, 0, 5)
				hero := "c03"
				if edition == 2 {
					hero = "xs039"
				}
				season := model.GachaWorldSeason{SeasonKey: monday.Format("2006-01-02"), Edition: edition, Hero: hero, ClosesAt: closeAt.UnixMilli()}
				require.NoError(t, model.DB.Create(&season).Error)
				users := map[int]model.User{}
				for _, points := range []int{0, 49, 50, 51} {
					user := gachaVeteran(t, monday)
					gachaState(t, user.Id, monday)
					users[points] = user
					entry := model.GachaWorldEntry{SeasonKey: season.SeasonKey, UserID: user.Id, Hero: hero, Edition: edition, Name: fmt.Sprintf("门槛 %d", points), Points: points, ReachedAt: monday.Add(2 * time.Second).UnixMilli()}
					require.NoError(t, model.DB.Create(&entry).Error)
				}
				// Created later but reaching the tied score first must outrank
				// the earlier user ID; equal timestamps then use the user ID.
				ties := make([]model.User, 2)
				for index := range ties {
					ties[index] = gachaVeteran(t, monday)
					gachaState(t, ties[index].Id, monday)
					entry := model.GachaWorldEntry{SeasonKey: season.SeasonKey, UserID: ties[index].Id, Hero: hero, Edition: edition, Name: fmt.Sprintf("先到 %d", index), Points: 51, ReachedAt: monday.Add(time.Second).UnixMilli()}
					require.NoError(t, model.DB.Create(&entry).Error)
				}
				view, err := model.GetGachaWorld(users[50].Id, monday.Add(3*time.Second))
				require.NoError(t, err)
				require.Equal(t, edition, view.Edition, "live eligibility must not migrate the pinned reward edition")
				require.Equal(t, 51, view.RankMinPoints)
				require.Equal(t, 50, view.Me.Points)
				require.Len(t, view.Board, 3)
				require.Equal(t, []string{"先到 0", "先到 1", "门槛 51"}, []string{view.Board[0].Name, view.Board[1].Name, view.Board[2].Name})
				for _, standing := range view.Board {
					require.Equal(t, 51, standing.Points)
					require.False(t, standing.Self)
				}
				count := 50
				chest := model.GachaActionIntent{Action: "world_chest", ItemID: &season.SeasonKey, Count: &count, RequestID: uuid.NewString()}
				paid, err := model.ApplyGachaAction(users[50].Id, chest, monday.Add(3*time.Second))
				require.NoError(t, err)
				wantChest := 10
				if edition == 2 {
					wantChest = 20
				}
				require.Equal(t, wantChest, paid.Save.Girls[hero].Shards, "50-point personal chest remains claimable while absent from the ranking")
				replay, err := model.ApplyGachaAction(users[50].Id, chest, monday.Add(3*time.Second))
				require.NoError(t, err)
				requireGachaWireEqual(t, paid, replay)

				crosser := gachaVeteran(t, monday)
				state := gachaState(t, crosser.Id, monday)
				state.Mats["limited_ticket"] = 1
				seedGachaState(t, crosser.Id, state)
				entry := model.GachaWorldEntry{SeasonKey: season.SeasonKey, UserID: crosser.Id, Hero: hero, Edition: edition, Name: "刚过门槛", Points: 50, ReachedAt: monday.UnixMilli()}
				require.NoError(t, model.DB.Create(&entry).Error)
				count = 1
				draw := model.GachaActionIntent{Action: "world_pull", ItemID: &season.SeasonKey, Count: &count, RequestID: uuid.NewString()}
				pulled, err := model.ApplyGachaAction(crosser.Id, draw, monday.Add(4*time.Second))
				require.NoError(t, err)
				replay, err = model.ApplyGachaAction(crosser.Id, draw, monday.Add(4*time.Second))
				require.NoError(t, err)
				requireGachaWireEqual(t, pulled, replay)
				crossed, err := model.GetGachaWorld(crosser.Id, monday.Add(5*time.Second))
				require.NoError(t, err)
				require.Equal(t, 51, crossed.Me.Points)
				require.Len(t, crossed.Board, 4)
				require.True(t, crossed.Board[3].Self, "50 to 51 becomes eligible immediately, without waiting for another week")
				premature := model.GachaActionIntent{Action: "world_rank", ItemID: &season.SeasonKey, RequestID: uuid.NewString()}
				_, err = model.ApplyGachaAction(crosser.Id, premature, monday.Add(5*time.Second))
				require.ErrorIs(t, err, model.ErrGachaWorldReward)

				require.NoError(t, model.SettleGachaWorld(context.Background(), closeAt))
				require.NoError(t, model.SettleGachaWorld(context.Background(), closeAt))
				for _, points := range []int{0, 49, 50} {
					user := users[points]
					closed, err := model.GetGachaWorld(user.Id, closeAt)
					require.NoError(t, err)
					require.True(t, closed.Settled)
					require.Len(t, closed.Board, 4)
					require.Zero(t, closed.Me.FinalRank)
					require.Zero(t, closed.Me.PrizeShards)
					before := gachaState(t, user.Id, closeAt)
					_, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{Action: "world_rank", ItemID: &season.SeasonKey, RequestID: uuid.NewString()}, closeAt)
					require.ErrorIs(t, err, model.ErrGachaWorldReward)
					require.Equal(t, before, gachaState(t, user.Id, closeAt), "ineligible claims do not change any player resources")
				}
				for index, user := range []model.User{ties[0], ties[1], users[51], crosser} {
					closed, err := model.GetGachaWorld(user.Id, closeAt)
					require.NoError(t, err)
					require.Equal(t, index+1, closed.Me.FinalRank)
					require.Positive(t, closed.Me.PrizeShards)
					before := gachaState(t, user.Id, closeAt)
					beforeShards := 0
					if own := before.Girls[hero]; own != nil {
						beforeShards = own.Shards
					}
					claim := model.GachaActionIntent{Action: "world_rank", ItemID: &season.SeasonKey, RequestID: uuid.NewString()}
					paid, err := model.ApplyGachaAction(user.Id, claim, closeAt)
					require.NoError(t, err)
					require.Equal(t, beforeShards+closed.Me.PrizeShards, paid.Save.Girls[hero].Shards)
					replay, err := model.ApplyGachaAction(user.Id, claim, closeAt)
					require.NoError(t, err)
					requireGachaWireEqual(t, paid, replay)
					claim.RequestID = uuid.NewString()
					_, err = model.ApplyGachaAction(user.Id, claim, closeAt)
					require.ErrorIs(t, err, model.ErrGachaWorldReward)
				}
			})
		}
	})
	t.Run("world_settled_low_score_history_keeps_recorded_prizes", func(t *testing.T) {
		for _, edition := range []int{1, 2} {
			t.Run(fmt.Sprintf("edition_%d", edition), func(t *testing.T) {
				monday := time.Date(2030, 3, 4, 0, 0, 0, 0, time.FixedZone("Beijing", 8*3600)).AddDate(0, 0, 7*(edition-1))
				now := monday.AddDate(0, 0, 7)
				hero, prize := "c03", 40
				if edition == 2 {
					hero, prize = "xs039", 80
				}
				user := gachaVeteran(t, now)
				state := gachaState(t, user.Id, now)
				state.Girls[hero] = &model.GachaOwnedGirl{Shards: 9}
				seedGachaState(t, user.Id, state)
				season := model.GachaWorldSeason{SeasonKey: monday.Format("2006-01-02"), Edition: edition, Hero: hero, ClosesAt: monday.AddDate(0, 0, 5).UnixMilli(), Settled: true}
				entry := model.GachaWorldEntry{SeasonKey: season.SeasonKey, UserID: user.Id, Hero: hero, Edition: edition, Name: "历史获奖者", Points: 50, ReachedAt: monday.UnixMilli(), FinalRank: 1, PrizeShards: prize, ChestMask: 31, Pending: true}
				require.NoError(t, model.DB.Create(&season).Error)
				require.NoError(t, model.DB.Create(&entry).Error)
				view, err := model.GetGachaWorld(user.Id, now)
				require.NoError(t, err)
				require.NotNil(t, view.Previous)
				require.Equal(t, season.SeasonKey, view.Previous.SeasonKey)
				require.Len(t, view.PreviousBoard, 1)
				require.Equal(t, 50, view.PreviousBoard[0].Points)
				require.Equal(t, prize, view.PreviousBoard[0].Shards)
				require.Len(t, view.Unclaimed, 1)
				require.Equal(t, edition, view.Unclaimed[0].Edition)
				claim := model.GachaActionIntent{Action: "world_rank", ItemID: &season.SeasonKey, RequestID: uuid.NewString()}
				paid, err := model.ApplyGachaAction(user.Id, claim, now)
				require.NoError(t, err)
				require.Equal(t, 9+prize, paid.Save.Girls[hero].Shards)
				replay, err := model.ApplyGachaAction(user.Id, claim, now)
				require.NoError(t, err)
				requireGachaWireEqual(t, paid, replay)
				claim.RequestID = uuid.NewString()
				_, err = model.ApplyGachaAction(user.Id, claim, now)
				require.ErrorIs(t, err, model.ErrGachaWorldReward)
				require.NoError(t, model.SettleGachaWorld(context.Background(), now))
				again, err := model.GetGachaWorld(user.Id, now)
				require.NoError(t, err)
				require.Empty(t, again.Unclaimed)
				require.Equal(t, view.PreviousBoard, again.PreviousBoard)
				require.Equal(t, 9+prize, gachaState(t, user.Id, now).Girls[hero].Shards)
			})
		}
	})
}
