package model

import (
	"encoding/json"
	"math/rand/v2"
	"os/exec"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func runRawTestBattle(mode string, request any) ([]byte, error) {
	return runGachaBattleWorker(mode, request, 25*time.Second, json.Valid)
}

func TestGachaWorkbenchAllProfilesUseAuthoritativeRuntime(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("Node.js runtime unavailable")
	}
	require.Len(t, gachaCatalog.Girls, 271)
	for _, id := range []string{"xs039", "xs078", "xs080", "xs145", "xs192", "xs238", "xs271"} {
		t.Run(id, func(t *testing.T) {
			girl := gachaGirl(id)
			require.NotNil(t, girl)
			state := &GachaGameState{Squad: []string{id}, Girls: map[string]*GachaOwnedGirl{id: {Level: 30, Star: max(5, gachaInitialStars(girl)), Gems: newGachaGemSlots()}}}
			stage := GachaStage{EnemyLv: 20, EnemyCount: 3, Waves: 2, StarRound: 20}
			report, err := simulateGachaCombat(state, stage, rand.New(rand.NewPCG(19, 91)))
			require.NoError(t, err)
			require.Equal(t, 2, report.Version)
			require.Len(t, report.Waves, 2)
			require.NotEmpty(t, report.Events)
			require.Equal(t, id, report.Allies[0].GirlID)
			acted := false
			for _, e := range report.Events {
				acted = acted || e.Kind == "action" && e.Src == "a0"
			}
			require.True(t, acted)
		})
	}
}

func TestGachaWorkbenchRuntimeRejectsUnavailableWorker(t *testing.T) {
	t.Setenv("PATH", t.TempDir())
	state := &GachaGameState{Squad: []string{"xs271"}, Girls: map[string]*GachaOwnedGirl{"xs271": {Level: 10, Star: 5, Gems: newGachaGemSlots()}}}
	report, err := simulateGachaCombat(state, GachaStage{EnemyLv: 10, EnemyCount: 1, Waves: 1, StarRound: 10}, rand.New(rand.NewPCG(19, 91)))
	require.ErrorIs(t, err, ErrGachaBattleUnavailable)
	require.Nil(t, report)
}

func TestGachaWorkbenchReworkedSkillKeys(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("Node.js runtime unavailable")
	}
	for _, id := range []string{"c01", "c03", "c04", "c09", "c10", "c19", "c22", "c24"} {
		t.Run(id, func(t *testing.T) {
			state := battleTestState([]string{id}, 60, 5)
			stage := GachaStage{Waves: 1, EnemyCount: 1, EnemyLv: 1, StarRound: 10, HPScale: 200}
			report, err := simulateGachaCombat(state, stage, battleTestRNG())
			require.NoError(t, err)
			skills := gachaGirl(id).Skills
			want := map[string]string{"normal": skills.Normal.Name, "skill": skills.Skill.Name, id + "-skill-2": skills.Ultimate.Name}
			for _, action := range displayBattle(report, true).Events {
				if action.Src != "a0" || action.Kind != "action" || action.Passive || action.Skipped {
					continue
				}
				if name, ok := want[action.SkillKey]; ok {
					require.NotEmpty(t, name)
					require.Equal(t, name, action.SkillName)
					require.Equal(t, action.SkillKey != "normal", action.Skill)
					require.NotEmpty(t, action.Targets)
					delete(want, action.SkillKey)
				}
			}
			require.Empty(t, want, "missing action keys after the worker and player-view round trip")
		})
	}
}

func TestGachaWorkbenchWorkerSaturation(t *testing.T) {
	for range cap(battleWorkerSlots) {
		battleWorkerSlots <- struct{}{}
		defer func() { <-battleWorkerSlots }()
	}
	_, err := runRawTestBattle("native", nil)
	require.ErrorIs(t, err, ErrGachaBattleBusy)
}

func TestGachaEmptyEquipmentStillSupportsRoleAwakening(t *testing.T) {
	state := battleTestState([]string{"c01", "c06", "c08", "c12"}, 30, 5)
	card := state.Girls["c01"]
	card.Level, card.Star, card.Awakening, card.Branch = 60, 12, 3, GachaAwakeningBranches("c01")[0].ID
	base, err := gachaSquadUnits(state, "ally", "a")
	require.NoError(t, err)
	card.Talent, card.TalentNodes = "nova", make([]int, len(gachaCultivation.RoleAwakening.Layers)*gachaNodesPerLayer)
	card.TalentNodes[1] = 3
	units, err := gachaSquadUnits(state, "ally", "a")
	require.NoError(t, err)
	require.Greater(t, units[0].Spd, base[0].Spd)
	require.Equal(t, base[0].Rage, units[0].Rage)
	report, err := simulateGachaCombat(state, GachaStage{EnemyLv: 30, EnemyCount: 4, Waves: 1, StarRound: 20}, battleTestRNG())
	require.NoError(t, err)
	require.NotEmpty(t, report.Events)
	for _, event := range report.Events {
		for _, unit := range event.Units {
			require.GreaterOrEqual(t, unit.Rage, 0)
			require.LessOrEqual(t, unit.Rage, 110)
		}
	}
}

func TestGachaBattlePoolMatchesOneshotAndNoCrossBattlePollution(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("Node.js runtime unavailable")
	}
	ShutdownGachaBattlePool()
	t.Cleanup(ShutdownGachaBattlePool)

	t.Setenv("GACHA_BATTLE_WORKERS", "1")
	t.Setenv("GACHA_BATTLE_MAX_RUNS_PER_WORKER", "100")

	lineups := [][]string{
		{"c01", "c06"},
		{"c04", "c08", "c12"},
		{"xs039", "c01"},
		{"xs078", "c06"},
		{"xs080", "c12"},
		{"xs145", "xs192"},
		{"xs238", "xs271"},
		{"c01", "c04", "c06", "c08"},
		{"xs039", "xs078", "xs238"},
		{"xs145", "xs271", "c12"},
	}

	// Collect 22 deterministic battles across different seeds, waves, and lineups on a single pooled worker.
	t.Setenv("GACHA_BATTLE_WORKER_MODE", "pool")
	poolOutputs := make([][]byte, 22)
	for i := range 22 {
		if i == 10 {
			// Deliberately send a malformed encounter mid-sequence to verify error isolation & recovery.
			_, err := runRawTestBattle("native", map[string]any{"allies": []any{}, "waves": []any{}})
			require.ErrorIs(t, err, ErrGachaBattleInput)
		}
		squad := lineups[i%len(lineups)]
		state := battleTestState(squad, 25+i%10, 5)
		stage := GachaStage{EnemyLv: 18 + i%8, EnemyCount: 2 + i%3, Waves: 1 + i%2, StarRound: 18}
		rng := rand.New(rand.NewPCG(uint64(100+i), uint64(900+i*17)))
		report, err := simulateGachaCombat(state, stage, rng)
		require.NoError(t, err, "pool battle %d", i)
		raw, err := json.Marshal(report)
		require.NoError(t, err)
		poolOutputs[i] = raw
	}

	// Compare selected battles (start, before/after error, end) byte-for-byte with oneshot mode.
	t.Setenv("GACHA_BATTLE_WORKER_MODE", "oneshot")
	for _, idx := range []int{0, 5, 9, 10, 11, 16, 21} {
		squad := lineups[idx%len(lineups)]
		state := battleTestState(squad, 25+idx%10, 5)
		stage := GachaStage{EnemyLv: 18 + idx%8, EnemyCount: 2 + idx%3, Waves: 1 + idx%2, StarRound: 18}
		rng := rand.New(rand.NewPCG(uint64(100+idx), uint64(900+idx*17)))
		report, err := simulateGachaCombat(state, stage, rng)
		require.NoError(t, err, "oneshot battle %d", idx)
		raw, err := json.Marshal(report)
		require.NoError(t, err)
		require.Equal(t, string(raw), string(poolOutputs[idx]), "pool output must match oneshot output identically at index %d", idx)
	}
}

func TestGachaBattlePoolTimeoutKillsAndRespawns(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("Node.js runtime unavailable")
	}
	// Minimal framed worker that hangs when mode == "hang" and responds immediately when mode == "ok".
	testScript := `
const vm = require('node:vm');
function writeFrame(obj) {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32BE(payload.length, 0);
  process.stdout.write(header);
  process.stdout.write(payload);
}
let pending = Buffer.alloc(0), runs = 0;
process.stdin.on('data', chunk => {
  pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
  while (pending.length >= 4) {
    const len = pending.readUInt32BE(0);
    if (pending.length < 4 + len) break;
    const msg = JSON.parse(pending.subarray(4, 4 + len).toString('utf8'));
    pending = pending.subarray(4 + len);
    if (msg.type === 'init') {
      writeFrame({ type: 'ready', pid: process.pid, rssBytes: process.memoryUsage().rss });
    } else if (msg.type === 'run') {
      if (msg.mode === 'hang') {
        while (true) {}
      }
      if (msg.mode === 'exit') process.exit(1);
      if (msg.mode === 'corrupt') { writeFrame({id:msg.id + 1,ok:true,result:{}}); continue; }
      if (msg.mode === 'no_flag') { writeFrame({id:msg.id,result:{}}); continue; }
      if (msg.mode === 'invalid') { writeFrame({id:msg.id,ok:true,result:{}}); continue; }
      if (msg.mode === 'exception') { writeFrame({id:msg.id,ok:false,error:'private diagnostic'}); continue; }
      runs++;
      writeFrame({ id: msg.id, ok: true, result: { pid: process.pid, runs }, rssBytes: process.memoryUsage().rss, runs });
    }
  }
});
`
	pool := newGachaBattleWorkerPool(1, testScript, []byte(`[]`))
	defer pool.shutdown()
	cfg := gachaBattlePoolConfig{Mode: "pool", Workers: 1, MaxRuns: 500, MaxRSSByte: 256 << 20, Timeout: 5 * time.Second}

	first, err := pool.run("ok", []byte(`{}`), 2*time.Second, cfg, json.Valid)
	require.NoError(t, err)
	var firstResp struct {
		PID int `json:"pid"`
	}
	require.NoError(t, json.Unmarshal(first, &firstResp))

	_, err = pool.run("hang", []byte(`{}`), 150*time.Millisecond, cfg, json.Valid)
	require.ErrorIs(t, err, ErrGachaBattleUnavailable)
	require.Equal(t, int64(1), pool.killedCount.Load())

	second, err := pool.run("ok", []byte(`{}`), 2*time.Second, cfg, json.Valid)
	require.NoError(t, err)
	var secondResp struct {
		PID int `json:"pid"`
	}
	require.NoError(t, json.Unmarshal(second, &secondResp))
	require.NotEqual(t, firstResp.PID, secondResp.PID, "timed-out worker must be killed and replaced by a new process")
	for _, tc := range []struct {
		mode, reason string
		attempts     uint64
	}{
		{"exit", "worker_transport", 2},
		{"corrupt", "worker_transport", 2},
		{"no_flag", "worker_transport", 2},
		{"invalid", "report_invalid", 1},
		{"exception", "script_error", 1},
	} {
		t.Run(tc.mode, func(t *testing.T) {
			start := pool.nextReqID.Load()
			killed := pool.killedCount.Load()
			result, err := pool.run(tc.mode, []byte(`{}`), 3*time.Second, cfg, func(raw []byte) bool {
				var report battleWorkerReport
				return common.Unmarshal(raw, &report) == nil && report.valid(6, 1, 1, 30)
			})
			require.Nil(t, result)
			require.ErrorIs(t, err, ErrGachaBattleUnavailable)
			require.ErrorContains(t, err, tc.reason)
			require.NotContains(t, err.Error(), "private diagnostic")
			require.Equal(t, tc.attempts, pool.nextReqID.Load()-start)
			require.Equal(t, int64(tc.attempts), pool.killedCount.Load()-killed)
			_, err = pool.run("ok", []byte(`{}`), 2*time.Second, cfg, json.Valid)
			require.NoError(t, err, "next player must be able to acquire the single slot")
		})
	}
}

func TestGachaBattlePoolCompetitionLongFight(t *testing.T) {
	// The lower-HP team still wins when it preserves a larger fraction.
	// Products exceed int64, so a signed overflow or float comparison is unsafe.
	require.Positive(t, compareCompetitionHP(5_000_000_001, 10_000_000_000, 10_000_000_000, 20_000_000_000))
	require.Zero(t, compareCompetitionHP(5_000_000_000, 10_000_000_000, 10_000_000_000, 20_000_000_000))
	for _, attacking := range []bool{true, false} {
		state := battleTestState([]string{"c01"}, 1, 1)
		left, err := gachaSquadUnits(state, "ally", "a")
		require.NoError(t, err)
		right, err := gachaSquadUnits(state, "enemy", "e")
		require.NoError(t, err)
		for _, u := range []*gachaCombatUnit{left[0], right[0]} {
			u.MaxHP, u.HP, u.Atk, u.SpAtk, u.Def, u.SpDef = 100_000_000, 75_000_000, 100, 100, 10000, 10000
		}
		if attacking {
			right[0].MaxHP, right[0].HP = 200_000_000, 100_000_000
		} else {
			left[0].MaxHP, left[0].HP = 200_000_000, 100_000_000
		}
		b := gachaCombat{allies: left, waves: [][]*gachaCombatUnit{right}, rng: battleTestRNG(), formula: gachaCatalog.Formula, report: &GachaBattleReport{}, pvp: true}
		start := time.Now()
		report, err := b.runLadderFight()
		require.NoError(t, err)
		require.Equal(t, 20, report.Rounds)
		require.True(t, report.TimedOut)
		require.Equal(t, attacking, report.Win)
		last := report.Events[len(report.Events)-1]
		require.Equal(t, "notice", last.Kind)
		require.Contains(t, last.SkillName, "剩余生命比例")
		require.Equal(t, len(report.Events), last.Seq)
		require.Equal(t, "state", report.Events[len(report.Events)-2].Kind)
		t.Logf("ladder capped battle rounds=%d events=%d elapsed=%s", report.Rounds, len(report.Events), time.Since(start))
	}
}

func TestGachaBattlePoolRejectsPartialPVPTimeout(t *testing.T) {
	state := battleTestState([]string{"c01"}, 1, 1)
	a, err := gachaSquadUnits(state, "ally", "a")
	require.NoError(t, err)
	b, err := gachaSquadUnits(state, "enemy", "e")
	require.NoError(t, err)
	original := a[0].HP
	combat := gachaCombat{allies: a, waves: [][]*gachaCombatUnit{b}, report: &GachaBattleReport{}, pvp: true}
	partial := []byte(`{"report":{"version":2,"total_n":1,"alive_n":1,"rounds":1,"allies":[{}],"waves":[[{}]],"events":[{"kind":"wave"}],"win":false,"timed_out":true},"final":[{"wave":-1,"uid":"a0","maxHp":100,"state":{"uid":"a0","hp":20,"alive":true}},{"wave":0,"uid":"e0","maxHp":100,"state":{"uid":"e0","hp":10,"alive":true}}]}`)
	require.False(t, combat.acceptNativeReport(partial, gachaCompetitionRoundLimit))
	require.Equal(t, original, a[0].HP)
	require.Empty(t, combat.report.Events)
}

func TestGachaBattleSnapshotReferences(t *testing.T) {
	base := GachaBattleSnapshot{UID: "a0", HP: 38, Alive: true, Rage: 53, CombatState: map[string]any{"turn": 3}}
	next := GachaBattleSnapshot{UID: "a0"}
	makeReport := func() *battleWorkerReport {
		r := &battleWorkerReport{ReusedSlots: []uint16{0, 1, 1}}
		r.Events = []GachaBattleEvent{
			{Units: []GachaBattleSnapshot{base}},
			{Units: []GachaBattleSnapshot{next}},
			{Units: []GachaBattleSnapshot{next}},
		}
		return r
	}
	r := makeReport()
	require.True(t, r.restoreSnapshots())
	require.Equal(t, base, r.Events[2].Units[0])
	require.Nil(t, r.ReusedSlots)
	for _, corrupt := range []func(*battleWorkerReport){
		func(r *battleWorkerReport) { r.ReusedSlots = r.ReusedSlots[:2] },
		func(r *battleWorkerReport) { r.ReusedSlots[0] = 1 },
		func(r *battleWorkerReport) { r.ReusedSlots[1] = 2 },
		func(r *battleWorkerReport) { r.Events[1].Wave = 1 },
		func(r *battleWorkerReport) { r.Events[1].Units[0].UID = "e0" },
		func(r *battleWorkerReport) { r.Events[0].Units = nil },
	} {
		r := makeReport()
		corrupt(r)
		require.False(t, r.restoreSnapshots())
	}
}

func TestGachaBattlePoolExplicitOutcome(t *testing.T) {
	for _, tc := range []struct {
		fields  string
		ok, win bool
	}{
		{`"win":true,"timed_out":false,"alive_n":1`, true, true},
		{`"win":false,"timed_out":false`, true, false},
		{`"win":false,"timed_out":true,"alive_n":1`, true, false},
		{`"win":null,"timed_out":false`, false, false},
		{`"timed_out":false`, false, false},
		{`"win":false`, false, false},
		{`"win":true,"timed_out":true,"alive_n":1`, false, false},
		{`"win":true,"timed_out":false`, false, false},
	} {
		var wire battleWorkerReport
		data := `{"version":2,"total_n":1,"rounds":1,"allies":[{}],"waves":[[{}]],"events":[{"kind":"wave"}],` + tc.fields + "}"
		require.NoError(t, common.Unmarshal([]byte(data), &wire))
		require.Equal(t, tc.ok, wire.valid(1, 1, 1, 30), tc.fields)
		if tc.ok {
			require.Equal(t, tc.win, wire.Win, tc.fields)
		}
	}
}

func TestGachaBattlePoolRotatesAtMaxRuns(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("Node.js runtime unavailable")
	}
	ShutdownGachaBattlePool()
	t.Cleanup(ShutdownGachaBattlePool)

	t.Setenv("GACHA_BATTLE_WORKER_MODE", "pool")
	t.Setenv("GACHA_BATTLE_WORKERS", "1")
	t.Setenv("GACHA_BATTLE_MAX_RUNS_PER_WORKER", "2")

	state := battleTestState([]string{"c01", "c06"}, 25, 5)
	stage := GachaStage{EnemyLv: 15, EnemyCount: 2, Waves: 1, StarRound: 15}
	for i := range 4 {
		_, err := simulateGachaCombat(state, stage, rand.New(rand.NewPCG(uint64(10+i), 77)))
		require.NoError(t, err)
	}
	pool := getGachaBattlePool(loadGachaBattlePoolConfig())
	require.GreaterOrEqual(t, pool.rotatedCount.Load(), int64(2))
	require.GreaterOrEqual(t, pool.spawnedCount.Load(), int64(2))
}

func TestGachaBattlePoolOneshotFallbackSwitch(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("Node.js runtime unavailable")
	}
	ShutdownGachaBattlePool()
	t.Cleanup(ShutdownGachaBattlePool)

	t.Setenv("GACHA_BATTLE_WORKER_MODE", "oneshot")
	state := battleTestState([]string{"c01"}, 20, 5)
	report, err := simulateGachaCombat(state, GachaStage{EnemyLv: 10, EnemyCount: 1, Waves: 1, StarRound: 10}, rand.New(rand.NewPCG(7, 13)))
	require.NoError(t, err)
	require.Equal(t, 2, report.Version)
	gachaBattlePoolMu.Lock()
	poolNil := gachaBattleDefaultPool == nil
	gachaBattlePoolMu.Unlock()
	require.True(t, poolNil, "oneshot mode must not initialize the persistent worker pool")
}

func BenchmarkSimulateGachaCombat(b *testing.B) {
	if _, err := exec.LookPath("node"); err != nil {
		b.Skip("Node.js runtime unavailable")
	}
	ShutdownGachaBattlePool()
	b.Cleanup(ShutdownGachaBattlePool)

	b.Setenv("GACHA_BATTLE_WORKER_MODE", "pool")
	b.Setenv("GACHA_BATTLE_WORKERS", "2")

	state := battleTestState([]string{"c01", "c06", "c08", "c12"}, 30, 5)
	stage := GachaStage{EnemyLv: 20, EnemyCount: 3, Waves: 1, StarRound: 20}
	// Warm up worker pool before timing.
	if _, err := simulateGachaCombat(state, stage, rand.New(rand.NewPCG(1, 2))); err != nil {
		b.Fatal(err)
	}
	b.ResetTimer()
	for i := range b.N {
		if _, err := simulateGachaCombat(state, stage, rand.New(rand.NewPCG(uint64(100+i), 42))); err != nil {
			b.Fatal(err)
		}
	}
}

const battlePendingCurio = "c2:02:red:1:1:0:_:1:hp,atk,cr::0"

func battlePendingState() *GachaGameState {
	state := battleTestState([]string{"c01", "c06", "c08", "c12", "c11", "c20"}, 60, 8)
	state.Girls["c01"].Curio = battlePendingCurio
	card := state.Girls["c06"]
	card.Level, card.Exp, card.PeakLevel = 0, 0, 60
	card.Training = &GachaCardTraining{Grade: 1}
	return state
}

func TestGachaBattleRosterProjectsLockedCardsOnce(t *testing.T) {
	state := battlePendingState()
	require.True(t, validGachaCurioState(state))
	locked := adventureDefense(state)
	raw, err := common.Marshal(locked)
	require.NoError(t, err)
	tower := &GachaTowerState{Locked: &GachaAdventureDefense{}, Blessing: "edge", Path: []string{"blade"}}
	require.NoError(t, common.Unmarshal(raw, tower.Locked))
	state.Girls["c01"].Curio = ""
	for _, tc := range []struct {
		key   string
		bonus any
	}{
		{battlePendingCurio, nil},
		{"c2:02:red:1:1:0:hp:0:::0", "hp"},
		{"c2:02:red:1:1:0:hp:1:hp,atk,cr::0", "hp"},
	} {
		tower.Locked.Girls["c01"].Curio = tc.key
		req, err := towerBattleRequest(tower, 196613)
		require.NoError(t, err)
		native := req["nativeUnits"].([]any)
		first := native[0].(map[string]any)
		row := req["equipment"].(map[string]any)["ally"].(map[string]any)["0"]
		require.Equal(t, first["equipment"], row)
		curio := row.(map[string]any)["curio"].(map[string]any)
		require.Equal(t, []any{tc.bonus}, curio["modules"])
		require.NotContains(t, curio, "candidates")
		require.Equal(t, tc.key, tower.Locked.Girls["c01"].Curio)
		require.Zero(t, native[1].(map[string]any)["unit"].(GachaBattleUnit).Level)
	}
	tower.Locked.Girls["c01"].Curio = "c2:02:red:1:1:0:_:0:::0"
	_, err = towerBattleRequest(tower, 1)
	require.Error(t, err)
	tower.Locked.Girls["c01"].Curio = battlePendingCurio
	tower.Locked.Girls["c06"].Training = nil
	_, err = towerBattleRequest(tower, 1)
	require.Error(t, err)
}

func TestGachaTowerWorkerParityAndRecovery(t *testing.T) {
	ShutdownGachaBattlePool()
	t.Cleanup(ShutdownGachaBattlePool)
	t.Setenv("GACHA_BATTLE_WORKERS", "1")
	t.Setenv("GACHA_BATTLE_MAX_RSS_MB", "512")
	t.Setenv("GACHA_BATTLE_MAX_RUNS_PER_WORKER", "100")
	locked := adventureDefense(battlePendingState())
	tower := &GachaTowerState{Locked: &locked, Blessing: "edge", Path: []string{"blade"}}
	req, err := towerBattleRequest(tower, 196613)
	require.NoError(t, err)
	before, err := common.Marshal(tower.Locked)
	require.NoError(t, err)
	t.Setenv("GACHA_BATTLE_WORKER_MODE", "pool")
	first, err := runRawTestBattle("tower", req)
	require.NoError(t, err)
	pool := getGachaBattlePool(loadGachaBattlePoolConfig())
	bad := req["equipment"].(map[string]any)["ally"].(map[string]any)["0"].(map[string]any)["curio"].(map[string]any)
	for _, mode := range []string{"pool", "oneshot"} {
		t.Setenv("GACHA_BATTLE_WORKER_MODE", mode)
		bad["modules"] = []any{"_"}
		_, err = runRawTestBattle("tower", req)
		require.ErrorIs(t, err, ErrGachaBattleInput)
		require.ErrorContains(t, err, "curio_slot")
		bad["modules"] = []any{nil}
		next, err := runRawTestBattle("tower", req)
		require.NoError(t, err)
		require.JSONEq(t, string(first), string(next))
		report, err := simulateTowerRuntime(tower)
		require.NoError(t, err)
		require.Zero(t, report.Allies[1].Level)
		stage := gachaCombatStage(*gachaStage("v5s1"), gachaDifficulty.issue("v5s1"))
		require.Len(t, stage.MonsterTeam, 6)
		migration, err := simulateGachaCombat(battlePendingState(), stage, battleTestRNG())
		require.NoError(t, err)
		require.Zero(t, migration.Allies[1].Level)
		// A reroll must still fight with the old bonus before confirmation.
		reroll := battlePendingState()
		reroll.Girls["c01"].Curio = "c2:02:red:1:1:0:hp:1:hp,atk,cr::0"
		require.True(t, validGachaCurioState(reroll))
		legacy := adventureDefense(reroll)
		legacy.StarGrowth = false
		legacyTower := &GachaTowerState{Locked: &legacy, Blessing: "edge", Path: []string{"blade"}}
		legacyReport, err := simulateTowerRuntime(legacyTower)
		require.NoError(t, err)
		require.Zero(t, legacyReport.Allies[1].Level)
		require.Equal(t, reroll.Girls["c01"].Curio, legacy.Girls["c01"].Curio)
		_, err = simulateGachaCombat(reroll, GachaStage{EnemyLv: 20, EnemyCount: 2, Waves: 1, StarRound: 15}, battleTestRNG())
		require.NoError(t, err)
		_, err = simulateGachaCombat(battlePendingState(), GachaStage{EnemyLv: 20, EnemyCount: 2, Waves: 1, StarRound: 15}, battleTestRNG())
		require.NoError(t, err)
	}
	require.Zero(t, pool.killedCount.Load(), "pure validation must not evict the healthy worker")
	t.Setenv("GACHA_BATTLE_WORKER_MODE", "pool")
	require.Len(t, pool.idle, 1)
	worker := <-pool.idle
	worker.kill()
	pool.idle <- worker
	recovered, err := runRawTestBattle("tower", req)
	require.NoError(t, err)
	require.JSONEq(t, string(first), string(recovered))
	require.Equal(t, int64(1), pool.killedCount.Load())
	require.Equal(t, int64(2), pool.spawnedCount.Load())
	after, err := common.Marshal(tower.Locked)
	require.NoError(t, err)
	require.JSONEq(t, string(before), string(after))
}

// Keep the lock/transaction tests independent of battle RNG while respecting
// the shape of the versioned six-on-six adapter.
func testTowerOutcome(win bool) *GachaBattleReport {
	report := &GachaBattleReport{
		Version: 2, Win: win, Rounds: 2, TotalN: 6,
		Allies: make([]GachaBattleUnit, 6),
		Waves:  [][]GachaBattleUnit{make([]GachaBattleUnit, 6)},
		Events: []GachaBattleEvent{{Kind: "wave"}},
	}
	if win {
		report.AliveN, report.Stars = 6, 2
	}
	return report
}

func TestGachaTowerPendingReceipt(t *testing.T) {
	runOnLockDecoupleDialects(t, func(t *testing.T, _ string) {
		now := time.Now()
		user := createLockDecoupleVeteran(t, "tower", now, 0)
		state := battlePendingState()
		seedLockDecouplePlayerState(t, user.Id, now, func(s *GachaGameState) {
			s.Squad = state.Squad
			for id, card := range state.Girls {
				s.Girls[id] = card
			}
		})
		in := GachaActionIntent{Action: "tower_fight", RequestID: uuid.NewString(), Count: lockDecoupleIntPtr(1), Choice: lockDecoupleStringPtr("1"), ItemID: lockDecoupleStringPtr("edge:blade")}
		t.Run("invalid report cannot be interpreted as defeat", func(t *testing.T) {
			for _, invalid := range []*GachaBattleReport{nil, {}, {Version: 2, Rounds: 1}} {
				result, err := runTowerAction(user.Id, in, now, func(*GachaTowerState) (*GachaBattleReport, error) {
					return invalid, nil
				})
				require.Nil(t, result)
				require.ErrorIs(t, err, ErrGachaBattleUnavailable)
				require.ErrorContains(t, err, "report_invalid")
			}
		})
		t.Run("rollback", func(t *testing.T) {
			t.Setenv("PATH", t.TempDir())
			_, err := applyGachaTowerAction(user.Id, in, now)
			require.ErrorIs(t, err, ErrGachaBattleUnavailable)
		})
		view, err := GetGachaTower(user.Id, now)
		require.NoError(t, err)
		require.Nil(t, view.Save.Tower.Locked)
		require.False(t, view.Save.Tower.Failed)
		before := view.Save.Mats["trial_coin"]
		result, err := applyGachaTowerAction(user.Id, in, now)
		require.NoError(t, err)
		require.True(t, result.ActivityBattle.Report.Win)
		require.Equal(t, before+towerCoin(1), result.Save.Mats["trial_coin"])
		replay, err := applyGachaTowerAction(user.Id, in, now)
		require.NoError(t, err)
		require.Equal(t, result.Revision, replay.Revision)
		require.Equal(t, result.ActivityBattle.Report.Win, replay.ActivityBattle.Report.Win)
		in.Count = lockDecoupleIntPtr(2)
		_, err = applyGachaTowerAction(user.Id, in, now)
		require.Error(t, err)
		view, err = GetGachaTower(user.Id, now)
		require.NoError(t, err)
		require.Equal(t, 1, view.Save.Tower.Cleared)
		require.Equal(t, before+towerCoin(1), view.Save.Mats["trial_coin"])
		require.Equal(t, battlePendingCurio, view.Save.Tower.Locked.Girls["c01"].Curio)
		// Subsequent floors keep the original roster even if the live party
		// changes. A deterministic defeat must settle normally exactly once.
		seedLockDecouplePlayerState(t, user.Id, now, func(s *GachaGameState) {
			s.Squad = []string{"c01"}
			s.Girls["c01"].Curio = ""
		})
		in.RequestID = uuid.NewString()
		// Exercise a real second-floor simulation on the persisted lock.
		// A transport failure afterwards must leave the previous win intact.
		_, err = runTowerAction(user.Id, in, now, func(s *GachaTowerState) (*GachaBattleReport, error) {
			report, err := simulateTowerRuntime(s)
			require.NoError(t, err)
			require.Len(t, report.Allies, 6)
			require.Zero(t, report.Allies[1].Level)
			require.Equal(t, battlePendingCurio, s.Locked.Girls["c01"].Curio)
			return nil, ErrGachaBattleUnavailable
		})
		require.ErrorIs(t, err, ErrGachaBattleUnavailable)
		calls := 0
		for range 2 {
			again, err := runTowerAction(user.Id, in, now, func(s *GachaTowerState) (*GachaBattleReport, error) {
				calls++
				require.Equal(t, battlePendingCurio, s.Locked.Girls["c01"].Curio)
				require.Len(t, s.Locked.Squad, 6)
				return testTowerOutcome(false), nil
			})
			require.NoError(t, err)
			require.True(t, again.Save.Tower.Failed)
			require.Equal(t, before+towerCoin(1), again.Save.Mats["trial_coin"])
		}
		require.Equal(t, 1, calls)
	})
}

func TestGachaTowerConcurrentSimulation(t *testing.T) {
	runOnLockDecoupleDialects(t, func(t *testing.T, _ string) {
		now := time.Date(2026, 12, 20, 14, 0, 0, 0, gameZone)
		seed := func(name string) int {
			user := createLockDecoupleVeteran(t, name, now, 0)
			seedLockDecouplePlayerState(t, user.Id, now, func(s *GachaGameState) {
				state := battlePendingState()
				s.Squad = state.Squad
				for id, card := range state.Girls {
					s.Girls[id] = card
				}
			})
			return user.Id
		}
		a, b := seed("towerA"), seed("towerB")
		intent := func() GachaActionIntent {
			return GachaActionIntent{Action: "tower_fight", RequestID: uuid.NewString(), Count: lockDecoupleIntPtr(1), Choice: lockDecoupleStringPtr("1"), ItemID: lockDecoupleStringPtr("edge:blade")}
		}
		paused, resume, done := make(chan struct{}), make(chan struct{}), make(chan error, 1)
		defer func() {
			select {
			case <-resume:
			default:
				close(resume)
			}
		}()
		go func() {
			_, err := runTowerAction(a, intent(), now, func(*GachaTowerState) (*GachaBattleReport, error) {
				close(paused)
				<-resume
				return testTowerOutcome(true), nil
			})
			done <- err
		}()
		select {
		case <-paused:
		case err := <-done:
			t.Fatalf("challenge returned before simulation: %v", err)
		case <-time.After(5 * time.Second):
			t.Fatal("simulation did not start")
		}
		other := make(chan error, 1)
		go func() {
			_, err := applyGachaTowerAction(b, intent(), now)
			other <- err
		}()
		select {
		case err := <-other:
			require.NoError(t, err)
		case <-time.After(8 * time.Second):
			t.Fatal("unrelated tower challenge blocked by simulation")
		}
		seedLockDecouplePlayerState(t, a, now, func(s *GachaGameState) { s.Squad = []string{"c01", "c08"} })
		close(resume)
		require.ErrorIs(t, <-done, ErrGachaTower)
		view, err := GetGachaTower(a, now)
		require.NoError(t, err)
		require.Nil(t, view.Save.Tower.Locked)
		require.Zero(t, view.Save.Tower.Cleared)
		require.False(t, view.Save.Tower.Failed)
		require.Equal(t, []string{"c01", "c08"}, view.Save.Squad)

		// Overlap two attempts at the simulation boundary. The inner attempt
		// commits first, even after a forced rollback just before its receipt.
		id, same := seed("towerC"), intent()
		initial, err := GetGachaTower(id, now)
		require.NoError(t, err)
		coins := initial.Save.Mats["trial_coin"]
		receiptAttempts, simulations := 0, 0
		const hook = "tower_retry_receipt"
		require.NoError(t, DB.Callback().Create().Before("gorm:create").Register(hook, func(tx *gorm.DB) {
			if tx.Statement.Table == "gacha_actions" {
				receiptAttempts++
				if receiptAttempts == 1 {
					tx.AddError(ErrGachaConcurrent)
				}
			}
		}))
		defer DB.Callback().Create().Remove(hook)
		var winner *GachaActionResult
		replay, err := runTowerAction(id, same, now, func(*GachaTowerState) (*GachaBattleReport, error) {
			var submitErr error
			winner, submitErr = runTowerAction(id, same, now, func(*GachaTowerState) (*GachaBattleReport, error) {
				simulations++
				return testTowerOutcome(true), nil
			})
			return testTowerOutcome(false), submitErr
		})
		require.NoError(t, err)
		require.Equal(t, 2, receiptAttempts)
		require.Equal(t, 1, simulations, "transaction retry must reuse the prepared report")
		require.True(t, replay.ActivityBattle.Report.Win)
		require.Equal(t, winner.Revision, replay.Revision)
		require.Equal(t, winner.Drops, replay.Drops)
		require.Equal(t, winner.Drops, winner.ActivityBattle.Drops)
		require.Len(t, winner.Drops, 1, "rolled back rewards must not leak into the receipt")
		require.Equal(t, same.RequestID, replay.Save.Tower.LastBattleID)
		require.Equal(t, now.UnixMilli(), replay.Save.Tower.ReachedAt)
		require.Equal(t, coins+towerCoin(1), replay.Save.Mats["trial_coin"])
		var entry GachaTowerEntry
		require.NoError(t, DB.Where("user_id = ?", id).First(&entry).Error)
		require.Equal(t, 1, entry.Cleared)
		require.Equal(t, now.UnixMilli(), entry.ReachedAt)
		reused := same
		reused.Count = lockDecoupleIntPtr(2)
		_, err = applyGachaTowerAction(id, reused, now)
		require.ErrorIs(t, err, ErrGachaReplay)

		// A different request ID for the same floor must not overwrite the
		// winning receipt or mark the account as defeated.
		otherID, first := seed("towerD"), intent()
		_, err = runTowerAction(otherID, intent(), now, func(*GachaTowerState) (*GachaBattleReport, error) {
			_, winnerErr := runTowerAction(otherID, first, now, func(*GachaTowerState) (*GachaBattleReport, error) {
				return testTowerOutcome(true), nil
			})
			return testTowerOutcome(false), winnerErr
		})
		require.ErrorIs(t, err, ErrGachaTower)
		view, err = GetGachaTower(otherID, now)
		require.NoError(t, err)
		require.Equal(t, first.RequestID, view.Save.Tower.LastBattleID)
		require.False(t, view.Save.Tower.Failed)
		require.Equal(t, 1, view.Save.Tower.Cleared)

		// Simulate a peer advancing the ranking gate into Monday. Neither the
		// player's raw revision nor this instance's clock changes in the test.
		lateID, late := seed("towerE"), intent()
		_, err = runTowerAction(lateID, late, now, func(*GachaTowerState) (*GachaBattleReport, error) {
			err := gachaTransaction(func(tx *gorm.DB) error {
				return settleGachaTower(tx, now.AddDate(0, 0, 1))
			})
			return testTowerOutcome(true), err
		})
		require.ErrorIs(t, err, ErrGachaTower)
		var rows int64
		require.NoError(t, DB.Model(&GachaTowerEntry{}).Where("user_id = ?", lateID).Count(&rows).Error)
		require.Zero(t, rows)
		require.NoError(t, DB.Model(&GachaAction{}).Where("user_id = ? AND request_id = ?", lateID, late.RequestID).Count(&rows).Error)
		require.Zero(t, rows)
		_, lateState, _, _, err := loadGachaPlayerReadOnly(DB, lateID, now)
		require.NoError(t, err)
		if lateState.Tower != nil {
			require.Nil(t, lateState.Tower.Locked)
			require.Zero(t, lateState.Tower.Cleared)
			require.False(t, lateState.Tower.Failed)
		}
	})
}
