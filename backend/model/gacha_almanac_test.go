package model

import (
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestAlmanacCalendar(t *testing.T) {
	for _, month := range []time.Month{1, 2, 4, 12} {
		t0 := time.Date(2028, month, 1, 0, 0, 0, 0, gameZone)
		s := newGachaState(t0)
		require.NoError(t, syncAlmanac(s, t0))
		a := s.Almanac
		require.Len(t, a.Pages, 1)
		require.Len(t, a.rewards()[0], 1)
		end := t0.AddDate(0, 1, 0)
		require.Equal(t, end.UnixMilli(), a.End)
		require.NoError(t, syncAlmanac(s, end.Add(-time.Second)))
		require.Len(t, a.Pages, 4)
		a.XP = 6000
		loot, _ := a.pending()
		for _, key := range []string{"season_s_choice", "season_sr_choice", "season_harbor_ssr", "chip_choice_chest_purple", "curio_choice_chest_purple", "gem_choice_chest_purple"} {
			require.Equal(t, 1, loot[key], key)
		}
		require.Zero(t, loot["season_ssr_choice"])
		require.Zero(t, loot["summon_sr_choice"])
		require.Equal(t, 30, loot["permits"])
		require.Equal(t, 100000, loot["gold"])
		require.NoError(t, syncAlmanac(s, end))
		require.Zero(t, s.Almanac.XP)
		require.Len(t, s.Almanac.Pages, 1)
		require.Len(t, s.Mailbox.Messages, 1)
		require.Equal(t, loot, s.Mailbox.Messages[0].Resources)
		require.NoError(t, syncAlmanac(s, end))
		require.Len(t, s.Mailbox.Messages, 1)
	}
}

func TestAlmanacStarPassMilestones(t *testing.T) {
	now := time.Date(2027, 1, 31, 18, 0, 0, 0, gameZone)
	s := newGachaState(now)
	require.NoError(t, normalizeGachaProgression(s, now, DefaultGachaProgressionConfig()))
	require.NoError(t, syncGachaMailbox(s))
	require.NoError(t, syncAlmanac(s, now))
	a := s.Almanac
	a.XP = 6000
	free, _ := a.pending()
	require.Zero(t, free["gold_pouch"])
	require.Zero(t, free["curio_choice_chest_apocalypse"])
	s.Mailbox.Redeemed[gachaStarPassMarker] = true
	syncAlmanacAccess(s)
	rows := a.rewards()
	require.Equal(t, 30000, rows[0][0]["gold"]+rows[0][1]["gold"])
	require.Equal(t, almanacLoot{"gold": 2000}, rows[0][2])
	for _, level := range []int{25, 45} {
		require.Equal(t, almanacLoot{"permits": 20, "gold": 20000, "season_s_choice": 1, "gold_pouch": 1}, rows[level-1][1])
	}
	require.Equal(t, almanacLoot{"curio_ticket": 20, "season_sr_choice": 1, "curio_choice_chest_red": 1, "curio_choice_chest_apocalypse": 1}, rows[34][1])

	// A late unlock collects only the extra lanes. Unclaimed levels roll
	// into one letter without repeating the already collected milestones.
	a.Claimed[0], a.XP = 35, 3500
	in := GachaActionIntent{Action: "almanac_claim", ItemID: &a.Month}
	require.NoError(t, applyAlmanac(s, in, &GachaActionResult{}, now))
	require.ErrorIs(t, applyAlmanac(s, in, &GachaActionResult{}, now), ErrGachaFunds)
	for _, id := range []string{"gold_pouch", "curio_choice_chest_red", "curio_choice_chest_apocalypse"} {
		require.Equal(t, 1, s.Mats[id], id)
	}
	a.XP = 6000
	require.NoError(t, syncAlmanac(s, now.AddDate(0, 0, 1)))
	require.Len(t, s.Mailbox.Messages, 1)
	rest := s.Mailbox.Messages[0].Resources
	require.Equal(t, 1, rest["gold_pouch"])
	require.Equal(t, 1, rest["curio_choice_chest_apocalypse"])
}

func TestAlmanacDeliveryRetry(t *testing.T) {
	now := time.Date(2027, 2, 28, 23, 59, 0, 0, gameZone)
	s := newGachaState(now)
	require.NoError(t, syncAlmanac(s, now))
	s.Almanac.XP = 100
	require.NoError(t, syncGachaMailbox(s))
	for i := range 199 {
		s.Mailbox.Messages = append(s.Mailbox.Messages, &GachaMailMessage{ID: fmt.Sprint(i), CreatedAt: now.UnixMilli()})
	}
	full := &GachaMailMessage{ID: "system:overflow", CreatedAt: now.UnixMilli(), Resources: map[string]int{"gold": gachaMaxGold}}
	s.Mailbox.Messages = append(s.Mailbox.Messages, full)
	next := now.Add(time.Minute)
	for range 2 {
		require.NoError(t, syncAlmanac(s, next))
		require.Equal(t, "2027-03", s.Almanac.Month)
		require.Equal(t, 10000, s.Almanac.Pending["2027-02"]["gold"])
		require.Zero(t, s.Almanac.XP)
	}
	full.Claimed = true
	for range 2 {
		require.NoError(t, syncAlmanac(s, next))
		require.Empty(t, s.Almanac.Pending)
		require.Len(t, s.Mailbox.Messages, 201)
		require.Equal(t, 10000, s.Mailbox.Messages[200].Resources["gold"])
	}
}

func TestAlmanacPages(t *testing.T) {
	now := time.Date(2027, 2, 16, 0, 0, 0, 0, gameZone)
	s := newGachaState(now)
	require.NoError(t, syncAlmanac(s, now))
	a := s.Almanac
	a.Focus = 2
	recordAlmanac(s, "books", 4)
	require.Equal(t, 230, a.XP)
	require.Equal(t, 3, a.Pages[1].Tasks["books"])
	require.Equal(t, 1, a.Pages[0].Tasks["books"])
	for _, key := range []string{"story", "resources", "return", "gear", "arena"} {
		recordAlmanac(s, key, almanacGoals[key]+1)
	}
	require.Len(t, a.Free, 4)
	require.Equal(t, 4, a.Pages[1].Done)
	require.Equal(t, 2, a.Pages[0].Tasks["arena"])
	require.NoError(t, syncAlmanac(s, now.AddDate(0, 0, 1)))
	require.Empty(t, a.Free)
	a.XP = 3980
	a.Claimed[0] = 39
	require.NoError(t, syncGachaMailbox(s))
	s.Mailbox.Redeemed[gachaStarPassMarker] = true
	require.NoError(t, syncAlmanac(s, now.AddDate(0, 0, 1)))
	require.Len(t, a.Claimed, 1)
	a.Claimed = append(a.Claimed, 0, 0)
	require.NoError(t, syncAlmanac(s, now.AddDate(0, 0, 1)))
	loot, ends := a.pending()
	require.Equal(t, []int{39, 39, 40}, ends)
	require.Equal(t, 2, loot["season_s_choice"])
	require.Equal(t, 2, loot["season_sr_choice"])
	a.Claimed = ends
	recordAlmanac(s, "practice", 1)
	require.Equal(t, 4010, a.XP)
	loot, _ = a.pending()
	require.Equal(t, 1, loot["chip_choice_chest_origin"])
	require.Equal(t, 1, loot["chip_choice_chest_red"])
	a.XP = 6000
	loot, _ = a.pending()
	require.Equal(t, 1, loot["season_ssr_choice"])
	require.Equal(t, 2, loot["season_harbor_ssr"])
	require.NoError(t, syncAlmanac(s, now.AddDate(0, 1, 0)))
	require.Len(t, s.Almanac.Claimed, 1)
}
func TestAlmanacCards(t *testing.T) {
	for _, r := range []string{"a", "s", "sr", "ssr"} {
		key := "season_" + r + "_choice"
		box := gachaItems.Items[key].ChoiceChest
		for _, g := range gachaCatalog.Girls {
			require.Equal(t, g.Rarity == box.Rarity && !(g.Rarity == "SSR" && gachaCardHasSource(&g, "world")), slices.Contains(box.Choices, g.ID), g.ID)
		}
		s := newGachaState(time.Now())
		s.Mats[key] = 2
		id := box.Choices[0]
		delete(s.Girls, id)
		owned := false
		in := GachaActionIntent{Action: "choice_chest_open", Choice: &id, ItemID: &key, Enabled: &owned}
		require.NoError(t, applyGachaChoiceChest(s, in, &GachaActionResult{}))
		require.True(t, gachaCardOwned(s.Girls[id]))
		require.ErrorIs(t, applyGachaChoiceChest(s, in, &GachaActionResult{}), ErrGachaChoiceChanged)
		require.Equal(t, 1, s.Mats[key])
		owned = true
		require.NoError(t, applyGachaChoiceChest(s, in, &GachaActionResult{}))
		require.Equal(t, box.DuplicateShards, s.Girls[id].Shards)
	}
	require.Equal(t, almanacWishes, gachaItems.Items["season_harbor_ssr"].ChoiceChest.Choices)
}
func TestAlmanacPractice(t *testing.T) {
	now := time.Date(2027, 2, 22, 0, 0, 0, 0, gameZone)
	s := newGachaState(now)
	require.NoError(t, syncAlmanac(s, now))
	a := s.Almanac
	for q, ids := range [][]string{nil, {"c07", "c04", "c28", "c06"}, {"c16", "c07", "c04", "c28"}, {"c07", "c28", "c06", "c08", "c04", "c16"}, {"c07", "c28", "c06", "c08", "c04", "c16"}} {
		in := GachaActionIntent{Action: "almanac_trial", ItemID: &a.Month, Count: &q, Squad: &ids}
		if q == 0 {
			in.Squad = nil
			in.Choice = &a.Wish
		}
		if q == 4 {
			x := "left"
			in.Choice = &x
		}
		require.NoError(t, validateAlmanac(in))
		out := &GachaActionResult{}
		require.NoError(t, applyAlmanac(s, in, out, now))
		require.NotEmpty(t, out.Practice)
		for _, report := range out.Practice {
			require.NotEmpty(t, report.Events)
		}
		if q == 0 {
			retry := &GachaActionResult{}
			require.NoError(t, almanacTrial(s, in, retry))
			require.Equal(t, out.Practice, retry.Practice)
		}
		if q != 0 && !a.Pages[q-1].Solved {
			t.Errorf("formation %d did not meet target", q)
		}
	}
	require.Equal(t, 120, s.Stamina)
	require.Equal(t, 1030, a.XP)
}
