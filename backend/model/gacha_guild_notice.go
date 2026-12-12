package model

import (
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

var (
	ErrGachaGuildNoticeConflict   = errors.New("guild notice version changed")
	ErrGachaGuildNoticePermission = errors.New("guild notice permission denied")
	ErrGachaGuildNoticeText       = errors.New("guild notice must contain 1 to 500 unicode code points")
)

type GachaGuildNotice struct {
	Text       string `json:"text"`
	Version    int    `json:"version"`
	EditorID   int    `json:"editor_id"`
	EditorName string `json:"editor_name"`
	EditorRole string `json:"editor_role"`
	UpdatedAt  int64  `json:"updated_at"`
}

func validateGuildNoticeIntent(in GachaActionIntent) error {
	if in.Count == nil || *in.Count < 0 || *in.Count >= gachaMaxResource || in.ItemID == nil || in.GirlID != nil || in.Squad != nil || in.Materials != nil || in.Choice != nil || in.Config != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil {
		return ErrGachaIntent
	}
	text := *in.ItemID
	if !utf8.ValidString(text) || strings.ContainsRune(text, '\x00') {
		return ErrGachaGuildNoticeText
	}
	if in.Enabled != nil {
		if !*in.Enabled || text != "" {
			return ErrGachaIntent
		}
		return nil // explicit clear, never inferred from an empty editor
	}
	if strings.TrimSpace(text) == "" || utf8.RuneCountInString(text) > 500 {
		return ErrGachaGuildNoticeText
	}
	return nil
}

func applyGuildNotice(owner *GachaGuildState, actor int, in GachaActionIntent, now time.Time) error {
	if err := validateGuildNoticeIntent(in); err != nil {
		return err
	}
	if owner == nil || !guildCanManage(owner, actor) {
		return ErrGachaGuildNoticePermission
	}
	version := 0
	if owner.Notice != nil {
		version = owner.Notice.Version
	}
	if *in.Count != version {
		return ErrGachaGuildNoticeConflict
	}
	name := ""
	for _, member := range owner.Members {
		if member.UserID == actor {
			name = member.Name
		}
	}
	if name == "" {
		return ErrGachaGuildNoticePermission
	}
	owner.Notice = &GachaGuildNotice{Text: *in.ItemID, Version: version + 1, EditorID: actor, EditorName: name, EditorRole: guildRole(owner, actor), UpdatedAt: now.UnixMilli()}
	return nil
}

// Only an authenticated foreground request updates presence. Updating another
// player's guild state, rewards or offline battle must never mark them online.
func TouchGachaPresence(userID int, now time.Time) error {
	if userID <= 0 {
		return ErrGachaIntent
	}
	return touchGachaPresence(DB, userID, now)
}

func touchGachaPresence(tx *gorm.DB, userID int, now time.Time) error {
	return tx.Model(&GachaPlayer{}).Where("user_id = ? AND last_seen_at < ?", userID, now.UnixMilli()-30000).UpdateColumn("last_seen_at", now.UnixMilli()).Error
}

func guildMemberProfiles(tx *gorm.DB, members []GachaGuildMember, code string, now time.Time) error {
	ids := make([]int, len(members))
	byID := make(map[int]*GachaGuildMember, len(members))
	for i, m := range members {
		ids[i] = m.UserID
		byID[m.UserID] = &members[i]
	}
	rows, err := tx.Model(&GachaPlayer{}).Select("user_id", "last_seen_at", "power", "fleet_portrait", "state").Where("user_id IN ?", ids).Rows()
	if err != nil {
		return err
	}
	defer rows.Close()
	week := gachaWeekKey(now)
	for rows.Next() {
		var player GachaPlayer
		if err := rows.Scan(&player.UserID, &player.LastSeenAt, &player.Power, &player.FleetPortrait, &player.State); err != nil {
			return err
		}
		var profile struct {
			Captain       *GachaCaptain       `json:"captain"`
			GuildProgress *GachaGuildProgress `json:"guild_progress"`
		}
		if err := common.Unmarshal([]byte(player.State), &profile); err != nil {
			return err
		}
		member := byID[player.UserID]
		member.GachaGuildMemberStats = &GachaGuildMemberStats{Level: gachaCaptainLevel(&GachaGameState{Captain: profile.Captain}), Power: player.Power}
		var portrait GachaFleetPortrait
		if player.FleetPortrait != "" && common.Unmarshal([]byte(player.FleetPortrait), &portrait) == nil {
			if profile.Captain == nil && portrait.Level > 0 {
				member.Level = portrait.Level
			}
			if len(portrait.Team) > 0 {
				member.PortraitID = portrait.Team[0].ID
			}
		}
		if progress := profile.GuildProgress; progress != nil && progress.Activity != nil && progress.Activity.Week == week {
			member.Contribution = progress.Activity.Contributions[code]
		}
		seen := player.LastSeenAt
		member.LastSeenAt = seen
		member.Online = seen > 0 && seen <= now.UnixMilli() && now.UnixMilli()-seen < 90000
	}
	return rows.Err()
}
