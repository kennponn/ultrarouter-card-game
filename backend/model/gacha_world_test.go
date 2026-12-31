package model

import (
	"fmt"
	"math/rand"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGachaWorldPullDistributionAndCurrency(t *testing.T) {
	clock := time.Date(2026, 11, 30, 0, 0, 0, 0, gameZone)
	hero := gachaGirl(gachaWorldSchedule(clock).Hero)
	random := rand.New(rand.NewSource(20261123))
	roll := func(limit int) (int, error) { return random.Intn(limit), nil }
	shardTotal, cardsTotal := 0, 0
	for range 1000 {
		state := newGachaState(clock)
		state.Mats["limited_ticket"] = 100
		for range 10 {
			receipt := GachaActionResult{}
			require.NoError(t, rollGachaWorld(state, hero, 10, &receipt, roll))
			require.Len(t, receipt.Drops, 10)
			for _, drop := range receipt.Drops {
				if drop == hero.Name+"碎片 ×1" {
					shardTotal++
				} else {
					require.Contains(t, drop, "整卡 ×1")
					cardsTotal++
				}
			}
		}
		require.Zero(t, state.Mats["limited_ticket"])
		require.Zero(t, state.Girls[hero.ID].Star, "even 80 shards must not auto-summon")
		for id, owned := range state.Girls {
			if id != hero.ID {
				require.True(t, gachaCardHasSource(gachaGirl(id), "summon"))
				require.Zero(t, owned.Copies)
				require.Zero(t, owned.Shards%gachaCatalog.Rarity[gachaGirl(id).Rarity].ShardToUnlock)
			}
		}
		require.Zero(t, state.Pity)
		require.Zero(t, state.TotalPull)
		require.Equal(t, newGachaState(clock).Gold, state.Gold)
		require.ErrorIs(t, rollGachaWorld(state, hero, 1, &GachaActionResult{}, roll), ErrGachaFunds)
	}
	require.Equal(t, 100000, shardTotal+cardsTotal)
	assert.InDelta(t, 18000, shardTotal, 600)
	t.Logf("1000 players/100000 draws: %d single featured fragments, %d standard whole cards", shardTotal, cardsTotal)
}

func TestGachaWishRarityAndExistingTargets(t *testing.T) {
	now := time.Date(2026, 12, 15, 0, 0, 0, 0, gameZone)
	state := newGachaState(now)
	rules := DefaultGachaProgressionConfig()
	require.NoError(t, normalizeGachaProgression(state, now, rules))
	state.Progression.Days[0].WishTargets = []string{"c07"}
	require.NoError(t, normalizeGachaProgression(state, now, rules))
	result := &GachaActionResult{}
	wish := func(id string) error {
		return applyGachaProgressionAction(nil, 1, state, GachaActionIntent{Action: "wish", GirlID: &id}, result, now)
	}
	for _, id := range []string{"c04", "c05", "c02"} {
		require.ErrorIs(t, wish(id), ErrGachaCardSource)
		require.Nil(t, state.Girls[id])
	}
	require.Empty(t, result.Drops)
	require.Equal(t, []string{"c07"}, state.Progression.Days[0].WishTargets)
	require.NoError(t, wish("xs115"))
	require.Equal(t, rules.ShardsPerWish, state.Girls["xs115"].Shards)
	require.ErrorIs(t, wish("c01"), ErrGachaProgressionLimit)
}

func TestGachaWorldCalendarSourcesAndManualSynthesis(t *testing.T) {
	monday := time.Date(2026, 11, 22, 16, 0, 0, 0, time.UTC)
	period := gachaWorldSchedule(monday)
	require.Equal(t, "2026-11-23", period.SeasonKey)
	require.Equal(t, monday.AddDate(0, 0, 5).UnixMilli(), period.ClosesAt)
	require.Equal(t, period, gachaWorldSchedule(monday.Add(7*24*time.Hour-time.Nanosecond)))
	require.NotEqual(t, period.Hero, gachaWorldSchedule(monday.AddDate(0, 0, 7)).Hero)
	state := newGachaState(monday)
	require.NoError(t, normalizeGachaProgression(state, monday, DefaultGachaProgressionConfig()))
	hero := gachaGirl(period.Hero)
	id := hero.ID
	receipt := &GachaActionResult{}
	for _, source := range []string{"summon", "voyage", "growth", "starter"} {
		require.False(t, gachaCardHasSource(hero, source))
		require.ErrorIs(t, grantGachaSourceShards(state, hero, source, 80), ErrGachaCardSource)
		_, err := grantGachaWholeCard(state, hero, source)
		require.ErrorIs(t, err, ErrGachaCardSource)
	}
	require.False(t, gachaCardHasSource(gachaGirl("c16"), "summon"), "farmable SR cards are excluded from permanent summons")
	require.True(t, gachaCardHasSource(gachaGirl("c16"), "voyage"))
	require.False(t, gachaCardHasSource(gachaGirl("c16"), "growth"))
	require.ErrorIs(t, applyGachaProgressionAction(nil, 1, state, GachaActionIntent{Action: "wish", GirlID: &id}, receipt, monday), ErrGachaCardSource)
	state.Progression.Weeks[0].Completed, state.Progression.Weeks[0].Activities = 5, []string{"training", "wish"}
	week := state.Progression.Weeks[0].Week
	require.ErrorIs(t, applyGachaProgressionAction(nil, 1, state, GachaActionIntent{Action: "weekly_claim", ItemID: &week, GirlID: &id}, receipt, monday), ErrGachaCardSource)
	require.False(t, state.Progression.Weeks[0].Claimed)
	require.Nil(t, state.Girls[id])
	require.NoError(t, grantGachaSourceShards(state, hero, "world", 79))
	combine := GachaActionIntent{Action: "shard_unlock", GirlID: &id}
	require.ErrorIs(t, applyGachaProgressionAction(nil, 1, state, combine, receipt, monday), ErrGachaFunds)
	require.NoError(t, grantGachaSourceShards(state, hero, "world", 3))
	require.Zero(t, state.Girls[id].Star)
	require.NoError(t, applyGachaProgressionAction(nil, 1, state, combine, receipt, monday))
	require.Equal(t, 3, state.Girls[id].Star)
	require.Equal(t, 2, state.Girls[id].Shards)
	require.ErrorIs(t, applyGachaProgressionAction(nil, 1, state, combine, receipt, monday), ErrGachaFunds)
	rCard := gachaGirl("c01")
	_, err := grantGachaWholeCard(state, rCard, "world")
	require.NoError(t, err)
	require.Zero(t, state.Girls[rCard.ID].Copies)
	require.Equal(t, 20, state.Girls[rCard.ID].Shards)
	state.Girls[rCard.ID].Copies = 1 // Unspent copy retained from an earlier version.
	require.NoError(t, recycleGachaWholeCopy(state, rCard.ID, receipt))
	require.Equal(t, 40, state.Girls[rCard.ID].Shards)
	require.ErrorIs(t, recycleGachaWholeCopy(state, rCard.ID, receipt), ErrGachaFunds)
}

func TestGachaWorldIntentAllowlist(t *testing.T) {
	date, count := "2026-11-23", 1
	intent := GachaActionIntent{Action: "world_pull", RequestID: uuid.NewString(), ItemID: &date, Count: &count}
	require.NoError(t, ValidateGachaAction(intent))
	for _, extra := range []func(*GachaActionIntent){
		func(in *GachaActionIntent) { in.GirlID = &date }, func(in *GachaActionIntent) { in.OpponentID = &count },
		func(in *GachaActionIntent) { in.Materials = map[string]int{"limited_ticket": 1} }, func(in *GachaActionIntent) { in.Choice = &date },
		func(in *GachaActionIntent) { in.Count = nil }, func(in *GachaActionIntent) { in.Action = "world_other" },
	} {
		bad := intent
		extra(&bad)
		require.ErrorIs(t, ValidateGachaAction(bad), ErrGachaIntent)
	}
	for _, value := range []string{"2026-11-24", strings.Repeat("0", 100), "2001-13-00"} {
		intent.ItemID = &value
		require.ErrorIs(t, ValidateGachaAction(intent), ErrGachaIntent)
	}
}

func TestGachaWorldGenericRewardsCannotIssueRestrictedFragments(t *testing.T) {
	clock := time.Date(2026, 11, 23, 0, 0, 0, 0, gameZone)
	state := newGachaState(clock)
	require.NoError(t, syncGachaMailbox(state))
	hero := gachaWorldSchedule(clock).Hero
	key := "shard:" + hero
	rewards := map[string]int{key: 80, "gold": 1}
	before := state.Gold
	_, sellable := gachaMailResource(state, key)
	require.False(t, sellable)
	require.ErrorIs(t, grantGachaDirectResources(state, rewards, &GachaActionResult{}, clock), ErrGachaCardSource)
	require.Error(t, sendGachaMail(state, "new-gift", "通用礼包", "", rewards, 0, clock))
	require.Equal(t, before, state.Gold)
	require.Nil(t, state.Girls[hero])
	require.Empty(t, state.Mailbox.Messages)
	id := "legacy:earned"
	state.Mailbox.Messages = append(state.Mailbox.Messages, &GachaMailMessage{ID: id, Title: "已寄达的老邮件", Sender: "航务署", CreatedAt: clock.UnixMilli(), Resources: rewards})
	require.NoError(t, syncGachaMailbox(state))
	intent := GachaActionIntent{Action: "mail_claim", ItemID: &id}
	require.NoError(t, applyGachaMail(state, 1, intent, &GachaActionResult{}, clock))
	require.Equal(t, 80, state.Girls[hero].Shards)
	require.Zero(t, state.Girls[hero].Star)
	require.ErrorIs(t, applyGachaMail(state, 1, intent, &GachaActionResult{}, clock), ErrGachaMailUnavailable)
}

func TestGachaWorldWeeklyTicketPacing(t *testing.T) {
	taskTickets := 0
	for _, chest := range gachaCaptainRules.Chests {
		taskTickets += chest.Resources["limited_ticket"]
	}
	// First place earns (1 daily + 7 arena) * 7 tickets. All five chests
	// add 12 draws and 54 shards, then rank 1 adds another 80 shards.
	for _, scenario := range []struct {
		arena, world, weeks int
		draws               int
		mean                float64
	}{
		{1, 1, 1, 68, 146.24},
		{2, 2, 1, 43, 41.74},
		{20, 20, 1, 25, 24.50},
		{101, 21, 1, 18, 23.24},
		{101, 21, 3, 54, 63.72},
	} {
		tickets := (taskTickets + gachaLadderRewardTier(scenario.arena).Tickets) * 7 * scenario.weeks
		draws, guaranteed := tickets, 0
		for _, chest := range gachaWorldChests {
			if draws >= chest.Points {
				draws += chest.Tickets
				guaranteed += chest.Shards
			}
		}
		if draws >= gachaWorldBook.RankMinPoints {
			guaranteed += gachaWorldRankShards(scenario.world)
		}
		mean := float64(draws*gachaWorldShardPercent)/100 + float64(guaranteed)
		assert.Equal(t, scenario.draws, draws)
		assert.InDelta(t, scenario.mean, mean, 0.001)
		t.Logf("arena %d, world %d, saving %d week(s) incl. weekends: earned %d tickets -> %d draws, mean %.2f featured shards", scenario.arena, scenario.world, scenario.weeks, tickets, draws, mean)
	}
	require.Zero(t, gachaWorldRankShards(21))
	require.Equal(t, 20, gachaWorldTiers[len(gachaWorldTiers)-1].Through)
	require.Equal(t, 3, gachaWorldEarnedMask(8))
}

func TestGachaWorldRankingMinimumDoesNotChangeEditionRewardsOrFiftyPointChests(t *testing.T) {
	require.Equal(t, 51, gachaWorldBook.RankMinPoints)
	for edition, rules := range gachaWorldBook.Editions {
		t.Run(fmt.Sprint(edition), func(t *testing.T) {
			index := slices.IndexFunc(rules.Chests, func(chest GachaWorldChest) bool { return chest.Points == 50 })
			require.NotEqual(t, -1, index)
			require.Zero(t, rules.earnedMask(49)&(1<<index))
			require.NotZero(t, rules.earnedMask(50)&(1<<index), "personal chest eligibility is independent of the ranking gate")
			require.NotZero(t, rules.earnedMask(51)&(1<<index))
		})
	}
}

func TestGachaWorldEveryProbabilityBoundaryIsOneExclusiveOutcome(t *testing.T) {
	now := time.Date(2026, 11, 30, 0, 0, 0, 0, gameZone)
	for _, tc := range []struct {
		roll   int
		rarity string
	}{{0, "shard"}, {1799, "shard"}, {1800, "SSR"}, {1809, "SSR"}, {1810, "SR"}, {2609, "SR"}, {2610, "S"}, {5609, "S"}, {5610, "R"}, {9999, "R"}} {
		t.Run(fmt.Sprint(tc.roll), func(t *testing.T) {
			state := newGachaState(now)
			// Some rolls select a starter. Exercise first unlock, then a duplicate.
			state.Girls = map[string]*GachaOwnedGirl{}
			state.Mats["limited_ticket"] = 1
			receipt := &GachaActionResult{}
			first := true
			random := func(limit int) (int, error) {
				if first {
					first = false
					require.Equal(t, 10000, limit)
					return tc.roll, nil
				}
				return 0, nil
			}
			require.NoError(t, rollGachaWorld(state, gachaGirl("xs039"), 1, receipt, random))
			require.Len(t, receipt.Drops, 1)
			require.Zero(t, state.Mats["limited_ticket"])
			if tc.rarity == "shard" {
				require.Empty(t, receipt.Results)
				require.Equal(t, 1, state.Girls["xs039"].Shards)
				require.Zero(t, state.Girls["xs039"].Star)
				return
			}
			require.Nil(t, state.Girls["xs039"])
			card, err := pickGachaSourceGirl(tc.rarity, "summon", "", func(int) (int, error) { return 0, nil })
			require.NoError(t, err)
			require.Contains(t, receipt.Drops[0], card.Name+"整卡 ×1")
			require.Equal(t, []GachaPullResult{{GirlID: card.ID, IsNew: true}}, receipt.Results)
			require.True(t, gachaCardOwned(state.Girls[card.ID]))
			require.Zero(t, state.Girls[card.ID].Shards)
			state.Mats["limited_ticket"] = 1
			first = true
			dup := &GachaActionResult{}
			require.NoError(t, rollGachaWorld(state, gachaGirl("xs039"), 1, dup, random))
			require.Zero(t, state.Girls[card.ID].Copies)
			need := gachaCatalog.Rarity[card.Rarity].ShardToUnlock
			require.Equal(t, need, state.Girls[card.ID].Shards)
			require.Equal(t, []GachaPullResult{{GirlID: card.ID, Dup: true, Shards: need}}, dup.Results)
			require.Equal(t, []string{fmt.Sprintf("%s专属碎片 ×%d（重复整卡 ×1 转化）", card.Name, need)}, dup.Drops)
		})
	}
}
func TestGachaWorldEditionTwoDoublesRewardsAndPreservesLegacy(t *testing.T) {
	old, next := gachaWorldBook.Editions[1], gachaWorldBook.Editions[2]
	require.Equal(t, 55, old.ShardPercent)
	require.Equal(t, 18, next.ShardPercent)
	require.Equal(t, 40, old.rankShards(1))
	require.Equal(t, 80, next.rankShards(1))
	for i, chest := range old.Chests {
		require.Equal(t, chest.Points, next.Chests[i].Points)
		require.Equal(t, 2*chest.Shards, next.Chests[i].Shards)
		require.Equal(t, 2*chest.Tickets, next.Chests[i].Tickets)
	}
	start := time.Date(2026, 11, 30, 0, 0, 0, 0, gameZone)
	require.Equal(t, 1, gachaWorldSchedule(start.AddDate(0, 0, -7)).Edition)
	require.Equal(t, 2, gachaWorldSchedule(start).Edition)
	require.Equal(t, []string{"xs039"}, gachaWorldRotationAt(start).Heroes)
	nextWeek := start.AddDate(0, 0, 7)
	require.Equal(t, []string{"xs078", "xs080", "xs082", "xs040", "xs042", "xs137", "xs049", "xs141", "xs052", "xs121", "xs123"}, gachaWorldRotationAt(nextWeek).Heroes)
	require.Equal(t, "xs078", gachaWorldSchedule(nextWeek).Hero)
	require.Equal(t, "xs080", gachaWorldSchedule(nextWeek.AddDate(0, 0, 7)).Hero)
}
