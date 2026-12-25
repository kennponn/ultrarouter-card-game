package model

import (
	"encoding/json"
	"math/rand/v2"
	"os/exec"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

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

func TestGachaWorkbenchWorkerSaturation(t *testing.T) {
	for range cap(battleWorkerSlots) {
		battleWorkerSlots <- struct{}{}
		defer func() { <-battleWorkerSlots }()
	}
	_, err := runGachaBattleWorker("native", nil)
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
			_, err := runGachaBattleWorker("native", map[string]any{"allies": []any{}, "waves": []any{}})
			require.ErrorIs(t, err, ErrGachaBattleUnavailable)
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
      runs++;
      writeFrame({ id: msg.id, ok: true, result: { pid: process.pid, runs }, rssBytes: process.memoryUsage().rss, runs });
    }
  }
});
`
	pool := newGachaBattleWorkerPool(1, testScript, []byte(`[]`))
	defer pool.shutdown()
	cfg := gachaBattlePoolConfig{Mode: "pool", Workers: 1, MaxRuns: 500, MaxRSSByte: 256 << 20, Timeout: 5 * time.Second}

	first, err := pool.run("ok", []byte(`{}`), 2*time.Second, cfg)
	require.NoError(t, err)
	var firstResp struct{ PID int `json:"pid"` }
	require.NoError(t, json.Unmarshal(first, &firstResp))

	_, err = pool.run("hang", []byte(`{}`), 150*time.Millisecond, cfg)
	require.ErrorIs(t, err, ErrGachaBattleUnavailable)
	require.Equal(t, int64(1), pool.killedCount.Load())

	second, err := pool.run("ok", []byte(`{}`), 2*time.Second, cfg)
	require.NoError(t, err)
	var secondResp struct{ PID int `json:"pid"` }
	require.NoError(t, json.Unmarshal(second, &secondResp))
	require.NotEqual(t, firstResp.PID, secondResp.PID, "timed-out worker must be killed and replaced by a new process")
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
