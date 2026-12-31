package model

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestBountyThreeFullUniqueSquads(t *testing.T) {
	s, now := dispatchTestState(t)
	ids := []string{}
	for _, g := range gachaCatalog.Girls {
		if len(ids) == 18 {
			break
		}
		ids = append(ids, g.ID)
		s.Girls[g.ID] = &GachaOwnedGirl{Star: gachaInitialStars(&g), Level: 1}
	}
	teams, err := bountyTeams(s, ids)
	require.NoError(t, err)
	require.Len(t, teams, 3)
	for i, team := range teams {
		require.Equal(t, ids[i*6:(i+1)*6], team.Squad)
	}
	_, err = bountyTeams(s, ids[:17])
	require.Error(t, err)
	ids[17] = ids[0]
	_, err = bountyTeams(s, ids)
	require.Error(t, err)
	cutoff, start, settlement := bountyTimes(gachaDay(now))
	require.Equal(t, 19, cutoff.Hour())
	require.Equal(t, 30, cutoff.Minute())
	require.Equal(t, 30*time.Minute, start.Sub(cutoff))
	require.Equal(t, time.Hour, settlement.Sub(start))
}

func TestBountyShopExcludesWorldAndDedicatedShops(t *testing.T) {
	now := time.Date(2026, 12, 7, 0, 0, 0, 0, gameZone)
	offers := bountyOffers(now)
	require.Len(t, offers, 12)
	require.Equal(t, offers, bountyOffers(now.Add(7*24*time.Hour-time.Second)))
	require.NotEqual(t, offers, bountyOffers(now.Add(7*24*time.Hour)))
	require.NotEmpty(t, offers)
	chests := map[string]int{"gem_choice_chest_purple": 3000, "gem_choice_chest_gold": 8000, "gem_choice_chest_orange": 12000, "gem_choice_chest_red": 30000, "chip_choice_chest_orange": 12000, "chip_choice_chest_red": 30000}
	qualities := map[string]bool{}
	for _, offer := range offers {
		if !strings.HasPrefix(offer.Resource, "shard:") {
			require.Equal(t, chests[offer.Resource], offer.Price)
			require.NotNil(t, gachaItems.Items[offer.Resource].ChoiceChest)
			require.Equal(t, 1, offer.Amount)
			delete(chests, offer.Resource)
			continue
		}
		girl := gachaGirl(strings.TrimPrefix(offer.Resource, "shard:"))
		require.NotNil(t, girl)
		require.False(t, gachaCardHasSource(girl, "world"))
		require.NotEmpty(t, bountyShardSource(girl))
		require.NotContains(t, []string{"c04", "c07"}, girl.ID)
		qualities[girl.Rarity] = true
		require.Positive(t, offer.Price)
		require.Positive(t, offer.Limit)
	}
	require.Empty(t, chests)
	require.Len(t, qualities, 6)
	require.Equal(t, 1000, gachaBountyRewards[0].Coins)
	for n := 1; n < len(gachaBountyRewards); n++ {
		require.Less(t, gachaBountyRewards[n].Coins, gachaBountyRewards[n-1].Coins)
	}
}

func TestCompetitionReportPreservesDeterministicOutcome(t *testing.T) {
	s, _ := dispatchTestState(t)
	s.Squad = []string{"c01", "c08"}
	left, right := adventureDefense(s), adventureDefense(s)
	a, _, _, err := fightGachaCompetition(&left, &right, nil, nil, dispatchRNG(82))
	require.NoError(t, err)
	b, _, _, err := fightGachaCompetition(&left, &right, nil, nil, dispatchRNG(82))
	require.NoError(t, err)
	require.Equal(t, a, b)
	require.Equal(t, a.LeftWin, a.Report.Win)
	require.NotEmpty(t, a.Report.Events)
	require.NotEmpty(t, a.Decision)
	for i, event := range a.Report.Events {
		require.Equal(t, i+1, event.Seq)
	}
}

func TestBountyLockBoundaryAndEliminatedState(t *testing.T) {
	_, start, _ := bountyTimes("2026-12-05")
	for round := 1; round <= 3; round++ {
		at := start.Add(time.Duration(round-1) * 5 * time.Minute)
		d := GachaBountyDay{Day: "2026-12-05", Status: "preparing", Round: round, StartAt: at.UnixMilli(), LockAt: at.Add(-30 * time.Second).UnixMilli()}
		e := &GachaBountyEntry{Status: "active", Round: round}
		require.True(t, bountyCanEdit(d, e, at.Add(-30*time.Second-time.Millisecond)))
		require.False(t, bountyCanEdit(d, e, at.Add(-30*time.Second)))
		require.False(t, bountyCanEdit(d, e, at))
		e.Status = "eliminated"
		require.False(t, bountyCanEdit(d, e, at.Add(-time.Minute)))
		e.Status, e.Round = "active", round-1
		require.False(t, bountyCanEdit(d, e, at.Add(-time.Minute)))
		require.False(t, bountyCanEdit(d, nil, at.Add(-time.Minute)))
	}
}

func TestBountyDrawHasUniquePairsAndFairOddBye(t *testing.T) {
	for _, n := range []int{0, 1, 2, 3, 5, 8, 17} {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			d := GachaBountyDay{Day: "2026-12-05", Seed: 817, Round: 2}
			entries := []GachaBountyEntry{}
			for i := 1; i <= n; i++ {
				entries = append(entries, GachaBountyEntry{UserID: i, Byes: 1})
			}
			if n > 0 {
				entries[n-1].Byes = 0
			}
			matches := bountyDraw(d, entries)
			require.Equal(t, matches, bountyDraw(d, entries))
			require.Len(t, matches, (n+1)/2)
			seen := map[int]bool{}
			byes := 0
			for _, m := range matches {
				require.False(t, seen[m.LeftID])
				seen[m.LeftID] = true
				if m.RightID == 0 {
					byes++
					require.Equal(t, n, m.LeftID)
				} else {
					require.False(t, seen[m.RightID])
					seen[m.RightID] = true
				}
			}
			require.Equal(t, n%2, byes)
			require.Len(t, seen, n)
			for i, e := range entries {
				require.Equal(t, i+1, e.UserID, "draw must not reorder caller entries")
			}
		})
	}
}

func TestBountyIntentRequiresExplicitRoundAndForbidsManualStart(t *testing.T) {
	ids := make([]string, 18)
	count := 0
	for _, choice := range []string{"2026-12-05", "2026-12-05:-1", "2026-12-05:01", "2026-12-05:65", "2026-12-05:1:2"} {
		require.Error(t, validateGachaBountyIntent(GachaActionIntent{Action: "bounty_save", Choice: &choice, Count: &count, Squad: &ids}))
	}
	choice := "2026-12-05:2"
	require.NoError(t, validateGachaBountyIntent(GachaActionIntent{Action: "bounty_save", Choice: &choice, Count: &count, Squad: &ids}))
	require.Error(t, validateGachaBountyIntent(GachaActionIntent{Action: "bounty_start", Choice: &choice, Count: &count, Squad: &ids}))
}

func TestBountyBoutCapsRoundsAndRejectsUnavailableWorker(t *testing.T) {
	s, _ := dispatchTestState(t)
	s.Squad = []string{"c01", "c08"}
	left, right := adventureDefense(s), adventureDefense(s)
	bout, err := fightGachaBountyBout(&left, &right, dispatchRNG(82))
	require.NoError(t, err)
	require.NotNil(t, bout)
	require.NotNil(t, bout.Report)
	require.LessOrEqual(t, bout.Report.Rounds, gachaCompetitionRoundLimit)
	require.Equal(t, bout.LeftWin, bout.Report.Win)

	t.Setenv("PATH", t.TempDir())
	failed, err := fightGachaBountyBout(&left, &right, dispatchRNG(82))
	require.ErrorIs(t, err, ErrGachaBattleUnavailable)
	require.Nil(t, failed)
}

func TestBountyRetentionCutoffIsThreeDays(t *testing.T) {
	now := time.Date(2026, 12, 23, 20, 0, 0, 0, gameZone)
	require.Equal(t, "2026-12-21", bountyRetentionCutoffDay(now))
}

func TestBountyFreezeRetryAndCommit(t *testing.T) {
	runOnLockDecoupleDialects(t, func(t *testing.T, dialect string) {
		now := time.Date(2030, 5, 12, 21, 1, 0, 0, gameZone)
		day := GachaBountyDay{Day: gachaDay(now), Status: "open", Seed: 123}
		require.NoError(t, DB.Create(&day).Error)
		state, _ := dispatchTestState(t)
		ids := make([]string, 0, 18)
		for _, g := range gachaCatalog.Girls[:18] {
			ids = append(ids, g.ID)
			state.Girls[g.ID] = &GachaOwnedGirl{Star: gachaInitialStars(&g), Level: 1}
		}
		teams, err := bountyTeams(state, ids)
		require.NoError(t, err)
		raw, err := common.Marshal(teams)
		require.NoError(t, err)
		for _, id := range []int{101, 102} {
			entry := GachaBountyEntry{Day: day.Day, UserID: id, Version: 1, Teams: GachaDocument(raw), Status: "active"}
			require.NoError(t, DB.Create(&entry).Error)
		}
		applied := 0
		apply := func(tx *gorm.DB) error { applied++; return nil }
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		require.ErrorIs(t, gachaBountyTransactionWithContext(ctx, now, apply), context.Canceled)
		t.Run("worker unavailable", func(t *testing.T) {
			t.Setenv("PATH", t.TempDir())
			require.ErrorIs(t, gachaBountyTransaction(now, apply), ErrGachaBattleUnavailable)
		})
		require.Zero(t, applied)
		readMatch := func() GachaBountyMatch {
			var m GachaBountyMatch
			require.NoError(t, DB.Where("day = ?", day.Day).First(&m).Error)
			return m
		}
		locked := readMatch()
		require.Equal(t, "locked", locked.Status)
		require.Equal(t, "[]", string(locked.Reports))
		var count int64
		require.NoError(t, DB.Model(&GachaCompetitionMail{}).Count(&count).Error)
		require.Zero(t, count)

		// Separate transactions may take the gate between planning and commit.
		step := &bountyRoundStep{}
		advance := func(tx *gorm.DB) error { return settleGachaBounty(tx, now, step) }
		require.NoError(t, gachaTransaction(advance))
		require.NotNil(t, step.pending)
		require.NoError(t, simulateBountyRound(step.pending))
		original := step.pending
		defer original.release()
		// A poll between the end of simulation and the commit shares the
		// result, even if no new worker can start during this interval.
		t.Run("poll before commit", func(t *testing.T) {
			t.Setenv("PATH", t.TempDir())
			poll := &bountyRoundPlan{day: original.day, matches: slices.Clone(original.matches)}
			require.NoError(t, simulateBountyRound(poll))
			require.Same(t, original.flight, poll.flight)
			require.Same(t, &original.played[0], &poll.played[0])
		})
		expected := locked
		require.NoError(t, original.played[0].restore(&expected))
		corrupt := *original
		corrupt.played = slices.Clone(original.played)
		corrupt.played[0].packed = slices.Clone(original.played[0].packed)
		corrupt.played[0].packed[len(corrupt.played[0].packed)-1] ^= 1
		step = &bountyRoundStep{completed: &corrupt}
		require.ErrorIs(t, gachaTransaction(advance), ErrGachaBattleUnavailable)
		require.Equal(t, locked, readMatch())
		require.NoError(t, DB.Model(&GachaCompetitionMail{}).Count(&count).Error)
		require.Zero(t, count)
		step = &bountyRoundStep{completed: original}
		require.NoError(t, gachaTransaction(func(tx *gorm.DB) error {
			if _, err := lockGachaCompetition(tx, "bounty", now); err != nil {
				return err
			}
			return tx.Model(&locked).Update("left_version", 2).Error
		}))
		require.NoError(t, gachaTransaction(advance))
		require.NotNil(t, step.pending, "an obsolete worker result must be discarded")
		require.Equal(t, "locked", readMatch().Status)
		original.release()
		require.NoError(t, gachaBountyTransaction(now, apply))
		played := readMatch()
		_, inFlight := bountySimulations.Load(original.day)
		require.False(t, inFlight)
		require.Equal(t, "played", played.Status)
		require.Equal(t, 2, played.LeftVersion)
		require.JSONEq(t, string(expected.Reports), string(played.Reports))
		require.Equal(t, 2, max(played.LeftScore, played.RightScore))
		require.NotEqual(t, "[]", string(played.Reports))
		require.NoError(t, gachaBountyTransaction(now, apply))
		require.Equal(t, played, readMatch())
		require.NoError(t, DB.Model(&GachaCompetitionMail{}).Count(&count).Error)
		require.EqualValues(t, 2, count)
		require.NoError(t, DB.Model(&GachaBountyEntry{}).Where("wins = 1 AND status = ?", "champion").Count(&count).Error)
		require.EqualValues(t, 1, count)
		require.Equal(t, 2, applied)
	})
}
