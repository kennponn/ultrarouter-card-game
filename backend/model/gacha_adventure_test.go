package model

import (
	"fmt"
	"maps"
	"math/rand/v2"
	"slices"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestGachaAdventureFinalIslandShardPool(t *testing.T) {
	chest := gachaAdventure.Shards[15]
	require.Equal(t, 4, chest.Amount)
	expected := []string{}
	for _, girl := range gachaCatalog.Girls {
		if girl.Rarity == "SSR" && !gachaCardHasSource(&girl, "world") {
			expected = append(expected, girl.ID)
		}
	}
	require.ElementsMatch(t, expected, chest.Cards)
	now := time.Now()
	state := newGachaState(now)
	for index, id := range chest.Cards {
		draws := 0
		rewards, err := adventurePrize(15, func(n int) (int, error) {
			draws++
			if draws == 3 {
				require.Equal(t, len(expected), n)
				return index, nil
			}
			return 0, nil
		})
		require.NoError(t, err)
		require.Equal(t, 4, rewards["shard:"+id])
		before, ok := gachaIssuedResource(state, "shard:"+id)
		require.True(t, ok)
		require.NoError(t, grantGachaIssuedResources(state, rewards, &GachaActionResult{}, now))
		require.Equal(t, before+4, state.Girls[id].Shards)
	}
	var shop []string
	for _, offer := range gachaAdventure.Offers {
		if len(offer.Resource) > 6 && offer.Resource[:6] == "shard:" {
			shop = append(shop, offer.Resource)
		}
	}
	require.ElementsMatch(t, []string{"shard:c04", "shard:c07"}, shop)
}

func TestGachaAdventureMilestonesAndRewardBudget(t *testing.T) {
	want := []string{"S", "S", "SR", "SR", "SSR"}
	require.Len(t, gachaAdventure.Islands, 15)
	require.Len(t, gachaAdventure.Shards, 5)
	for i, rarity := range want {
		chest := gachaAdventure.Shards[(i+1)*3]
		require.Equal(t, rarity, chest.Rarity)
		for _, id := range chest.Cards {
			girl := gachaGirl(id)
			require.NotNil(t, girl)
			require.Equal(t, rarity, girl.Rarity)
			if rarity != "SSR" {
				require.True(t, gachaCardHasSource(girl, "voyage"))
			}
			require.False(t, gachaCardHasSource(girl, "world"))
		}
	}
	rng := rand.New(rand.NewPCG(145, 291))
	totals := map[string]int{}
	const voyages = 1000
	for day := 0; day < voyages; day++ {
		coins, gold, tokens, shards := 0, 0, 0, 0
		for i := 1; i <= 15; i++ {
			drop, err := adventurePrize(i, func(n int) (int, error) { return rng.IntN(n), nil })
			require.NoError(t, err)
			coins += drop["adventure_coin"]
			gold += drop["gold"]
			tokens += drop["token"]
			require.Greater(t, drop["gold"], 0)
			for id, amt := range drop {
				totals[id] += amt
				if len(id) > 6 && id[:6] == "shard:" {
					shards += amt
					require.Zero(t, i%3)
				}
			}
		}
		require.GreaterOrEqual(t, coins, 420)
		require.LessOrEqual(t, coins, 480)
		require.Equal(t, 15, tokens)
		require.GreaterOrEqual(t, gold, 720*gachaGoldUnit)
		require.LessOrEqual(t, gold, 780*gachaGoldUnit)
		require.Equal(t, 24, shards)
	}
	t.Logf("%d complete routes, 15000 islands, summed grants: %v", voyages, totals)
}

func TestGachaAdventureCombatCarriesWoundsAcrossSlotsAndReserves(t *testing.T) {
	attack := battleTestState([]string{"c01", "c12"}, 30, 2)
	defense := battleTestState([]string{"c08", "c06"}, 25, 2)
	copy := adventureDefense(defense)
	day := GachaAdventureDay{Crew: map[string]GachaAdventureHealth{"c01": {HP: 0, MaxHP: 100, Rage: 15}, "c12": {HP: 50, MaxHP: 100, Rage: 45}}, Enemy: map[string]GachaAdventureHealth{"c08": {HP: 1, MaxHP: 2, Rage: 37}}}
	report, err := fightAdventure(attack, &day, copy.state(), battleTestRNG())
	require.NoError(t, err)
	require.False(t, report.Allies[0].Alive)
	require.Equal(t, report.Allies[1].MaxHP/2, report.Allies[1].HP)
	require.Equal(t, 45, report.Allies[1].Rage)
	require.Equal(t, report.Waves[0][0].MaxHP/2, report.Waves[0][0].HP)
	require.Equal(t, 37, report.Waves[0][0].Rage)
	require.NotEmpty(t, report.Events[0].Units)
	require.NotEmpty(t, report.Events[len(report.Events)-1].Units)
	for _, event := range report.Events {
		if event.Kind == "action" {
			require.Empty(t, event.Units, "adventure must request the log-only report")
		}
	}
	require.Zero(t, day.Crew["c01"].HP)
	attack.Squad = []string{"c01"}
	_, err = fightAdventure(attack, &day, copy.state(), battleTestRNG())
	require.ErrorIs(t, err, ErrGachaAdventureTeam)
	attack.Girls["c06"] = &GachaOwnedGirl{Level: 1, Star: 1}
	attack.Squad = []string{"c06", "c01"}
	report, err = fightAdventure(attack, &day, copy.state(), battleTestRNG())
	require.NoError(t, err)
	require.Equal(t, report.Allies[0].MaxHP, report.Allies[0].HP)
	require.False(t, report.Allies[1].Alive)
}

func TestGachaAdventureLongBattleLogFitsWorkerFrame(t *testing.T) {
	testLongMirrorBattles(t, true)
}

func TestGachaBattleLongArenaReplay(t *testing.T) {
	testLongMirrorBattles(t, false)
}

func testLongMirrorBattles(t *testing.T, logOnly bool) {
	t.Helper()
	// Highly reactive mirror teams used to fail repeatedly on the same seed.
	// Keep everyone alive to exercise all 60 rounds and the timeout receipt.
	for index, ids := range [][]string{
		{"xs039", "xs038", "xs048", "xs033", "xs043", "xs056"},
		{"xs262", "xs257", "xs253", "xs255", "xs249", "xs254"},
	} {
		t.Run(ids[0], func(t *testing.T) {
			if !logOnly {
				t.Setenv("GACHA_BATTLE_WORKER_MODE", []string{"pool", "oneshot"}[index])
			}
			state := difficultyPlayer(ids, 120, 12, 75, true)
			allies, err := gachaSquadUnits(state, "ally", "a")
			require.NoError(t, err)
			guards, err := gachaSquadUnits(state, "enemy", "e")
			require.NoError(t, err)
			for i, u := range append(allies, guards...) {
				u.MaxHP, u.HP, u.Rage = 100000000, 100000000, 65
				u.Atk, u.SpAtk, u.Def, u.SpDef = 100, 100, 10000, 10000
				// Fix the modules as well as the combat seed for repeatable replays.
				item := gachaCurio{Template: fmt.Sprintf("%02d", i+1), Quality: "galaxy", Rank: 1, Level: 150}
				for _, key := range slices.Sorted(maps.Keys(gachaCurios.Conversion)) {
					if len(item.Modules) == gachaCurios.Qualities[curioQuality(item.Quality)].Lines-2 {
						break
					}
					if !slices.Contains(gachaCurios.Templates[item.Template].Directed, key) {
						item.Modules = append(item.Modules, key)
					}
				}
				_, ok := parseGachaCurio(item.id())
				require.True(t, ok)
				u.runtimeOwn.Curio = item.id()
			}
			b := gachaCombat{allies: allies, waves: [][]*gachaCombatUnit{guards}, rng: battleTestRNG(), formula: gachaCatalog.Formula, report: &GachaBattleReport{}, pvp: true, logOnly: logOnly}
			report, err := b.run(60)
			require.NoError(t, err)
			require.True(t, report.TimedOut)
			require.False(t, report.Win)
			require.Equal(t, 60, report.Rounds)
			require.Greater(t, len(report.Events), 2000)
			if logOnly {
				raw, err := common.Marshal(report)
				require.NoError(t, err)
				require.Less(t, len(raw), gachaBattleMaxFrameBytes/4)
			} else {
				// Every event needs the full team, including unchanged units.
				for _, event := range report.Events {
					require.Len(t, event.Units, 12)
					for _, unit := range event.Units {
						if !unit.Alive || unit.HP <= 0 {
							t.Fatalf("missing replay state at event %d for %s", event.Seq, unit.UID)
						}
					}
				}
			}
			for _, u := range append(allies, guards...) {
				require.Equal(t, true, u.runtimeCarry["continuing"])
				require.Positive(t, u.HP)
			}
		})
	}
}

func TestGachaAdventureShopAndRoundEligibility(t *testing.T) {
	st := battleTestState([]string{"c01"}, 1, 1)
	now := time.Date(2026, 12, 2, 12, 0, 0, 0, gameZone)
	st.Daily = GachaGameDaily{Date: gachaDay(now), Adventure: &GachaAdventureDay{Round: 2}}
	d := st.Daily.Adventure
	d.Route = adventureRoute(1)
	d.Opponents = []GachaAdventureOpponent{{Rank: 1, Defense: adventureDefense(st)}}
	quote := adventureQuote(st, d)
	sweep := GachaActionIntent{Action: "adventure_sweep", Choice: &quote}
	out := &GachaActionResult{}
	require.ErrorIs(t, applyGachaAdventure(nil, 1, st, sweep, out, now), ErrGachaAdventure)
	d.FirstClear = true
	require.NoError(t, applyGachaAdventure(nil, 1, st, sweep, out, now))
	require.Equal(t, 15, d.Cleared)
	require.ErrorIs(t, applyGachaAdventure(nil, 1, st, sweep, out, now), ErrGachaAdventure)
	rain := adventureOffer("rain")
	st.Mats["adventure_coin"] = rain.Price * 2
	require.NoError(t, buyGachaAdventure(st, d, rain, 1, out, now))
	require.True(t, gachaCardOwned(st.Girls["c24"]))
	require.ErrorIs(t, buyGachaAdventure(st, d, rain, 1, out, now), ErrGachaShopLimit)
	require.Equal(t, rain.Price, st.Mats["adventure_coin"])
	regenGachaState(st, now.AddDate(0, 0, 1))
	require.Nil(t, st.Daily.Adventure)
	require.Equal(t, rain.Price, st.Mats["adventure_coin"])
}

func TestGachaAdventureRejectsCorruptDayWithoutPanic(t *testing.T) {
	base := func() *GachaAdventureDay {
		return &GachaAdventureDay{Round: 1, Route: adventureRoute(1), Opponents: []GachaAdventureOpponent{{Rank: 1, Defense: adventureDefense(battleTestState([]string{"c01"}, 1, 1))}}}
	}
	for name, corrupt := range map[string]func(*GachaAdventureDay){
		"negative island":       func(d *GachaAdventureDay) { d.Cleared = -1 },
		"extra reset":           func(d *GachaAdventureDay) { d.Round = 3 },
		"empty route":           func(d *GachaAdventureDay) { d.Route = nil },
		"bad defender index":    func(d *GachaAdventureDay) { d.Route[0] = 1 },
		"missing defender card": func(d *GachaAdventureDay) { d.Opponents[0].Defense.Girls = nil },
		"invented first clear":  func(d *GachaAdventureDay) { d.FirstClear = true },
		"bad wound":             func(d *GachaAdventureDay) { d.Crew = map[string]GachaAdventureHealth{"c01": {HP: 2, MaxHP: 1}} },
		"bad rage": func(d *GachaAdventureDay) {
			d.Enemy = map[string]GachaAdventureHealth{"c01": {HP: 1, MaxHP: 1, Rage: -1}}
		},
		"unknown stock":  func(d *GachaAdventureDay) { d.Bought = map[string]int{"missing": 1} },
		"negative stock": func(d *GachaAdventureDay) { d.Bought = map[string]int{"rain": -1} },
		"excess stock":   func(d *GachaAdventureDay) { d.Bought = map[string]int{"rain": 2} },
	} {
		t.Run(name, func(t *testing.T) {
			st := battleTestState([]string{"c01"}, 1, 1)
			st.Daily.Adventure = base()
			corrupt(st.Daily.Adventure)
			quote := adventureQuote(st, st.Daily.Adventure)
			err := applyGachaAdventure(nil, 1, st, GachaActionIntent{Action: "adventure_fight", Choice: &quote}, &GachaActionResult{}, time.Now())
			require.ErrorIs(t, err, ErrGachaRunState)
		})
	}
	// A shop visit may precede the day's first route, and prior dead cards may be
	// dismantled or benched without losing their wound record.
	require.NoError(t, validateGachaAdventureDay(&GachaAdventureDay{Bought: map[string]int{"rain": 1}}))
	d := base()
	d.Crew = map[string]GachaAdventureHealth{"c12": {MaxHP: 100}}
	require.NoError(t, validateGachaAdventureDay(d))
}

func TestGachaAdventureDefensePreservesSixMemberCombatAndExcludesLedger(t *testing.T) {
	ids := []string{"c01", "c12", "c06", "c08", "c05", "c13"}
	require.Len(t, ids, GachaSquadLimit)
	s := battleTestState(ids, 50, 5)
	s.Girls["c17"] = &GachaOwnedGirl{Level: 1, Star: 3}
	s.Girls["c01"].Investment = &GachaCardInvestment{Paid: map[string]int{"gold": 12345}}
	snapshot := adventureDefense(s)
	before, err := gachaSquadUnits(s, "enemy", "e")
	require.NoError(t, err)
	after, err := gachaSquadUnits(snapshot.state(), "enemy", "e")
	require.NoError(t, err)
	require.Len(t, after, GachaSquadLimit)
	for i := range before {
		require.Equal(t, before[i].GachaBattleUnit, after[i].GachaBattleUnit)
		require.Nil(t, snapshot.Girls[ids[i]].Investment)
		require.Zero(t, snapshot.Girls[ids[i]].Shards)
	}
	require.Equal(t, &GachaOwnedGirl{Star: 3}, snapshot.Girls["c17"])
	require.Equal(t, 12345, s.Girls["c01"].Investment.Paid["gold"])
}

func TestGachaAdventureRejectsInvalidRewardRules(t *testing.T) {
	rules := gachaAdventure
	rules.Rewards.TokenEvery = 0
	require.Error(t, validateGachaAdventureRules(rules))
	rules = gachaAdventure
	rules.Offers = append([]GachaShopItem{}, rules.Offers...)
	rules.Offers[0].Resource = "card:missing"
	require.Error(t, validateGachaAdventureRules(rules))
}
