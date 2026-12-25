package model

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type gachaModelSQLSpy struct {
	mu      sync.Mutex
	queries []string
}

func (s *gachaModelSQLSpy) LogMode(logger.LogLevel) logger.Interface { return s }
func (*gachaModelSQLSpy) Info(context.Context, string, ...any)       {}
func (*gachaModelSQLSpy) Warn(context.Context, string, ...any)       {}
func (*gachaModelSQLSpy) Error(context.Context, string, ...any)      {}
func (s *gachaModelSQLSpy) Trace(_ context.Context, _ time.Time, fc func() (string, int64), _ error) {
	q, _ := fc()
	s.mu.Lock()
	s.queries = append(s.queries, q)
	s.mu.Unlock()
}

func (s *gachaModelSQLSpy) reset() {
	s.mu.Lock()
	s.queries = s.queries[:0]
	s.mu.Unlock()
}

func (s *gachaModelSQLSpy) snapshot() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]string, len(s.queries))
	copy(out, s.queries)
	return out
}

func openGachaModelSQLite(t *testing.T) *gachaModelSQLSpy {
	t.Helper()
	previousDB, previousLogDB := DB, LOG_DB
	previousMain, previousLog := common.MainDatabaseType(), common.LogDatabaseType()
	previousSQLite, previousMaster, previousRedis := common.SQLitePath, common.IsMasterNode, common.RedisEnabled

	common.SQLitePath = filepath.Join(t.TempDir(), "gacha-indexes-cache.db") + "?_pragma=busy_timeout(30000)&_pragma=journal_mode(WAL)&_txlock=immediate"
	t.Setenv("SQL_DSN", "")
	t.Setenv("LOG_SQL_DSN", "")
	t.Setenv("SQL_MAX_OPEN_CONNS", "8")
	t.Setenv("SQL_MAX_IDLE_CONNS", "4")
	common.IsMasterNode, common.RedisEnabled = true, false
	ResetGachaRuntimeCachesForTest()

	require.NoError(t, InitDB())
	LOG_DB = DB
	spy := &gachaModelSQLSpy{}
	DB.Logger = spy

	t.Cleanup(func() {
		ResetGachaRuntimeCachesForTest()
		if DB != nil && DB != previousDB {
			if sqlDB, err := DB.DB(); err == nil {
				_ = sqlDB.Close()
			}
		}
		DB, LOG_DB = previousDB, previousLogDB
		common.SetDatabaseTypes(previousMain, previousLog)
		common.SQLitePath, common.IsMasterNode, common.RedisEnabled = previousSQLite, previousMaster, previousRedis
	})
	return spy
}

func createModelTestUser(t *testing.T, name string) User {
	t.Helper()
	user := User{
		Username:    name + "_" + strings.ReplaceAll(uuid.NewString(), "-", "")[:8],
		DisplayName: name,
		Password:    "test-password-hash",
		Status:      common.UserStatusEnabled,
		Role:        common.RoleCommonUser,
		Quota:       100_000,
	}
	require.NoError(t, DB.Create(&user).Error)
	return user
}

func TestGachaIndexesAndIdempotentMigration(t *testing.T) {
	openGachaModelSQLite(t)

	require.NoError(t, MigrateGachaTables())
	require.NoError(t, MigrateGachaTables())

	migrator := DB.Migrator()
	for _, check := range []struct {
		model any
		index string
	}{
		{&GachaLadderMail{}, "idx_gacha_ladder_mail_pending"},
		{&GachaCompetitionMail{}, "idx_gacha_comp_mail_pending"},
		{&GachaFriendLink{}, "idx_gacha_friend_high_low"},
		{&GachaDualScore{}, "idx_gacha_dual_score_pending"},
		{&GachaWorldBossEntry{}, "idx_gacha_wb_rank"},
		{&GachaWorldBossEntry{}, "idx_gacha_wb_dawn"},
		{&GachaGuildWarEntry{}, "idx_gacha_gw_entry_guild_status"},
		{&GachaGuildWarEntry{}, "idx_gacha_gw_entry_status"},
	} {
		assert.True(t, migrator.HasIndex(check.model, check.index), "expected index %s to exist", check.index)
	}

	for _, col := range []string{"fleet_listed", "fleet_manual_approval", "fleet_guild_level", "fleet_member_limit"} {
		assert.True(t, migrator.HasColumn(&GachaPlayer{}, col), "expected column gacha_players.%s to exist", col)
	}
}

func TestGachaOptionsCacheAndInvalidation(t *testing.T) {
	spy := openGachaModelSQLite(t)
	now := time.Date(2030, 5, 13, 12, 0, 0, 0, time.UTC)
	user := createModelTestUser(t, "opts_user")

	_, err := GetGachaProfile(user.Id, now)
	require.NoError(t, err)

	spy.reset()
	_, _, _, _, err = loadGachaPlayerReadOnly(DB, user.Id, now)
	require.NoError(t, err)
	for _, query := range spy.snapshot() {
		assert.NotContains(t, strings.ToLower(query), "options", "warm loadGachaPlayer must not hit options table")
	}

	require.NoError(t, DB.Create(&Option{Key: "GachaContractFeatures", Value: `{"borrow":false}`}).Error)
	InvalidateGachaOptionsCache()
	features, err := loadContractFeatures(DB)
	require.NoError(t, err)
	assert.False(t, features["borrow"])
}

func TestGachaCatalogLookupAndSlimSize(t *testing.T) {
	require.NotEmpty(t, gachaCatalog.Girls)
	require.Len(t, gachaGirlsByID, len(gachaCatalog.Girls))
	for _, g := range gachaCatalog.Girls {
		looked := gachaGirl(g.ID)
		require.NotNil(t, looked)
		assert.Equal(t, g.ID, looked.ID)
		assert.Equal(t, g.Name, looked.Name)
	}
	assert.Nil(t, gachaGirl("__nonexistent_girl_id__"))

	info, err := os.Stat(filepath.Join("catalogs", "gacha_catalog.json"))
	require.NoError(t, err)
	assert.LessOrEqual(t, info.Size(), int64(3*1024*1024), "gacha_catalog.json should be <= 3.0 MiB")
	raw, err := os.ReadFile(filepath.Join("catalogs", "gacha_catalog.json"))
	require.NoError(t, err)
	assert.NotContains(t, string(raw), `"atlas"`, "backend gacha_catalog.json must not contain frontend atlas payload")
}

func TestGachaIncrementalCardPowerEquivalence(t *testing.T) {
	openGachaModelSQLite(t)
	now := time.Date(2030, 5, 14, 12, 0, 0, 0, time.UTC)
	user := createModelTestUser(t, "power_user")

	_, err := GetGachaProfile(user.Id, now)
	require.NoError(t, err)

	var checkinDay string
	require.NoError(t, DB.Transaction(func(tx *gorm.DB) error {
		player, state, loadErr := loadGachaPlayerForUpdate(tx, user.Id, now)
		if loadErr != nil {
			return loadErr
		}
		state.FirstVoyage = false
		if state.Captain == nil {
			state.Captain = &GachaCaptain{}
		}
		state.Captain.Level = 30
		for _, g := range gachaCatalog.Girls {
			if _, exists := state.Girls[g.ID]; !exists {
				state.Girls[g.ID] = &GachaOwnedGirl{Level: 10, Star: 1}
			}
			if len(state.Girls) >= 24 {
				break
			}
		}
		state.Gold = 500_000
		state.Mats["training_manual"] = 500
		state.Mats["field_notes"] = 500
		state.Mats["expedition_atlas"] = 500
		state.Mats["forge_ore"] = 500
		checkinDay = state.Daily.Date
		return storeGachaPlayer(tx, player, state, now)
	}))

	resCheckin, err := ApplyGachaAction(user.Id, GachaActionIntent{
		RequestID: uuid.NewString(),
		Action:    "checkin_claim",
		ItemID:    &checkinDay,
	}, now)
	require.NoError(t, err)
	assert.Equal(t, 0, resCheckin.Save.LastPowerRecomputedCount(), "non-cultivation action must recompute 0 cards")

	targetID := "c01"
	resLevel, err := ApplyGachaAction(user.Id, GachaActionIntent{
		RequestID: uuid.NewString(),
		Action:    "card_feed",
		GirlID:    &targetID,
		Materials: map[string]int{"training_manual": 10},
	}, now)
	require.NoError(t, err)
	assert.Equal(t, 1, resLevel.Save.LastPowerRecomputedCount(), "single-card card_feed action must recompute exactly 1 card")

	encoded, err := common.Marshal(resLevel.Save)
	require.NoError(t, err)
	var fullClone GachaGameState
	require.NoError(t, common.Unmarshal(encoded, &fullClone))
	fullClone.CardPower = nil
	fullClone.SquadPower = nil
	require.NoError(t, refreshGachaPowerRatings(&fullClone))
	fullPower, err := GachaSquadPower(&fullClone)
	require.NoError(t, err)
	assert.Equal(t, fullPower, resLevel.Save.Power)
	assert.Equal(t, fullClone.CardPower, resLevel.Save.CardPower)
	assert.Equal(t, fullClone.SquadPower, resLevel.Save.SquadPower)
}

func TestGachaIndexesCacheConcurrencyAndFleetNoStateScan(t *testing.T) {
	spy := openGachaModelSQLite(t)
	now := time.Date(2030, 5, 15, 12, 0, 0, 0, time.UTC)

	leader := createModelTestUser(t, "fleet_leader")
	viewer := createModelTestUser(t, "fleet_viewer")
	_, err := GetGachaProfile(leader.Id, now)
	require.NoError(t, err)
	_, err = GetGachaProfile(viewer.Id, now)
	require.NoError(t, err)

	for _, uid := range []int{leader.Id, viewer.Id} {
		require.NoError(t, DB.Transaction(func(tx *gorm.DB) error {
			p, s, loadErr := loadGachaPlayerForUpdate(tx, uid, now)
			if loadErr != nil {
				return loadErr
			}
			if s.Captain == nil {
				s.Captain = &GachaCaptain{}
			}
			s.FirstVoyage = false
			s.Captain.Level = 30
			s.Gold = 500_000
			return storeGachaPlayer(tx, p, s, now)
		}))
	}

	guildName := "并发测试舰队"
	_, err = ApplyGachaAction(leader.Id, GachaActionIntent{
		RequestID: uuid.NewString(),
		Action:    "guild_create",
		ItemID:    &guildName,
	}, now)
	require.NoError(t, err)
	listed := true
	_, err = ApplyGachaAction(leader.Id, GachaActionIntent{
		RequestID: uuid.NewString(),
		Action:    "guild_listing",
		Enabled:   &listed,
	}, now)
	require.NoError(t, err)

	_, err = ApplyGachaAction(leader.Id, GachaActionIntent{
		RequestID: uuid.NewString(),
		Action:    "ladder_join",
	}, now)
	require.NoError(t, err)

	_, err = GetGachaLadder(viewer.Id, now)
	require.NoError(t, err)
	_, err = GetGachaWorldBoss(viewer.Id, now)
	require.NoError(t, err)

	InvalidateGachaFleetCache()
	spy.reset()
	board, err := GetGachaFleet(viewer.Id, "directory", 0, now)
	require.NoError(t, err)
	require.NotNil(t, board)
	require.NotEmpty(t, board.Entries)
	for _, query := range spy.snapshot() {
		lower := strings.ToLower(query)
		if strings.Contains(lower, "gacha_players") && strings.Contains(lower, "fleet_name") {
			assert.NotContains(t, lower, "state", "GetGachaFleet directory scan must not select gacha_players.state")
		}
	}

	ResetGachaRuntimeCachesForTest()
	const workers = 12
	var wg sync.WaitGroup
	errCh := make(chan error, workers*4)

	for i := 0; i < workers; i++ {
		wg.Add(4)
		go func() {
			defer wg.Done()
			v, e := GetGachaSocial(viewer.Id)
			if e != nil {
				errCh <- e
				return
			}
			if len(v.PowerBoard) > 0 {
				v.PowerBoard[0].Name = "mutated_caller_copy"
			}
		}()
		go func() {
			defer wg.Done()
			b, e := GetGachaFleet(viewer.Id, "directory", 0, now)
			if e != nil {
				errCh <- e
				return
			}
			if len(b.Entries) > 0 {
				b.Entries[0].Name = "mutated_caller_copy"
			}
		}()
		go func() {
			defer wg.Done()
			l, e := GetGachaLadder(viewer.Id, now)
			if e != nil {
				errCh <- e
				return
			}
			if len(l.Board) > 0 {
				l.Board[0].Name = "mutated_caller_copy"
			}
		}()
		go func() {
			defer wg.Done()
			w, e := GetGachaWorldBoss(viewer.Id, now)
			if e != nil {
				errCh <- e
				return
			}
			if len(w.Leaderboard) > 0 {
				w.Leaderboard[0].Name = "mutated_caller_copy"
			}
		}()
	}
	wg.Wait()
	close(errCh)
	for e := range errCh {
		require.NoError(t, e)
	}

	socialAfter, err := GetGachaSocial(viewer.Id)
	require.NoError(t, err)
	if len(socialAfter.PowerBoard) > 0 {
		assert.NotEqual(t, "mutated_caller_copy", socialAfter.PowerBoard[0].Name)
	}
	fleetAfter, err := GetGachaFleet(viewer.Id, "directory", 0, now)
	require.NoError(t, err)
	if len(fleetAfter.Entries) > 0 {
		assert.NotEqual(t, "mutated_caller_copy", fleetAfter.Entries[0].Name)
	}
}
