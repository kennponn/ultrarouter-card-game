package model_test

import (
	"context"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func guildWarTestEnroll(t *testing.T, n int, at time.Time) ([]int, string) {
	t.Helper()
	users := []int{}
	edition := at.Format("2006-01-02")
	ids := []string{"c01", "c08"}
	for i := 0; i < n; i++ {
		user := gachaVeteran(t, at)
		s := gachaState(t, user.Id, at)
		for _, id := range ids {
			s.Girls[id] = &model.GachaOwnedGirl{Star: 5, Level: 1}
		}
		s.Squad = ids
		seedGachaState(t, user.Id, s)
		_, err := model.ApplyGachaAction(user.Id, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guild_create", ItemID: ptrTo(fmt.Sprintf("测试舰队%d", user.Id))}, at)
		require.NoError(t, err)
		_, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_save", Choice: &edition, Count: ptrTo(0), Squad: &ids}, at)
		require.NoError(t, err)
		users = append(users, user.Id)
	}
	return users, edition
}
func finishGuildWarTest(t *testing.T, edition string, now time.Time) model.GachaGuildWarEdition {
	t.Helper()
	for tick := 0; tick < 512; tick++ {
		require.NoError(t, model.SettleGachaGuildWars(context.Background(), now))
		var e model.GachaGuildWarEdition
		require.NoError(t, model.DB.First(&e, "id = ?", edition).Error)
		if e.Status == "settled" {
			return e
		}
	}
	t.Fatal("guild war did not finish within its wave bound")
	return model.GachaGuildWarEdition{}
}

// The caller supplies a real SQLite/MySQL/PostgreSQL database, never a mock.
func runGachaGuildWarMatrix(t *testing.T, now time.Time) {
	t.Run("guild_approval_defaults_off_and_elder_reviews_only_current_applications", func(t *testing.T) {
		leader, elder, member, applicant := gachaVeteran(t, now), gachaVeteran(t, now), gachaVeteran(t, now), gachaVeteran(t, now)
		apply := func(id int, in model.GachaActionIntent) *model.GachaActionResult {
			t.Helper()
			if in.RequestID == "" {
				in.RequestID = uuid.NewString()
			}
			out, err := model.ApplyGachaAction(id, in, now)
			require.NoError(t, err)
			return out
		}
		denied := func(id int, in model.GachaActionIntent) {
			t.Helper()
			in.RequestID = uuid.NewString()
			_, err := model.ApplyGachaAction(id, in, now)
			require.Error(t, err)
		}
		created := apply(leader.Id, model.GachaActionIntent{Action: "guild_create", ItemID: ptrTo("长老议事厅"), Enabled: ptrTo(true)})
		require.False(t, created.Guild.ManualApproval)
		join := model.GachaActionIntent{Action: "guild_join", ItemID: &created.Guild.Code}
		require.NotNil(t, apply(elder.Id, join).Guild)
		require.NotNil(t, apply(member.Id, join).Guild)
		role := model.GachaActionIntent{Action: "guild_role", OpponentID: &elder.Id, ItemID: ptrTo("elder")}
		apply(leader.Id, role)
		policy := model.GachaActionIntent{Action: "guild_approval", Enabled: ptrTo(true)}
		denied(elder.Id, policy)
		denied(elder.Id, model.GachaActionIntent{Action: "guild_listing", Enabled: ptrTo(false)})
		denied(elder.Id, model.GachaActionIntent{Action: "guild_kick", OpponentID: &member.Id})
		require.True(t, apply(leader.Id, policy).Guild.ManualApproval)
		pending := apply(applicant.Id, join)
		require.Nil(t, pending.Guild)
		require.NotNil(t, pending.Save.GuildRequest)
		denied(applicant.Id, join)
		ordinary, err := model.GetGachaProfile(member.Id, now)
		require.NoError(t, err)
		require.Empty(t, ordinary.Guild.Applicants)
		posted := apply(elder.Id, model.GachaActionIntent{Action: "guild_notice", Count: ptrTo(0), ItemID: ptrTo("周一集合")})
		require.Equal(t, "elder", posted.Guild.Notice.EditorRole)
		require.True(t, posted.Guild.CanReview)
		require.False(t, posted.Guild.CanManage)
		require.Len(t, posted.Guild.Applicants, 1)
		review := model.GachaActionIntent{Action: "guild_review", OpponentID: &applicant.Id, ItemID: &pending.Save.GuildRequest.ID, Enabled: ptrTo(true)}
		denied(member.Id, review)
		apply(applicant.Id, model.GachaActionIntent{Action: "guild_withdraw", ItemID: join.ItemID, Choice: review.ItemID})
		newRequest := apply(applicant.Id, join).Save.GuildRequest
		denied(elder.Id, review)
		review.ItemID, review.Enabled = &newRequest.ID, ptrTo(false)
		apply(elder.Id, review)
		require.Nil(t, gachaState(t, applicant.Id, now).GuildRequest)
		pending = apply(applicant.Id, join)
		review.ItemID, review.Enabled, review.RequestID = &pending.Save.GuildRequest.ID, ptrTo(true), uuid.NewString()
		role.ItemID = ptrTo("deputy")
		apply(leader.Id, role)
		denied(elder.Id, policy)
		role.ItemID = ptrTo("member")
		apply(leader.Id, role)
		denied(elder.Id, review)
		role.ItemID = ptrTo("elder")
		apply(leader.Id, role)
		policy.Enabled = ptrTo(false)
		require.Len(t, apply(leader.Id, policy).Guild.Applicants, 1)
		accepted := apply(elder.Id, review)
		require.Empty(t, accepted.Guild.Applicants)
		require.Len(t, accepted.Guild.Members, 4)
		require.Equal(t, accepted.Revision, apply(elder.Id, review).Revision)
		denied(leader.Id, review)
		joined := gachaState(t, applicant.Id, now)
		require.Nil(t, joined.GuildRequest)
		require.Equal(t, created.Guild.Code, joined.Guild.Code)
		require.NotNil(t, apply(gachaVeteran(t, now).Id, join).Guild)
	})
	local := now.In(time.FixedZone("CST", 8*3600)).AddDate(0, 0, 120)
	base := time.Date(local.Year(), local.Month(), local.Day(), 19, 0, 0, 0, local.Location())
	for base.Weekday() != time.Monday {
		base = base.AddDate(0, 0, 1)
	}
	t.Run("guild_tree_member_cost_and_owner_score_commit_once", func(t *testing.T) {
		leader, member := gachaVeteran(t, now), gachaVeteran(t, now)
		created, err := model.ApplyGachaAction(leader.Id, model.GachaActionIntent{Action: "guild_create", ItemID: ptrTo("星海树庭"), RequestID: uuid.NewString()}, base)
		require.NoError(t, err)
		join := model.GachaActionIntent{Action: "guild_join", ItemID: &created.Guild.Code, RequestID: uuid.NewString()}
		joined, err := model.ApplyGachaAction(member.Id, join, base)
		require.NoError(t, err)
		require.False(t, joined.Guild.Activity.Tree.Unlocked)
		water := model.GachaActionIntent{Action: "guild_water", ItemID: ptrTo("spring"), RequestID: uuid.NewString()}
		_, err = model.ApplyGachaAction(member.Id, water, base)
		require.ErrorIs(t, err, model.ErrGachaGuildLimit)
		owner := gachaState(t, leader.Id, base)
		owner.Guild.XP = 6000
		seedGachaState(t, leader.Id, owner)
		before := gachaState(t, member.Id, base)
		before.Gold = 2000
		seedGachaState(t, member.Id, before)
		water.RequestID = uuid.NewString()
		for range 2 {
			receipt, err := model.ApplyGachaAction(member.Id, water, base)
			require.NoError(t, err)
			require.Equal(t, 1500, receipt.Save.Gold)
			require.Equal(t, 200, receipt.Guild.Activity.Tree.BonusBP)
			require.Equal(t, 2, receipt.Guild.Activity.Contribution)
			require.Equal(t, 4, receipt.Guild.Harbor.Score)
			require.Greater(t, receipt.Save.Power, before.Power)
			require.Equal(t, receipt.Save.Power, receipt.Guild.Members[1].Power)
		}
		var indexed model.GachaPlayer
		require.NoError(t, model.DB.Select("power").Where("user_id = ?", member.Id).First(&indexed).Error)
		require.Equal(t, before.Power, indexed.Power)
		require.Equal(t, 4, gachaState(t, leader.Id, base).Guild.TreeScore)
		left, err := model.ApplyGachaAction(member.Id, model.GachaActionIntent{Action: "guild_leave", RequestID: uuid.NewString()}, base)
		require.NoError(t, err)
		require.Zero(t, left.Save.Daily.GuildTreeBP)
		join.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(member.Id, join, base)
		require.NoError(t, err)
		water.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(member.Id, water, base)
		require.ErrorIs(t, err, model.ErrGachaGuildLimit)
		require.Equal(t, 1500, gachaState(t, member.Id, base).Gold)
	})
	t.Run("guildwar_pagination_and_saved_health", func(t *testing.T) {
		at := base.AddDate(0, 0, 7*120)
		user := gachaVeteran(t, now)
		edition := at.Format("2006-01-02")
		for n := 0; n < 53; n++ {
			start := at.AddDate(0, 0, -7*n)
			e := model.GachaGuildWarEdition{ID: start.Format("2006-01-02"), StartAt: start.UnixMilli(), EndAt: start.AddDate(0, 0, 7).UnixMilli(), Status: "settled", Version: "pagination-fixture", Groups: model.GachaDocument("[]"), Hourly: model.GachaDocument("{}")}
			require.NoError(t, model.DB.Create(&e).Error)
		}
		for n := 0; n < 28; n++ {
			r := model.GachaGuildWarRank{Edition: edition, Code: fmt.Sprintf("page-%02d", n), Name: "分页测试", Rank: n + 1}
			require.NoError(t, model.DB.Create(&r).Error)
			m := model.GachaGuildWarMatch{Edition: edition, Round: 1, Slot: n, LeftCode: r.Code, RightCode: "other", Status: "played", Checkpoint: model.GachaDocument("{}")}
			require.NoError(t, model.DB.Create(&m).Error)
			b := model.GachaGuildWarBout{Edition: edition, Round: 1, Slot: 0, Wave: n + 1, Pair: 0, Report: model.GachaDocument("{}"), Health: model.GachaDocument(`[{"c01":{"hp":10,"max_hp":100}},{"c02":{"hp":20,"max_hp":200}}]`)}
			require.NoError(t, model.DB.Create(&b).Error)
		}
		view, err := model.GetGachaGuildWar(user.Id, edition, at.Add(time.Hour), model.GachaGuildWarQuery{History: 3, Board: 2, Matches: 2})
		require.NoError(t, err)
		require.GreaterOrEqual(t, view.Pages["history"].Total, int64(53))
		require.Len(t, view.Board, 3)
		require.Equal(t, 26, view.Board[0].Rank)
		require.Len(t, view.Matches, 3)
		require.Equal(t, 25, view.Matches[0].Slot)
		require.False(t, view.Pages["matches"].More)
		r, err := model.GetGachaGuildWarReport(user.Id, edition, 1, 0, at.Add(time.Hour), 2)
		require.NoError(t, err)
		require.Len(t, r.Bouts, 3)
		require.Equal(t, 26, r.Bouts[0].Wave)
		require.Equal(t, 10, r.Bouts[0].EndHealth[0][0].HP)
		require.Empty(t, r.Bouts[0].Report)
		replay, err := model.GetGachaGuildWarReplay(user.Id, edition, 1, 0, 25, 0, at.Add(time.Hour))
		require.NoError(t, err)
		require.NotNil(t, replay.GuildWar.Next)
		require.Equal(t, 26, replay.GuildWar.Next.Wave, "continuation crosses list-page boundaries")
		last, err := model.GetGachaGuildWarReplay(user.Id, edition, 1, 0, 28, 0, at.Add(time.Hour))
		require.NoError(t, err)
		require.Nil(t, last.GuildWar.Next)
		view, err = model.GetGachaGuildWar(user.Id, edition, at.Add(time.Hour), model.GachaGuildWarQuery{Filter: "mine"})
		require.NoError(t, err)
		require.Empty(t, view.Matches)
		_, err = model.GetGachaGuildWar(user.Id, edition, at, model.GachaGuildWarQuery{Board: -1})
		require.ErrorIs(t, err, model.ErrGachaIntent)
	})
	for index, n := range []int{0, 1, 2, 3, 5, 8} {
		t.Run(fmt.Sprintf("guildwar_unique_ranks_%d", n), func(t *testing.T) {
			at := base.AddDate(0, 0, 7*index)
			users, edition := guildWarTestEnroll(t, max(n, 1), at)
			if n == 0 {
				_, err := model.ApplyGachaAction(users[0], model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_cancel", Choice: &edition, Count: ptrTo(1)}, at)
				require.NoError(t, err)
			}
			e := finishGuildWarTest(t, edition, at.Add(time.Hour))
			require.Equal(t, n, e.Guilds)
			var board []model.GachaGuildWarRank
			require.NoError(t, model.DB.Where("edition = ?", edition).Order("rank_position ASC").Find(&board).Error)
			require.Len(t, board, n)
			for i, r := range board {
				require.Equal(t, i+1, r.Rank)
				require.Equal(t, r.Rank, r.Low)
				require.Equal(t, r.Rank, r.High)
				require.Equal(t, 1, r.Members)
			}
			var islands []model.GachaGuildWarIsland
			require.NoError(t, model.DB.Where("edition = ?", edition).Find(&islands).Error)
			require.Len(t, islands, n)
			for _, island := range islands {
				require.Equal(t, int64(168*time.Hour/time.Millisecond), island.EndAt-island.StartAt)
				if n == 1 {
					require.Equal(t, 3*island.Denominator, island.Numerator)
				}
				if n == 2 {
					when := at.Add(25 * time.Hour)
					stone, other, count := "potential_xp_2", "potential_xp_1", 16
					if island.Rank == 2 {
						stone, other, count = other, stone, 14
					}
					before := gachaState(t, island.UserID, when)
					claim := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_claim", Choice: &edition, Count: ptrTo(1), ItemID: &other}
					_, err := model.ApplyGachaAction(island.UserID, claim, when)
					require.ErrorIs(t, err, model.ErrGachaIntent)
					claim.ItemID, claim.RequestID = &stone, uuid.NewString()
					got, err := model.ApplyGachaAction(island.UserID, claim, when)
					require.NoError(t, err)
					require.Equal(t, before.Mats[stone]+count, got.Save.Mats[stone])
					require.Equal(t, before.Gold, got.Save.Gold)
					replayed, err := model.ApplyGachaAction(island.UserID, claim, when)
					require.NoError(t, err)
					assertGachaWireEqual(t, got, replayed)
					claim.ItemID, claim.RequestID, claim.Count = nil, uuid.NewString(), ptrTo(2)
					all, err := model.ApplyGachaAction(island.UserID, claim, when)
					require.NoError(t, err)
					require.Equal(t, got.Save.Mats[stone], all.Save.Mats[stone])
					require.Equal(t, before.Mats[other], all.Save.Mats[other])
					require.Greater(t, all.Save.Mats["effort_advanced"], before.Mats["effort_advanced"])
					require.Greater(t, all.Save.Gold, before.Gold)
				}
				if island.Rank == 1 && n != 2 {
					view, err := model.GetGachaGuildWar(island.UserID, edition, at.Add(25*time.Hour))
					require.NoError(t, err)
					require.NotEmpty(t, view.Islands)
					require.Equal(t, map[string]int{"gold": 30_000 * testGoldUnit, "gem_xp_3": 24, "chip_xp_3": 24, "curio_xp_3": 24, "gear_material_box": 24, "effort_advanced": 12, "potential_xp_2": 16}, view.Islands[0].Available)
				}
			}
			var reports []model.GachaGuildWarBout
			require.NoError(t, model.DB.Where("edition = ?", edition).Order("round ASC, slot ASC, wave ASC, pair ASC").Find(&reports).Error)
			if n > 1 {
				require.NotEmpty(t, reports)
				outsider := gachaVeteran(t, now)
				b := reports[0]
				replay, err := model.GetGachaGuildWarReplay(outsider.Id, edition, b.Round, b.Slot, b.Wave, b.Pair, at.Add(time.Hour))
				require.NoError(t, err)
				require.NotEmpty(t, replay.Report.Events)
			}
			for range 2 {
				require.NoError(t, model.SettleGachaGuildWars(context.Background(), at.Add(2*time.Hour)))
			}
			var again []model.GachaGuildWarBout
			require.NoError(t, model.DB.Where("edition = ?", edition).Order("round ASC, slot ASC, wave ASC, pair ASC").Find(&again).Error)
			require.Equal(t, reports, again, "completed reports are immutable across worker restarts")
			var count int64
			require.NoError(t, model.DB.Model(&model.GachaGuildWarIsland{}).Where("edition = ?", edition).Count(&count).Error)
			require.Equal(t, int64(n), count)
		})
	}
	t.Run("guildwar_deadline_membership_claim_and_capacity", func(t *testing.T) {
		at := base.AddDate(0, 0, 7*7)
		users, edition := guildWarTestEnroll(t, 2, at)
		uid := users[0]
		start := at.Add(time.Hour)
		registered, err := model.GetGachaProfile(uid, at)
		require.NoError(t, err)
		require.True(t, registered.Guild.Activity.War.Registered)
		require.Positive(t, registered.Guild.Activity.War.Power)
		enrollment, err := model.GetGachaGuildWar(uid, "", at)
		require.NoError(t, err)
		require.NotNil(t, enrollment.Me)
		require.Equal(t, registered.Guild.Activity.War.Power, enrollment.Me.Power)
		require.True(t, registered.Guild.Activity.War.Rewarded)
		require.Equal(t, 2, registered.Guild.Activity.Contribution)
		// An old UUID may replay after cancellation, but cannot re-enroll.
		cancel := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_cancel", Choice: &edition, Count: ptrTo(1)}
		_, err = model.ApplyGachaAction(uid, cancel, at)
		require.NoError(t, err)
		_, err = model.ApplyGachaAction(uid, cancel, at)
		require.NoError(t, err)
		cancelled, err := model.GetGachaProfile(uid, at)
		require.NoError(t, err)
		require.False(t, cancelled.Guild.Activity.War.Registered)
		require.Zero(t, cancelled.Guild.Activity.War.Power)
		require.True(t, cancelled.Guild.Activity.War.Rewarded)
		ids := []string{"c01", "c08"}
		_, err = model.ApplyGachaAction(uid, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_save", Choice: &edition, Count: ptrTo(1), Squad: &ids}, at)
		require.ErrorIs(t, err, model.ErrGachaGuildWar)
		_, err = model.ApplyGachaAction(uid, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_save", Choice: &edition, Count: ptrTo(2), Squad: &ids}, start.Add(-time.Millisecond))
		require.NoError(t, err)
		rejoined, err := model.GetGachaProfile(uid, start.Add(-time.Millisecond))
		require.NoError(t, err)
		require.True(t, rejoined.Guild.Activity.War.Registered)
		require.Equal(t, 2, rejoined.Guild.Activity.Contribution)
		_, err = model.ApplyGachaAction(uid, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_cancel", Choice: &edition, Count: ptrTo(3)}, start)
		require.ErrorIs(t, err, model.ErrGachaGuildWar)
		// A leave at the boundary freezes the original roster first.
		_, err = model.ApplyGachaAction(uid, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guild_leave"}, start)
		require.NoError(t, err)
		finishGuildWarTest(t, edition, start)
		view, err := model.GetGachaGuildWar(uid, edition, start.Add(time.Hour))
		require.NoError(t, err)
		require.Nil(t, view.Guild)
		require.NotEmpty(t, view.Islands)
		require.NotEmpty(t, view.MyGuildCode)
		claim := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "guildwar_claim", Choice: &edition, Count: ptrTo(1)}
		s := gachaState(t, uid, start.Add(time.Hour))
		s.Gold = 1_000_000_000_000_000
		seedGachaState(t, uid, s)
		_, err = model.ApplyGachaAction(uid, claim, start.Add(time.Hour))
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		var island model.GachaGuildWarIsland
		require.NoError(t, model.DB.First(&island, "edition = ? AND user_id = ?", edition, uid).Error)
		require.Equal(t, 1, island.Version)
		require.Equal(t, "{}", string(island.Claimed))
		outsider := gachaVeteran(t, now)
		gachaState(t, outsider.Id, start.Add(time.Hour))
		stray := island
		stray.UserID = outsider.Id
		require.NoError(t, model.DB.Create(&stray).Error)
		missing, err := model.GetGachaGuildWar(outsider.Id, edition, start.Add(time.Hour))
		require.NoError(t, err)
		require.Empty(t, missing.Islands)
		blocked := claim
		blocked.RequestID = uuid.NewString()
		_, err = model.ApplyGachaAction(outsider.Id, blocked, start.Add(time.Hour))
		require.ErrorIs(t, err, model.ErrGachaGuildWar)
		s.Gold = 0
		seedGachaState(t, uid, s)
		var wg sync.WaitGroup
		accepted := make(chan model.GachaActionIntent, 2)
		for range 2 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				in := claim
				in.RequestID = uuid.NewString()
				if _, err := model.ApplyGachaAction(uid, in, start.Add(time.Hour)); err == nil {
					accepted <- in
				}
			}()
		}
		wg.Wait()
		close(accepted)
		require.Len(t, accepted, 1)
		in := <-accepted
		before := gachaState(t, uid, start.Add(time.Hour))
		_, err = model.ApplyGachaAction(uid, in, start.Add(time.Hour))
		require.NoError(t, err)
		after := gachaState(t, uid, start.Add(time.Hour))
		require.Equal(t, before.Gold, after.Gold)
		view, err = model.GetGachaGuildWar(uid, edition, start.Add(200*time.Hour))
		require.NoError(t, err)
		require.NotEmpty(t, view.Islands, "expired balances remain claimable without guild membership")
	})
	t.Run("active_legacy_island_upgrades_to_ranked_rewards", func(t *testing.T) {
		start := base.AddDate(0, 0, 7*150)
		edition := start.Format("2006-01-02")
		first := gachaVeteran(t, start.Add(-time.Hour))
		second := gachaVeteran(t, start.Add(-time.Hour))
		legacyHourly := model.GachaDocument(`{"period_seconds":86400,"rank_scale":3,"amounts":{"gold":20000,"gem_xp_1":20,"chip_xp_1":20,"curio_xp_1":20}}`)
		require.NoError(t, model.DB.Create(&model.GachaGuildWarEdition{
			ID: edition, StartAt: start.UnixMilli(), EndAt: start.Add(168 * time.Hour).UnixMilli(),
			Status: "settled", Version: "guild-war-2-daily", Guilds: 2, Groups: model.GachaDocument("[]"), Hourly: legacyHourly,
		}).Error)
		for idx, user := range []int{first.Id, second.Id} {
			num := int64(3)
			if idx == 1 {
				num = 1
			}
			require.NoError(t, model.DB.Create(&model.GachaGuildWarEntry{
				Edition: edition, UserID: user, GuildCode: fmt.Sprintf("LG%d", idx+1), GuildName: fmt.Sprintf("旧版公会%d", idx+1),
				Name: fmt.Sprintf("玩家%d", idx+1), Status: "locked", Version: 1, Team: model.GachaDocument(`{"squad":["c01"]}`),
			}).Error)
			require.NoError(t, model.DB.Create(&model.GachaGuildWarIsland{
				Edition: edition, UserID: user, GuildName: fmt.Sprintf("旧版公会%d", idx+1), Rank: idx + 1,
				StartAt: start.UnixMilli(), EndAt: start.Add(168 * time.Hour).UnixMilli(),
				Numerator: num, Denominator: 1, Version: 1, Hourly: legacyHourly, Claimed: model.GachaDocument(`{"gold":10000}`),
			}).Error)
		}
		when := start.Add(24 * time.Hour)
		firstView, err := model.GetGachaGuildWar(first.Id, edition, when)
		require.NoError(t, err)
		require.Len(t, firstView.Islands, 1)
		require.Equal(t, firstView.Rewards[0], firstView.Islands[0].Rates)
		require.Equal(t, map[string]int{"gold": 20000 * testGoldUnit, "gem_xp_3": 24, "chip_xp_3": 24, "curio_xp_3": 24, "gear_material_box": 24, "effort_advanced": 12, "potential_xp_2": 16}, firstView.Islands[0].Available)
		secondView, err := model.GetGachaGuildWar(second.Id, edition, when)
		require.NoError(t, err)
		require.Len(t, secondView.Islands, 1)
		require.Equal(t, secondView.Rewards[1], secondView.Islands[0].Rates)
		require.Equal(t, map[string]int{"gold": 14000 * testGoldUnit, "gem_xp_2": 20, "chip_xp_2": 20, "curio_xp_2": 20, "gear_material_box": 20, "effort_advanced": 10, "potential_xp_1": 14}, secondView.Islands[0].Available)
	})
}
