package model

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func lockDecoupleStringPtr(value string) *string { return &value }
func lockDecoupleIntPtr(value int) *int          { return &value }

func lockDecoupleDropTables(t *testing.T) {
	t.Helper()
	tables := []any{
		&GachaWorldBossAudit{}, &GachaWorldBossEntry{}, &GachaWorldBossDay{},
		&GachaGuildWarIsland{}, &GachaGuildWarBout{}, &GachaGuildWarMatch{}, &GachaGuildWarRank{}, &GachaGuildWarEntry{}, &GachaGuildWarEdition{},
		&GachaBountyMatch{}, &GachaBountyEntry{}, &GachaBountyDay{},
		&GachaTowerEntry{}, &GachaCompetitionMail{}, &GachaCompetitionGate{},
		&GachaWorldEntry{}, &GachaWorldSeason{},
		&GachaLadderBattle{}, &GachaLadderMail{}, &GachaLadderEntry{}, &GachaLadderGate{},
		&GachaArenaRoom{}, &GachaArenaEntry{}, &GachaArenaDuel{}, &GachaArenaSeat{}, &GachaArenaGate{},
		&GachaAction{}, &GachaLimitedStock{}, &GachaGuild{}, &GachaPlayer{}, &GachaDaily{}, &GachaCard{}, &GachaRun{},
		&GachaDualScore{}, &GachaAssistDay{}, &GachaFriendLink{},
		&User{}, &Option{}, &ReviewLog{},
	}
	for _, tbl := range tables {
		_ = DB.Migrator().DropTable(tbl)
	}
	require.NoError(t, DB.AutoMigrate(&User{}, &Option{}, &ReviewLog{}))
	require.NoError(t, MigrateGachaTables())
}

func openLockDecoupleDB(t *testing.T, dialect string) *gachaModelSQLSpy {
	t.Helper()
	previousDB, previousLogDB := DB, LOG_DB
	previousMain, previousLog := common.MainDatabaseType(), common.LogDatabaseType()
	previousSQLite, previousMaster, previousRedis := common.SQLitePath, common.IsMasterNode, common.RedisEnabled

	switch dialect {
	case "sqlite":
		common.SQLitePath = filepath.Join(t.TempDir(), "gacha-lock-decouple.db") + "?_pragma=busy_timeout(30000)&_pragma=journal_mode(WAL)&_txlock=immediate"
		t.Setenv("SQL_DSN", "")
	case "mysql":
		dsn := os.Getenv("TEST_MYSQL_DSN")
		if dsn == "" {
			if os.Getenv("GACHA_REQUIRE_DB_MATRIX") == "1" {
				t.Fatal("required TEST_MYSQL_DSN is missing")
			}
			t.Skip("TEST_MYSQL_DSN is not configured")
		}
		t.Setenv("SQL_DSN", dsn)
	case "postgres":
		dsn := os.Getenv("TEST_POSTGRES_DSN")
		if dsn == "" {
			if os.Getenv("GACHA_REQUIRE_DB_MATRIX") == "1" {
				t.Fatal("required TEST_POSTGRES_DSN is missing")
			}
			t.Skip("TEST_POSTGRES_DSN is not configured")
		}
		t.Setenv("SQL_DSN", dsn)
	default:
		t.Fatalf("unsupported dialect %q", dialect)
	}
	t.Setenv("LOG_SQL_DSN", "")
	t.Setenv("SQL_MAX_OPEN_CONNS", "8")
	t.Setenv("SQL_MAX_IDLE_CONNS", "4")
	common.IsMasterNode, common.RedisEnabled = true, false
	ResetGachaRuntimeCachesForTest()

	require.NoError(t, InitDB())
	if dialect != "sqlite" {
		lockDecoupleDropTables(t)
	}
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

func runOnLockDecoupleDialects(t *testing.T, fn func(t *testing.T, dialect string)) {
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			openLockDecoupleDB(t, dialect)
			fn(t, dialect)
		})
	}
}

func createLockDecoupleVeteran(t *testing.T, name string, now time.Time, quota int) User {
	t.Helper()
	suffix := strings.ReplaceAll(uuid.NewString(), "-", "")[:8]
	user := User{
		Username:    name + "_" + suffix,
		DisplayName: name,
		Password:    "test-password-hash",
		Status:      common.UserStatusEnabled,
		Role:        common.RoleCommonUser,
		Group:       "default",
		AuthVersion: 1,
		Quota:       quota,
		AffCode:     "aff_" + suffix,
	}
	require.NoError(t, DB.Create(&user).Error)
	_, err := GetGachaProfile(user.Id, now)
	require.NoError(t, err)
	seedLockDecouplePlayerState(t, user.Id, now, func(state *GachaGameState) {
		state.FirstVoyage = false
		state.Captain.Level = 90
		state.Stamina = 120
		state.Gold = 50000
		if state.Girls == nil {
			state.Girls = map[string]*GachaOwnedGirl{}
		}
		state.Girls["c01"] = &GachaOwnedGirl{Star: 5, Level: 50}
		state.Girls["c08"] = &GachaOwnedGirl{Star: 5, Level: 50}
		state.Squad = []string{"c01", "c08"}
	})
	return user
}

func seedLockDecouplePlayerState(t *testing.T, userID int, now time.Time, mutate func(*GachaGameState)) {
	t.Helper()
	require.NoError(t, gachaTransaction(func(tx *gorm.DB) error {
		var guildRow *GachaGuild
		var guildState *GachaGuildState
		if row, loaded, missing, gErr := lockGachaGuildForUpdate(tx, fmt.Sprintf("%08X", userID), userID, now); gErr == nil && !missing && row != nil && loaded != nil {
			guildRow, guildState = row, loaded
		}
		player, state, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		if guildState != nil && state.Guild != nil && state.Guild.LeaderID == userID {
			syncFounderGuildSnapshot(state.Guild, guildState)
		}
		mutate(state)
		if err := storeGachaPlayer(tx, player, state, now); err != nil {
			return err
		}
		if guildRow != nil && state.Guild != nil && state.Guild.LeaderID == userID && state.Guild.Code == guildRow.Code && len(state.Guild.Members) > 0 {
			return updateGachaGuildRow(tx, guildRow, state.Guild, now)
		}
		return nil
	}))
}

func fakeBattleReport(win bool) *GachaBattleReport {
	alive := 0
	stars := 0
	if win {
		alive = 2
		stars = 3
	}
	return &GachaBattleReport{
		Version:    1,
		Win:        win,
		Stars:      stars,
		Rounds:     3,
		AliveN:     alive,
		TotalN:     2,
		DurationMS: 1500,
		Allies: []GachaBattleUnit{{
			GachaBattleSnapshot: GachaBattleSnapshot{UID: "a0", HP: 1000, Alive: win},
			MaxHP:               1000,
			Side:                "ally",
			GirlID:              "c01",
		}},
		Waves: [][]GachaBattleUnit{{{
			GachaBattleSnapshot: GachaBattleSnapshot{UID: "e0", HP: 1000, Alive: !win},
			MaxHP:               1000,
			Side:                "enemy",
			GirlID:              "c08",
		}}},
		Events: []GachaBattleEvent{{
			Round: 1,
			Src:   "a0",
			Units: []GachaBattleSnapshot{{UID: "a0", HP: 1000, Alive: win}},
		}},
	}
}

func fakeCompetitionBout(leftWin bool) (*GachaCompetitionBout, map[string]GachaAdventureHealth, map[string]GachaAdventureHealth) {
	leftHP := map[string]GachaAdventureHealth{"c01": {HP: 1000, MaxHP: 1000}}
	rightHP := map[string]GachaAdventureHealth{"c01": {HP: 0, MaxHP: 1000}}
	if !leftWin {
		leftHP["c01"] = GachaAdventureHealth{HP: 0, MaxHP: 1000}
		rightHP["c01"] = GachaAdventureHealth{HP: 1000, MaxHP: 1000}
	}
	return &GachaCompetitionBout{
		Report:   fakeBattleReport(leftWin),
		LeftWin:  leftWin,
		Decision: "ko",
	}, leftHP, rightHP
}

func TestGachaLockDecouplePVEStartRun(t *testing.T) {
	now := time.Date(2026, 12, 24, 15, 0, 0, 0, gameZone)
	runOnLockDecoupleDialects(t, func(t *testing.T, dialect string) {
		player := createLockDecoupleVeteran(t, "pve_runner", now, 1000)
		other := createLockDecoupleVeteran(t, "pve_other", now, 1000)

		const initialFriendsRev int64 = 7
		require.NoError(t, DB.Create(&GachaCompetitionGate{
			Kind:     "friends",
			Revision: initialFriendsRev,
			Through:  now.UnixMilli(),
		}).Error)

		origSim := gachaRunSimulateFn
		t.Cleanup(func() { gachaRunSimulateFn = origSim })

		entered := make(chan struct{}, 1)
		release := make(chan struct{})
		var simCalls atomic.Int32
		gachaRunSimulateFn = func(state *GachaGameState, stage GachaStage) (*GachaBattleReport, error) {
			simCalls.Add(1)
			select {
			case entered <- struct{}{}:
			default:
			}
			<-release
			return fakeBattleReport(true), nil
		}

		reqID := uuid.NewString()
		runDone := make(chan struct {
			res *GachaRunResult
			err error
		}, 1)
		go func() {
			res, err := StartGachaRun(player.Id, "s1", reqID, now)
			runDone <- struct {
				res *GachaRunResult
				err error
			}{res, err}
		}()

		select {
		case <-entered:
		case <-time.After(5 * time.Second):
			t.Fatal("timed out waiting for StartGachaRun to enter lock-free simulation")
		}

		friendDone := make(chan error, 1)
		go func() {
			_, err := ApplyGachaAction(other.Id, GachaActionIntent{
				RequestID:  uuid.NewString(),
				Action:     "friend_request",
				OpponentID: &player.Id,
			}, now)
			friendDone <- err
		}()

		select {
		case err := <-friendDone:
			require.NoError(t, err)
		case <-time.After(3 * time.Second):
			close(release)
			t.Fatal("friend_request blocked while normal PVE StartGachaRun was simulating")
		}

		var gateBeforeFinish GachaCompetitionGate
		require.NoError(t, DB.First(&gateBeforeFinish, "kind = ?", "friends").Error)
		require.Equal(t, initialFriendsRev+1, gateBeforeFinish.Revision, "only friend_request should bump friends gate")

		close(release)
		out := <-runDone
		require.NoError(t, out.err)
		require.NotNil(t, out.res)
		require.Equal(t, int32(1), simCalls.Load())

		var gateAfterFinish GachaCompetitionGate
		require.NoError(t, DB.First(&gateAfterFinish, "kind = ?", "friends").Error)
		require.Equal(t, gateBeforeFinish.Revision, gateAfterFinish.Revision, "normal PVE StartGachaRun must not acquire friends gate")

		replayed, err := StartGachaRun(player.Id, "s1", reqID, now)
		require.NoError(t, err)
		require.Equal(t, out.res.ID, replayed.ID)
		require.Equal(t, int32(1), simCalls.Load(), "idempotent replay must not re-run combat")

		_, err = FinishGachaRun(player.Id, out.res.ID, true, now)
		require.NoError(t, err)

		stageCost := gachaStage("s1").Cost
		seedLockDecouplePlayerState(t, player.Id, now, func(state *GachaGameState) {
			state.Stamina = stageCost
		})
		bothEntered := make(chan struct{}, 2)
		releaseBoth := make(chan struct{})
		gachaRunSimulateFn = func(state *GachaGameState, stage GachaStage) (*GachaBattleReport, error) {
			bothEntered <- struct{}{}
			<-releaseBoth
			return fakeBattleReport(true), nil
		}
		var wg sync.WaitGroup
		var successes atomic.Int32
		var firstRunID atomic.Value
		for range 2 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				res, startErr := StartGachaRun(player.Id, "s1", uuid.NewString(), now)
				if startErr == nil {
					successes.Add(1)
					firstRunID.Store(res.ID)
				}
			}()
		}
		for range 2 {
			select {
			case <-bothEntered:
			case <-time.After(5 * time.Second):
				close(releaseBoth)
				t.Fatal("timed out waiting for concurrent StartGachaRun simulations")
			}
		}
		close(releaseBoth)
		wg.Wait()
		require.Equal(t, int32(1), successes.Load(), "exactly one concurrent StartGachaRun should commit")

		var activeRuns int64
		require.NoError(t, DB.Model(&GachaRun{}).Where("user_id = ? AND status = ?", player.Id, "running").Count(&activeRuns).Error)
		require.Equal(t, int64(1), activeRuns)

		profile, err := GetGachaProfile(player.Id, now)
		require.NoError(t, err)
		require.Equal(t, 0, profile.Save.Stamina, "stamina must never go negative or be double-spent")

		_, err = FinishGachaRun(player.Id, firstRunID.Load().(string), true, now)
		require.NoError(t, err)

		seedLockDecouplePlayerState(t, player.Id, now, func(state *GachaGameState) {
			state.Stamina = stageCost
		})
		casEntered := make(chan struct{}, 1)
		casRelease := make(chan struct{})
		gachaRunSimulateFn = func(state *GachaGameState, stage GachaStage) (*GachaBattleReport, error) {
			select {
			case casEntered <- struct{}{}:
			default:
			}
			<-casRelease
			return fakeBattleReport(true), nil
		}
		casErrCh := make(chan error, 1)
		go func() {
			_, startErr := StartGachaRun(player.Id, "s1", uuid.NewString(), now)
			casErrCh <- startErr
		}()
		select {
		case <-casEntered:
		case <-time.After(5 * time.Second):
			t.Fatal("timed out waiting for CAS test simulation")
		}
		seedLockDecouplePlayerState(t, player.Id, now, func(state *GachaGameState) {
			state.Stamina = 0
		})
		close(casRelease)
		require.ErrorIs(t, <-casErrCh, ErrGachaFunds)
	})
}

func TestGachaLockDecoupleContractPreview(t *testing.T) {
	now := time.Date(2026, 12, 24, 15, 30, 0, 0, gameZone)
	openLockDecoupleDB(t, "sqlite")
	userA := createLockDecoupleVeteran(t, "preview_a", now, 1000)
	userB := createLockDecoupleVeteran(t, "preview_b", now, 1000)

	seedLockDecouplePlayerState(t, userA.Id, now, func(state *GachaGameState) {
		state.ModeSquads = map[string][]string{"voyage": {"c01"}}
	})
	day := gachaDay(now)
	leader := "c01"
	base := "courier"
	_, err := ApplyGachaAction(userA.Id, GachaActionIntent{
		RequestID: uuid.NewString(),
		Action:    "contract_sign",
		ItemID:    &day,
		GirlID:    &leader,
		Choice:    &base,
	}, now)
	require.NoError(t, err)

	origSim := gachaContractPreviewSimulateFn
	origCooldown := gachaContractPreviewCooldown
	t.Cleanup(func() {
		gachaContractPreviewSimulateFn = origSim
		gachaContractPreviewCooldown = origCooldown
		resetContractPreviewGuard()
	})
	resetContractPreviewGuard()
	gachaContractPreviewCooldown = 1500 * time.Millisecond

	firstEntered := make(chan struct{}, 1)
	release := make(chan struct{})
	var inFlight atomic.Int32
	var maxInFlight atomic.Int32
	var totalCalls atomic.Int32

	gachaContractPreviewSimulateFn = func(state *GachaGameState, stage GachaStage) (*GachaBattleReport, error) {
		totalCalls.Add(1)
		cur := inFlight.Add(1)
		for {
			prev := maxInFlight.Load()
			if cur <= prev || maxInFlight.CompareAndSwap(prev, cur) {
				break
			}
		}
		select {
		case firstEntered <- struct{}{}:
		default:
		}
		<-release
		time.Sleep(15 * time.Millisecond)
		inFlight.Add(-1)
		return fakeBattleReport(true), nil
	}

	stage, rev, sweep := "s1", 1, false
	req1 := uuid.NewString()
	intent1 := GachaActionIntent{
		RequestID: req1,
		Action:    "contract_preview",
		ItemID:    &stage,
		Choice:    &day,
		Count:     &rev,
		Enabled:   &sweep,
	}

	previewDone := make(chan struct {
		res *GachaActionResult
		err error
	}, 1)
	go func() {
		res, callErr := ApplyGachaAction(userA.Id, intent1, now)
		previewDone <- struct {
			res *GachaActionResult
			err error
		}{res, callErr}
	}()

	select {
	case <-firstEntered:
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for contract_preview simulation")
	}

	intentDup := intent1
	intentDup.RequestID = uuid.NewString()
	_, err = ApplyGachaAction(userA.Id, intentDup, now)
	require.ErrorIs(t, err, ErrGachaBattleBusy)

	otherDone := make(chan error, 1)
	go func() {
		if _, pErr := GetGachaProfile(userA.Id, now); pErr != nil {
			otherDone <- pErr
			return
		}
		_, bErr := ApplyGachaAction(userB.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "contract_sign",
			ItemID:    &day,
			GirlID:    &leader,
			Choice:    &base,
		}, now)
		otherDone <- bErr
	}()
	select {
	case err = <-otherDone:
		require.NoError(t, err)
	case <-time.After(3 * time.Second):
		close(release)
		t.Fatal("other player or profile read blocked during contract_preview")
	}

	close(release)
	res1 := <-previewDone
	require.NoError(t, res1.err)
	require.NotNil(t, res1.res.ContractPreview)
	require.Equal(t, gachaContractPreviewSamples, res1.res.ContractPreview.Samples)
	require.Equal(t, int32(gachaContractPreviewSamples), totalCalls.Load())
	require.LessOrEqual(t, int(maxInFlight.Load()), 3, "contract preview concurrency must stay bounded <= 3")
	if contractPreviewConcurrency() >= 2 {
		require.GreaterOrEqual(t, int(maxInFlight.Load()), 2, "contract preview should utilize bounded concurrency >= 2")
	}

	intentCooldown := intent1
	intentCooldown.RequestID = uuid.NewString()
	_, err = ApplyGachaAction(userA.Id, intentCooldown, now.Add(500*time.Millisecond))
	require.ErrorIs(t, err, ErrGachaBattleBusy)

	replayed, err := ApplyGachaAction(userA.Id, intent1, now.Add(500*time.Millisecond))
	require.NoError(t, err)
	require.Equal(t, gachaContractPreviewSamples, replayed.ContractPreview.Samples)
	require.Equal(t, int32(gachaContractPreviewSamples), totalCalls.Load(), "replay must not re-run samples")

	intentAfter := intent1
	intentAfter.RequestID = uuid.NewString()
	resAfter, err := ApplyGachaAction(userA.Id, intentAfter, now.Add(2*time.Second))
	require.NoError(t, err)
	require.Equal(t, gachaContractPreviewSamples, resAfter.ContractPreview.Samples)
}

func TestGachaLockDecoupleLadderChallenge(t *testing.T) {
	now := time.Date(2026, 12, 24, 16, 0, 0, 0, gameZone)
	runOnLockDecoupleDialects(t, func(t *testing.T, dialect string) {
		defender := createLockDecoupleVeteran(t, "lad_def", now, 1000)
		attacker := createLockDecoupleVeteran(t, "lad_atk", now, 1000)
		bystander := createLockDecoupleVeteran(t, "lad_other", now, 1000)

		for _, u := range []User{defender, attacker, bystander} {
			_, err := ApplyGachaAction(u.Id, GachaActionIntent{
				RequestID: uuid.NewString(),
				Action:    "ladder_join",
			}, now)
			require.NoError(t, err)
		}

		defView, err := GetGachaLadder(defender.Id, now)
		require.NoError(t, err)
		atkView, err := GetGachaLadder(attacker.Id, now)
		require.NoError(t, err)
		require.NotNil(t, defView.Me)
		require.NotNil(t, atkView.Me)
		require.Less(t, defView.Me.Rank, atkView.Me.Rank)

		origSim := gachaLadderSimulateFn
		t.Cleanup(func() { gachaLadderSimulateFn = origSim })

		entered := make(chan struct{}, 1)
		release := make(chan struct{})
		gachaLadderSimulateFn = func(attack, defense *GachaGameState) (*GachaBattleReport, error) {
			select {
			case entered <- struct{}{}:
			default:
			}
			<-release
			return fakeBattleReport(true), nil
		}

		challengeDone := make(chan struct {
			res *GachaActionResult
			err error
		}, 1)
		go func() {
			expectedRank := defView.Me.Rank
			res, callErr := ApplyGachaAction(attacker.Id, GachaActionIntent{
				RequestID:  uuid.NewString(),
				Action:     "ladder_challenge",
				OpponentID: &defender.Id,
				Count:      &expectedRank,
			}, now)
			challengeDone <- struct {
				res *GachaActionResult
				err error
			}{res, callErr}
		}()

		select {
		case <-entered:
		case <-time.After(5 * time.Second):
			t.Fatal("timed out waiting for ladder_challenge simulation")
		}

		bystanderDone := make(chan error, 1)
		go func() {
			if _, lErr := GetGachaLadder(bystander.Id, now); lErr != nil {
				bystanderDone <- lErr
				return
			}
			bystanderDone <- gachaTransaction(func(tx *gorm.DB) error { return lockGachaLadder(tx) })
		}()
		select {
		case err = <-bystanderDone:
			require.NoError(t, err)
		case <-time.After(3 * time.Second):
			close(release)
			t.Fatal("ladder gate or GetGachaLadder blocked during ladder_challenge combat")
		}

		close(release)
		out := <-challengeDone
		require.NoError(t, out.err)
		require.NotNil(t, out.res.Ladder)
		require.Equal(t, defView.Me.Rank, out.res.Ladder.OwnAfter, "winner should take defender's higher rank")

		var atkBefore GachaLadderEntry
		require.NoError(t, DB.Where("id = ?", attacker.Id).First(&atkBefore).Error)
		var defEntryBefore GachaLadderEntry
		require.NoError(t, DB.Where("id = ?", defender.Id).First(&defEntryBefore).Error)
		playedBefore := defEntryBefore.Used

		driftEntered := make(chan struct{}, 1)
		driftRelease := make(chan struct{})
		gachaLadderSimulateFn = func(attack, defense *GachaGameState) (*GachaBattleReport, error) {
			select {
			case driftEntered <- struct{}{}:
			default:
			}
			<-driftRelease
			return fakeBattleReport(true), nil
		}
		driftErrCh := make(chan error, 1)
		go func() {
			expectedRank := atkBefore.Rank
			_, callErr := ApplyGachaAction(defender.Id, GachaActionIntent{
				RequestID:  uuid.NewString(),
				Action:     "ladder_challenge",
				OpponentID: &attacker.Id,
				Count:      &expectedRank,
			}, now)
			driftErrCh <- callErr
		}()
		select {
		case <-driftEntered:
		case <-time.After(5 * time.Second):
			t.Fatal("timed out waiting for rank drift simulation")
		}
		require.NoError(t, gachaTransaction(func(tx *gorm.DB) error {
			if err := lockGachaLadder(tx); err != nil {
				return err
			}
			var bystanderEntry GachaLadderEntry
			if err := tx.Where("id = ?", bystander.Id).First(&bystanderEntry).Error; err != nil {
				return err
			}
			if err := tx.Model(&GachaLadderEntry{}).Where("id = ?", attacker.Id).Update("position", 999999).Error; err != nil {
				return err
			}
			if err := tx.Model(&GachaLadderEntry{}).Where("id = ?", bystander.Id).Update("position", atkBefore.Rank).Error; err != nil {
				return err
			}
			return tx.Model(&GachaLadderEntry{}).Where("id = ?", attacker.Id).Update("position", bystanderEntry.Rank).Error
		}))
		close(driftRelease)
		require.ErrorIs(t, <-driftErrCh, ErrGachaLadder)

		var defEntryAfter GachaLadderEntry
		require.NoError(t, DB.Where("id = ?", defender.Id).First(&defEntryAfter).Error)
		require.Equal(t, playedBefore, defEntryAfter.Used, "failed CAS must not consume ladder attempt")

		require.NoError(t, DB.Model(&GachaLadderEntry{}).Where("id = ?", defender.Id).Updates(map[string]any{
			"used": GachaLadderDailyLimit - 1,
			"day":  gachaDay(now),
		}).Error)
		seedLockDecouplePlayerState(t, defender.Id, now, func(state *GachaGameState) {
			if state.Mats != nil {
				delete(state.Mats, "ladder_ticket")
			}
		})
		var bystanderNow GachaLadderEntry
		require.NoError(t, DB.Where("id = ?", bystander.Id).First(&bystanderNow).Error)
		bothEntered := make(chan struct{}, 2)
		bothRelease := make(chan struct{})
		gachaLadderSimulateFn = func(attack, defense *GachaGameState) (*GachaBattleReport, error) {
			bothEntered <- struct{}{}
			<-bothRelease
			return fakeBattleReport(false), nil
		}
		var wg sync.WaitGroup
		var okCount atomic.Int32
		for range 2 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				targetRank := bystanderNow.Rank
				_, callErr := ApplyGachaAction(defender.Id, GachaActionIntent{
					RequestID:  uuid.NewString(),
					Action:     "ladder_challenge",
					OpponentID: &bystander.Id,
					Count:      &targetRank,
				}, now)
				if callErr == nil {
					okCount.Add(1)
				}
			}()
		}
		for range 2 {
			select {
			case <-bothEntered:
			case <-time.After(5 * time.Second):
				close(bothRelease)
				t.Fatal("timed out waiting for concurrent ladder simulations")
			}
		}
		close(bothRelease)
		wg.Wait()
		require.Equal(t, int32(1), okCount.Load(), "only one concurrent challenge should succeed")

		var finalEntry GachaLadderEntry
		require.NoError(t, DB.Where("id = ?", defender.Id).First(&finalEntry).Error)
		require.Equal(t, GachaLadderDailyLimit, finalEntry.Used)
	})
}

func TestGachaLockDecoupleArenaSettlingAndRecovery(t *testing.T) {
	t.Setenv("GACHA_MATCHMAKING_ENABLED", "true")
	now := time.Date(2026, 12, 24, 16, 30, 0, 0, gameZone)
	runOnLockDecoupleDialects(t, func(t *testing.T, dialect string) {
		initialQuota := 10 * GachaArenaQuotaPerE
		p1 := createLockDecoupleVeteran(t, "arena_p1", now, initialQuota)
		p2 := createLockDecoupleVeteran(t, "arena_p2", now, initialQuota)
		p3 := createLockDecoupleVeteran(t, "arena_p3", now, initialQuota)

		origSim := gachaArenaSimulateFn
		t.Cleanup(func() { gachaArenaSimulateFn = origSim })

		stake := 1
		_, err := ApplyGachaAction(p1.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "arena_join",
			StakeE:    &stake,
		}, now)
		require.NoError(t, err)

		entered := make(chan struct{}, 1)
		release := make(chan struct{})
		gachaArenaSimulateFn = func(attack, defense *GachaGameState) (*GachaBattleReport, error) {
			select {
			case entered <- struct{}{}:
			default:
			}
			<-release
			return fakeBattleReport(true), nil
		}

		p2Done := make(chan struct {
			res *GachaActionResult
			err error
		}, 1)
		go func() {
			res, callErr := ApplyGachaAction(p2.Id, GachaActionIntent{
				RequestID: uuid.NewString(),
				Action:    "arena_join",
				StakeE:    &stake,
			}, now)
			p2Done <- struct {
				res *GachaActionResult
				err error
			}{res, callErr}
		}()

		select {
		case <-entered:
		case <-time.After(5 * time.Second):
			t.Fatal("timed out waiting for arena_join simulation")
		}

		var s1, s2 GachaArenaSeat
		require.NoError(t, DB.First(&s1, "user_id = ?", p1.Id).Error)
		require.NoError(t, DB.First(&s2, "user_id = ?", p2.Id).Error)
		require.Equal(t, "settling", s1.Status)
		require.Equal(t, "settling", s2.Status)
		require.NotEmpty(t, s1.MatchID)
		require.Equal(t, s1.MatchID, s2.MatchID)

		otherStake := 2
		p3Done := make(chan struct {
			res *GachaActionResult
			err error
		}, 1)
		go func() {
			res, callErr := ApplyGachaAction(p3.Id, GachaActionIntent{
				RequestID: uuid.NewString(),
				Action:    "arena_join",
				StakeE:    &otherStake,
			}, now)
			p3Done <- struct {
				res *GachaActionResult
				err error
			}{res, callErr}
		}()
		var p3QueueID string
		select {
		case p3Out := <-p3Done:
			require.NoError(t, p3Out.err)
			p3QueueID = p3Out.res.Queue.ID
		case <-time.After(3 * time.Second):
			close(release)
			t.Fatal("GachaArenaGate was held during arena combat simulation")
		}

		s1ID := s1.ID
		_, err = ApplyGachaAction(p1.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "arena_cancel",
			QueueID:   &s1ID,
		}, now)
		require.ErrorIs(t, err, ErrGachaArenaWaiting)

		close(release)
		p2Out := <-p2Done
		require.NoError(t, p2Out.err)
		require.NotNil(t, p2Out.res.Queue)
		require.Equal(t, "matched", p2Out.res.Queue.Status)

		var u1, u2 User
		require.NoError(t, DB.First(&u1, p1.Id).Error)
		require.NoError(t, DB.First(&u2, p2.Id).Error)
		require.Equal(t, 2*initialQuota, u1.Quota+u2.Quota, "total arena escrow must be conserved")
		require.Equal(t, initialQuota+stake*GachaArenaQuotaPerE, u1.Quota)
		require.Equal(t, initialQuota-stake*GachaArenaQuotaPerE, u2.Quota)

		_, err = ApplyGachaAction(p3.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "arena_cancel",
			QueueID:   &p3QueueID,
		}, now)
		require.NoError(t, err)

		quota1Before, quota2Before := u1.Quota, u2.Quota
		roomOut, err := ApplyGachaAction(p1.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "room_create",
			StakeE:    &stake,
		}, now)
		require.NoError(t, err)
		roomID := roomOut.Room.ID

		_, err = ApplyGachaAction(p2.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "room_join",
			RoomID:    &roomID,
		}, now)
		require.NoError(t, err)

		_, err = ApplyGachaAction(p1.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "room_ready",
			RoomID:    &roomID,
		}, now)
		require.NoError(t, err)

		gachaArenaSimulateFn = func(attack, defense *GachaGameState) (*GachaBattleReport, error) {
			return nil, errors.New("simulated battle worker crash")
		}
		_, err = ApplyGachaAction(p2.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "room_ready",
			RoomID:    &roomID,
		}, now)
		require.Error(t, err)

		require.NoError(t, DB.First(&u1, p1.Id).Error)
		require.NoError(t, DB.First(&u2, p2.Id).Error)
		require.Equal(t, quota1Before, u1.Quota, "host escrow must be fully refunded on combat failure")
		require.Equal(t, quota2Before, u2.Quota, "guest escrow must be fully refunded on combat failure")

		var failedRoom GachaArenaRoom
		require.NoError(t, DB.First(&failedRoom, "id = ?", roomID).Error)
		require.Equal(t, "cancelled", failedRoom.Status)

		require.NoError(t, DB.First(&s1, "user_id = ?", p1.Id).Error)
		require.NoError(t, DB.First(&s2, "user_id = ?", p2.Id).Error)
		require.NotEqual(t, "settling", s1.Status)
		require.NotEqual(t, "settling", s2.Status)

		_, err = ApplyGachaAction(p1.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "arena_join",
			StakeE:    &stake,
		}, now)
		require.NoError(t, err)
		crashEntered := make(chan struct{}, 1)
		crashRelease := make(chan struct{})
		gachaArenaSimulateFn = func(attack, defense *GachaGameState) (*GachaBattleReport, error) {
			select {
			case crashEntered <- struct{}{}:
			default:
			}
			<-crashRelease
			return fakeBattleReport(true), nil
		}
		crashDone := make(chan error, 1)
		go func() {
			_, callErr := ApplyGachaAction(p2.Id, GachaActionIntent{
				RequestID: uuid.NewString(),
				Action:    "arena_join",
				StakeE:    &stake,
			}, now)
			crashDone <- callErr
		}()
		select {
		case <-crashEntered:
		case <-time.After(5 * time.Second):
			t.Fatal("timed out waiting for crash recovery setup")
		}
		afterTTL := now.Add(GachaArenaSettlingTTL + 5*time.Second)
		require.True(t, HasExpiredGachaArenaSeats(afterTTL))
		require.NoError(t, ExpireGachaArenaSeats(context.Background(), afterTTL))
		require.False(t, HasExpiredGachaArenaSeats(afterTTL))

		close(crashRelease)
		require.Error(t, <-crashDone)

		require.NoError(t, DB.First(&u1, p1.Id).Error)
		require.NoError(t, DB.First(&u2, p2.Id).Error)
		require.Equal(t, quota1Before, u1.Quota, "stale settling seat must be refunded exactly once")
		require.Equal(t, quota2Before, u2.Quota, "stale settling seat must be refunded exactly once")
	})
}

func TestGachaLockDecoupleGuildWarAndGuildDaily(t *testing.T) {
	now := time.Date(2026, 12, 21, 19, 0, 0, 0, gameZone)
	runOnLockDecoupleDialects(t, func(t *testing.T, dialect string) {
		const idleGateRev int64 = 11
		require.NoError(t, DB.Create(&GachaCompetitionGate{
			Kind:     "guildwar",
			Revision: idleGateRev,
			Through:  now.UnixMilli(),
		}).Error)
		require.NoError(t, SettleGachaGuildWars(context.Background(), now))
		var gate GachaCompetitionGate
		require.NoError(t, DB.First(&gate, "kind = ?", "guildwar").Error)
		require.Equal(t, idleGateRev, gate.Revision, "idle SettleGachaGuildWars must not acquire guildwar Gate")

		leader := createLockDecoupleVeteran(t, "gw_leader", now, 1000)
		member1 := createLockDecoupleVeteran(t, "gw_mem1", now, 1000)
		member2 := createLockDecoupleVeteran(t, "gw_mem2", now, 1000)

		created, err := ApplyGachaAction(leader.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "guild_create",
			ItemID:    lockDecoupleStringPtr("海潮测试舰队"),
		}, now)
		require.NoError(t, err)
		code := created.Guild.Code

		_, err = ApplyGachaAction(member1.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "guild_join",
			ItemID:    &code,
		}, now)
		require.NoError(t, err)
		_, err = ApplyGachaAction(member2.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "guild_join",
			ItemID:    &code,
		}, now)
		require.NoError(t, err)

		seedLockDecouplePlayerState(t, leader.Id, now, func(state *GachaGameState) {
			state.Guild.XP = guildLevelXP[2]
		})
		var memberRow GachaPlayer
		require.NoError(t, DB.Select("fleet_indexed", "fleet_leader").Where("user_id = ?", member1.Id).First(&memberRow).Error)
		require.True(t, memberRow.FleetIndexed)
		require.Equal(t, leader.Id, memberRow.FleetLeader)

		require.NoError(t, DB.First(&gate, "kind = ?", "guildwar").Error)
		revBeforeDaily := gate.Revision

		var wg sync.WaitGroup
		errCh := make(chan error, 5)
		dailyOps := []struct {
			uid    int
			intent GachaActionIntent
		}{
			{leader.Id, GachaActionIntent{RequestID: uuid.NewString(), Action: "guild_water", ItemID: lockDecoupleStringPtr("dew")}},
			{member1.Id, GachaActionIntent{RequestID: uuid.NewString(), Action: "guild_water", ItemID: lockDecoupleStringPtr("dew")}},
			{member2.Id, GachaActionIntent{RequestID: uuid.NewString(), Action: "guild_supply", ItemID: lockDecoupleStringPtr(fleetCargo[0].ID)}},
			{member1.Id, GachaActionIntent{RequestID: uuid.NewString(), Action: "guild_attack", Count: lockDecoupleIntPtr(6)}},
			{leader.Id, GachaActionIntent{RequestID: uuid.NewString(), Action: "guild_attack", Count: lockDecoupleIntPtr(6)}},
		}
		for _, op := range dailyOps {
			op := op
			wg.Add(1)
			go func() {
				defer wg.Done()
				_, callErr := ApplyGachaAction(op.uid, op.intent, now)
				errCh <- callErr
			}()
		}
		wg.Wait()
		close(errCh)
		for callErr := range errCh {
			require.NoError(t, callErr)
		}

		require.NoError(t, DB.First(&gate, "kind = ?", "guildwar").Error)
		require.Equal(t, revBeforeDaily, gate.Revision, "guild daily actions must not acquire guildwar Gate")

		edition := now.Format("2006-01-02")
		squad := []string{"c01", "c08"}
		_, err = ApplyGachaAction(leader.Id, GachaActionIntent{
			RequestID: uuid.NewString(),
			Action:    "guildwar_save",
			Choice:    &edition,
			Count:     lockDecoupleIntPtr(0),
			Squad:     &squad,
		}, now)
		require.NoError(t, err)
		for idx := 0; idx < 3; idx++ {
			rival := createLockDecoupleVeteran(t, fmt.Sprintf("gw_rival_%d", idx), now, 1000)
			_, err = ApplyGachaAction(rival.Id, GachaActionIntent{
				RequestID: uuid.NewString(),
				Action:    "guild_create",
				ItemID:    lockDecoupleStringPtr(fmt.Sprintf("竞速舰队%d", rival.Id)),
			}, now)
			require.NoError(t, err)
			_, err = ApplyGachaAction(rival.Id, GachaActionIntent{
				RequestID: uuid.NewString(),
				Action:    "guildwar_save",
				Choice:    &edition,
				Count:     lockDecoupleIntPtr(0),
				Squad:     &squad,
			}, now)
			require.NoError(t, err)
		}

		settleAt := now.Add(time.Hour)
		origFight := gachaGuildWarFightFn
		t.Cleanup(func() { gachaGuildWarFightFn = origFight })

		fightEntered := make(chan struct{}, 1)
		fightRelease := make(chan struct{})
		gachaGuildWarFightFn = func(left, right *GachaAdventureDefense, leftHP, rightHP map[string]GachaAdventureHealth, rng *rand.Rand) (*GachaCompetitionBout, map[string]GachaAdventureHealth, map[string]GachaAdventureHealth, error) {
			select {
			case fightEntered <- struct{}{}:
			default:
			}
			<-fightRelease
			bout, nextLeft, nextRight := fakeCompetitionBout(true)
			return bout, nextLeft, nextRight, nil
		}

		settleDone := make(chan error, 1)
		go func() {
			settleDone <- SettleGachaGuildWars(context.Background(), settleAt)
		}()

		select {
		case <-fightEntered:
		case <-time.After(5 * time.Second):
			t.Fatal("timed out waiting for Guild War wave fight outside gate")
		}

		gateProbeDone := make(chan error, 1)
		go func() {
			gateProbeDone <- gachaTransaction(func(tx *gorm.DB) error {
				_, lockErr := lockGachaCompetition(tx, "guildwar", settleAt)
				return lockErr
			})
		}()
		select {
		case err = <-gateProbeDone:
			require.NoError(t, err)
		case <-time.After(3 * time.Second):
			close(fightRelease)
			t.Fatal("guildwar Gate was held while guild war wave was computing fights")
		}

		close(fightRelease)
		require.NoError(t, <-settleDone)

		gachaGuildWarFightFn = func(left, right *GachaAdventureDefense, leftHP, rightHP map[string]GachaAdventureHealth, rng *rand.Rand) (*GachaCompetitionBout, map[string]GachaAdventureHealth, map[string]GachaAdventureHealth, error) {
			leftWin := rng.IntN(2) == 0
			bout, nextLeft, nextRight := fakeCompetitionBout(leftWin)
			return bout, nextLeft, nextRight, nil
		}
		for tick := 0; tick < 64; tick++ {
			var ed GachaGuildWarEdition
			require.NoError(t, DB.First(&ed, "id = ?", edition).Error)
			if ed.Status == "settled" {
				break
			}
			var tickWG sync.WaitGroup
			for range 2 {
				tickWG.Add(1)
				go func() {
					defer tickWG.Done()
					_ = SettleGachaGuildWars(context.Background(), settleAt)
				}()
			}
			tickWG.Wait()
		}
		var finalEd GachaGuildWarEdition
		require.NoError(t, DB.First(&finalEd, "id = ?", edition).Error)
		require.Equal(t, "settled", finalEd.Status)

		var bouts []GachaGuildWarBout
		require.NoError(t, DB.Where("edition = ?", edition).Find(&bouts).Error)
		require.NotEmpty(t, bouts)
	})
}
