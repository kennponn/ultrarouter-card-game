package model

import (
	"errors"
	"fmt"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func sanitizeGuildStateForStorage(guild *GachaGuildState) GachaGuildState {
	copied := *guild
	copied.MyDamage = 0
	copied.MyCargo = 0
	copied.ContributionWeek = ""
	return copied
}

func syncFounderGuildSnapshot(target *GachaGuildState, shared *GachaGuildState) {
	if target == nil || shared == nil {
		return
	}
	myDamage := target.MyDamage
	myCargo := target.MyCargo
	contribWeek := target.ContributionWeek
	*target = *shared
	target.MyDamage = myDamage
	target.MyCargo = myCargo
	target.ContributionWeek = contribWeek
}

func buildGachaGuildRecord(guild *GachaGuildState, revision, createdAt, updatedAt int64) (*GachaGuild, error) {
	if guild == nil {
		return nil, ErrGachaGuild
	}
	stored := sanitizeGuildStateForStorage(guild)
	encoded, err := common.Marshal(&stored)
	if err != nil {
		return nil, err
	}
	if revision <= 0 {
		revision = 1
	}
	return &GachaGuild{
		Code:           stored.Code,
		LeaderUserID:   stored.LeaderID,
		Name:           stored.Name,
		MemberCount:    len(stored.Members),
		MemberLimit:    guildCapacity(&stored),
		GuildLevel:     guildLevel(&stored),
		Listed:         stored.Listed,
		ManualApproval: stored.ManualApproval,
		Week:           stored.Week,
		ActivityScore:  fleetScore(&stored),
		GuildRevision:  revision,
		State:          GachaDocument(encoded),
		CreatedAt:      createdAt,
		UpdatedAt:      updatedAt,
	}, nil
}

func gachaGuildColumnsFromState(guild *GachaGuildState, nextRevision int64, now time.Time) (map[string]any, error) {
	stored := sanitizeGuildStateForStorage(guild)
	encoded, err := common.Marshal(&stored)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"leader_user_id":  stored.LeaderID,
		"name":            stored.Name,
		"member_count":    len(stored.Members),
		"member_limit":    guildCapacity(&stored),
		"guild_level":     guildLevel(&stored),
		"listed":          stored.Listed,
		"manual_approval": stored.ManualApproval,
		"week":            stored.Week,
		"activity_score":  fleetScore(&stored),
		"guild_revision":  nextRevision,
		"state":           GachaDocument(encoded),
		"updated_at":      now.UnixMilli(),
	}, nil
}

func updateGachaGuildRow(tx *gorm.DB, row *GachaGuild, guild *GachaGuildState, now time.Time) error {
	if row == nil || guild == nil {
		return ErrGachaGuild
	}
	nextRev := row.GuildRevision + 1
	cols, err := gachaGuildColumnsFromState(guild, nextRev, now)
	if err != nil {
		return err
	}
	res := tx.Model(&GachaGuild{}).Where("guild_code = ? AND guild_revision = ?", row.Code, row.GuildRevision).Updates(cols)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected != 1 {
		return ErrGachaConcurrent
	}
	row.GuildRevision = nextRev
	row.LeaderUserID = guild.LeaderID
	row.Name = guild.Name
	row.MemberCount = len(guild.Members)
	row.MemberLimit = guildCapacity(guild)
	row.GuildLevel = guildLevel(guild)
	row.Listed = guild.Listed
	row.ManualApproval = guild.ManualApproval
	row.Week = guild.Week
	row.ActivityScore = fleetScore(guild)
	row.State = cols["state"].(GachaDocument)
	row.UpdatedAt = now.UnixMilli()
	return nil
}

func loadLegacyGuildFromPlayerRow(tx *gorm.DB, leaderID int) (*GachaPlayer, *GachaGuildState, bool, error) {
	if leaderID <= 0 {
		return nil, nil, true, nil
	}
	var player GachaPlayer
	err := tx.Select("user_id", "state", "created_at", "updated_at").Where("user_id = ?", leaderID).First(&player).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil, true, nil
	}
	if err != nil {
		return nil, nil, false, err
	}
	var leaderState GachaGameState
	if err := common.Unmarshal([]byte(player.State), &leaderState); err != nil {
		return &player, nil, true, nil
	}
	expectedCode := fmt.Sprintf("%08X", leaderID)
	if !validGachaGuildOwner(leaderState.Guild, leaderID, expectedCode) {
		return &player, nil, true, nil
	}
	return &player, leaderState.Guild, false, nil
}

func loadGachaGuildReadOnly(tx *gorm.DB, code string, leaderID int) (*GachaGuild, *GachaGuildState, bool, error) {
	if code == "" && leaderID > 0 {
		code = fmt.Sprintf("%08X", leaderID)
	}
	if code == "" {
		return nil, nil, true, nil
	}
	var row GachaGuild
	err := tx.Where("guild_code = ?", code).First(&row).Error
	if err == nil {
		var state GachaGuildState
		if err := common.Unmarshal([]byte(row.State), &state); err != nil {
			return nil, nil, false, err
		}
		return &row, &state, false, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil, false, err
	}
	if leaderID <= 0 {
		leaderID = gachaGuildLeaderFromCode(code)
	}
	_, legacy, missing, err := loadLegacyGuildFromPlayerRow(tx, leaderID)
	if err != nil || missing {
		return nil, nil, true, err
	}
	return nil, legacy, false, nil
}

// lockGachaGuildForUpdate acquires a row lock on gacha_guilds BEFORE any gacha_players lock.
// If the guild only exists in legacy gacha_players.state, it lazily backfills gacha_guilds first.
func lockGachaGuildForUpdate(tx *gorm.DB, code string, leaderID int, now time.Time) (*GachaGuild, *GachaGuildState, bool, error) {
	if code == "" && leaderID > 0 {
		code = fmt.Sprintf("%08X", leaderID)
	}
	if code == "" {
		return nil, nil, true, nil
	}
	var row GachaGuild
	err := lockForUpdate(tx).Where("guild_code = ?", code).First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		if leaderID <= 0 {
			leaderID = gachaGuildLeaderFromCode(code)
		}
		player, legacy, missing, legacyErr := loadLegacyGuildFromPlayerRow(tx, leaderID)
		if legacyErr != nil {
			return nil, nil, false, legacyErr
		}
		if missing {
			return nil, nil, true, nil
		}
		createdAt := player.CreatedAt
		if createdAt <= 0 {
			createdAt = now.UnixMilli()
		}
		updatedAt := player.UpdatedAt
		if updatedAt <= 0 {
			updatedAt = now.UnixMilli()
		}
		record, buildErr := buildGachaGuildRecord(legacy, 1, createdAt, updatedAt)
		if buildErr != nil {
			return nil, nil, false, buildErr
		}
		if createErr := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(record).Error; createErr != nil {
			return nil, nil, false, createErr
		}
		err = lockForUpdate(tx).Where("guild_code = ?", code).First(&row).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil, true, nil
		}
	}
	if err != nil {
		return nil, nil, false, err
	}
	var state GachaGuildState
	if err := common.Unmarshal([]byte(row.State), &state); err != nil {
		return nil, nil, false, err
	}
	return &row, &state, false, nil
}

// MigrateLegacyGachaGuilds idempotently backfills gacha_guilds from founder rows
// stored in gacha_players.state. Re-running it is a no-op for already migrated guilds.
func MigrateLegacyGachaGuilds(db *gorm.DB) error {
	if db == nil {
		return nil
	}
	cursor := 0
	nowMs := time.Now().UnixMilli()
	for {
		var batch []GachaPlayer
		err := db.Select("user_id", "state", "created_at", "updated_at").
			Where("user_id > ? AND (fleet_leader = user_id OR fleet_members > 0 OR fleet_indexed = ? OR fleet_indexed IS NULL)", cursor, false).
			Order("user_id ASC").
			Limit(100).
			Find(&batch).Error
		if err != nil {
			return err
		}
		if len(batch) == 0 {
			return nil
		}
		for _, row := range batch {
			cursor = row.UserID
			var state GachaGameState
			if common.Unmarshal([]byte(row.State), &state) != nil || state.Guild == nil {
				continue
			}
			expectedCode := fmt.Sprintf("%08X", row.UserID)
			if !validGachaGuildOwner(state.Guild, row.UserID, expectedCode) {
				continue
			}
			createdAt := row.CreatedAt
			if createdAt <= 0 {
				createdAt = nowMs
			}
			updatedAt := row.UpdatedAt
			if updatedAt <= 0 {
				updatedAt = nowMs
			}
			record, err := buildGachaGuildRecord(state.Guild, 1, createdAt, updatedAt)
			if err != nil {
				return err
			}
			if err := db.Clauses(clause.OnConflict{DoNothing: true}).Create(record).Error; err != nil {
				return err
			}
		}
	}
}
