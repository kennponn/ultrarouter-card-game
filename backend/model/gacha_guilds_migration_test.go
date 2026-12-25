package model

import (
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGachaGuildsMigrationAndLockIsolation(t *testing.T) {
	now := time.Date(2026, 12, 24, 17, 0, 0, 0, gameZone)
	for _, dialect := range []string{"sqlite", "mysql", "postgres"} {
		t.Run(dialect, func(t *testing.T) {
			spy := openLockDecoupleDB(t, dialect)

			// 1. Fresh DB guild creation writes gacha_guilds row
			leader := createLockDecoupleVeteran(t, "guild_leader", now, 1000)
			yes := true
			created, err := ApplyGachaAction(leader.Id, GachaActionIntent{
				RequestID: uuid.NewString(),
				Action:    "guild_create",
				ItemID:    lockDecoupleStringPtr("独立公会港"),
				Enabled:   &yes,
			}, now)
			require.NoError(t, err)
			code := created.Guild.Code

			var guildRow GachaGuild
			require.NoError(t, DB.Where("guild_code = ?", code).First(&guildRow).Error)
			assert.Equal(t, leader.Id, guildRow.LeaderUserID)
			assert.Equal(t, "独立公会港", guildRow.Name)
			assert.Equal(t, 1, guildRow.MemberCount)
			assert.True(t, guildRow.Listed)
			assert.Equal(t, int64(1), guildRow.GuildRevision)
			for _, idxName := range []string{
				"idx_gacha_guilds_leader",
				"idx_gacha_guilds_name",
				"idx_gacha_guilds_directory",
				"idx_gacha_guilds_score",
				"idx_gacha_guilds_updated",
			} {
				assert.True(t, DB.Migrator().HasIndex(&GachaGuild{}, idxName), "expected index %s on gacha_guilds", idxName)
			}

			// 2. Legacy upgrade simulation: delete gacha_guilds row, enrich legacy gacha_players.state,
			// then run MigrateLegacyGachaGuilds twice and verify 100% preservation + idempotency.
			legacyMember := createLockDecoupleVeteran(t, "legacy_member", now, 1000)
			_, err = ApplyGachaAction(legacyMember.Id, GachaActionIntent{
				RequestID: uuid.NewString(),
				Action:    "guild_join",
				ItemID:    &code,
			}, now)
			require.NoError(t, err)

			// Write rich shared guild fields into legacy founder row and wipe gacha_guilds to simulate pre-upgrade DB
			var currentGuildRow GachaGuild
			require.NoError(t, DB.Where("guild_code = ?", code).First(&currentGuildRow).Error)
			var currentGuildState GachaGuildState
			require.NoError(t, common.Unmarshal([]byte(currentGuildRow.State), &currentGuildState))
			currentGuildState.XP = guildLevelXP[2] + 500
			stage := guildActiveStage(&currentGuildState)
			if currentGuildState.RaidHP == nil {
				currentGuildState.RaidHP = newGuildRaidHP(0)
			}
			currentGuildState.RaidHP[stage+1] = 12345
			currentGuildState.BossHP = 12345
			currentGuildState.TotalDamage = currentGuildState.BossMaxHP - 12345
			currentGuildState.Notice = &GachaGuildNotice{Text: "升级保留公告", Version: 1, EditorID: leader.Id, EditorName: leader.DisplayName, EditorRole: "leader", UpdatedAt: now.UnixMilli()}
			seedLockDecouplePlayerState(t, leader.Id, now, func(state *GachaGameState) {
				copied := currentGuildState
				state.Guild = &copied
			})
			require.NoError(t, DB.Where("guild_code = ?", code).Delete(&GachaGuild{}).Error)

			require.NoError(t, MigrateLegacyGachaGuilds(DB))
			require.NoError(t, MigrateLegacyGachaGuilds(DB)) // idempotent repeat

			var migrated GachaGuild
			require.NoError(t, DB.Where("guild_code = ?", code).First(&migrated).Error)
			var migratedState GachaGuildState
			require.NoError(t, common.Unmarshal([]byte(migrated.State), &migratedState))
			assert.Equal(t, 2, migrated.MemberCount)
			assert.Equal(t, guildLevelXP[2]+500, migratedState.XP)
			assert.Equal(t, 12345, migratedState.BossHP)
			require.NotNil(t, migratedState.Notice)
			assert.Equal(t, "升级保留公告", migratedState.Notice.Text)
			assert.Equal(t, int64(1), migrated.GuildRevision)

			// 3. Concurrent non-leader member actions must NOT lock or modify founder's gacha_players row
			members := make([]User, 0, 6)
			for idx := 0; idx < 6; idx++ {
				m := createLockDecoupleVeteran(t, fmt.Sprintf("guild_mem_%d", idx), now, 1000)
				_, err = ApplyGachaAction(m.Id, GachaActionIntent{
					RequestID: uuid.NewString(),
					Action:    "guild_join",
					ItemID:    &code,
				}, now)
				require.NoError(t, err)
				members = append(members, m)
			}

			var founderBefore GachaPlayer
			require.NoError(t, DB.Select("user_id", "revision", "updated_at").Where("user_id = ?", leader.Id).First(&founderBefore).Error)
			var guildBefore GachaGuild
			require.NoError(t, DB.Select("guild_code", "guild_revision").Where("guild_code = ?", code).First(&guildBefore).Error)

			var wg sync.WaitGroup
			errCh := make(chan error, len(members)*2)
			for _, m := range members {
				m := m
				wg.Add(1)
				go func() {
					defer wg.Done()
					_, callErr := ApplyGachaAction(m.Id, GachaActionIntent{
						RequestID: uuid.NewString(),
						Action:    "guild_water",
						ItemID:    lockDecoupleStringPtr("dew"),
					}, now)
					errCh <- callErr
					_, callErr = ApplyGachaAction(m.Id, GachaActionIntent{
						RequestID: uuid.NewString(),
						Action:    "guild_supply",
						ItemID:    lockDecoupleStringPtr(fleetCargo[0].ID),
					}, now)
					errCh <- callErr
				}()
			}
			wg.Wait()
			close(errCh)
			for callErr := range errCh {
				require.NoError(t, callErr)
			}

			var founderAfter GachaPlayer
			require.NoError(t, DB.Select("user_id", "revision", "updated_at").Where("user_id = ?", leader.Id).First(&founderAfter).Error)
			assert.Equal(t, founderBefore.Revision, founderAfter.Revision, "member daily actions must NOT touch founder gacha_players row")
			assert.Equal(t, founderBefore.UpdatedAt, founderAfter.UpdatedAt, "founder gacha_players.updated_at must remain unchanged")

			var guildAfter GachaGuild
			require.NoError(t, DB.Where("guild_code = ?", code).First(&guildAfter).Error)
			assert.Equal(t, guildBefore.GuildRevision+int64(len(members)*2), guildAfter.GuildRevision, "gacha_guilds.guild_revision must increment once per guild mutation")

			// 4. GetGachaFleet("directory") and GetGachaFleet("guild") must NOT select gacha_players.state
			ResetGachaRuntimeCachesForTest()
			spy.reset()
			dirBoard, err := GetGachaFleet(members[0].Id, "directory", 0, now)
			require.NoError(t, err)
			require.NotEmpty(t, dirBoard.Entries)
			guildBoard, err := GetGachaFleet(members[0].Id, "guild", 0, now)
			require.NoError(t, err)
			require.NotEmpty(t, guildBoard.Entries)

			for _, q := range spy.snapshot() {
				lower := strings.ToLower(q)
				if strings.Contains(lower, "gacha_players") {
					assert.NotContains(t, lower, "gacha_players.state", "fleet directory/guild queries must never read gacha_players.state: %s", q)
					assert.NotContains(t, lower, "`state`", "fleet directory/guild queries must never read player state blob: %s", q)
				}
			}

			// 5. Officer kick does not touch founder's gacha_players row, and solo founder disband deletes gacha_guilds row
			deputyRole := "deputy"
			_, err = ApplyGachaAction(leader.Id, GachaActionIntent{
				RequestID:  uuid.NewString(),
				Action:     "guild_role",
				OpponentID: &members[0].Id,
				ItemID:     &deputyRole,
			}, now)
			require.NoError(t, err)

			var founderBeforeKick GachaPlayer
			require.NoError(t, DB.Select("user_id", "revision", "updated_at").Where("user_id = ?", leader.Id).First(&founderBeforeKick).Error)
			_, err = ApplyGachaAction(members[0].Id, GachaActionIntent{
				RequestID:  uuid.NewString(),
				Action:     "guild_kick",
				OpponentID: &members[1].Id,
			}, now)
			require.NoError(t, err)
			var founderAfterKick GachaPlayer
			require.NoError(t, DB.Select("user_id", "revision", "updated_at").Where("user_id = ?", leader.Id).First(&founderAfterKick).Error)
			assert.Equal(t, founderBeforeKick.Revision, founderAfterKick.Revision, "deputy guild_kick must NOT modify founder gacha_players row")

			soloLeader := createLockDecoupleVeteran(t, "solo_disband_leader", now, 1000)
			soloCreated, err := ApplyGachaAction(soloLeader.Id, GachaActionIntent{
				RequestID: uuid.NewString(),
				Action:    "guild_create",
				ItemID:    lockDecoupleStringPtr("解散验证港"),
				Enabled:   &yes,
			}, now)
			require.NoError(t, err)
			soloCode := soloCreated.Guild.Code
			_, err = ApplyGachaAction(soloLeader.Id, GachaActionIntent{
				RequestID: uuid.NewString(),
				Action:    "guild_leave",
			}, now)
			require.NoError(t, err)
			var soloGuildCount int64
			require.NoError(t, DB.Model(&GachaGuild{}).Where("guild_code = ?", soloCode).Count(&soloGuildCount).Error)
			assert.Zero(t, soloGuildCount, "solo leader guild_leave must delete gacha_guilds row")
		})
	}
}
