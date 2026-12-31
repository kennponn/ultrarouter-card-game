package model_test

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm/logger"
)

type gachaSQLSpy struct {
	mu      sync.Mutex
	queries []string
}

func (s *gachaSQLSpy) LogMode(logger.LogLevel) logger.Interface { return s }
func (*gachaSQLSpy) Info(context.Context, string, ...any)       {}
func (*gachaSQLSpy) Warn(context.Context, string, ...any)       {}
func (*gachaSQLSpy) Error(context.Context, string, ...any)      {}
func (s *gachaSQLSpy) Trace(_ context.Context, _ time.Time, fc func() (string, int64), _ error) {
	query, _ := fc()
	s.mu.Lock()
	s.queries = append(s.queries, query)
	s.mu.Unlock()
}

func (s *gachaSQLSpy) reset() {
	s.mu.Lock()
	s.queries = s.queries[:0]
	s.mu.Unlock()
}

func (s *gachaSQLSpy) writeQueries() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	var writes []string
	for _, query := range s.queries {
		trimmed := strings.ToUpper(strings.TrimSpace(query))
		if strings.HasPrefix(trimmed, "INSERT") || strings.HasPrefix(trimmed, "UPDATE") || strings.HasPrefix(trimmed, "DELETE") || strings.HasPrefix(trimmed, "REPLACE") {
			writes = append(writes, query)
		}
	}
	return writes
}

func (s *gachaSQLSpy) writeQueriesForTable(table string) []string {
	writes := s.writeQueries()
	var matched []string
	target := strings.ToLower(table)
	for _, query := range writes {
		if strings.Contains(strings.ToLower(query), target) {
			matched = append(matched, query)
		}
	}
	return matched
}

func (s *gachaSQLSpy) selectQueriesContaining(needle string) []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	var matched []string
	lowerNeedle := strings.ToLower(needle)
	for _, query := range s.queries {
		trimmed := strings.ToUpper(strings.TrimSpace(query))
		if strings.HasPrefix(trimmed, "SELECT") && strings.Contains(strings.ToLower(query), lowerNeedle) {
			matched = append(matched, query)
		}
	}
	return matched
}

func openGachaReadOnlySQLite(t *testing.T) *gachaSQLSpy {
	t.Helper()
	previousDB, previousLogDB := model.DB, model.LOG_DB
	previousMain, previousLog := common.MainDatabaseType(), common.LogDatabaseType()
	previousSQLite, previousMaster, previousRedis := common.SQLitePath, common.IsMasterNode, common.RedisEnabled

	common.SQLitePath = filepath.Join(t.TempDir(), "gacha-readonly-etag.db") + "?_pragma=busy_timeout(30000)&_pragma=journal_mode(WAL)&_txlock=immediate"
	t.Setenv("SQL_DSN", "")
	t.Setenv("LOG_SQL_DSN", "")
	t.Setenv("SQL_MAX_OPEN_CONNS", "8")
	t.Setenv("SQL_MAX_IDLE_CONNS", "4")
	common.IsMasterNode, common.RedisEnabled = true, false
	model.ResetGachaRuntimeCachesForTest()

	require.NoError(t, model.InitDB())
	model.LOG_DB = model.DB
	spy := &gachaSQLSpy{}
	model.DB.Logger = spy

	t.Cleanup(func() {
		model.ResetGachaRuntimeCachesForTest()
		if model.DB != nil && model.DB != previousDB {
			if sqlDB, err := model.DB.DB(); err == nil {
				_ = sqlDB.Close()
			}
		}
		model.DB, model.LOG_DB = previousDB, previousLogDB
		common.SetDatabaseTypes(previousMain, previousLog)
		common.SQLitePath, common.IsMasterNode, common.RedisEnabled = previousSQLite, previousMaster, previousRedis
	})
	return spy
}

func gachaHTTPGet(t *testing.T, userID int, session bool, path string, ifNoneMatch string, handler gin.HandlerFunc) *httptest.ResponseRecorder {
	t.Helper()
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodGet, path, nil)
	if ifNoneMatch != "" {
		c.Request.Header.Set("If-None-Match", ifNoneMatch)
	}
	if userID > 0 {
		c.Set("id", userID)
		c.Set("auth_version", int64(1))
		if session {
			c.Set("session_id", "isolated-test-session")
			c.Set("session_version", int64(1))
		}
	}
	handler(c)
	return recorder
}

func gachaHTTPPost(t *testing.T, userID int, path string, body any, handler gin.HandlerFunc) *httptest.ResponseRecorder {
	t.Helper()
	gin.SetMode(gin.TestMode)
	data, err := common.Marshal(body)
	require.NoError(t, err)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, path, bytes.NewReader(data))
	c.Request.Header.Set("Content-Type", "application/json")
	if userID > 0 {
		c.Set("id", userID)
		c.Set("auth_version", int64(1))
		c.Set("session_id", "isolated-test-session")
		c.Set("session_version", int64(1))
	}
	handler(c)
	return recorder
}

func TestGachaReadOnlyProfileAndETag(t *testing.T) {
	spy := openGachaReadOnlySQLite(t)
	now := time.Date(2030, 5, 10, 12, 0, 0, 0, time.UTC)
	user := gachaVeteran(t, now)

	first, etag1, notMod, err := model.GetGachaProfileIfModified(user.Id, "", now)
	require.NoError(t, err)
	require.False(t, notMod)
	require.NotNil(t, first)
	require.NotEmpty(t, etag1)
	require.Positive(t, first.Revision)

	spy.reset()
	second, etag2, notMod, err := model.GetGachaProfileIfModified(user.Id, "", now)
	require.NoError(t, err)
	require.False(t, notMod)
	require.NotNil(t, second)
	assert.Equal(t, etag1, etag2)
	assert.Equal(t, first.Revision, second.Revision)
	assert.Empty(t, spy.writeQueries(), "steady-state GetGachaProfile must execute zero DB writes")

	spy.reset()
	third, etag3, notMod, err := model.GetGachaProfileIfModified(user.Id, etag1, now)
	require.NoError(t, err)
	assert.True(t, notMod)
	assert.Nil(t, third)
	assert.Equal(t, etag1, etag3)
	assert.Empty(t, spy.writeQueries(), "304 profile hit must execute zero DB writes")
	for _, query := range spy.selectQueriesContaining("gacha_players") {
		assert.NotContains(t, strings.ToLower(query), "state", "304 profile hit must not select state LONGTEXT")
	}

	checkinDay := first.Save.Daily.Date
	_, err = model.ApplyGachaAction(user.Id, model.GachaActionIntent{
		RequestID: uuid.NewString(),
		Action:    "checkin_claim",
		ItemID:    &checkinDay,
	}, now)
	require.NoError(t, err)

	afterAction, etagAfter, notMod, err := model.GetGachaProfileIfModified(user.Id, etag1, now)
	require.NoError(t, err)
	assert.False(t, notMod)
	require.NotNil(t, afterAction)
	assert.Greater(t, afterAction.Revision, first.Revision)
	assert.NotEqual(t, etag1, etagAfter)

	spy.reset()
	_, etagAfter304, notMod, err := model.GetGachaProfileIfModified(user.Id, etagAfter, now)
	require.NoError(t, err)
	assert.True(t, notMod)
	assert.Equal(t, etagAfter, etagAfter304)
	assert.Empty(t, spy.writeQueries())

	nextDay := now.Add(24 * time.Hour)
	crossed, etagNextDay, notMod, err := model.GetGachaProfileIfModified(user.Id, etagAfter, nextDay)
	require.NoError(t, err)
	assert.False(t, notMod)
	require.NotNil(t, crossed)
	assert.Greater(t, crossed.Revision, afterAction.Revision)
	assert.NotEqual(t, etagAfter, etagNextDay)

	spy.reset()
	_, _, notMod, err = model.GetGachaProfileIfModified(user.Id, "", nextDay)
	require.NoError(t, err)
	assert.False(t, notMod)
	assert.Empty(t, spy.writeQueries())

	resBytes, err := common.Marshal(map[string]int{"gold": 50})
	require.NoError(t, err)
	require.NoError(t, model.DB.Create(&model.GachaCompetitionMail{
		UserID:          user.Id,
		ID:              "comp-mail-test-1",
		Title:           "优化测试补发",
		Resources:       model.GachaDocument(resBytes),
		Rank:            1,
		SettledAt:       nextDay.UnixMilli(),
		DeliveredAt:     0,
		GoldUnitVersion: 2,
	}).Error)

	withMail, etagMail, notMod, err := model.GetGachaProfileIfModified(user.Id, etagNextDay, nextDay)
	require.NoError(t, err)
	assert.False(t, notMod)
	require.NotNil(t, withMail)
	assert.Greater(t, withMail.Revision, crossed.Revision)
	assert.NotEqual(t, etagNextDay, etagMail)
	foundMail := false
	if withMail.Save != nil && withMail.Save.Mailbox != nil {
		for _, msg := range withMail.Save.Mailbox.Messages {
			if msg != nil && msg.ID == "daily:competition:comp-mail-test-1" {
				foundMail = true
				break
			}
		}
	}
	assert.True(t, foundMail, "pending outbox mail must upgrade read path and deliver into player mailbox")

	spy.reset()
	_, _, notMod, err = model.GetGachaProfileIfModified(user.Id, etagMail, nextDay)
	require.NoError(t, err)
	assert.True(t, notMod)
	assert.Empty(t, spy.writeQueries())
}

func TestGachaReadOnlyPresenceThrottle(t *testing.T) {
	spy := openGachaReadOnlySQLite(t)
	now := time.Date(2030, 5, 11, 10, 0, 0, 0, time.UTC)
	user := gachaVeteran(t, now)
	_, err := model.GetGachaProfile(user.Id, now)
	require.NoError(t, err)

	spy.reset()
	v1, err := model.GachaOnlinePresence(user.Id, now)
	require.NoError(t, err)
	assert.NotEmpty(t, spy.writeQueriesForTable("gacha_players"))
	assert.Equal(t, 0, v1.Minutes)

	spy.reset()
	v2, err := model.GachaOnlinePresence(user.Id, now.Add(30*time.Second))
	require.NoError(t, err)
	assert.Empty(t, spy.writeQueries(), "presence heartbeat within 60s must not write to DB")
	assert.Equal(t, 0, v2.Minutes)

	spy.reset()
	v3, err := model.GachaOnlinePresence(user.Id, now.Add(65*time.Second))
	require.NoError(t, err)
	assert.NotEmpty(t, spy.writeQueriesForTable("gacha_players"), "presence heartbeat >= 60s must flush to DB")
	assert.Equal(t, 1, v3.Minutes)

	tBeforeClaim := now.Add(65 * time.Second)
	require.NoError(t, model.DB.Model(&model.GachaPlayer{}).Where("user_id = ?", user.Id).Updates(map[string]any{
		"online_millis": int64(570 * 1000),
		"last_seen_at":  tBeforeClaim.UnixMilli(),
	}).Error)
	model.ResetGachaRuntimeCachesForTest()

	tClaim := tBeforeClaim.Add(35 * time.Second)
	vPreClaim, err := model.GachaOnlinePresence(user.Id, tClaim)
	require.NoError(t, err)
	assert.GreaterOrEqual(t, vPreClaim.Minutes, 10)

	milestone := 10
	claimDay := "2030-05-11"
	claimed, err := model.ApplyGachaAction(user.Id, model.GachaActionIntent{
		RequestID: uuid.NewString(),
		Action:    "online_claim",
		ItemID:    &claimDay,
		Count:     &milestone,
	}, tClaim)
	require.NoError(t, err)
	assert.Contains(t, claimed.Save.Daily.OnlineClaimed, 10)

	nextDay := time.Date(2030, 5, 12, 0, 0, 5, 0, time.UTC)
	spy.reset()
	vMidnight, err := model.GachaOnlinePresence(user.Id, nextDay)
	require.NoError(t, err)
	assert.NotEmpty(t, spy.writeQueriesForTable("gacha_players"), "midnight boundary must flush immediately")
	assert.Equal(t, 0, vMidnight.Minutes)
}

func TestGachaReadOnlyEndpointsAndOmitSave(t *testing.T) {
	spy := openGachaReadOnlySQLite(t)
	now := time.Date(2030, 5, 12, 14, 0, 0, 0, time.UTC)
	user := gachaVeteran(t, now)

	_, err := model.GetGachaFriends(user.Id, now)
	require.NoError(t, err)
	_, err = model.GetGachaDualFriends(user.Id, "", now)
	require.NoError(t, err)
	_, err = model.GetGachaTower(user.Id, now)
	require.NoError(t, err)
	_, err = model.GetGachaBounty(user.Id, now)
	require.NoError(t, err)
	_, err = model.GetGachaGuildWar(user.Id, "", now)
	require.NoError(t, err)
	_, err = model.GetGachaArenaRooms(user.Id, now)
	require.NoError(t, err)
	_, err = model.GetGachaArenaQueue(user.Id, now)
	require.NoError(t, err)
	_, err = model.GetGachaWorldBoss(user.Id, now)
	require.NoError(t, err)
	_, err = model.GetGachaLadder(user.Id, now)
	require.NoError(t, err)

	var before model.GachaPlayer
	require.NoError(t, model.DB.Select("revision").Where("user_id = ?", user.Id).First(&before).Error)

	spy.reset()
	friendsDefault, err := model.GetGachaFriendsWithOptions(user.Id, false, now)
	require.NoError(t, err)
	assert.NotNil(t, friendsDefault.Save)
	friendsOmit, err := model.GetGachaFriendsWithOptions(user.Id, true, now)
	require.NoError(t, err)
	assert.Nil(t, friendsOmit.Save)

	_, err = model.GetGachaDualFriends(user.Id, "", now)
	require.NoError(t, err)
	_, err = model.GetGachaTower(user.Id, now)
	require.NoError(t, err)

	bountyDefault, err := model.GetGachaBountyWithOptions(user.Id, false, now)
	require.NoError(t, err)
	assert.NotNil(t, bountyDefault.Save)
	bountyOmit, err := model.GetGachaBountyWithOptions(user.Id, true, now)
	require.NoError(t, err)
	assert.Nil(t, bountyOmit.Save)

	gwDefault, err := model.GetGachaGuildWarWithOptions(user.Id, "", false, now)
	require.NoError(t, err)
	assert.NotNil(t, gwDefault.Save)
	gwOmit, err := model.GetGachaGuildWarWithOptions(user.Id, "", true, now)
	require.NoError(t, err)
	assert.Nil(t, gwOmit.Save)

	_, err = model.GetGachaArenaRooms(user.Id, now)
	require.NoError(t, err)
	_, err = model.GetGachaArenaQueue(user.Id, now)
	require.NoError(t, err)
	_, err = model.GetGachaWorldBoss(user.Id, now)
	require.NoError(t, err)
	_, err = model.GetGachaLadder(user.Id, now)
	require.NoError(t, err)

	var after model.GachaPlayer
	require.NoError(t, model.DB.Select("revision").Where("user_id = ?", user.Id).First(&after).Error)
	assert.Equal(t, before.Revision, after.Revision, "repeat read-only GETs must not increment player revision")
	assert.Empty(t, spy.writeQueriesForTable("gacha_players"), "repeat read-only GETs must not write to gacha_players")
}

func TestGachaReadOnlyControllerHTTP(t *testing.T) {
	spy := openGachaReadOnlySQLite(t)
	now := time.Now()
	user := gachaVeteran(t, now)
	other := gachaVeteran(t, now)

	rec1 := gachaHTTPGet(t, user.Id, true, "/api/user/gacha/profile", "", controller.GetGachaProfile)
	require.Equal(t, http.StatusOK, rec1.Code)
	etag1 := rec1.Header().Get("ETag")
	require.NotEmpty(t, etag1)
	assert.Equal(t, "private, no-cache", rec1.Header().Get("Cache-Control"))

	spy.reset()
	rec304 := gachaHTTPGet(t, user.Id, true, "/api/user/gacha/profile", etag1, controller.GetGachaProfile)
	assert.Equal(t, http.StatusNotModified, rec304.Code)
	assert.Empty(t, rec304.Body.String())
	assert.Equal(t, etag1, rec304.Header().Get("ETag"))
	assert.Empty(t, spy.writeQueries())

	profBefore, err := model.GetGachaProfile(user.Id, now)
	require.NoError(t, err)
	actRec := gachaHTTPPost(t, user.Id, "/api/user/gacha/action", map[string]any{
		"request_id": uuid.NewString(),
		"action":     "checkin_claim",
		"item_id":    profBefore.Save.Daily.Date,
	}, controller.ApplyGachaAction)
	require.Equal(t, http.StatusOK, actRec.Code)

	rec200 := gachaHTTPGet(t, user.Id, true, "/api/user/gacha/profile", etag1, controller.GetGachaProfile)
	require.Equal(t, http.StatusOK, rec200.Code)
	assert.NotEqual(t, etag1, rec200.Header().Get("ETag"))

	for _, tc := range []struct {
		name    string
		path    string
		handler gin.HandlerFunc
		noSave  bool
	}{
		{"friends_omit", "/api/user/gacha/friends?omit_save=1", controller.GetGachaFriends, true},
		{"bounty_omit", "/api/user/gacha/bounty?omit_save=1", controller.GetGachaBounty, true},
		{"guildwar_omit", "/api/user/gacha/guildwar?omit_save=1", controller.GetGachaGuildWar, true},
		{"tower", "/api/user/gacha/tower", controller.GetGachaTower, false},
		{"arena_rooms", "/api/user/gacha/arena/rooms", controller.GetGachaArenaRooms, false},
		{"arena_queue", "/api/user/gacha/arena/queue", controller.GetGachaArenaQueue, false},
		{"world_boss", "/api/user/gacha/world-boss", controller.GetGachaWorldBoss, false},
		{"world_boss_omit", "/api/user/gacha/world-boss?omit_save=1", controller.GetGachaWorldBoss, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r1 := gachaHTTPGet(t, user.Id, true, tc.path, "", tc.handler)
			require.Equal(t, http.StatusOK, r1.Code)
			if tc.noSave {
				assert.NotContains(t, r1.Body.String(), `"save":`)
			}
			if tc.name == "world_boss" {
				require.Contains(t, r1.Body.String(), `"save":`)
				compact := gachaHTTPGet(t, user.Id, true, tc.path+"?omit_save=1", r1.Header().Get("ETag"), tc.handler)
				require.Equal(t, http.StatusOK, compact.Code)
				require.NotContains(t, compact.Body.String(), `"save":`)
				require.NotEqual(t, r1.Header().Get("ETag"), compact.Header().Get("ETag"))
			}
			if etag := r1.Header().Get("ETag"); etag != "" {
				r2 := gachaHTTPGet(t, user.Id, true, tc.path, etag, tc.handler)
				assert.Equal(t, http.StatusNotModified, r2.Code)
				assert.Empty(t, r2.Body.String())
			}
		})
	}

	minimalReportBytes, err := common.Marshal(&model.GachaBattleReport{Win: true, Allies: []model.GachaBattleUnit{}, Waves: [][]model.GachaBattleUnit{}, Events: []model.GachaBattleEvent{}})
	require.NoError(t, err)
	minimalReport := model.GachaDocument(minimalReportBytes)

	arenaID := uuid.NewString()
	require.NoError(t, model.DB.Create(&model.GachaArenaDuel{
		ID: arenaID, LeftID: user.Id, RightID: other.Id, LeftName: "A", RightName: "B", StakeE: 1, WinnerID: user.Id, PlayedAt: now.UnixMilli(), Report: minimalReport,
	}).Error)

	ladderID := uuid.NewString()
	require.NoError(t, model.DB.Create(&model.GachaLadderBattle{
		ID: ladderID, AttackerID: user.Id, DefenderID: other.Id, AttackerName: "A", DefenderName: "B", AttackerBefore: 2, AttackerAfter: 1, DefenderBefore: 1, DefenderAfter: 2, AttackWin: true, PlayedAt: now.UnixMilli(), Report: minimalReport,
	}).Error)

	gwEdition := "2030-05-06"
	require.NoError(t, model.DB.Create(&model.GachaGuildWarMatch{
		Edition: gwEdition, Round: 1, Slot: 0, LeftCode: "GLEFT", RightCode: "GRIGHT", LeftName: "L", RightName: "R", Status: "live", Checkpoint: model.GachaDocument("{}"),
	}).Error)
	require.NoError(t, model.DB.Create(&model.GachaGuildWarEntry{
		Edition: gwEdition, UserID: user.Id, GuildCode: "GLEFT", Status: "locked",
	}).Error)
	require.NoError(t, model.DB.Create(&model.GachaGuildWarBout{
		Edition: gwEdition, Round: 1, Slot: 0, Wave: 1, Pair: 0, LeftID: user.Id, RightID: other.Id, LeftName: "A", RightName: "B", Decision: "win", Report: minimalReport, Health: model.GachaDocument("[]"),
	}).Error)

	bountyDay := "2030-05-10"
	bountyReportsBytes, err := common.Marshal([]model.GachaCompetitionBout{{Decision: "win", Report: &model.GachaBattleReport{Win: true}}})
	require.NoError(t, err)
	require.NoError(t, model.DB.Create(&model.GachaBountyMatch{
		Day: bountyDay, Round: 1, LeftID: user.Id, RightID: other.Id, LeftName: "A", RightName: "B", LeftScore: 1, RightScore: 0, Status: "played",
		LeftTeams: model.GachaDocument("[]"), RightTeams: model.GachaDocument("[]"), Reports: model.GachaDocument(bountyReportsBytes),
	}).Error)

	activityID := uuid.NewString()
	actResultBytes, err := common.Marshal(map[string]any{
		"activity_battle": &model.GachaActivityBattle{Name: "活动战报", Mode: "tower", Report: &model.GachaBattleReport{Win: true}},
	})
	require.NoError(t, err)
	require.NoError(t, model.DB.Create(&model.GachaAction{
		UserID: user.Id, RequestID: activityID, Result: model.GachaDocument(actResultBytes), CreatedAt: now.UnixMilli(),
	}).Error)

	thirdUser := gachaUserAtLevel(t, now, 20)
	for _, tc := range []struct {
		name    string
		path    string
		handler gin.HandlerFunc
	}{
		{"arena_replay", fmt.Sprintf("/api/user/gacha/arena/replay?request_id=%s", arenaID), controller.GetGachaArenaReplay},
		{"ladder_replay", fmt.Sprintf("/api/user/gacha/ladder/replay?request_id=%s", ladderID), controller.GetGachaLadderReplay},
		{"guildwar_replay", fmt.Sprintf("/api/user/gacha/guildwar/replay?edition=%s&round=1&slot=0&wave=1&pair=0", gwEdition), controller.GetGachaGuildWarReplay},
		{"bounty_replay", fmt.Sprintf("/api/user/gacha/bounty/replay?day=%s&round=1&bout=1", bountyDay), controller.GetGachaBountyReplay},
		{"activity_replay", fmt.Sprintf("/api/user/gacha/activity/replay?request_id=%s", activityID), controller.GetGachaActivityReplay},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r1 := gachaHTTPGet(t, user.Id, true, tc.path, "", tc.handler)
			require.Equal(t, http.StatusOK, r1.Code, "body=%s", r1.Body.String())
			assert.Equal(t, "private, max-age=259200, immutable", r1.Header().Get("Cache-Control"))
			etag := r1.Header().Get("ETag")
			require.NotEmpty(t, etag)

			r304 := gachaHTTPGet(t, user.Id, true, tc.path, etag, tc.handler)
			assert.Equal(t, http.StatusNotModified, r304.Code)
			assert.Empty(t, r304.Body.String())
			assert.Equal(t, "private, max-age=259200, immutable", r304.Header().Get("Cache-Control"))

			rNoAuth := gachaHTTPGet(t, 0, false, tc.path, etag, tc.handler)
			assert.NotEqual(t, http.StatusOK, rNoAuth.Code)
			assert.NotEqual(t, http.StatusNotModified, rNoAuth.Code)

			rUnauth := gachaHTTPGet(t, thirdUser.Id, true, tc.path, etag, tc.handler)
			assert.NotEqual(t, http.StatusOK, rUnauth.Code)
			assert.NotEqual(t, http.StatusNotModified, rUnauth.Code)
		})
	}
}
