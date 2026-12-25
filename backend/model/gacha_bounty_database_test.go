package model_test

import (
	"context"
	"fmt"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func bountyTestEnroll(t *testing.T, n int, at time.Time) ([]int, []string) {
	t.Helper()
	ids := []string{}
	for i := 1; i <= 18; i++ {
		ids = append(ids, fmt.Sprintf("c%02d", i))
	}
	users := []int{}
	for i := 0; i < n; i++ {
		user := gachaVeteran(t, at)
		s := gachaState(t, user.Id, at)
		for _, id := range ids {
			s.Girls[id] = &model.GachaOwnedGirl{Star: 5, Level: 1}
		}
		seedGachaState(t, user.Id, s)
		out, err := model.ApplyGachaAction(user.Id, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "bounty_save", Choice: ptrTo(at.Format("2006-01-02") + ":0"), Count: ptrTo(0), Squad: &ids}, at)
		require.NoError(t, err)
		require.Equal(t, 1, out.Save.Daily.CaptainLog.Progress["bounty"])
		users = append(users, user.Id)
	}
	return users, ids
}

// Runs inside the existing real SQLite/MySQL/PostgreSQL host matrix.
func runGachaBountyMatrix(t *testing.T, now time.Time) {
	local := now.In(time.FixedZone("CST", 8*3600))
	base := time.Date(local.Year(), local.Month(), local.Day(), 19, 0, 0, 0, local.Location()).AddDate(0, 0, 40)
	t.Run("bounty_off_rotation_shards_are_unavailable", func(t *testing.T) {
		user := gachaVeteran(t, now)
		s := gachaState(t, user.Id, base)
		s.Mats["bounty_coin"] = 5000
		seedGachaState(t, user.Id, s)
		shop, err := model.GetGachaBounty(user.Id, base)
		require.NoError(t, err)
		upcoming, err := model.GetGachaBounty(gachaVeteran(t, now).Id, base.Add(7*24*time.Hour))
		require.NoError(t, err)
		listed := map[string]bool{}
		for _, offer := range shop.Offers {
			listed[offer.ID] = true
		}
		for _, offer := range upcoming.Offers {
			if listed[offer.ID] {
				continue
			}
			intent := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "bounty_shop", Choice: ptrTo(base.Format("2006-01-02")), Count: ptrTo(1), ItemID: ptrTo(offer.ID)}
			_, err = model.ApplyGachaAction(user.Id, intent, base)
			require.ErrorIs(t, err, model.ErrGachaIntent)
			require.Equal(t, 5000, gachaState(t, user.Id, base).Mats["bounty_coin"])
			return
		}
		t.Fatal("expected a different weekly selection")
	})
	t.Run("bounty_choice_chest_purchase_is_atomic_and_idempotent", func(t *testing.T) {
		user := gachaVeteran(t, now)
		s := gachaState(t, user.Id, base)
		s.Mats["bounty_coin"] = 3000
		s.Mats["gem_choice_chest_purple"] = 0
		seedGachaState(t, user.Id, s)
		intent := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "bounty_shop", Choice: ptrTo(base.Format("2006-01-02")), Count: ptrTo(1), ItemID: ptrTo("bounty_gem_purple")}
		first, err := model.ApplyGachaAction(user.Id, intent, base)
		require.NoError(t, err)
		require.Zero(t, first.Save.Mats["bounty_coin"])
		require.Equal(t, 1, first.Save.Mats["gem_choice_chest_purple"])
		again, err := model.ApplyGachaAction(user.Id, intent, base)
		require.NoError(t, err)
		require.Equal(t, first.Save.Mats, again.Save.Mats)
		intent.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(user.Id, intent, base)
		require.ErrorIs(t, err, model.ErrGachaShopLimit)
		intent.RequestID, intent.ItemID = uuid.NewString(), ptrTo("bounty_gem_red")
		_, err = model.ApplyGachaAction(user.Id, intent, base)
		require.ErrorIs(t, err, model.ErrGachaFunds)
		after := gachaState(t, user.Id, base)
		require.Zero(t, after.Mats["bounty_coin"])
		require.Equal(t, 1, after.Mats["gem_choice_chest_purple"])
		require.Zero(t, after.Mats["gem_choice_chest_red"])
	})
	for index, n := range []int{0, 1, 2, 5, 8} {
		t.Run(fmt.Sprintf("bounty_offline_knockout_%d", n), func(t *testing.T) {
			at := base.AddDate(0, 0, index)
			day := at.Format("2006-01-02")
			users, _ := bountyTestEnroll(t, max(n, 1), at)
			if n == 0 {
				_, err := model.ApplyGachaAction(users[0], model.GachaActionIntent{RequestID: uuid.NewString(), Action: "bounty_cancel", Choice: ptrTo(day + ":0"), Count: ptrTo(1)}, at)
				require.NoError(t, err)
			}
			// No page request advances any round; the offline worker does all of it.
			require.NoError(t, model.SettleGachaCompetitions(context.Background(), at.Add(2*time.Hour)))
			var d model.GachaBountyDay
			require.NoError(t, model.DB.First(&d, "day = ?", day).Error)
			require.Equal(t, "settled", d.Status)
			entries := []model.GachaBountyEntry{}
			require.NoError(t, model.DB.Where("day = ?", day).Find(&entries).Error)
			require.Len(t, entries, n)
			champions := 0
			byID := map[int]model.GachaBountyEntry{}
			for _, e := range entries {
				byID[e.UserID] = e
				require.Positive(t, e.Rank)
				if e.Status == "champion" {
					champions++
					require.Equal(t, 1, e.Rank)
				} else {
					require.Equal(t, "eliminated", e.Status)
					require.Positive(t, e.EliminatedAt)
				}
			}
			require.Equal(t, min(n, 1), champions)
			matches := []model.GachaBountyMatch{}
			require.NoError(t, model.DB.Where("day = ?", day).Order("round ASC, left_id ASC").Find(&matches).Error)
			played := 0
			outsider := gachaVeteran(t, now)
			for _, m := range matches {
				require.Equal(t, int64(30000), m.StartAt-m.LockAt)
				for _, id := range []int{m.LeftID, m.RightID} {
					if id == 0 {
						continue
					}
					e := byID[id]
					require.True(t, e.Status == "champion" || m.Round <= e.Round, "a loser must never be drawn again")
				}
				if m.Status == "bye" {
					require.Zero(t, m.RightID)
					continue
				}
				played++
				require.Equal(t, "played", m.Status)
				require.Equal(t, 2, max(m.LeftScore, m.RightScore))
				require.Contains(t, []int{2, 3}, m.LeftScore+m.RightScore)
				replay, err := model.GetGachaBountyReplay(m.LeftID, day, m.Round, 1)
				require.NoError(t, err)
				require.NotEmpty(t, replay.Report.Events)
				rightReplay, err := model.GetGachaBountyReplay(m.RightID, day, m.Round, 1)
				require.NoError(t, err)
				require.Equal(t, replay, rightReplay)
				_, err = model.GetGachaBountyReplay(outsider.Id, day, m.Round, 1)
				require.Error(t, err)
				if m.LeftScore+m.RightScore == 2 {
					_, err = model.GetGachaBountyReplay(m.LeftID, day, m.Round, 3)
					require.Error(t, err)
				}
			}
			require.Equal(t, max(0, n-1), played)
			var mails int64
			require.NoError(t, model.DB.Model(&model.GachaCompetitionMail{}).Where("id = ?", "bounty:"+day).Count(&mails).Error)
			require.Equal(t, int64(n), mails)
			require.NoError(t, model.SettleGachaCompetitions(context.Background(), at.Add(3*time.Hour)))
			after := []model.GachaBountyMatch{}
			require.NoError(t, model.DB.Where("day = ?", day).Order("round ASC, left_id ASC").Find(&after).Error)
			require.Equal(t, matches, after, "retry preserves original reports")
			require.NoError(t, model.DB.Model(&model.GachaCompetitionMail{}).Where("id = ?", "bounty:"+day).Count(&mails).Error)
			require.Equal(t, int64(n), mails)
			view, err := model.GetGachaBounty(users[0], at.AddDate(0, 0, 1))
			require.NoError(t, err)
			for _, m := range view.History {
				require.True(t, m.LeftID == users[0] || m.RightID == users[0])
			}
			if n > 0 {
				require.NotEmpty(t, view.History, "previous-day rounds remain accessible")
				require.Equal(t, day, view.BoardDay, "the finished board survives rollover")
				require.Len(t, view.Board, n)
				for _, entry := range view.Board {
					require.Equal(t, day, entry.Day)
				}
			}
		})
	}
	t.Run("bounty_lock_cas_round_and_frozen_reports", func(t *testing.T) {
		at := base.AddDate(0, 0, 7)
		day := at.Format("2006-01-02")
		users, ids := bountyTestEnroll(t, 4, at)
		start := at.Add(time.Hour)
		view, err := model.GetGachaBounty(users[0], at.Add(30*time.Minute))
		require.NoError(t, err)
		require.Equal(t, 1, view.Day.Round)
		require.True(t, view.CanEdit)
		version, choice := view.Me.Version, view.IntentChoice
		var wg sync.WaitGroup
		accepted := make(chan model.GachaActionIntent, 2)
		for range 2 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				in := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "bounty_save", Choice: &choice, Count: &version, Squad: &ids}
				if _, err := model.ApplyGachaAction(users[0], in, start.Add(-30*time.Second-time.Millisecond)); err == nil {
					accepted <- in
				}
			}()
		}
		wg.Wait()
		close(accepted)
		require.Len(t, accepted, 1)
		in := <-accepted
		// A receipt can be replayed after locking but a new UUID cannot change it.
		_, err = model.ApplyGachaAction(users[0], in, start.Add(-30*time.Second))
		require.NoError(t, err)
		view, err = model.GetGachaBounty(users[0], start.Add(-30*time.Second))
		require.NoError(t, err)
		require.False(t, view.CanEdit)
		in.RequestID = uuid.NewString()
		in.Count = ptrTo(view.Me.Version)
		_, err = model.ApplyGachaAction(users[0], in, start.Add(-30*time.Second))
		require.ErrorIs(t, err, model.ErrGachaBounty)
		var frozen model.GachaBountyMatch
		require.NoError(t, model.DB.First(&frozen, "day = ? AND round = ? AND (left_id = ? OR right_id = ?)", day, 1, users[0], users[0]).Error)
		view, err = model.GetGachaBounty(users[0], start)
		require.NoError(t, err)
		require.Equal(t, 2, view.Day.Round)
		require.Equal(t, base.AddDate(0, 0, 4).Format("2006-01-02"), view.BoardDay, "partial results keep the previous board")
		require.Len(t, view.Board, 8)
		var winner model.GachaBountyEntry
		require.NoError(t, model.DB.First(&winner, "day = ? AND status = ?", day, "active").Error)
		stale := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "bounty_save", Choice: ptrTo(day + ":1"), Count: ptrTo(winner.Version), Squad: &ids}
		_, err = model.ApplyGachaAction(winner.UserID, stale, start)
		require.ErrorIs(t, err, model.ErrGachaBounty)
		stale.RequestID = uuid.NewString()
		stale.Choice = ptrTo(day + ":2")
		reordered := append(slices.Clone(ids[12:]), ids[:12]...)
		stale.Squad = &reordered
		_, err = model.ApplyGachaAction(winner.UserID, stale, start)
		require.NoError(t, err)
		var after model.GachaBountyMatch
		require.NoError(t, model.DB.First(&after, "day = ? AND round = ? AND left_id = ?", day, 1, frozen.LeftID).Error)
		require.Equal(t, frozen.LeftTeams, after.LeftTeams)
		require.Equal(t, frozen.RightTeams, after.RightTeams)
		var loser model.GachaBountyEntry
		require.NoError(t, model.DB.First(&loser, "day = ? AND status = ?", day, "eliminated").Error)
		stale.RequestID = uuid.NewString()
		stale.Count = ptrTo(loser.Version)
		_, err = model.ApplyGachaAction(loser.UserID, stale, start)
		require.ErrorIs(t, err, model.ErrGachaBounty)
		require.NoError(t, model.SettleGachaCompetitions(context.Background(), start.Add(time.Hour)))
		var final model.GachaBountyEntry
		require.NoError(t, model.DB.First(&final, "day = ? AND user_id = ?", day, loser.UserID).Error)
		require.Equal(t, loser.Rank, final.Rank)
		require.Equal(t, 3, final.Rank)
	})
	t.Run("bounty_waits_for_final_before_awards", func(t *testing.T) {
		at := base.AddDate(0, 0, 9)
		day := at.Format("2006-01-02")
		bountyTestEnroll(t, 8, at)
		require.NoError(t, model.DB.Model(&model.GachaBountyDay{}).Where("day = ?", day).Update("wait_seconds", 3600).Error)
		require.NoError(t, model.SettleGachaCompetitions(context.Background(), at.Add(2*time.Hour)))
		var count int64
		require.NoError(t, model.DB.Model(&model.GachaCompetitionMail{}).Where("id = ?", "bounty:"+day).Count(&count).Error)
		require.Zero(t, count)
		require.NoError(t, model.SettleGachaCompetitions(context.Background(), at.Add(3*time.Hour)))
		require.NoError(t, model.DB.Model(&model.GachaCompetitionMail{}).Where("id = ?", "bounty:"+day).Count(&count).Error)
		require.Equal(t, int64(8), count)
	})
	t.Run("bounty_prunes_older_than_seven_days_and_abnormal_records", func(t *testing.T) {
		oldAt := base.AddDate(0, 0, 12)
		oldDay := oldAt.Format("2006-01-02")
		users, _ := bountyTestEnroll(t, 2, oldAt)
		require.NoError(t, model.SettleGachaCompetitions(context.Background(), oldAt.Add(2*time.Hour)))

		recentAt := oldAt.AddDate(0, 0, 8)
		recentDay := recentAt.Format("2006-01-02")
		bountyTestEnroll(t, 2, recentAt)
		require.NoError(t, model.SettleGachaCompetitions(context.Background(), recentAt.Add(2*time.Hour)))

		// Inject abnormal match and day rows to verify automatic cleanup.
		abnormalDay := recentAt.AddDate(0, 0, -2).Format("2006-01-02")
		require.NoError(t, model.DB.Create(&model.GachaBountyDay{Day: abnormalDay, Status: "broken", Round: 99, WaitSeconds: 0}).Error)
		require.NoError(t, model.DB.Create(&model.GachaBountyMatch{Day: recentDay, Round: 9, LeftID: users[0], RightID: users[1], Status: "played", LeftScore: 1, RightScore: 1, LeftTeams: "[]", RightTeams: "[]", Reports: "[]"}).Error)

		_, err := model.GetGachaBounty(users[0], recentAt.Add(3*time.Hour))
		require.NoError(t, err)

		var oldMatches, oldDays, abnormalDayCount, abnormalMatchCount int64
		require.NoError(t, model.DB.Model(&model.GachaBountyMatch{}).Where("day = ?", oldDay).Count(&oldMatches).Error)
		require.Zero(t, oldMatches)
		require.NoError(t, model.DB.Model(&model.GachaBountyDay{}).Where("day = ?", oldDay).Count(&oldDays).Error)
		require.Zero(t, oldDays)
		require.NoError(t, model.DB.Model(&model.GachaBountyDay{}).Where("day = ?", abnormalDay).Count(&abnormalDayCount).Error)
		require.Zero(t, abnormalDayCount)
		require.NoError(t, model.DB.Model(&model.GachaBountyMatch{}).Where("day = ? AND round = ?", recentDay, 9).Count(&abnormalMatchCount).Error)
		require.Zero(t, abnormalMatchCount)
	})
}
