package controller

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Session-only handler coverage lives in model/gacha_game_test.go. These
// database-free cases cover transport parsing not exercised by that matrix.
func TestGachaIntentDecoder(t *testing.T) {
	gin.SetMode(gin.TestMode)
	t.Run("finish_accepts_only_intent_values", func(t *testing.T) {
		for _, tc := range []struct {
			name    string
			payload string
			abandon bool
		}{
			{"claim", `{"run_id":"run_server-issued"}`, false},
			{"explicit_claim", `{"run_id":"run_server-issued","abandon":false}`, false},
			{"abandon", `{"run_id":"run_server-issued","abandon":true}`, true},
		} {
			t.Run(tc.name, func(t *testing.T) {
				recorder := httptest.NewRecorder()
				c, _ := gin.CreateTestContext(recorder)
				c.Request = httptest.NewRequest(http.MethodPost, "/api/user/gacha/run/finish", strings.NewReader(tc.payload))
				var intent struct {
					RunID   string `json:"run_id"`
					Abandon bool   `json:"abandon"`
				}
				require.True(t, decodeGachaIntent(c, &intent, []string{"run_id", "abandon"}))
				assert.Equal(t, "run_server-issued", intent.RunID)
				assert.Equal(t, tc.abandon, intent.Abandon)
				assert.Empty(t, recorder.Body.String(), "valid decoding does not write an API response or touch the database")
			})
		}
	})

	t.Run("rejects_ambiguous_or_unbounded_transport", func(t *testing.T) {
		for _, tc := range []struct {
			name    string
			payload string
		}{
			{"unknown_params", `{"run_id":"r","params":{"stars":3}}`},
			{"unknown_capitalized_key", `{"run_id":"r","Abandon":true}`},
			{"object_run_id", `{"run_id":{"id":"r"}}`},
			{"numeric_run_id", `{"run_id":1}`},
			{"string_boolean", `{"run_id":"r","abandon":"false"}`},
			{"numeric_boolean", `{"run_id":"r","abandon":0}`},
			{"array_instead_of_object", `[{"run_id":"r"}]`},
			{"trailing_document", `{"run_id":"r"}{"abandon":true}`},
			{"malformed_json", `{"run_id":"r",`},
			{"body_over_16k", `{"run_id":"` + strings.Repeat("x", 16*1024) + `"}`},
		} {
			t.Run(tc.name, func(t *testing.T) {
				recorder := httptest.NewRecorder()
				c, _ := gin.CreateTestContext(recorder)
				c.Request = httptest.NewRequest(http.MethodPost, "/api/user/gacha/run/finish", strings.NewReader(tc.payload))
				var intent struct {
					RunID   string `json:"run_id"`
					Abandon bool   `json:"abandon"`
				}
				require.False(t, decodeGachaIntent(c, &intent, []string{"run_id", "abandon"}))
				assert.Equal(t, http.StatusBadRequest, recorder.Code)
				assert.Contains(t, recorder.Body.String(), "GACHA_INVALID_INTENT")
			})
		}
	})

	t.Run("action_quantities_and_team_members_have_exact_types", func(t *testing.T) {
		for _, payload := range []string{
			`{"count":"10"}`, `{"count":1.5}`, `{"count":9223372036854775808}`,
			`{"squad":[{"girl_id":"c01"}]}`, `{"squad":[1]}`, `{"squad":"c01"}`,
		} {
			recorder := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(recorder)
			c.Request = httptest.NewRequest(http.MethodPost, "/api/user/gacha/action", strings.NewReader(payload))
			var intent struct {
				Count *int      `json:"count"`
				Squad *[]string `json:"squad"`
			}
			require.False(t, decodeGachaIntent(c, &intent, []string{"count", "squad"}), payload)
			assert.Equal(t, http.StatusBadRequest, recorder.Code)
		}
	})
}

func TestGachaAuthorityStaticCatalog(t *testing.T) {
	gin.SetMode(gin.TestMode)
	version, raw, _ := model.GetGachaStaticCatalogPayload()
	require.Len(t, version, 12)

	newSessionContext := func(method, target string, headers map[string]string, withSession bool) (*gin.Context, *httptest.ResponseRecorder) {
		recorder := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(recorder)
		c.Request = httptest.NewRequest(method, target, nil)
		for k, v := range headers {
			c.Request.Header.Set(k, v)
		}
		if withSession {
			c.Set("id", 7)
			c.Set("session_id", "isolated-test-session")
		}
		return c, recorder
	}

	t.Run("requires_session_identity", func(t *testing.T) {
		c, rec := newSessionContext(http.MethodGet, "/api/user/gacha/static-catalog?v="+version, nil, false)
		GetGachaStaticCatalog(c)
		assert.Equal(t, http.StatusForbidden, rec.Code)
		assert.Contains(t, rec.Body.String(), "AUTH_SESSION_REQUIRED")
	})

	t.Run("immutable_cache_and_gzip_when_version_matches", func(t *testing.T) {
		c, rec := newSessionContext(http.MethodGet, "/api/user/gacha/static-catalog?v="+version, map[string]string{
			"Accept-Encoding": "br, gzip",
		}, true)
		GetGachaStaticCatalog(c)
		assert.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, "public, max-age=31536000, immutable", rec.Header().Get("Cache-Control"))
		assert.Equal(t, `"`+version+`"`, rec.Header().Get("ETag"))
		assert.Equal(t, "Accept-Encoding", rec.Header().Get("Vary"))
		assert.Equal(t, "gzip", rec.Header().Get("Content-Encoding"))

		gr, err := gzip.NewReader(bytes.NewReader(rec.Body.Bytes()))
		require.NoError(t, err)
		plain, err := io.ReadAll(gr)
		require.NoError(t, err)
		require.NoError(t, gr.Close())
		assert.Equal(t, raw, plain)
	})

	t.Run("short_cache_and_raw_when_version_omitted_or_gzip_disabled", func(t *testing.T) {
		c, rec := newSessionContext(http.MethodGet, "/api/user/gacha/static-catalog", map[string]string{
			"Accept-Encoding": "gzip;q=0",
		}, true)
		GetGachaStaticCatalog(c)
		assert.Equal(t, http.StatusOK, rec.Code)
		assert.Equal(t, "public, max-age=60", rec.Header().Get("Cache-Control"))
		assert.Empty(t, rec.Header().Get("Content-Encoding"))
		var body map[string]any
		require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &body))
		assert.Equal(t, true, body["success"])
	})

	t.Run("returns_304_on_if_none_match", func(t *testing.T) {
		c, rec := newSessionContext(http.MethodGet, "/api/user/gacha/static-catalog?v="+version, map[string]string{
			"If-None-Match": `"` + version + `"`,
		}, true)
		GetGachaStaticCatalog(c)
		assert.Equal(t, http.StatusNotModified, rec.Code)
		assert.Empty(t, rec.Body.Bytes())
	})

	t.Run("compact_profile_detection", func(t *testing.T) {
		c1, _ := newSessionContext(http.MethodGet, "/api/user/gacha/profile?compact=1", nil, true)
		assert.True(t, gachaCompactProfile(c1))
		c2, _ := newSessionContext(http.MethodGet, "/api/user/gacha/profile", map[string]string{"X-Gacha-Compact": "1"}, true)
		assert.True(t, gachaCompactProfile(c2))
		c3, _ := newSessionContext(http.MethodGet, "/api/user/gacha/profile", nil, true)
		assert.False(t, gachaCompactProfile(c3))
	})

	t.Run("delta_patch_header_parsing_and_intent_allowlist_intact", func(t *testing.T) {
		c1, _ := newSessionContext(http.MethodPost, "/api/user/gacha/action", map[string]string{
			"X-Gacha-Patch":         "1",
			"X-Gacha-Base-Revision": "42",
		}, true)
		opts1 := gachaPatchOptions(c1)
		assert.True(t, opts1.Enabled)
		assert.True(t, opts1.HasBaseRev)
		assert.Equal(t, int64(42), opts1.BaseRevision)

		c2, _ := newSessionContext(http.MethodPost, "/api/user/gacha/action", map[string]string{
			"X-Gacha-Patch":         "true",
			"X-Gacha-Base-Revision": "invalid",
		}, true)
		opts2 := gachaPatchOptions(c2)
		assert.True(t, opts2.Enabled)
		assert.False(t, opts2.HasBaseRev)

		c3, _ := newSessionContext(http.MethodPost, "/api/user/gacha/action", nil, true)
		opts3 := gachaPatchOptions(c3)
		assert.False(t, opts3.Enabled)

		// Unknown JSON fields in body must still be rejected by decodeGachaIntent
		rec := httptest.NewRecorder()
		c4, _ := gin.CreateTestContext(rec)
		c4.Request = httptest.NewRequest(http.MethodPost, "/api/user/gacha/action", bytes.NewReader([]byte(`{"request_id":"11111111-1111-4111-8111-111111111111","action":"daily_checkin","patch":true}`)))
		c4.Request.Header.Set("Content-Type", "application/json")
		c4.Request.Header.Set("X-Gacha-Patch", "1")
		var intent model.GachaActionIntent
		ok := decodeGachaIntent(c4, &intent, []string{"request_id", "action", "count", "girl_id", "squad", "enabled", "item_id", "stake_e", "queue_id", "room_id", "choice", "config", "materials", "opponent_id", "whale_order"})
		assert.False(t, ok)
		assert.Equal(t, http.StatusBadRequest, rec.Code)
	})
}
