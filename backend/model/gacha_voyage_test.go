package model

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGachaVoyageRoutesHaveIndependentKeysAndRealBattleDefinitions(t *testing.T) {
	seen := map[string]bool{}
	chests := map[string]bool{}
	require.Len(t, gachaVoyage.Chapters, 23)
	for index, chapter := range gachaVoyage.Chapters {
		for mode, length := range map[string]int{"story": 8, "hard": 3, "nightmare": 2} {
			if index >= 4 && mode == "story" {
				length = 3
			}
			route := chapter.Routes[mode]
			require.Len(t, route, length)
			for _, id := range route {
				require.False(t, seen[id])
				seen[id] = true
				point := gachaVoyage.Stages[id]
				require.Equal(t, mode, point.Kind)
				wantE := map[string]int{"story": 1, "hard": 2, "nightmare": 2}[mode]
				require.Equal(t, wantE*GachaArenaQuotaPerE, point.WinQuota)
				require.Equal(t, &point.GachaStage, gachaStage(id))
				require.Positive(t, point.Cost)
				for _, prior := range append(append([]string{}, point.Requires...), point.ChapterGate) {
					if prior != "" {
						require.NotNil(t, gachaStage(prior))
					}
				}
			}
			for step, chest := range chapter.Chests[mode] {
				require.Equal(t, length*(step+1), chest.Stars)
				require.False(t, chests[chest.ID])
				chests[chest.ID] = true
				entry, ids := findGachaVoyageChest(chest.ID)
				require.Equal(t, chest, *entry)
				require.Equal(t, route, ids)
			}
		}
	}
	require.Len(t, seen, 204)
	require.Len(t, chests, 207)
	require.Len(t, gachaVoyage.Resources, 6)
	for _, id := range gachaVoyage.Resources {
		point := gachaVoyage.Stages[id]
		require.Equal(t, "resources", point.Kind)
		require.Equal(t, 3, point.DailyLimit)
		require.NotEmpty(t, point.Prize)
		require.Zero(t, point.WinQuota)
		for _, prize := range point.Prize {
			if prize.Item != "gold" {
				require.NotEmpty(t, gachaItems.Items[prize.Item].Name)
			}
		}
	}
}

func TestGachaVoyageFreshOldChapterAndDifficultyGates(t *testing.T) {
	state := newGachaState(time.Now())
	state.Captain = &GachaCaptain{Level: 7}
	state.Cleared["s2"] = true
	second := gachaVoyage.Stages["s4"]
	require.ErrorIs(t, checkGachaVoyagePoint(state, second), ErrGachaLocked)
	state.Cleared[second.ChapterGate] = true
	require.NoError(t, checkGachaVoyagePoint(state, second))
	delete(state.Cleared, second.ChapterGate)
	state.VoyageEdition = 0
	migrateGachaVoyage(state)
	require.NoError(t, checkGachaVoyagePoint(state, second))
	assert.Zero(t, state.Stars[second.ChapterGate])
	state.Cleared["s6"] = true
	migrateGachaVoyage(state)
	assert.False(t, state.VoyagePasses["s7"], "migration must not open future chapters on later reads")
	hard := gachaVoyage.Stages["v1h1"]
	state.Cleared[hard.Requires[0]] = true
	require.ErrorIs(t, checkGachaVoyagePoint(state, hard), ErrGachaLocked)
	state.Captain.Level = 8
	require.NoError(t, checkGachaVoyagePoint(state, hard))
	state.Daily.VoyageAttempts = map[string]int{hard.ID: 3}
	require.ErrorIs(t, checkGachaVoyagePoint(state, hard), ErrGachaVoyageLimit)
	secondHard := gachaVoyage.Stages["v2h1"]
	state.Cleared[secondHard.Requires[0]] = true
	require.ErrorIs(t, checkGachaVoyagePoint(state, secondHard), ErrGachaLocked)
	state.Cleared[secondHard.Requires[1]] = true
	require.NoError(t, checkGachaVoyagePoint(state, secondHard))
}

func TestGachaVoyageChestCannotBorrowStarsOrClaimTwice(t *testing.T) {
	state := newGachaState(time.Now())
	result := &GachaActionResult{}
	id := "c1-hard-1"
	state.Stars["s1"] = 3
	state.Stars["v2h1"] = 3
	state.Stars["v1h1"] = 2
	require.ErrorIs(t, claimGachaVoyageChest(state, id, result), ErrGachaVoyageChest)
	state.Stars["v1h1"] = 3
	require.ErrorIs(t, claimGachaVoyageChest(state, id, result), ErrGachaVoyageChest, "uncleared stars cannot unlock chests")
	state.Cleared["v1h1"] = true
	state.Mats["training_manual"] = gachaMaxResource
	before := state.Gold
	require.ErrorIs(t, claimGachaVoyageChest(state, id, result), ErrGachaCapacity)
	assert.Equal(t, before, state.Gold)
	assert.False(t, state.VoyageClaims[id])
	state.Mats["training_manual"] = 0
	require.NoError(t, claimGachaVoyageChest(state, id, result))
	assert.True(t, state.VoyageClaims[id])
	assert.Len(t, result.Drops, 4)
	assert.ErrorIs(t, claimGachaVoyageChest(state, id, result), ErrGachaVoyageChest)
	intent := GachaActionIntent{Action: "voyage_chest", RequestID: uuid.NewString(), ItemID: &id}
	require.NoError(t, ValidateGachaAction(intent))
	count := 10
	intent.Count = &count
	assert.ErrorIs(t, ValidateGachaAction(intent), ErrGachaIntent)
}

func TestGachaVoyageReplayKeepsBestStarsAndSeparatesOneTimeAwards(t *testing.T) {
	state := newGachaState(time.Now())
	state.Captain = &GachaCaptain{Level: 8}
	point := gachaVoyage.Stages["v1h1"]
	snapshot := &GachaRunSnapshot{Squad: state.Squad}
	for _, stars := range []int{1, 3, 2, 3} {
		result := &GachaFinishResult{Win: true}
		report := &GachaBattleReport{Win: true, Stars: stars}
		require.NoError(t, awardGachaVoyageMilestones(state, point, stars, result))
		require.NoError(t, settleGachaVoyagePoint(state, point, snapshot, report, result))
	}
	assert.Equal(t, 3, state.Stars[point.ID])
	assert.True(t, state.Cleared[point.ID])
	assert.Equal(t, 1, state.Mats["field_notes"])
	assert.Equal(t, 1, state.Mats["expedition_atlas"])
}

func TestGachaVoyageSupplyCombatPaysBorrowedOathCostWithoutCampaignMarks(t *testing.T) {
	state := newGachaState(time.Now())
	state.Captain = &GachaCaptain{Level: 10}
	own := state.Girls[state.Squad[0]]
	own.Vigil = &GachaVigil{Path: "lantern", Rank: 1, Overdraw: true}
	snapshot := &GachaRunSnapshot{Squad: state.Squad}
	issueGachaVigil(state, snapshot)
	point := gachaVoyage.Stages["res_manifest"]
	require.NoError(t, settleGachaVoyagePoint(state, point, snapshot, &GachaBattleReport{Win: true, Stars: 2}, &GachaFinishResult{Win: true}))
	assert.Equal(t, gachaVigil.StrainGain, own.Vigil.Strain)
	assert.Zero(t, own.Vigil.Marks)
}

func TestGachaVoyageFailedAndAbandonedRunsCannotWriteStars(t *testing.T) {
	state := newGachaState(time.Now())
	point := gachaVoyage.Stages["res_manifest"]
	snapshot := &GachaRunSnapshot{Squad: state.Squad}
	gold := state.Gold
	for _, report := range []*GachaBattleReport{{Win: false, Stars: 0}, {Win: true, Stars: 3}} {
		require.NoError(t, settleGachaVoyagePoint(state, point, snapshot, report, &GachaFinishResult{Win: false}))
		assert.False(t, state.Cleared[point.ID])
		assert.Zero(t, state.Stars[point.ID])
		assert.Equal(t, gold, state.Gold)
	}
}

func TestGachaVoyageNormalizesOrphanStarsWithoutFabricatingClears(t *testing.T) {
	state := newGachaState(time.Now())
	state.VoyageEdition = 1
	state.Stars["res_manifest"], state.Stars["s1"] = 3, 2
	state.Cleared["s1"] = true
	migrateGachaVoyage(state)
	assert.Zero(t, state.Stars["res_manifest"])
	assert.False(t, state.Cleared["res_manifest"])
	assert.Equal(t, 2, state.Stars["s1"])
	point := &GachaVoyagePoint{GachaStage: GachaStage{UnlockStage: "s2"}, Requires: []string{"s1"}}
	assert.ErrorIs(t, checkGachaVoyagePoint(state, point), ErrGachaLocked)
	state.Cleared["s2"] = true
	assert.NoError(t, checkGachaVoyagePoint(state, point))
}

func TestGachaVoyageEffortRewardsAndSweepSources(t *testing.T) {
	for _, id := range []string{"v1s1", "v1h1", "v1n1", "res_ink"} {
		point := gachaVoyage.Stages[id]
		require.NotNil(t, point)
		prizes := map[string]int{}
		for _, prize := range point.Prize {
			prizes[prize.Item] += prize.Amount
		}
		if point.Kind == "nightmare" {
			assert.Equal(t, 1, prizes["effort_advanced"])
		} else {
			assert.Positive(t, prizes["effort_stone"])
			assert.Equal(t, point.Prize, point.SweepPrize, "sweep grants the same configured materials")
		}
		if id == "res_ink" {
			assert.Equal(t, 5, prizes["effort_stone"])
			assert.Equal(t, 1, prizes["effort_advanced"])
		}
	}
	assert.True(t, gachaVoyage.Stages["s1"].SweepEnabled)
	assert.Empty(t, gachaVoyage.Stages["s1"].SweepPrize)
}

func TestGachaHighSeasProgressionAndCardSources(t *testing.T) {
	for index, chapter := range gachaVoyage.Chapters {
		for tier, mode := range []string{"story", "hard", "nightmare"} {
			for _, id := range chapter.Routes[mode] {
				point := gachaVoyage.Stages[id]
				require.Equal(t, []int{5, 10, 12}[tier], point.Cost)
				require.Equal(t, []int{0, 3, 3}[tier], point.DailyLimit)
				if tier == 0 {
					require.Zero(t, point.ShardSR)
					require.Zero(t, point.ShardSSR)
				}
				if index >= 4 {
					level := 60 + (index-4)*5
					require.LessOrEqual(t, point.EnemyLv, gachaCatalog.Growth.MaxLevel, "named nightmare guards use valid card levels")
					state := newGachaState(time.Now())
					for _, gate := range point.Requires {
						state.Cleared[gate] = true
					}
					state.Captain.Level = level - 1
					require.ErrorIs(t, checkGachaVoyagePoint(state, point), ErrGachaLocked)
					state.Captain.Level = level
					require.NoError(t, checkGachaVoyagePoint(state, point))
					delete(state.Cleared, point.Requires[0])
					require.ErrorIs(t, checkGachaVoyagePoint(state, point), ErrGachaLocked)
					if tier == 2 {
						if len(point.MonsterTeam) > 0 {
							require.Len(t, point.MonsterTeam, GachaSquadLimit)
							if point.HasBoss {
                                require.Contains(t, point.MonsterTeam, point.MainBoss)
                                require.Contains(t, point.MonsterTeam, point.SubBoss)
                                require.NotEqual(t, point.MainBoss, point.SubBoss)
                            }
						} else { require.NotNil(t, gachaGirl(point.Guard)) }
					}
				}
			}
			state := newGachaState(time.Now())
			for _, id := range chapter.Routes[mode] {
				state.Cleared[id] = true
				state.Stars[id] = 3
			}
			for step, chest := range chapter.Chests[mode] {
				before := state.Token
				require.NoError(t, claimGachaVoyageChest(state, chest.ID, &GachaActionResult{}), chest.ID)
				require.GreaterOrEqual(t, state.Token-before, []int{40, 90, 200}[step])
				if tier == 1 {
					selected := 0
					for _, prize := range chest.Prize {
						girl, whole := voyageCardPrize(prize.Item)
						if whole {
							require.NotNil(t, girl)
							require.False(t, gachaCardHasSource(girl, "world"))
							require.True(t, gachaCardHasSource(girl, "voyage"))
							require.True(t, gachaCardOwned(state.Girls[girl.ID]))
							selected++
						}
					}
					require.Equal(t, 1, selected, chest.ID)
				}
			}
		}
	}
	for index, cards := range [][2]string{{"c11", "c14"}, {"c19", "c24"}, {"xs043", "xs146"}, {"xs180", "xs187"}, {"xs066", "xs069"}} {
		chapter := gachaVoyage.Chapters[index+4]
		for tier, line := range []struct {
			mode   string
			shards int
		}{{"hard", 2}, {"nightmare", 3}} {
			ids := chapter.Routes[line.mode]
			end := gachaVoyage.Stages[ids[len(ids)-1]]
			require.Equal(t, []GachaVoyagePrize{{Item: "shard:" + cards[tier], Amount: line.shards}}, end.CardShardDrops)
			for _, prize := range end.SweepPrize {
				require.False(t, strings.HasPrefix(prize.Item, "shard:"), "fixed shards must not be awarded twice")
			}
		}
	}
}
