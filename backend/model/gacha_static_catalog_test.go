package model_test

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"io"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGachaStaticCatalogPrebuiltAndPrecompressed(t *testing.T) {
	version, raw, gz := model.GetGachaStaticCatalogPayload()
	require.Len(t, version, 12)
	require.Equal(t, version, model.GachaCatalogVersion())
	require.NotEmpty(t, raw)
	require.NotEmpty(t, gz)
	require.Less(t, len(gz), len(raw)/3, "gzipped static catalog should compress heavily")

	reader, err := gzip.NewReader(bytes.NewReader(gz))
	require.NoError(t, err)
	decompressed, err := io.ReadAll(reader)
	require.NoError(t, err)
	require.NoError(t, reader.Close())
	require.Equal(t, raw, decompressed)

	var envelope struct {
		Success bool                    `json:"success"`
		Data    model.GachaStaticBundle `json:"data"`
	}
	require.NoError(t, json.Unmarshal(raw, &envelope))
	require.True(t, envelope.Success)
	require.Equal(t, version, envelope.Data.CatalogVersion)
	require.Len(t, envelope.Data.Progression.Branches, 271)
	for girlID, branches := range envelope.Data.Progression.Branches {
		assert.Equal(t, model.GachaAwakeningBranches(girlID), branches, girlID)
	}
	require.NotNil(t, envelope.Data.Items)
	require.NotNil(t, envelope.Data.Cultivation)
	require.NotNil(t, envelope.Data.SevenDay)
	require.NotNil(t, envelope.Data.Voyage)
	require.NotEmpty(t, envelope.Data.StageRewards)
}

func TestGachaStaticCatalogCompactProfileEquivalence(t *testing.T) {
	openGachaReadOnlySQLite(t)
	db := model.DB

	user := model.User{Username: "compact-tester", Status: common.UserStatusEnabled, Quota: 2000000, Role: common.RoleCommonUser}
	require.NoError(t, db.Create(&user).Error)

	now := time.Date(2026, 12, 24, 12, 0, 0, 0, time.FixedZone("CST", 8*3600))
	_, rawCatalog, _ := model.GetGachaStaticCatalogPayload()
	var catalogResp struct {
		Success bool                    `json:"success"`
		Data    model.GachaStaticBundle `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rawCatalog, &catalogResp))
	require.True(t, catalogResp.Success)

	assertEquivalent := func(t *testing.T) {
		t.Helper()
		fullProfile, fullETag, fullNotMod, err := model.GetGachaProfileIfModifiedWithOptions(user.Id, "", false, now)
		require.NoError(t, err)
		require.False(t, fullNotMod)
		require.NotEmpty(t, fullETag)

		compactProfile, compactETag, compactNotMod, err := model.GetGachaProfileIfModifiedWithOptions(user.Id, "", true, now)
		require.NoError(t, err)
		require.False(t, compactNotMod)
		require.NotEmpty(t, compactETag)
		require.NotEqual(t, fullETag, compactETag, "compact and full profiles must have distinct ETags")
		require.Equal(t, model.GachaCatalogVersion(), compactProfile.CatalogVersion)
		require.Equal(t, model.GachaCatalogVersion(), fullProfile.CatalogVersion)

		fullJSON, err := json.Marshal(fullProfile)
		require.NoError(t, err)
		compactJSON, err := json.Marshal(compactProfile)
		require.NoError(t, err)

		reduction := 1.0 - float64(len(compactJSON))/float64(len(fullJSON))
		t.Logf("profile bytes: full=%d compact=%d reduction=%.2f%%", len(fullJSON), len(compactJSON), reduction*100)
		require.GreaterOrEqual(t, reduction, 0.80, "compact profile must reduce size by at least 80%%")

		var merged model.GachaProfile
		require.NoError(t, json.Unmarshal(compactJSON, &merged))
		model.MergeGachaStaticCatalog(&merged, &catalogResp.Data)

		var fullMap, mergedMap map[string]any
		mergedJSON, err := json.Marshal(&merged)
		require.NoError(t, err)
		require.NoError(t, json.Unmarshal(fullJSON, &fullMap))
		require.NoError(t, json.Unmarshal(mergedJSON, &mergedMap))
		require.Equal(t, fullMap, mergedMap, "compact profile merged with static catalog must equal full profile field-for-field")

		_, _, hit304, err := model.GetGachaProfileIfModifiedWithOptions(user.Id, compactETag, true, now)
		require.NoError(t, err)
		require.True(t, hit304, "matching compact ETag should return 304")
		_, _, crossHit, err := model.GetGachaProfileIfModifiedWithOptions(user.Id, fullETag, true, now)
		require.NoError(t, err)
		require.False(t, crossHit, "full ETag must not satisfy compact request")
	}

	t.Run("default_player_active_seven_day_single_lane_almanac", func(t *testing.T) {
		assertEquivalent(t)
	})

	t.Run("star_pass_three_lane_almanac_and_expired_seven_day", func(t *testing.T) {
		require.NoError(t, model.GrantGachaAlmanac(user.Id, now.Format("2006-01"), now))
		var row model.GachaPlayer
		require.NoError(t, db.Where("user_id = ?", user.Id).First(&row).Error)
		var state model.GachaGameState
		require.NoError(t, json.Unmarshal([]byte(row.State), &state))
		if state.SevenDay != nil {
			state.SevenDay.Expired = true
		}
		encoded, err := json.Marshal(&state)
		require.NoError(t, err)
		require.NoError(t, db.Model(&model.GachaPlayer{}).Where("user_id = ?", user.Id).Updates(map[string]any{
			"state":      string(encoded),
			"revision":   row.Revision + 1,
			"updated_at": now.UnixMilli(),
		}).Error)
		assertEquivalent(t)
	})
}
