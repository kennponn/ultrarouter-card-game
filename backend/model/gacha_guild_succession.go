package model

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

const guildLeaderAbsence = 72 * time.Hour

type guildCandidate struct {
	id, power, titles, recent, streak, placements int
}

// Each component is relative to the best elder in this guild. A missing
// component contributes nothing, even when all elders lack that record.
func (c guildCandidate) score(best guildCandidate) int64 {
	points := func(value, top int, weight int64) int64 {
		return weight * 1_000_000 * int64(value) / int64(max(1, top))
	}
	return points(c.power, best.power, 35) + points(c.titles, best.titles, 30) +
		points(c.recent, best.recent, 12) + points(c.streak, best.streak, 13) +
		points(c.placements, best.placements, 10)
}

func strongestGuildElder(elders []guildCandidate) int {
	var best, winner guildCandidate
	for _, c := range elders {
		best.power = max(best.power, c.power)
		best.titles = max(best.titles, c.titles)
		best.recent = max(best.recent, c.recent)
		best.streak = max(best.streak, c.streak)
		best.placements = max(best.placements, c.placements)
	}
	for _, c := range elders {
		score, high := c.score(best), winner.score(best)
		if winner.id == 0 || score > high || score == high && (c.titles > winner.titles || c.titles == winner.titles && c.id < winner.id) {
			winner = c
		}
	}
	return winner.id
}

// The settlement outbox retains one rank per user/day even after delivery,
// player mailbox deletion and expiry of the short-lived tournament tables.
func (c *guildCandidate) bountyHistory(history []GachaCompetitionMail, midnight time.Time) {
	var previousWin time.Time
	run := 0
	for _, result := range history {
		day, err := gachaCalendarDay(strings.TrimPrefix(result.ID, "bounty:"))
		if err != nil || !day.Before(midnight) || result.Rank < 1 {
			continue
		}
		c.placements += max(1, 10000/result.Rank)
		if result.Rank != 1 {
			continue
		}
		c.titles++
		age := int(midnight.Sub(day) / (24 * time.Hour))
		c.recent += max(0, 8-age)
		if day.Sub(previousWin) != 24*time.Hour {
			run = 0
		}
		run++
		c.streak = max(c.streak, run-1)
		previousWin = day
	}
}

func guildSuccessor(tx *gorm.DB, guild *GachaGuildState, midnight time.Time) (int, error) {
	var ids []int
	for _, member := range guild.Members {
		if member.Role == "elder" {
			ids = append(ids, member.UserID)
		}
	}
	if len(ids) == 0 {
		return 0, nil
	}
	var enabled []int
	if err := tx.Model(&User{}).Where("id IN ? AND status = ?", ids, common.UserStatusEnabled).Pluck("id", &enabled).Error; err != nil {
		return 0, err
	}
	var elders []guildCandidate
	for _, id := range enabled {
		candidate := guildCandidate{id: id}
		var entry GachaGuildWarEntry
		if err := tx.Select("team").Where("guild_code = ? AND user_id = ? AND status IN ?", guild.Code, id, []string{"open", "locked"}).
			Order("edition DESC").Limit(1).Find(&entry).Error; err != nil {
			return 0, err
		}
		if entry.Team != "" {
			var team GachaAdventureDefense
			if common.Unmarshal([]byte(entry.Team), &team) == nil {
				if power, err := GachaSquadPower(team.state()); err == nil {
					candidate.power = power
				}
			}
		}
		var history []GachaCompetitionMail
		if err := tx.Select("id", "rank").Where("user_id = ? AND id LIKE ? AND settled_at <= ?", id, "bounty:%", midnight.UnixMilli()).
			Order("id ASC").Find(&history).Error; err != nil {
			return 0, err
		}
		candidate.bountyHistory(history, midnight)
		elders = append(elders, candidate)
	}
	return strongestGuildElder(elders), nil
}

// Only replace the membership portion of an offline save. Running normal
// player hydration here would also reset dailies and consume pending mail.
func storeGuildSuccession(tx *gorm.DB, player *GachaPlayer, previous int, guild *GachaGuildState, now time.Time) error {
	var save map[string]common.RawMessage
	var membership GachaGuildState
	if common.Unmarshal([]byte(player.State), &save) != nil || common.Unmarshal(save["guild"], &membership) != nil ||
		membership.Code != guild.Code || membership.LeaderID != previous {
		return ErrGachaRunState
	}
	member := GachaGuildState{Code: guild.Code, Name: guild.Name, LeaderID: guild.LeaderID,
		MyDamage: membership.MyDamage, MyCargo: membership.MyCargo, ContributionWeek: membership.ContributionWeek}
	cols := map[string]any{"fleet_leader": guild.LeaderID, "fleet_members": 0, "fleet_name": "", "fleet_week": "", "fleet_score": 0}
	if player.UserID == guild.LeaderID {
		syncFounderGuildSnapshot(&member, guild)
		cols["fleet_members"], cols["fleet_name"] = len(guild.Members), guild.Name
		cols["fleet_week"], cols["fleet_score"] = guild.Week, fleetScore(guild)
	}
	raw, err := common.Marshal(&member)
	if err != nil {
		return err
	}
	save["guild"] = raw
	data, err := common.Marshal(save)
	if err != nil {
		return err
	}
	cols["state"], cols["revision"], cols["updated_at"] = GachaDocument(data), player.Revision+1, now.UnixMilli()
	res := tx.Model(&GachaPlayer{}).Where("user_id = ? AND revision = ?", player.UserID, player.Revision).UpdateColumns(cols)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected != 1 {
		return ErrGachaConcurrent
	}
	return nil
}

func handoverGachaGuild(tx *gorm.DB, code string, midnight, now time.Time) (bool, error) {
	var row GachaGuild
	if err := lockForUpdate(tx).Where("guild_code = ?", code).First(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return false, nil
		}
		return false, err
	}
	var guild GachaGuildState
	if common.Unmarshal([]byte(row.State), &guild) != nil {
		return false, ErrGachaRunState
	}
	if guild.LastHandoverAt >= midnight.UnixMilli() {
		return false, nil
	}
	ids := make([]int, 0, len(guild.Members))
	hasElder := false
	for _, m := range guild.Members {
		ids = append(ids, m.UserID)
		hasElder = hasElder || m.Role == "elder"
	}
	if !hasElder {
		return false, nil
	}
	if !migrateGuildOwner(&guild) || !validGachaGuildOwner(&guild, row.LeaderUserID, code) {
		return false, ErrGachaRunState
	}
	// Match the lock order of guild moderation, including the old leader.
	var players []GachaPlayer
	if err := lockForUpdate(tx).Select("user_id", "revision", "state", "last_seen_at", "updated_at").
		Where("user_id IN ?", ids).Order("user_id ASC").Find(&players).Error; err != nil {
		return false, err
	}
	if len(players) != len(ids) {
		return false, ErrGachaRunState
	}
	previous := guild.LeaderID
	for _, player := range players {
		if player.UserID != previous {
			continue
		}
		seen := player.LastSeenAt
		if memo, ok := loadGachaPresenceMemo(previous); ok {
			seen = max(seen, memo.lastSeenAt)
		}
		if seen == 0 {
			seen = player.UpdatedAt
		}
		seen = max(seen, row.CreatedAt)
		if seen <= 0 || seen >= midnight.Add(-guildLeaderAbsence).UnixMilli() {
			return false, nil
		}
	}
	next, err := guildSuccessor(tx, &guild, midnight)
	if err != nil || next == 0 {
		return false, err
	}
	guild.LeaderID, guild.LastHandoverAt = next, midnight.UnixMilli()
	for i, member := range guild.Members {
		switch member.UserID {
		case previous:
			guild.Members[i].Role = "member"
		case next:
			guild.Members[i].Role = "leader"
		}
	}
	if err := updateGachaGuildRow(tx, &row, &guild, now); err != nil {
		return false, err
	}
	for i := range players {
		if err := storeGuildSuccession(tx, &players[i], previous, &guild, now); err != nil {
			return false, err
		}
	}
	return true, nil
}

// The worker polls frequently. Only scan once per Beijing day, using that
// midnight as the cutoff even if the server was down at the boundary.
func settleGuildSuccession(ctx context.Context, now time.Time) error {
	const kind = "guild_succession"
	midnight := gachaLadderBoundary(now, 0)
	db := DB.WithContext(ctx)
	var gate GachaCompetitionGate
	if err := db.Where("kind = ?", kind).Limit(1).Find(&gate).Error; err != nil || gate.Through >= midnight.UnixMilli() {
		return err
	}
	var failure error
	cursor := ""
	for {
		var codes []string
		if err := db.Model(&GachaGuild{}).Joins("JOIN gacha_players ON gacha_players.user_id = gacha_guilds.leader_user_id").
			Where("guild_code > ? AND member_count > 1 AND last_seen_at < ?", cursor, midnight.Add(-guildLeaderAbsence).UnixMilli()).
			Order("guild_code ASC").Limit(100).Pluck("guild_code", &codes).Error; err != nil {
			return err
		}
		if len(codes) == 0 {
			break
		}
		for _, code := range codes {
			if err := ctx.Err(); err != nil {
				return err
			}
			cursor = code
			var changed bool
			err := gachaTransaction(func(tx *gorm.DB) error {
				var err error
				changed, err = handoverGachaGuild(tx.WithContext(ctx), code, midnight, now)
				return err
			})
			if err != nil {
				failure = fmt.Errorf("guild %s succession: %w", code, err)
			} else if changed {
				InvalidateGachaFleetCache()
				InvalidateGachaLadderBoardCache()
				InvalidateGachaSocialCache()
			}
		}
	}
	// Retry failed guilds on the next poll. LastHandoverAt guards committed
	// guilds both during retries and when multiple workers race the same day.
	if failure != nil {
		return failure
	}
	return gachaTransaction(func(tx *gorm.DB) error {
		tx = tx.WithContext(ctx)
		locked, err := lockGachaCompetition(tx, kind, midnight)
		if err != nil || locked.Through >= midnight.UnixMilli() {
			return err
		}
		return tx.Model(locked).Update("through", midnight.UnixMilli()).Error
	})
}
