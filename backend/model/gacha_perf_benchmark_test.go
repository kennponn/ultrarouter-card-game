package model

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand/v2"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type gachaPerfSQLCounter struct {
	mu      sync.Mutex
	queries []string
}

func (c *gachaPerfSQLCounter) LogMode(logger.LogLevel) logger.Interface { return c }
func (*gachaPerfSQLCounter) Info(context.Context, string, ...any)       {}
func (*gachaPerfSQLCounter) Warn(context.Context, string, ...any)       {}
func (*gachaPerfSQLCounter) Error(context.Context, string, ...any)      {}
func (c *gachaPerfSQLCounter) Trace(_ context.Context, _ time.Time, fc func() (string, int64), _ error) {
	sqlText, _ := fc()
	c.mu.Lock()
	c.queries = append(c.queries, sqlText)
	c.mu.Unlock()
}

func (c *gachaPerfSQLCounter) reset() {
	c.mu.Lock()
	c.queries = c.queries[:0]
	c.mu.Unlock()
}

func (c *gachaPerfSQLCounter) totalCount() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.queries)
}

func (c *gachaPerfSQLCounter) writeCount() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	writes := 0
	for _, q := range c.queries {
		upper := strings.ToUpper(strings.TrimSpace(q))
		if strings.HasPrefix(upper, "INSERT") || strings.HasPrefix(upper, "UPDATE") || strings.HasPrefix(upper, "DELETE") || strings.HasPrefix(upper, "REPLACE") {
			writes++
		}
	}
	return writes
}

func (c *gachaPerfSQLCounter) optionsSelectCount() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	hits := 0
	for _, q := range c.queries {
		lower := strings.ToLower(strings.TrimSpace(q))
		if strings.HasPrefix(lower, "select") && strings.Contains(lower, "options") {
			hits++
		}
	}
	return hits
}

func openGachaPerfBenchDB(tb testing.TB) *gachaPerfSQLCounter {
	tb.Helper()
	prevDB, prevLogDB := DB, LOG_DB
	prevMain, prevLog := common.MainDatabaseType(), common.LogDatabaseType()
	prevSQLite, prevMaster, prevRedis := common.SQLitePath, common.IsMasterNode, common.RedisEnabled

	common.SQLitePath = filepath.Join(tb.TempDir(), "gacha-perf-bench.db") + "?_pragma=busy_timeout(30000)&_pragma=journal_mode(WAL)&_txlock=immediate"
	tb.Setenv("SQL_DSN", "")
	tb.Setenv("LOG_SQL_DSN", "")
	tb.Setenv("SQL_MAX_OPEN_CONNS", "8")
	tb.Setenv("SQL_MAX_IDLE_CONNS", "4")
	common.IsMasterNode, common.RedisEnabled = true, false
	ResetGachaRuntimeCachesForTest()

	require.NoError(tb, InitDB())
	LOG_DB = DB
	counter := &gachaPerfSQLCounter{}
	DB.Logger = counter

	tb.Cleanup(func() {
		ResetGachaRuntimeCachesForTest()
		if DB != nil && DB != prevDB {
			if sqlDB, err := DB.DB(); err == nil {
				_ = sqlDB.Close()
			}
		}
		DB, LOG_DB = prevDB, prevLogDB
		common.SetDatabaseTypes(prevMain, prevLog)
		common.SQLitePath, common.IsMasterNode, common.RedisEnabled = prevSQLite, prevMaster, prevRedis
	})
	return counter
}

func seedPerfVeteranPlayer(tb testing.TB, username string, now time.Time) *User {
	tb.Helper()
	user := &User{
		Username:    fmt.Sprintf("%s_%s", username, uuid.NewString()[:8]),
		DisplayName: username,
		Status:      common.UserStatusEnabled,
		Quota:       500000,
	}
	require.NoError(tb, DB.Create(user).Error)
	_, err := GetGachaProfile(user.Id, now)
	require.NoError(tb, err)

	require.NoError(tb, gachaTransaction(func(tx *gorm.DB) error {
		player, state, loadErr := loadGachaPlayer(tx, user.Id, now)
		if loadErr != nil {
			return loadErr
		}
		state.FirstVoyage = false
		state.Captain.Level = 90
		state.Gold = 100000000
		state.Token = 10000
		state.Stamina = 120
		state.Mats["mat_r"] = 50000
		state.Mats["mat_sr"] = 50000
		state.Mats["mat_ssr"] = 50000
		if len(gachaTraining.Experience.Materials) > 0 {
			state.Mats[gachaTraining.Experience.Materials[0].ID] = 50000
		}
		state.Cleared["s1"] = true
		state.Stars["s1"] = 3
		for idx := 1; idx <= 60; idx++ {
			id := fmt.Sprintf("c%02d", idx)
			if gachaGirl(id) != nil {
				state.Girls[id] = &GachaOwnedGirl{Star: 3, Level: 20, Shards: 2000}
			}
		}
		state.Squad = []string{"c01", "c06", "c12"}
		return storeGachaPlayer(tx, player, state, now)
	}))
	require.NoError(tb, DB.Model(&GachaPlayer{}).Where("user_id = ?", user.Id).Update("last_seen_at", now.UnixMilli()).Error)
	// Warm steady-state read once so no lazy migration writes remain.
	_, _, _, err = GetGachaProfileIfModifiedWithOptions(user.Id, "", true, now)
	require.NoError(tb, err)
	return user
}

func BenchmarkGetGachaProfile_Full200(b *testing.B) {
	counter := openGachaPerfBenchDB(b)
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, gameZone)
	user := seedPerfVeteranPlayer(b, "bench_full", now)
	var lastBytes int
	counter.reset()
	b.ReportAllocs()
	b.ResetTimer()
	for range b.N {
		profile, _, notMod, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", false, now)
		if err != nil || notMod || profile == nil {
			b.Fatalf("unexpected result: err=%v notMod=%v", err, notMod)
		}
		raw, err := common.Marshal(profile)
		if err != nil {
			b.Fatal(err)
		}
		lastBytes = len(raw)
	}
	b.StopTimer()
	b.ReportMetric(float64(lastBytes), "payload_B")
	b.ReportMetric(float64(counter.totalCount())/float64(b.N), "sql/op")
	b.ReportMetric(float64(counter.writeCount())/float64(b.N), "writes/op")
}

func BenchmarkGetGachaProfile_Compact200(b *testing.B) {
	counter := openGachaPerfBenchDB(b)
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, gameZone)
	user := seedPerfVeteranPlayer(b, "bench_compact", now)
	var lastBytes int
	counter.reset()
	b.ReportAllocs()
	b.ResetTimer()
	for range b.N {
		profile, _, notMod, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", true, now)
		if err != nil || notMod || profile == nil {
			b.Fatalf("unexpected result: err=%v notMod=%v", err, notMod)
		}
		raw, err := common.Marshal(profile)
		if err != nil {
			b.Fatal(err)
		}
		lastBytes = len(raw)
	}
	b.StopTimer()
	b.ReportMetric(float64(lastBytes), "payload_B")
	b.ReportMetric(float64(counter.totalCount())/float64(b.N), "sql/op")
	b.ReportMetric(float64(counter.writeCount())/float64(b.N), "writes/op")
}

func BenchmarkGetGachaProfile_ETag304(b *testing.B) {
	counter := openGachaPerfBenchDB(b)
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, gameZone)
	user := seedPerfVeteranPlayer(b, "bench_etag304", now)
	_, etag, _, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", true, now)
	require.NoError(b, err)
	require.NotEmpty(b, etag)
	counter.reset()
	b.ReportAllocs()
	b.ResetTimer()
	for range b.N {
		_, _, notMod, err := GetGachaProfileIfModifiedWithOptions(user.Id, etag, true, now)
		if err != nil || !notMod {
			b.Fatalf("expected 304 hit: err=%v notMod=%v", err, notMod)
		}
	}
	b.StopTimer()
	b.ReportMetric(0, "payload_B")
	b.ReportMetric(float64(counter.totalCount())/float64(b.N), "sql/op")
	b.ReportMetric(float64(counter.writeCount())/float64(b.N), "writes/op")
}

func BenchmarkApplyGachaAction_NonGrowthFull(b *testing.B) {
	counter := openGachaPerfBenchDB(b)
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, gameZone)
	user := seedPerfVeteranPlayer(b, "bench_act_full", now)
	var lastBytes int
	counter.reset()
	b.ReportAllocs()
	b.ResetTimer()
	for i := range b.N {
		enabled := i%2 == 0
		res, err := ApplyGachaActionWithOptions(user.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "multi",
			Enabled:   &enabled,
		}, GachaPatchOptions{Enabled: false}, now)
		if err != nil || res == nil || res.Save == nil {
			b.Fatalf("full action failed: err=%v", err)
		}
		raw, err := common.Marshal(res)
		if err != nil {
			b.Fatal(err)
		}
		lastBytes = len(raw)
	}
	b.StopTimer()
	b.ReportMetric(float64(lastBytes), "payload_B")
	b.ReportMetric(float64(counter.totalCount())/float64(b.N), "sql/op")
}

func BenchmarkApplyGachaAction_NonGrowthPatch(b *testing.B) {
	counter := openGachaPerfBenchDB(b)
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, gameZone)
	user := seedPerfVeteranPlayer(b, "bench_act_patch", now)
	profile, _, _, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", true, now)
	require.NoError(b, err)
	rev := profile.Revision
	var lastBytes int
	counter.reset()
	b.ReportAllocs()
	b.ResetTimer()
	for i := range b.N {
		enabled := i%2 == 0
		res, err := ApplyGachaActionWithOptions(user.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "multi",
			Enabled:   &enabled,
		}, GachaPatchOptions{Enabled: true, BaseRevision: rev, HasBaseRev: true}, now)
		if err != nil || res == nil || res.Save != nil {
			b.Fatalf("patch action failed: err=%v", err)
		}
		rev = res.Revision
		raw, err := common.Marshal(res)
		if err != nil {
			b.Fatal(err)
		}
		lastBytes = len(raw)
	}
	b.StopTimer()
	b.ReportMetric(float64(lastBytes), "payload_B")
	b.ReportMetric(float64(counter.totalCount())/float64(b.N), "sql/op")
}

func BenchmarkApplyGachaAction_SingleCardUpgradePatch(b *testing.B) {
	counter := openGachaPerfBenchDB(b)
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, gameZone)
	user := seedPerfVeteranPlayer(b, "bench_upgrade_patch", now)
	profile, _, _, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", true, now)
	require.NoError(b, err)
	rev := profile.Revision
	expMatID := gachaTraining.Experience.Materials[0].ID
	var lastBytes int
	counter.reset()
	b.ReportAllocs()
	b.ResetTimer()
	for i := range b.N {
		girlID := fmt.Sprintf("c%02d", (i%20)+1)
		if gachaGirl(girlID) == nil {
			girlID = "c01"
		}
		res, err := ApplyGachaActionWithOptions(user.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "card_feed",
			GirlID:    &girlID,
			Materials: map[string]int{expMatID: 1},
		}, GachaPatchOptions{Enabled: true, BaseRevision: rev, HasBaseRev: true}, now)
		if err != nil {
			// Reset girl levels if maxed during high b.N iterations.
			b.StopTimer()
			require.NoError(b, gachaTransaction(func(tx *gorm.DB) error {
				player, state, loadErr := loadGachaPlayer(tx, user.Id, now)
				if loadErr != nil {
					return loadErr
				}
				for idx := 1; idx <= 20; idx++ {
					id := fmt.Sprintf("c%02d", idx)
					if owned := state.Girls[id]; owned != nil {
						owned.Level = 1
						owned.Exp = 0
					}
				}
				state.Mats[expMatID] = 50000
				state.Gold = 100000000
				if storeErr := storeGachaPlayer(tx, player, state, now); storeErr != nil {
					return storeErr
				}
				rev = player.Revision
				return nil
			}))
			b.StartTimer()
			res, err = ApplyGachaActionWithOptions(user.Id, GachaActionIntent{
				RequestID: uuid.NewString(),
				Action:    "card_feed",
				GirlID:    &girlID,
				Materials: map[string]int{expMatID: 1},
			}, GachaPatchOptions{Enabled: true, BaseRevision: rev, HasBaseRev: true}, now)
			if err != nil {
				b.Fatalf("upgrade patch failed after reset: %v", err)
			}
		}
		rev = res.Revision
		raw, err := common.Marshal(res)
		if err != nil {
			b.Fatal(err)
		}
		lastBytes = len(raw)
	}
	b.StopTimer()
	b.ReportMetric(float64(lastBytes), "payload_B")
	b.ReportMetric(float64(counter.totalCount())/float64(b.N), "sql/op")
}

func BenchmarkSimulateGachaCombat_Pool(b *testing.B) {
	if _, err := exec.LookPath("node"); err != nil {
		b.Skip("Node.js runtime unavailable")
	}
	ShutdownGachaBattlePool()
	b.Cleanup(ShutdownGachaBattlePool)
	b.Setenv("GACHA_BATTLE_WORKER_MODE", "pool")
	b.Setenv("GACHA_BATTLE_WORKERS", "1")
	b.Setenv("GACHA_BATTLE_MAX_RUNS_PER_WORKER", "1000")

	state := battleTestState([]string{"c01", "c06", "c12"}, 30, 5)
	stage := GachaStage{EnemyLv: 22, EnemyCount: 3, Waves: 2, StarRound: 18}
	// Warm up one pooled worker before measurement.
	_, err := simulateGachaCombat(state, stage, rand.New(rand.NewPCG(1, 2)))
	require.NoError(b, err)

	b.ReportAllocs()
	b.ResetTimer()
	for i := range b.N {
		report, err := simulateGachaCombat(state, stage, rand.New(rand.NewPCG(uint64(100+i), uint64(500+i))))
		if err != nil || report == nil {
			b.Fatalf("pool combat failed: %v", err)
		}
	}
}

func BenchmarkSimulateGachaCombat_OneShot(b *testing.B) {
	if _, err := exec.LookPath("node"); err != nil {
		b.Skip("Node.js runtime unavailable")
	}
	ShutdownGachaBattlePool()
	b.Cleanup(ShutdownGachaBattlePool)
	b.Setenv("GACHA_BATTLE_WORKER_MODE", "oneshot")

	state := battleTestState([]string{"c01", "c06", "c12"}, 30, 5)
	stage := GachaStage{EnemyLv: 22, EnemyCount: 3, Waves: 2, StarRound: 18}

	b.ReportAllocs()
	b.ResetTimer()
	for i := range b.N {
		report, err := simulateGachaCombat(state, stage, rand.New(rand.NewPCG(uint64(100+i), uint64(500+i))))
		if err != nil || report == nil {
			b.Fatalf("oneshot combat failed: %v", err)
		}
	}
}

func TestGachaPerfReadPaths(t *testing.T) {
	runOnLockDecoupleDialects(t, func(t *testing.T, dialect string) {
		now := time.Date(2030, 5, 12, 12, 0, 0, 0, gameZone)
		user := createLockDecoupleVeteran(t, "read", now, 1000)
		counter := &gachaPerfSQLCounter{}
		DB.Logger = counter
		_, etag, _, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", true, now)
		require.NoError(t, err)
		counter.reset()
		started := time.Now()
		_, _, hit, err := GetGachaProfileIfModifiedWithOptions(user.Id, etag, true, now)
		require.NoError(t, err)
		require.True(t, hit)
		t.Logf("%s profile 304: %d SQL, %s", dialect, counter.totalCount(), time.Since(started))
		require.Equal(t, 4, counter.totalCount())
		require.Zero(t, counter.writeCount())

		checkDue := func(want bool, queries int) {
			t.Helper()
			counter.reset()
			due, err := hasDueGachaBountySettlement(DB, now)
			require.NoError(t, err)
			require.Equal(t, want, due)
			require.Equal(t, queries, counter.totalCount())
			require.Zero(t, counter.writeCount())
		}
		require.NoError(t, DB.Delete(&GachaCompetitionGate{}, "kind = ?", "bounty").Error)
		checkDue(true, 1)
		require.NoError(t, DB.Create(&GachaCompetitionGate{Kind: "bounty", Revision: 1}).Error)
		checkDue(false, 2)
		require.NoError(t, DB.Create(&GachaBountyDay{Day: "2000-01-01", Status: "settled"}).Error)
		checkDue(true, 1)
		require.NoError(t, DB.Create(&GachaBountyEntry{Day: "2000-01-01", UserID: user.Id, Status: "champion", Teams: "[]"}).Error)
		checkDue(false, 2)
		require.NoError(t, DB.Create(&GachaBountyMatch{Day: "2000-01-01", Round: 1, LeftID: user.Id, Status: "bye", Reports: "[]", LeftTeams: "[]", RightTeams: "[]"}).Error)
		checkDue(true, 1)
		require.NoError(t, cleanupGachaBountyRecords(DB, now))
		checkDue(false, 2)
		_, start, settlement := bountyTimes(gachaDay(now))
		require.NoError(t, DB.Create(&GachaBountyDay{Day: gachaDay(now), Status: "completed", CompletedAt: start.UnixMilli()}).Error)
		before, err := hasDueGachaBountySettlement(DB, settlement.Add(-time.Second))
		require.NoError(t, err)
		require.False(t, before)
		due, err := hasDueGachaBountySettlement(DB, settlement)
		require.NoError(t, err)
		require.True(t, due)

		expiry := now.Add(time.Minute).UnixMilli()
		require.NoError(t, DB.Create(&GachaRun{ID: "run", UserID: user.Id, Status: "running", ReadyAt: 1, ExpireAt: expiry}).Error)
		require.NoError(t, DB.Create(&[]GachaCard{
			{ID: "stored", UserID: user.Id, Status: "stored"},
			{ID: "low", UserID: user.Id, Status: "active", ExpireAt: expiry, Discount: 5},
			{ID: "high", UserID: user.Id, Status: "active", ExpireAt: expiry, Discount: 10},
		}).Error)
		require.NoError(t, DB.Create(&GachaLadderMail{UserID: user.Id, Day: "best:1", Kind: "best"}).Error)
		meta, err := loadGachaProfileMetaWithOptions(DB, user.Id, true, now)
		require.NoError(t, err)
		require.Equal(t, "run", meta.ActiveRunID)
		require.Equal(t, "high", meta.ActiveCardID)
		require.Equal(t, int64(1), meta.StoredCards)
		require.Zero(t, meta.PendingMailCount)
		require.NotEqual(t, etag, meta.ETag)
		require.NoError(t, DB.Create(&GachaLadderMail{UserID: user.Id, Day: "2030-05-11", Kind: "daily"}).Error)
		require.NoError(t, DB.Create(&GachaCompetitionMail{UserID: user.Id, ID: "read-test", Resources: "{}"}).Error)
		meta, err = loadGachaProfileMetaWithOptions(DB, user.Id, true, now.Add(time.Minute))
		require.NoError(t, err)
		require.False(t, meta.CanUse304)
		require.Equal(t, 2, meta.PendingMailCount)
		require.Empty(t, meta.ActiveRunID)
		require.Empty(t, meta.ActiveCardID)
		_, _, dirty, _, err := loadGachaPlayerReadOnly(DB, user.Id, now)
		require.NoError(t, err)
		require.True(t, dirty)
		require.NoError(t, DB.Model(&User{}).Where("id = ?", user.Id).Update("status", 0).Error)
		_, _, err = readGachaAccountAndMail(DB, user.Id)
		require.ErrorIs(t, err, ErrGachaIntent)
	})
}

func TestGachaPerfReadPathsMembership(t *testing.T) {
	data := GachaDocument(`{"guild":{"leader_id":11,"code":"0000000B"},"daily":{"date":"2030-05-12","guild_watered":true,"guild_tree_bp":50}}`)
	for _, day := range []string{"2030-05-12", "2030-05-13"} {
		expected, ok := decodeGuildMembership(data, day, false)
		require.True(t, ok)
		actual, ok := decodeGuildMembership(data, day, true)
		require.True(t, ok)
		require.Equal(t, expected, actual)
		if day == "2030-05-12" {
			require.Equal(t, 50, actual.TreeBP)
		} else {
			require.Zero(t, actual.TreeBP)
		}
	}
	for _, invalid := range []GachaDocument{"{}", "{", `{"guild":{"leader_id":"bad"}}`} {
		_, ok := decodeGuildMembership(invalid, "2030-05-12", true)
		require.False(t, ok)
	}
}

func TestGachaPerfSQLCountersAndOptionsCache(t *testing.T) {
	counter := openGachaPerfBenchDB(t)
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, gameZone)
	user := seedPerfVeteranPlayer(t, "sql_counter_vet", now)

	// 1. Steady-state veteran GET /gacha/profile?compact=1 executes 0 write SQL statements.
	counter.reset()
	profile, etag, notMod, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", true, now.Add(5*time.Second))
	require.NoError(t, err)
	require.False(t, notMod)
	require.NotNil(t, profile)
	require.NotEmpty(t, etag)
	assert.Zero(t, counter.writeCount(), "steady-state compact profile must execute 0 write SQL")

	// 2. Conditional ETag hit executes 0 write SQL statements and 0 options queries.
	counter.reset()
	_, _, notMod, err = GetGachaProfileIfModifiedWithOptions(user.Id, etag, true, now.Add(10*time.Second))
	require.NoError(t, err)
	require.True(t, notMod)
	assert.Zero(t, counter.writeCount(), "ETag 304 path must execute 0 write SQL")
	assert.Zero(t, counter.optionsSelectCount(), "options cache hit window must execute 0 options queries")

	// 3. Repeated options reads inside TTL window execute 0 options queries.
	_, err = loadContractFeaturesCached(DB)
	require.NoError(t, err)
	_, err = loadGachaProgressionConfigCached(DB)
	require.NoError(t, err)
	counter.reset()
	for range 10 {
		_, err = loadContractFeaturesCached(DB)
		require.NoError(t, err)
		_, err = loadGachaProgressionConfigCached(DB)
		require.NoError(t, err)
	}
	assert.Zero(t, counter.optionsSelectCount(), "options queries must be 0 during TTL hit window")
}

func TestGachaPerfConcurrencySuite(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 30, 0, 0, gameZone)

	t.Run("etag_304_vs_concurrent_write", func(t *testing.T) {
		openGachaPerfBenchDB(t)
		user := seedPerfVeteranPlayer(t, "race_etag", now)
		_, initialETag, _, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", true, now)
		require.NoError(t, err)

		var wg sync.WaitGroup
		var readerErrs atomic.Int32
		stop := make(chan struct{})
		for range 3 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				lastETag := initialETag
				for {
					select {
					case <-stop:
						return
					default:
					}
					p, etag, notMod, rErr := GetGachaProfileIfModifiedWithOptions(user.Id, lastETag, true, now)
					if rErr != nil {
						readerErrs.Add(1)
						return
					}
					if !notMod {
						if p == nil || etag == "" {
							readerErrs.Add(1)
							return
						}
						lastETag = etag
					}
				}
			}()
		}
		for idx := range 12 {
			enabled := idx%2 == 0
			_, wErr := ApplyGachaAction(user.Id, GachaActionIntent{
				RequestID: uuid.NewString(),
				Action:    "multi",
				Enabled:   &enabled,
			}, now)
			require.NoError(t, wErr)
		}
		close(stop)
		wg.Wait()
		assert.Zero(t, readerErrs.Load())

		// Stale initial ETag must never return 304 after writes committed.
		latest, latestETag, notMod, err := GetGachaProfileIfModifiedWithOptions(user.Id, initialETag, true, now)
		require.NoError(t, err)
		assert.False(t, notMod, "stale ETag must not hit 304 after concurrent writes")
		assert.NotEqual(t, initialETag, latestETag)
		require.NotNil(t, latest)
	})

	t.Run("lockfree_compute_dual_end_cas", func(t *testing.T) {
		if _, err := exec.LookPath("node"); err != nil {
			t.Skip("Node.js runtime unavailable")
		}
		openGachaPerfBenchDB(t)
		user := seedPerfVeteranPlayer(t, "race_cas", now)

		const workers = 4
		var wg sync.WaitGroup
		var committed atomic.Int32
		startGate := make(chan struct{})
		for range workers {
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-startGate
				res, err := StartGachaRun(user.Id, "s1", uuid.NewString(), now)
				if err == nil && res != nil {
					committed.Add(1)
				}
			}()
		}
		close(startGate)
		wg.Wait()
		assert.Equal(t, int32(1), committed.Load(), "CAS must allow exactly one concurrent StartGachaRun to commit")
		var activeRuns int64
		require.NoError(t, DB.Model(&GachaRun{}).Where("user_id = ? AND status = ?", user.Id, "running").Count(&activeRuns).Error)
		assert.Equal(t, int64(1), activeRuns)
	})

	t.Run("tx_rollback_does_not_pollute_cache", func(t *testing.T) {
		openGachaPerfBenchDB(t)
		sentinel := errors.New("forced rollback")
		// Seed and warm options cache.
		require.NoError(t, DB.Save(&Option{Key: "GachaContractFeatures", Value: `{"borrow":true}`}).Error)
		InvalidateGachaOptionsCache()
		before, err := loadContractFeaturesCached(DB)
		require.NoError(t, err)
		assert.True(t, before["borrow"])

		err = DB.Transaction(func(tx *gorm.DB) error {
			if err := tx.Save(&Option{Key: "GachaContractFeatures", Value: `{"borrow":false}`}).Error; err != nil {
				return err
			}
			return sentinel
		})
		require.ErrorIs(t, err, sentinel)
		// Even after invalidation, cache must reflect committed DB state, never rolled-back state.
		InvalidateGachaOptionsCache()
		after, err := loadContractFeaturesCached(DB)
		require.NoError(t, err)
		assert.Equal(t, before, after)
	})

	t.Run("request_id_idempotency_and_409_conflict", func(t *testing.T) {
		openGachaPerfBenchDB(t)
		user := seedPerfVeteranPlayer(t, "race_idemp", now)
		reqID := uuid.NewString()
		dayStr := gachaDay(now)
		countOne := 1
		countTwo := 2
		intentSame := GachaActionIntent{RequestID: reqID, Action: "gold_draw", Choice: &dayStr, Count: &countOne}
		intentDiff := GachaActionIntent{RequestID: reqID, Action: "gold_draw", Choice: &dayStr, Count: &countTwo}

		first, err := ApplyGachaAction(user.Id, intentSame, now)
		require.NoError(t, err)

		var wg sync.WaitGroup
		var replayOK atomic.Int32
		var conflict409 atomic.Int32
		for idx := range 6 {
			wg.Add(1)
			go func(worker int) {
				defer wg.Done()
				if worker%2 == 0 {
					replayed, rErr := ApplyGachaAction(user.Id, intentSame, now)
					if rErr == nil && replayed != nil && replayed.Revision == first.Revision {
						replayOK.Add(1)
					}
				} else {
					_, cErr := ApplyGachaAction(user.Id, intentDiff, now)
					if errors.Is(cErr, ErrGachaReplay) {
						conflict409.Add(1)
					}
				}
			}(idx)
		}
		wg.Wait()
		assert.Equal(t, int32(3), replayOK.Load())
		assert.Equal(t, int32(3), conflict409.Load())
	})

	t.Run("worker_pool_vs_oneshot_zero_pollution", func(t *testing.T) {
		if _, err := exec.LookPath("node"); err != nil {
			t.Skip("Node.js runtime unavailable")
		}
		ShutdownGachaBattlePool()
		t.Cleanup(ShutdownGachaBattlePool)

		state := battleTestState([]string{"c01", "c06", "c12"}, 28, 5)
		stage := GachaStage{EnemyLv: 20, EnemyCount: 3, Waves: 2, StarRound: 18}

		t.Setenv("GACHA_BATTLE_WORKER_MODE", "pool")
		t.Setenv("GACHA_BATTLE_WORKERS", "1")
		poolRep, err := simulateGachaCombat(state, stage, rand.New(rand.NewPCG(77, 88)))
		require.NoError(t, err)
		poolJSON, err := json.Marshal(poolRep)
		require.NoError(t, err)

		t.Setenv("GACHA_BATTLE_WORKER_MODE", "oneshot")
		oneRep, err := simulateGachaCombat(state, stage, rand.New(rand.NewPCG(77, 88)))
		require.NoError(t, err)
		oneJSON, err := json.Marshal(oneRep)
		require.NoError(t, err)

		assert.JSONEq(t, string(oneJSON), string(poolJSON))
	})
}

func TestGachaPerfRollbackSwitches(t *testing.T) {
	openGachaPerfBenchDB(t)
	now := time.Date(2026, 12, 25, 13, 0, 0, 0, gameZone)
	user := seedPerfVeteranPlayer(t, "rollback_user", now)

	// 1. ?compact=1 vs full profile rollback
	fullProfile, _, _, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", false, now)
	require.NoError(t, err)
	compactProfile, _, _, err := GetGachaProfileIfModifiedWithOptions(user.Id, "", true, now)
	require.NoError(t, err)
	fullBytes, err := common.Marshal(fullProfile)
	require.NoError(t, err)
	compactBytes, err := common.Marshal(compactProfile)
	require.NoError(t, err)
	assert.Less(t, len(compactBytes), len(fullBytes), "compact profile must be significantly smaller than full profile")
	assert.NotNil(t, fullProfile.Cultivation, "rollback compact=0 must restore embedded static catalog")
	assert.Nil(t, compactProfile.Cultivation, "compact=1 must omit static catalog")
	assert.NotEmpty(t, compactProfile.CatalogVersion)
	assert.Equal(t, fullProfile.Revision, compactProfile.Revision)

	// 2. X-Gacha-Patch: 1 vs full save rollback
	enabled := true
	patchRes, err := ApplyGachaActionWithOptions(user.Id, GachaActionIntent{
		RequestID: uuid.NewString(),
		Action:    "multi",
		Enabled:   &enabled,
	}, GachaPatchOptions{Enabled: true, BaseRevision: compactProfile.Revision, HasBaseRev: true}, now)
	require.NoError(t, err)
	require.Nil(t, patchRes.Save)
	patchBytes, err := common.Marshal(patchRes)
	require.NoError(t, err)

	enabled = false
	fullRes, err := ApplyGachaActionWithOptions(user.Id, GachaActionIntent{
		RequestID: uuid.NewString(),
		Action:    "multi",
		Enabled:   &enabled,
	}, GachaPatchOptions{Enabled: false}, now)
	require.NoError(t, err)
	require.NotNil(t, fullRes.Save, "rollback patch=0 must emit full save")
	fullActBytes, err := common.Marshal(fullRes)
	require.NoError(t, err)
	assert.Less(t, len(patchBytes), len(fullActBytes)/3, "delta patch must be far smaller than full save response")
}

func TestGachaPerfReplayRetentionThreeDaysAndThreeEditions(t *testing.T) {
	now := time.Date(2026, 12, 25, 18, 0, 0, 0, gameZone)
	runOnLockDecoupleDialects(t, func(t *testing.T, dialect string) {
		user := createLockDecoupleVeteran(t, "replay_ttl_user", now, 1000)
		expiredAt := now.Add(-3*24*time.Hour - time.Minute).UnixMilli()
		boundaryAt := now.Add(-3 * 24 * time.Hour).UnixMilli()
		freshAt := now.Add(-24 * time.Hour).UnixMilli()

		// 1. gacha_actions (activity replays & receipts)
		require.NoError(t, DB.Create(&[]GachaAction{
			{UserID: user.Id, RequestID: "act-expired-1", IntentHash: "h1", Result: GachaDocument(`{"revision":1}`), CreatedAt: expiredAt},
			{UserID: user.Id, RequestID: "act-boundary-1", IntentHash: "h2", Result: GachaDocument(`{"revision":2}`), CreatedAt: boundaryAt},
			{UserID: user.Id, RequestID: "act-fresh-1", IntentHash: "h3", Result: GachaDocument(`{"revision":3}`), CreatedAt: freshAt},
		}).Error)

		// 2. gacha_runs (settled/expired older than 3d deleted; running & fresh kept)
		require.NoError(t, DB.Create(&[]GachaRun{
			{ID: "run-expired-settled", UserID: user.Id, Stage: "s1", Day: "2026-12-20", Status: "settled", StartedAt: expiredAt, ExpireAt: expiredAt, FinishedAt: expiredAt, Snapshot: GachaDocument("{}"), BattleReport: GachaDocument("{}"), Result: GachaDocument("{}")},
			{ID: "run-expired-running", UserID: user.Id, Stage: "s1", Day: "2026-12-20", Status: "running", StartedAt: expiredAt, ExpireAt: now.Add(time.Hour).UnixMilli(), Snapshot: GachaDocument("{}"), BattleReport: GachaDocument("{}"), Result: GachaDocument("")},
			{ID: "run-fresh-settled", UserID: user.Id, Stage: "s1", Day: "2026-12-24", Status: "settled", StartedAt: freshAt, ExpireAt: freshAt, FinishedAt: freshAt, Snapshot: GachaDocument("{}"), BattleReport: GachaDocument("{}"), Result: GachaDocument("{}")},
		}).Error)

		// 3. gacha_ladder_battles (>3d deleted, <=3d kept)
		require.NoError(t, DB.Create(&[]GachaLadderBattle{
			{ID: "ladder-expired", AttackerID: user.Id, DefenderID: user.Id + 1, AttackerName: "A", DefenderName: "B", PlayedAt: expiredAt, Report: GachaDocument("{}")},
			{ID: "ladder-fresh", AttackerID: user.Id, DefenderID: user.Id + 1, AttackerName: "A", DefenderName: "B", PlayedAt: freshAt, Report: GachaDocument("{}")},
		}).Error)

		// 4. gacha_arena_duels (>3d deleted, <=3d kept)
		require.NoError(t, DB.Create(&[]GachaArenaDuel{
			{ID: "arena-expired", LeftID: user.Id, RightID: user.Id + 1, LeftName: "A", RightName: "B", StakeE: 1, WinnerID: user.Id, PlayedAt: expiredAt, Report: GachaDocument("{}")},
			{ID: "arena-fresh", LeftID: user.Id, RightID: user.Id + 1, LeftName: "A", RightName: "B", StakeE: 1, WinnerID: user.Id, PlayedAt: freshAt, Report: GachaDocument("{}")},
		}).Error)

		// 5. gacha_bounty_matches (day < 3-day cutoff deleted, >= cutoff kept)
		require.NoError(t, DB.Create(&[]GachaBountyMatch{
			{Day: "2026-12-22", Round: 1, LeftID: user.Id, LeftName: "A", RightID: user.Id + 1, RightName: "B", Status: "played", LeftTeams: GachaDocument("[]"), RightTeams: GachaDocument("[]"), Reports: GachaDocument("[]")},
			{Day: "2026-12-23", Round: 1, LeftID: user.Id, LeftName: "A", RightID: user.Id + 1, RightName: "B", Status: "played", LeftTeams: GachaDocument("[]"), RightTeams: GachaDocument("[]"), Reports: GachaDocument("[]")},
			{Day: "2026-12-25", Round: 1, LeftID: user.Id, LeftName: "A", RightID: user.Id + 1, RightName: "B", Status: "played", LeftTeams: GachaDocument("[]"), RightTeams: GachaDocument("[]"), Reports: GachaDocument("[]")},
		}).Error)

		// 6. gacha_guild_war_bouts: keep latest 3 settled editions + any active edition; delete older settled bouts only.
		editions := []struct {
			id     string
			days   int
			status string
		}{
			{"2026-11-27", -28, "settled"},
			{"2026-12-04", -21, "settled"},
			{"2026-12-11", -14, "settled"},
			{"2026-12-18", -7, "settled"},
			{"2026-12-25", 0, "settled"},
			{"2026-12-26", 1, "active"},
		}
		for _, ed := range editions {
			start := now.AddDate(0, 0, ed.days)
			require.NoError(t, DB.Create(&GachaGuildWarEdition{
				ID:      ed.id,
				StartAt: start.UnixMilli(),
				EndAt:   start.AddDate(0, 0, 7).UnixMilli(),
				Status:  ed.status,
				Version: guildWarVersion,
				Groups:  GachaDocument("[]"),
				Hourly:  GachaDocument("{}"),
			}).Error)
			require.NoError(t, DB.Create(&GachaGuildWarRank{
				Edition: ed.id, Code: "G01", Name: "Guild 1", Members: 10, Rank: 1,
			}).Error)
			require.NoError(t, DB.Create(&GachaGuildWarIsland{
				Edition: ed.id, UserID: user.Id, GuildName: "Guild 1", Rank: 1,
				StartAt: start.UnixMilli(), EndAt: start.AddDate(0, 0, 7).UnixMilli(),
				Numerator: 1, Denominator: 1, Version: 1,
				Hourly: GachaDocument("{}"), Claimed: GachaDocument("{}"),
			}).Error)
			require.NoError(t, DB.Create(&GachaGuildWarBout{
				Edition: ed.id, Round: 1, Slot: 0, Wave: 1, Pair: 0,
				LeftID: user.Id, RightID: user.Id + 1, LeftName: "A", RightName: "B",
				Report: GachaDocument("{}"), Health: GachaDocument("[]"),
			}).Error)
		}

		report, err := PurgeExpiredGachaReplays(DB, GachaReplayRetention, GachaGuildWarReplayRetentionEditions, 2, now)
		require.NoError(t, err)
		assert.Equal(t, int64(1), report.Actions)
		assert.Equal(t, int64(1), report.Runs)
		assert.Equal(t, int64(1), report.LadderBattles)
		assert.Equal(t, int64(1), report.ArenaDuels)
		assert.Equal(t, int64(1), report.BountyMatches)
		assert.Equal(t, int64(2), report.GuildWarBouts, "oldest 2 of 5 settled guild war editions must have bouts deleted")

		// Verify surviving counts & preserved metadata
		var runIDs []string
		require.NoError(t, DB.Model(&GachaRun{}).Where("user_id = ?", user.Id).Pluck("id", &runIDs).Error)
		assert.ElementsMatch(t, []string{"run-expired-running", "run-fresh-settled"}, runIDs)

		var gwBoutEditions []string
		require.NoError(t, DB.Model(&GachaGuildWarBout{}).Order("edition ASC").Pluck("edition", &gwBoutEditions).Error)
		assert.Equal(t, []string{"2026-12-11", "2026-12-18", "2026-12-25", "2026-12-26"}, gwBoutEditions)

		var editionCount, rankCount, islandCount int64
		require.NoError(t, DB.Model(&GachaGuildWarEdition{}).Count(&editionCount).Error)
		require.NoError(t, DB.Model(&GachaGuildWarRank{}).Count(&rankCount).Error)
		require.NoError(t, DB.Model(&GachaGuildWarIsland{}).Count(&islandCount).Error)
		assert.Equal(t, int64(6), editionCount, "guild war edition history must be preserved")
		assert.Equal(t, int64(6), rankCount, "guild war rankings must be preserved")
		assert.Equal(t, int64(6), islandCount, "guild war islands must remain claimable")

		// Second purge pass must be an idempotent no-op.
		again, err := PurgeExpiredGachaReplays(DB, GachaReplayRetention, GachaGuildWarReplayRetentionEditions, 2, now)
		require.NoError(t, err)
		assert.Zero(t, again.Total())
	})
}
