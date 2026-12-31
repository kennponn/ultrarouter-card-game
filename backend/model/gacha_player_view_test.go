package model

import (
	"fmt"
	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
	"sort"
	"strings"
	"testing"
	"time"
)

func TestGachaPlayerView(t *testing.T) {
	secret := "server-only-sentinel"
	defense := GachaAdventureDefense{Squad: []string{"a"}, Girls: map[string]*GachaOwnedGirl{"a": {Level: 55, Star: 6, Gems: []string{secret}}, "hidden-bench-only": {Level: 22}}}
	snap := GachaBattleSnapshot{UID: "a0", HP: 1234, Alive: true, Identity: map[string]any{"girlId": "a", "spd": secret}, CombatState: map[string]any{"training": secret}}
	u := GachaBattleUnit{GachaBattleSnapshot: snap, Atk: 9999, Spd: 8888, Branch: secret, GirlID: "a"}
	r := &GachaBattleReport{Allies: []GachaBattleUnit{u}, Waves: [][]GachaBattleUnit{{u}}, Events: []GachaBattleEvent{{Src: "a0", Units: []GachaBattleSnapshot{snap}, FXFlags: map[string]any{"gem": secret}}}}
	lock := &GachaAdventureDay{Opponents: []GachaAdventureOpponent{{Defense: defense}}, Enemy: map[string]GachaAdventureHealth{"a": {HP: 11, MaxHP: 110, CombatCarry: map[string]any{"chip": secret}}}}
	s := &GachaGameState{Daily: GachaGameDaily{Adventure: lock}, Friends: &GachaFriendState{Lease: &GachaBorrowReceipt{Defense: defense, Unit: u, GirlID: "a"}}, Tower: &GachaTowerState{Locked: &defense}, Progression: &GachaProgressionState{DualWings: &GachaDualWings{Teams: []GachaAdventureDefense{defense}}}}
	run := &GachaRunResult{Save: s, Result: r}
	arena := &GachaArenaResult{Report: r}
	activity := &GachaActivityBattle{Report: r}
	ladder := &GachaLadderResult{Report: r}
	worldBoss := &GachaWorldBossResult{Replay: &GachaWorldBossReplay{Stats: &GachaGuildWarReplayDetails{}}, View: &GachaWorldBossView{Save: s}}
	room := &GachaArenaRoomView{Match: arena}
	queue := &GachaArenaQueueView{Match: arena}
	action := &GachaActionResult{Save: s, Adventure: &GachaAdventureReceipt{Report: r}, ActivityBattle: activity, Practice: []*GachaBattleReport{r}, Arena: arena, Ladder: ladder, Room: room, Queue: queue, GuildBattle: &GachaGuildBattleResult{Report: r}, WorldBoss: worldBoss}
	before, err := common.Marshal(action)
	require.NoError(t, err)
	require.Contains(t, string(before), secret)
	for _, v := range []any{run, action, &GachaProfile{Save: s, ActiveRun: run}, &GachaFinishResult{Save: s}, &GachaBountyView{Save: s}, &GachaGuildWarView{Save: s}, &GachaTowerView{Save: s}, &GachaWorldBossView{Save: s}, worldBoss, &GachaFriendView{Save: s}, &GachaDualFriendView{Save: s}, arena, activity, ladder, queue, &GachaArenaLobby{Room: room}} {
		b, err := common.Marshal(GachaPlayerView(v))
		require.NoError(t, err)
		for _, key := range []string{secret, "hidden-bench-only", "9999", "8888", "combat_carry", "\"gems\"", "\"branch\""} {
			require.NotContains(t, string(b), key, "%T", v)
		}
		switch v.(type) {
		case *GachaArenaResult, *GachaActivityBattle, *GachaLadderResult:
			require.Contains(t, string(b), "\"events\"")
			require.Contains(t, string(b), "\"stats\"")
			require.NotContains(t, string(b), "\"hp\":1234")
		case *GachaArenaQueueView, *GachaArenaLobby:
			require.NotContains(t, string(b), "\"events\"")
			require.Contains(t, string(b), "\"stats\"")
		default:
			require.Contains(t, string(b), "\"level\":55")
			require.Contains(t, string(b), "\"hp\":10,\"max_hp\":100")
		}
	}
	after, err := common.Marshal(action)
	require.NoError(t, err)
	require.Equal(t, before, after)
	for _, save := range []*GachaGameState{s, nil} {
		envelope := &GachaActionResult{Save: save, WorldBoss: worldBoss}
		data, err := common.Marshal(GachaPlayerView(envelope))
		require.NoError(t, err)
		expected := 0
		if save != nil {
			expected = 1
		}
		require.Equal(t, expected, strings.Count(string(data), `"save":`))
		require.Nil(t, GachaActionPlayerView(envelope, false).WorldBoss.View.Save)
		require.Same(t, s, worldBoss.View.Save)
	}
	patch, err := computeGachaPatchDocuments(displaySave(&GachaGameState{}), displaySave(s), nil, nil)
	require.NoError(t, err)
	data, err := common.Marshal(patch)
	require.NoError(t, err)
	require.NotContains(t, string(data), secret)
}
func TestGachaPlayerViewBorrowedRun(t *testing.T) {
	snap := GachaBattleSnapshot{UID: "a0", HP: 1250, Shield: 250, Alive: true}
	report := &GachaBattleReport{
		Allies: []GachaBattleUnit{{GachaBattleSnapshot: snap, GirlID: "a", MaxHP: 5000}},
		Events: []GachaBattleEvent{{Src: "a0", Units: []GachaBattleSnapshot{snap}}},
	}
	battleJSON, err := common.Marshal(report)
	require.NoError(t, err)
	state := &GachaGameState{}
	for _, loan := range []*GachaBorrowReceipt{nil, {GirlID: "a"}} {
		raw, err := common.Marshal(GachaRunSnapshot{Borrowed: loan})
		require.NoError(t, err)
		run, err := gachaRunView(&GachaRun{ReadyAt: 1, Snapshot: GachaDocument(raw), BattleReport: GachaDocument(battleJSON)}, state, 7)
		require.NoError(t, err)
		require.Equal(t, loan == nil, run.OwnSquadOnly)
		slim, err := common.Marshal(slimGachaActionPayload(run))
		require.NoError(t, err)
		var retry GachaRunResult
		require.NoError(t, common.Unmarshal(slim, &retry))
		require.Nil(t, retry.Save)
		for _, candidate := range []*GachaRunResult{run, &retry} {
			view := GachaPlayerView(candidate).(*publicRun)
			if loan != nil {
				require.Equal(t, 100, view.Result.Allies[0].MaxHP)
				require.Equal(t, 25, view.Result.Events[0].Units[0].HP)
				require.Equal(t, 5, view.Result.Events[0].Units[0].Shield)
			} else {
				require.Equal(t, 5000, view.Result.Allies[0].MaxHP)
				require.Equal(t, 1250, view.Result.Events[0].Units[0].HP)
			}
			require.Equal(t, 5000, candidate.Result.Allies[0].MaxHP)
		}
		data, err := common.Marshal(GachaPlayerView(&GachaProfile{Save: state, ActiveRun: run}))
		require.NoError(t, err)
		require.NotContains(t, string(data), "own_squad_only")
		require.Equal(t, 1, strings.Count(string(data), `"save":`))
		require.Same(t, state, run.Save)
		if loan != nil {
			require.NotContains(t, string(data), `"maxHp":5000`)
			require.Contains(t, string(data), `"maxHp":100`)
		}
	}
	// A pre-change receipt can no longer prove whether a friend was present.
	legacy := GachaPlayerView(&GachaRunResult{Result: report}).(*publicRun)
	require.Equal(t, 100, legacy.Result.Allies[0].MaxHP)
	require.Equal(t, 1250, report.Events[0].Units[0].HP)
}

func TestGachaPlayerViewTrialStats(t *testing.T) {
	report := &GachaBattleReport{
		Allies: []GachaBattleUnit{{GachaBattleSnapshot: GachaBattleSnapshot{UID: "a"}}},
		Waves:  [][]GachaBattleUnit{{{GachaBattleSnapshot: GachaBattleSnapshot{UID: "b"}}}},
		Events: []GachaBattleEvent{{Src: "a", Targets: []GachaBattleTarget{{UID: "b", Damage: 30, Absorbed: 4}}}},
	}
	action := &GachaActionResult{Practice: []*GachaBattleReport{report, report}}
	view := GachaActionPlayerView(action, false)
	require.Len(t, view.Practice, 2)
	for _, fight := range view.Practice {
		require.Len(t, fight.Events, 1)
		require.Len(t, fight.Allies, 1)
		require.EqualValues(t, 34, fight.Stats.Cards[0][0].Damage)
		require.EqualValues(t, 30, fight.Stats.Cards[1][0].Taken)
	}
	action.Practice = action.Practice[:1]
	action.ActivityBattle = &GachaActivityBattle{Mode: "seven_day", Report: report}
	raw, err := common.Marshal(action)
	require.NoError(t, err)
	var stored GachaActionResult
	require.NoError(t, common.Unmarshal(raw, &stored))
	for _, receipt := range []*GachaActionResult{action, &stored} {
		b, err := common.Marshal(GachaPlayerView(receipt))
		require.NoError(t, err)
		require.NotContains(t, string(b), `"practice"`)
		require.Contains(t, string(b), `"events"`)
		require.Equal(t, 1, strings.Count(string(b), `"stats"`))
		require.Contains(t, string(b), `"damage":34`)
		require.Len(t, receipt.Practice[0].Events, 1)
		require.Len(t, receipt.ActivityBattle.Report.Events, 1)
	}
}

func TestGachaPlayerViewStats(t *testing.T) {
	unit := func(id, name string) GachaBattleUnit {
		return GachaBattleUnit{GirlID: name, Name: name, GachaBattleSnapshot: GachaBattleSnapshot{UID: id}}
	}
	r := &GachaBattleReport{Allies: []GachaBattleUnit{unit("a", "ally")}, Waves: [][]GachaBattleUnit{{unit("e", "first")}, {unit("e", "second")}},
		Events: []GachaBattleEvent{
			{Src: "a", Kind: "action", Skill: true, Targets: []GachaBattleTarget{{UID: "e", Damage: 50, Absorbed: 10, Reflected: 5, SelfHeal: 3, Parts: []GachaBattleTarget{{UID: "e", Damage: 50}}}}},
			{Src: "e", Wave: 1, Targets: []GachaBattleTarget{{UID: "a", Damage: 20}, {UID: "e", Heal: 7, Shield: 2}, {UID: "e", Cost: true, Damage: 6}}},
		}}
	stats := displayBattle(r, false).Stats
	require.Len(t, stats.Cards[1], 2)
	a, b, c := stats.Cards[0][0], stats.Cards[1][0], stats.Cards[1][1]
	require.Equal(t, []int64{60, 25, 3, 5, 50, 10, 20, 7, 2, 0}, []int64{a.Damage, a.Taken, a.Healing, b.Damage, b.Taken, b.Absorbed, c.Damage, c.Healing, c.Shielding, c.Taken})
}
func TestGachaLateRankGrowth(t *testing.T) {
	for rank, want := range map[int]float64{1: 0, 15: 14, 16: 15.5, 19: 20, 20: 23.5, 25: 33, 60: 99.5} {
		require.Equal(t, want, equipmentRankSteps(rank, true, false))
		require.Equal(t, float64(rank-1), equipmentRankSteps(rank, false, false))
		require.Equal(t, float64(rank-1), equipmentRankSteps(rank, true, true))
	}
	d := GachaAdventureDefense{PowerVersion: 17, Girls: map[string]*GachaOwnedGirl{"a": {}}}
	state := d.state()
	require.True(t, state.Girls["a"].previousRankGrowth)
	require.False(t, state.Girls["a"].previousEquipmentGrowth)
	require.Equal(t, 17, state.rosterPowerVersion())
	require.False(t, d.Girls["a"].previousRankGrowth)
}

// Fixed synthetic roster and 6v6 event stream. Times measure JSON encoding
// plus the projection for the new format, not network, SQL or simulation.
func TestGachaPublicPayloadMetrics(t *testing.T) {
	day := &GachaAdventureDay{}
	r := &GachaBattleReport{Version: 2, TotalN: 6, Rounds: 20, Waves: [][]GachaBattleUnit{{}}}
	for island := 0; island < 15; island++ {
		d := GachaAdventureDefense{PowerVersion: gachaPowerVersion, Girls: map[string]*GachaOwnedGirl{}}
		for i := 0; i < 6; i++ {
			id := fmt.Sprintf("xs%03d", 1+island*6+i)
			d.Squad = append(d.Squad, id)
			d.Girls[id] = &GachaOwnedGirl{Star: 6, Level: 140, Gems: []string{strings.Repeat("g", 48), strings.Repeat("g", 48)}, Chips: []string{strings.Repeat("c", 64)}, Curio: strings.Repeat("q", 48)}
		}
		day.Opponents = append(day.Opponents, GachaAdventureOpponent{Name: "演练守军", Rank: island + 1, Defense: d})
	}
	frames := []GachaBattleSnapshot{}
	for i := 0; i < 12; i++ {
		uid := fmt.Sprintf("u%d", i)
		snap := GachaBattleSnapshot{UID: uid, HP: 11000, Rage: 20, Alive: true, CombatState: map[string]any{"carry": strings.Repeat("v", 64)}}
		u := GachaBattleUnit{GachaBattleSnapshot: snap, GirlID: fmt.Sprintf("xs%03d", 1+i), Name: "演练伙伴", MaxHP: 12000, Atk: 800, Spd: 320, Slot: i % 6}
		if i < 6 {
			r.Allies = append(r.Allies, u)
		} else {
			r.Waves[0] = append(r.Waves[0], u)
		}
		frames = append(frames, snap)
	}
	for i := 0; i < 240; i++ {
		r.Events = append(r.Events, GachaBattleEvent{Seq: i + 1, Kind: "action", Round: 1 + i/12, Src: frames[i%12].UID, Targets: []GachaBattleTarget{{UID: frames[(i+6)%12].UID, Damage: 12, Absorbed: 2}}, Units: frames})
	}
	profile := &GachaProfile{Save: &GachaGameState{Daily: GachaGameDaily{Adventure: day}}}
	for _, c := range []struct {
		name    string
		payload any
	}{
		{"guards", profile}, {"live", &GachaRunResult{Result: r, OwnSquadOnly: true}}, {"history", &GachaArenaResult{Report: r}},
	} {
		var sizes [2]int
		var samples [2][]int64
		for n := -3; n < 50; n++ {
			for k := 0; k < 2; k++ {
				i := (k + n + 4) % 2
				start := time.Now()
				v := c.payload
				if i == 1 {
					v = GachaPlayerView(v)
				}
				data, err := common.Marshal(v)
				elapsed := time.Since(start).Microseconds()
				require.NoError(t, err)
				if n >= 0 {
					samples[i] = append(samples[i], elapsed)
				}
				sizes[i] = len(data)
			}
		}
		require.Less(t, sizes[1], sizes[0])
		for i, v := range samples {
			sort.Slice(v, func(i, j int) bool { return v[i] < v[j] })
			t.Logf("public_payload scenario=%s public=%d bytes=%d p50_us=%d p95_us=%d n=%d", c.name, i, sizes[i], v[24], v[47], len(v))
		}
	}
}

func TestGachaPlayerViewPeerBarsAndVisuals(t *testing.T) {
	snap := GachaBattleSnapshot{UID: "a", Alive: true, HP: 1250, Shield: 250, Identity: map[string]any{"maxHp": float64(5000), "spd": 9988},
		CombatState: map[string]any{
			"formation":  map[string]any{"resources": map[string]any{"药材": 2, "atk": 9988}, "marks": []any{map[string]any{"key": "印", "owner": "a", "power": 9988}}},
			"nightmares": []any{map[string]any{"form": "wolf", "flankSlot": 0, "power": 9988}},
			"s":          map[string]any{"orb": map[string]any{"flankSlot": 2, "power": 9988}},
		},
		Joinery: &GachaJoineryState{Peg: 2, Pulses: []GachaJoineryPulse{{Power: 9988}}, Mark: &GachaJoineryMark{HP: 9988}},
	}
	u := GachaBattleUnit{GachaBattleSnapshot: snap, MaxHP: 5000}
	report := &GachaBattleReport{Allies: []GachaBattleUnit{u}, Events: []GachaBattleEvent{{Units: []GachaBattleSnapshot{snap}, Targets: []GachaBattleTarget{{HPSet: 9988, Parts: []GachaBattleTarget{{HPSet: 9988}}}}}}}
	view := displayPeerBattle(report, true)
	require.Equal(t, 100, view.Allies[0].MaxHP)
	require.Equal(t, 25, view.Events[0].Units[0].HP)
	require.Equal(t, 5, view.Events[0].Units[0].Shield)
	b, err := common.Marshal(view)
	require.NoError(t, err)
	for _, visible := range []string{"药材", "flankSlot", "wolf", "pulse_count", "marked"} {
		require.Contains(t, string(b), visible)
	}
	for _, private := range []string{"9988", "5000", "1250", "hp_set"} {
		require.NotContains(t, string(b), private)
	}
	require.Equal(t, 9988, report.Events[0].Targets[0].Parts[0].HPSet)
	require.Equal(t, float64(5000), snap.Identity["maxHp"])
	require.Equal(t, 1250, report.Events[0].Units[0].HP)

	health := []GachaGuildWarCardHealth{{GirlID: "a", HP: 1250, MaxHP: 5000}}
	guild := &GachaGuildWarReportView{
		Stats: []GachaGuildWarSideStats{{HP: 1250, MaxHP: 5000, Roster: []GachaGuildWarMemberView{{Health: health}}}},
		Bouts: []GachaGuildWarBout{{EndHealth: [][]GachaGuildWarCardHealth{health}}},
	}
	shown := GachaPlayerView(guild).(*GachaGuildWarReportView)
	require.EqualValues(t, 25, shown.Stats[0].HP)
	require.Equal(t, 25, shown.Stats[0].Roster[0].Health[0].HP)
	require.Equal(t, 100, shown.Bouts[0].EndHealth[0][0].MaxHP)
	require.Equal(t, 5000, guild.Bouts[0].EndHealth[0][0].MaxHP)
	require.EqualValues(t, 1250, guild.Stats[0].HP)
}

func TestGachaPlayerViewWorkbenchEffects(t *testing.T) {
	// Use the worker's wire types, including JSON arrays and nested numbers.
	var report GachaBattleReport
	require.NoError(t, common.Unmarshal([]byte(`{
		"allies":[{"uid":"a0","girlId":"c01","maxHp":5000,"hp":1250}],
		"waves":[[{"uid":"e0","monsterId":"m001","maxHp":5000,"hp":1250}]],
		"events":[{"kind":"action","skill_key":"test-cast","src":"e0",
			"fxFlags":{"charged":true,"power":9988},
			"fxRegistrations":[{"kind":"test","uid":"a0","column":0,"stats":9988}],
			"fxContext":{"monsterTargets":["a0",{"stats":9988}],
				"monsterCues":[{"kind":"damage","target":"a0","damage":42,"unit":{"atk":9988}}],
				"legion27":{"locked":["a0"],"stats":9988},"summon26":{"type":"wolf","hp":9988},
				"river":{"drops":3,"power":9988},"rift23":{"form":{"stats":9988}},"raw":9988},
			"targets":[{"uid":"a0","damage":42,"riverBeat":2,"revived":true,"parts":[{"uid":"a0","hp_set":9988}]}],
			"units":[{"uid":"a0","hp":1250,"combatState":{"formation":{
				"riftCompanion":{"type":"wolf","hp":9988},"marks":[{"key":"test","power":9988}]}}}]
		}]
	}`), &report))
	for _, project := range []func(*GachaBattleReport, bool) *publicBattle{displayBattle, displayPeerBattle} {
		hidden := project(&report, false)
		require.Empty(t, hidden.Events)
		require.Empty(t, hidden.Allies)
		require.Empty(t, hidden.Waves)
	}
	view := displayPeerBattle(&report, true)
	require.Len(t, view.Events, 1)
	e := view.Events[0]
	require.Equal(t, "test-cast", e.SkillKey)
	require.Equal(t, 25, e.Units[0].HP)
	require.Equal(t, 2, e.Targets[0].RiverBeat)
	require.True(t, e.Targets[0].Revived)
	require.Equal(t, true, e.FXFlags["charged"])
	require.Equal(t, float64(0), e.FXRegistrations[0]["column"])
	context, err := common.Marshal(e.FXContext)
	require.NoError(t, err)
	require.JSONEq(t, `{"monsterTargets":["a0"],"monsterCues":[{"kind":"damage","target":"a0","damage":42}],
		"legion27":{"locked":["a0"]},"summon26":{"type":"wolf"},"river":{"drops":3}}`, string(context))
	raw, err := common.Marshal(view)
	require.NoError(t, err)
	require.Contains(t, string(raw), `"alive":true`)
	for _, private := range []string{"9988", "5000", "1250", "hp_set"} {
		require.NotContains(t, string(raw), private)
	}
	require.Equal(t, 9988, report.Events[0].Targets[0].Parts[0].HPSet)
}

func TestGachaWorkbenchLegacyCollection(t *testing.T) {
	// Existing IDs are the keys of the server save, independent of catalog order.
	legacy := GachaGameState{Girls: map[string]*GachaOwnedGirl{}, Squad: []string{"c01", "c13", "xs039", "xs078", "xs128", "xs271"}}
	for i := 1; i <= 271; i++ {
		id := fmt.Sprintf("xs%03d", i)
		if i <= 28 {
			id = fmt.Sprintf("c%02d", i)
		}
		legacy.Girls[id] = &GachaOwnedGirl{Level: 30, Star: 5, Shards: i, Copies: 2, Gems: newGachaGemSlots()}
	}
	raw, err := common.Marshal(&legacy)
	require.NoError(t, err)
	var restored GachaGameState
	require.NoError(t, common.Unmarshal(raw, &restored))
	normalizeGachaTeams(&restored)
	require.Equal(t, legacy.Squad, restored.Squad)
	require.Equal(t, legacy.Squad, restored.Teams[0])
	for id, own := range legacy.Girls {
		require.NotNil(t, gachaGirl(id), id)
		require.Equal(t, own, restored.Girls[id], id)
		require.True(t, gachaCardOwned(restored.Girls[id]), id)
	}
	units, err := gachaSquadUnits(&restored, "ally", "a")
	require.NoError(t, err)
	require.Len(t, units, len(legacy.Squad))
	for i, u := range units {
		require.Equal(t, legacy.Squad[i], u.GirlID)
	}
}
