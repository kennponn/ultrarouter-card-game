package model

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestGachaGuildSuccessionScores(t *testing.T) {
	midnight := time.Date(2030, 5, 15, 0, 0, 0, 0, gameZone)
	candidate := guildCandidate{id: 2, power: 100}
	candidate.bountyHistory([]GachaCompetitionMail{
		{ID: "bounty:2030-04-01", Rank: 1},
		{ID: "bounty:2030-05-11", Rank: 2},
		{ID: "bounty:2030-05-12", Rank: 1},
		{ID: "bounty:2030-05-13", Rank: 1},
		{ID: "bounty:2030-05-15", Rank: 1},
	}, midnight)
	require.Equal(t, guildCandidate{id: 2, power: 100, titles: 3, recent: 11, streak: 1, placements: 35000}, candidate)
	require.Equal(t, 2, strongestGuildElder([]guildCandidate{{id: 1, power: 200, placements: 40000}, candidate}))
	require.Equal(t, 1, strongestGuildElder([]guildCandidate{{id: 2}, {id: 1}}))
	require.Equal(t, 0, strongestGuildElder(nil))
	require.Equal(t, 2, strongestGuildElder([]guildCandidate{{id: 1, power: 80, titles: 3, recent: 4, streak: 2}, {id: 2, power: 80, titles: 3, recent: 10, streak: 2}}))
	require.Equal(t, 2, strongestGuildElder([]guildCandidate{{id: 1, power: 80, titles: 3, recent: 10}, {id: 2, power: 80, titles: 3, recent: 10, streak: 2}}))
}

func TestGachaGuildSuccessionDatabase(t *testing.T) {
	runOnLockDecoupleDialects(t, func(t *testing.T, _ string) {
		midnight := time.Date(2030, 5, 15, 0, 0, 0, 0, gameZone)
		createdAt := midnight.AddDate(0, 0, -5)
		old := createLockDecoupleVeteran(t, "原会长", createdAt, 1000)
		strong := createLockDecoupleVeteran(t, "战力长老", createdAt, 1000)
		champion := createLockDecoupleVeteran(t, "连冠长老", createdAt, 1000)
		deputy := createLockDecoupleVeteran(t, "副会长", createdAt, 1000)
		joiner := createLockDecoupleVeteran(t, "新成员", createdAt, 1000)
		apply := func(id int, action, item string, target int, now time.Time) *GachaActionResult {
			t.Helper()
			in := GachaActionIntent{RequestID: uuid.NewString(), Action: action}
			if item != "" {
				in.ItemID = &item
			}
			if target > 0 {
				in.OpponentID = &target
			}
			if action == "guild_create" {
				yes := true
				in.Enabled = &yes
			}
			out, err := ApplyGachaAction(id, in, now)
			require.NoError(t, err)
			return out
		}
		code := apply(old.Id, "guild_create", "交接验证港", 0, createdAt).Guild.Code
		for _, id := range []int{strong.Id, champion.Id, deputy.Id} {
			apply(id, "guild_join", code, 0, createdAt)
		}
		for _, id := range []int{strong.Id, champion.Id} {
			apply(old.Id, "guild_role", "elder", id, createdAt)
		}
		apply(old.Id, "guild_role", "deputy", deputy.Id, createdAt)
		for _, id := range []int{strong.Id, champion.Id} {
			profile, err := GetGachaProfile(id, createdAt)
			require.NoError(t, err)
			team := adventureDefense(profile.Save)
			if id == champion.Id {
				team.Squad = team.Squad[:1]
			}
			raw, err := common.Marshal(team)
			require.NoError(t, err)
			require.NoError(t, DB.Create(&GachaGuildWarEntry{Edition: gachaDay(guildWarNextStart(createdAt)), UserID: id, GuildCode: code, Status: "open", Team: GachaDocument(raw)}).Error)
		}
		for i := 1; i <= 3; i++ {
			day := midnight.AddDate(0, 0, -i)
			for _, id := range []int{champion.Id, deputy.Id} {
				require.NoError(t, DB.Create(&GachaCompetitionMail{UserID: id, ID: "bounty:" + gachaDay(day), Rank: 1,
					Resources: "{}", SettledAt: day.Add(23 * time.Hour).UnixMilli(), DeliveredAt: midnight.UnixMilli()}).Error)
			}
		}
		_, err := GachaOnlinePresence(old.Id, midnight.Add(-guildLeaderAbsence))
		require.NoError(t, err)
		ctx := context.Background()
		leader := func() GachaGuild {
			var row GachaGuild
			require.NoError(t, DB.Where("guild_code = ?", code).First(&row).Error)
			return row
		}
		require.NoError(t, settleGuildSuccession(ctx, midnight.Add(-time.Millisecond)))
		require.NoError(t, SettleGachaCompetitions(ctx, midnight))
		require.Equal(t, old.Id, leader().LeaderUserID, "exactly 72 hours is still eligible to retain leadership")
		require.NoError(t, settleGuildSuccession(ctx, midnight.Add(12*time.Hour)))
		require.Equal(t, old.Id, leader().LeaderUserID, "polls during the day use the midnight cutoff")
		next := midnight.AddDate(0, 0, 1)
		before := leader()
		errs := make(chan error, 2)
		var wg sync.WaitGroup
		wg.Go(func() { errs <- SettleGachaCompetitions(ctx, next) })
		wg.Go(func() { errs <- settleGuildSuccession(ctx, next.Add(5*time.Second)) })
		wg.Wait()
		close(errs)
		for err := range errs {
			require.NoError(t, err)
		}
		after := leader()
		require.Equal(t, champion.Id, after.LeaderUserID)
		require.Equal(t, before.GuildRevision+1, after.GuildRevision)
		for id, role := range map[int]string{old.Id: "member", champion.Id: "leader", strong.Id: "elder", deputy.Id: "deputy"} {
			profile, err := GetGachaProfile(id, next)
			require.NoError(t, err)
			require.NotNil(t, profile.Guild)
			require.Equal(t, role, profile.Guild.Role)
			require.Equal(t, champion.Id, profile.Guild.LeaderID)
			require.Equal(t, code, profile.Guild.Code)
			require.Equal(t, id == champion.Id, profile.Guild.CanAssign)
		}
		for _, board := range []string{"directory", "guild"} {
			view, err := GetGachaFleet(strong.Id, board, 0, next)
			require.NoError(t, err)
			require.Len(t, view.Entries, 1)
			require.True(t, view.Entries[0].Mine)
			require.Equal(t, code, view.Entries[0].Code)
		}
		require.Equal(t, champion.Id, apply(joiner.Id, "guild_join", code, 0, next).Guild.LeaderID)
		role := "member"
		_, err = ApplyGachaAction(old.Id, GachaActionIntent{RequestID: uuid.NewString(), Action: "guild_role", OpponentID: &strong.Id, ItemID: &role}, next)
		require.ErrorIs(t, err, ErrGachaGuild)
		apply(champion.Id, "guild_role", "member", strong.Id, next)
		apply(old.Id, "guild_leave", "", 0, next)
		require.NotEqual(t, code, apply(old.Id, "guild_create", "新建验证港", 0, next).Guild.Code)
		require.Equal(t, champion.Id, leader().LeaderUserID)
		_, err = GachaOnlinePresence(champion.Id, next)
		require.NoError(t, err)
		require.NoError(t, SettleGachaCompetitions(ctx, next.AddDate(0, 0, 4)))
		require.Equal(t, champion.Id, leader().LeaderUserID, "the deputy and ordinary members cannot inherit without an elder")
	})
}
