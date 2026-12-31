package model

import (
	"bytes"
	"compress/zlib"
	"context"
	_ "embed"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const gachaBountyRetentionDays = 3

//go:embed catalogs/gacha_bounty.json
var gachaBountyJSON []byte

var gachaBountyRules = func() struct {
	Version     string `json:"version"`
	WaitSeconds int    `json:"round_wait_seconds"`
} {
	var r struct {
		Version     string `json:"version"`
		WaitSeconds int    `json:"round_wait_seconds"`
	}
	if err := common.Unmarshal(gachaBountyJSON, &r); err != nil {
		panic(err)
	}
	if r.Version == "" || r.WaitSeconds <= 30 || r.WaitSeconds > 3600 {
		panic("invalid bounty round wait")
	}
	return r
}()

func bountyCanEdit(day GachaBountyDay, e *GachaBountyEntry, now time.Time) bool {
	cutoff, _, _ := bountyTimes(day.Day)
	if day.Status == "open" {
		return now.Before(cutoff)
	}
	return e != nil && e.Status == "active" && e.Round == day.Round && day.Status == "preparing" && now.UnixMilli() < day.LockAt
}

// Initial input is ordered by user ID. Draws are deterministic across retries,
// but use a private random seed. A random minimum-bye entrant gets an odd bye.
func bountyDraw(day GachaBountyDay, entries []GachaBountyEntry) []GachaBountyMatch {
	entrants := slices.Clone(entries)
	rng := dispatchRNG(dispatchSeed(day.Day, fmt.Sprint(day.Seed), fmt.Sprint(day.Round), "draw"))
	rng.Shuffle(len(entrants), func(i, j int) { entrants[i], entrants[j] = entrants[j], entrants[i] })
	matches := []GachaBountyMatch{}
	makeMatch := func(a GachaBountyEntry, b *GachaBountyEntry) GachaBountyMatch {
		m := GachaBountyMatch{Day: day.Day, Round: day.Round, LeftID: a.UserID, LeftName: a.Name, Status: "preparing", StartAt: day.StartAt, LockAt: day.LockAt, LeftTeams: "[]", RightTeams: "[]", Reports: "[]"}
		if b != nil {
			m.RightID, m.RightName = b.UserID, b.Name
		}
		return m
	}
	if len(entrants)%2 == 1 {
		index := 0
		for i := range entrants {
			if entrants[i].Byes < entrants[index].Byes {
				index = i
			}
		}
		matches = append(matches, makeMatch(entrants[index], nil))
		entrants = append(entrants[:index], entrants[index+1:]...)
	}
	for i := 0; i < len(entrants); i += 2 {
		matches = append(matches, makeMatch(entrants[i], &entrants[i+1]))
	}
	return matches
}

func prepareGachaBountyRound(tx *gorm.DB, day *GachaBountyDay, start time.Time) error {
	entries := []GachaBountyEntry{}
	if err := tx.Omit("Teams").Where("day = ? AND status = ?", day.Day, "active").Order("user_id ASC").Find(&entries).Error; err != nil {
		return err
	}
	if len(entries) == 0 {
		day.Status, day.CompletedAt = "completed", start.UnixMilli()
		return nil
	}
	day.Round++
	day.Status, day.StartAt, day.LockAt = "preparing", start.UnixMilli(), start.Add(-30*time.Second).UnixMilli()
	for _, m := range bountyDraw(*day, entries) {
		if err := tx.Create(&m).Error; err != nil {
			return err
		}
		if err := tx.Model(&GachaBountyEntry{}).Where("day = ? AND user_id = ?", day.Day, m.LeftID).Updates(map[string]any{"round": day.Round, "opponent_id": m.RightID}).Error; err != nil {
			return err
		}
		if m.RightID != 0 {
			if err := tx.Model(&GachaBountyEntry{}).Where("day = ? AND user_id = ?", day.Day, m.RightID).Updates(map[string]any{"round": day.Round, "opponent_id": m.LeftID}).Error; err != nil {
				return err
			}
		}
	}
	return nil
}

func lockGachaBountyRound(tx *gorm.DB, day *GachaBountyDay) error {
	matches := []GachaBountyMatch{}
	if err := tx.Where("day = ? AND round = ?", day.Day, day.Round).Find(&matches).Error; err != nil {
		return err
	}
	if len(matches) == 0 {
		day.Status, day.CompletedAt = "completed", day.StartAt
		return nil
	}
	for _, m := range matches {
		if m.Status == "played" || m.Status == "bye" || m.Status == "locked" {
			continue
		}
		var left GachaBountyEntry
		if err := tx.Where("day = ? AND user_id = ?", day.Day, m.LeftID).First(&left).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				if err := tx.Delete(&m).Error; err != nil {
					return err
				}
				continue
			}
			return err
		}
		m.LeftTeams, m.LeftVersion = left.Teams, left.Version
		if m.RightID != 0 {
			var right GachaBountyEntry
			if err := tx.Where("day = ? AND user_id = ?", day.Day, m.RightID).First(&right).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					m.RightID, m.RightName, m.RightTeams, m.RightVersion = 0, "", "[]", 0
				} else {
					return err
				}
			} else {
				m.RightTeams, m.RightVersion = right.Teams, right.Version
			}
		}
		m.Status = "locked"
		if err := tx.Save(&m).Error; err != nil {
			return err
		}
	}
	day.Status = "locked"
	return nil
}

type bountyRoundPlan struct {
	day     GachaBountyDay
	matches []GachaBountyMatch
	played  []bountyMatchResult
	flight  *bountyRoundFlight
}

// Keep the original JSON only for the match currently being written. Neither
// the persisted document nor the replay API uses this transient encoding.
type bountyMatchResult struct {
	leftScore, rightScore int
	size                  int
	packed                []byte
}

func (r bountyMatchResult) restore(m *GachaBountyMatch) error {
	if r.size <= 0 || max(r.leftScore, r.rightScore) != 2 || min(r.leftScore, r.rightScore) < 0 || min(r.leftScore, r.rightScore) > 1 {
		return ErrGachaBattleUnavailable
	}
	reader, err := zlib.NewReader(bytes.NewReader(r.packed))
	if err != nil {
		return ErrGachaBattleUnavailable
	}
	defer reader.Close()
	var raw strings.Builder
	raw.Grow(r.size)
	// Read through the checksum, rejecting truncated and oversized reports.
	n, err := io.Copy(&raw, io.LimitReader(reader, int64(r.size)+1))
	if err != nil || n != int64(r.size) {
		return ErrGachaBattleUnavailable
	}
	m.Reports, m.Status = GachaDocument(raw.String()), "played"
	m.LeftScore, m.RightScore = r.leftScore, r.rightScore
	return nil
}

type bountyRoundStep struct {
	completed *bountyRoundPlan
	pending   *bountyRoundPlan
}

// A plan contains only immutable, server-locked rows. Concurrent polls can
// share the computation, never a transaction, receipt or player state.
var bountySimulations sync.Map

type bountyRoundFlight struct {
	matches []GachaBountyMatch
	run     func() ([]bountyMatchResult, error)
}

func (plan *bountyRoundPlan) release() {
	if plan != nil && plan.flight != nil {
		bountySimulations.CompareAndDelete(plan.day, plan.flight)
	}
}

func simulateBountyRound(plan *bountyRoundPlan) error {
	day, matches := plan.day, plan.matches
	work := &bountyRoundFlight{matches: matches, run: sync.OnceValues(func() ([]bountyMatchResult, error) {
		writer, err := zlib.NewWriterLevel(io.Discard, zlib.BestSpeed)
		if err != nil {
			return nil, err
		}
		var buf bytes.Buffer
		played := make([]bountyMatchResult, len(matches))
		for i, m := range matches {
			if m.Status == "played" || m.Status == "bye" || m.RightID == 0 {
				continue
			}
			raw, err := simulateBountyMatch(day, &m)
			if err != nil {
				return nil, err
			}
			buf.Reset()
			writer.Reset(&buf)
			if _, err := writer.Write(raw); err != nil {
				return nil, err
			}
			if err := writer.Close(); err != nil {
				return nil, err
			}
			played[i] = bountyMatchResult{leftScore: m.LeftScore, rightScore: m.RightScore, size: len(raw), packed: bytes.Clone(buf.Bytes())}
		}
		return played, nil
	})}
	value, loaded := bountySimulations.LoadOrStore(day, work)
	if shared := value.(*bountyRoundFlight); loaded && slices.Equal(shared.matches, matches) {
		work = shared
		plan.matches = shared.matches
	}
	plan.flight = work
	var err error
	plan.played, err = work.run()
	if err != nil {
		plan.release()
	}
	return err
}

func simulateBountyMatch(day GachaBountyDay, m *GachaBountyMatch) ([]byte, error) {
	var left, right []GachaAdventureDefense
	if m.Status != "locked" || common.Unmarshal([]byte(m.LeftTeams), &left) != nil || len(left) != 3 ||
		common.Unmarshal([]byte(m.RightTeams), &right) != nil || len(right) != 3 {
		return nil, ErrGachaBattleInput
	}
	rng := dispatchRNG(dispatchSeed(day.Day, fmt.Sprint(day.Seed), fmt.Sprint(day.Round), fmt.Sprint(m.LeftID), fmt.Sprint(m.RightID)))
	reports := []*GachaCompetitionBout{}
	m.LeftScore, m.RightScore = 0, 0
	for i := 0; i < 3 && m.LeftScore < 2 && m.RightScore < 2; i++ {
		bout, err := fightGachaBountyBout(&left[i], &right[i], rng)
		if err != nil {
			return nil, err
		}
		reports = append(reports, bout)
		if bout.LeftWin {
			m.LeftScore++
		} else {
			m.RightScore++
		}
	}
	return common.Marshal(reports)
}

func playGachaBountyRound(tx *gorm.DB, day *GachaBountyDay, step *bountyRoundStep) error {
	matches := []GachaBountyMatch{}
	if err := tx.Where("day = ? AND round = ?", day.Day, day.Round).Order("left_id ASC").Find(&matches).Error; err != nil {
		return err
	}
	if len(matches) == 0 {
		return prepareGachaBountyRound(tx, day, time.UnixMilli(day.StartAt).Add(time.Duration(day.WaitSeconds)*time.Second))
	}
	// Compare every input, including versions and both frozen team documents.
	// A concurrent commit can already have moved us to the next round.
	plan := step.completed
	needsCombat := slices.ContainsFunc(matches, func(m GachaBountyMatch) bool {
		return m.Status != "played" && m.Status != "bye" && m.RightID != 0
	})
	if needsCombat && (plan == nil || plan.day != *day || len(plan.played) != len(matches) || !slices.Equal(plan.matches, matches)) {
		step.pending = &bountyRoundPlan{day: *day, matches: matches}
		return nil
	}
	winners := []int{}
	for index, m := range matches {
		if m.Status == "played" || m.Status == "bye" {
			winner := m.LeftID
			if m.Status == "played" && m.RightScore > m.LeftScore && m.RightID > 0 {
				winner = m.RightID
			}
			winners = append(winners, winner)
			continue
		}
		winner, loser := m.LeftID, m.RightID
		if m.RightID == 0 {
			m.Status = "bye"
			if err := tx.Model(&GachaBountyEntry{}).Where("day = ? AND user_id = ?", day.Day, winner).Update("byes", gorm.Expr("byes + 1")).Error; err != nil {
				return err
			}
		} else {
			if err := plan.played[index].restore(&m); err != nil {
				return err
			}
			if m.RightScore == 2 {
				winner, loser = loser, winner
			}
			// All players eliminated in this round share the next rank after its
			// survivors. It is fixed now; future draws cannot alter it.
			if err := tx.Model(&GachaBountyEntry{}).Where("day = ? AND user_id = ? AND status = ?", day.Day, loser, "active").Updates(map[string]any{"status": "eliminated", "rank": len(matches) + 1, "eliminated_at": day.StartAt, "opponent_id": 0}).Error; err != nil {
				return err
			}
			if err := tx.Model(&GachaBountyEntry{}).Where("day = ? AND user_id = ?", day.Day, winner).Update("wins", gorm.Expr("wins + 1")).Error; err != nil {
				return err
			}
		}
		winners = append(winners, winner)
		if err := tx.Save(&m).Error; err != nil {
			return err
		}
	}
	if len(winners) == 1 {
		if err := tx.Model(&GachaBountyEntry{}).Where("day = ? AND user_id = ?", day.Day, winners[0]).Updates(map[string]any{"status": "champion", "rank": 1, "opponent_id": 0}).Error; err != nil {
			return err
		}
		day.Status, day.CompletedAt = "completed", day.StartAt
		return nil
	}
	if len(winners) == 0 {
		day.Status, day.CompletedAt = "completed", day.StartAt
		return nil
	}
	return prepareGachaBountyRound(tx, day, time.UnixMilli(day.StartAt).Add(time.Duration(day.WaitSeconds)*time.Second))
}

func bountyRetentionCutoffDay(now time.Time) string {
	return gachaDay(now.AddDate(0, 0, -(gachaBountyRetentionDays - 1)))
}

func cleanupGachaBountyRecords(tx *gorm.DB, now time.Time) error {
	cutoffDay := bountyRetentionCutoffDay(now)
	today := gachaDay(now)
	// Keep the latest finished champion day so the public board stays populated
	// even when no tournament has completed inside the last 3 days.
	var keepBoardDay string
	var days []string
	if err := latestBountyBoardDay(tx, today).Pluck("day", &days).Error; err != nil {
		return err
	}
	if len(days) > 0 {
		keepBoardDay = days[0]
	}
	if err := tx.Where("day < ?", cutoffDay).Delete(&GachaBountyMatch{}).Error; err != nil {
		return err
	}
	entryDel := tx.Where("day < ?", cutoffDay)
	dayDel := tx.Where("day < ?", cutoffDay)
	if keepBoardDay != "" && keepBoardDay < cutoffDay {
		entryDel = entryDel.Where("day <> ?", keepBoardDay)
		dayDel = dayDel.Where("day <> ?", keepBoardDay)
	}
	if err := entryDel.Delete(&GachaBountyEntry{}).Error; err != nil {
		return err
	}
	if err := dayDel.Delete(&GachaBountyDay{}).Error; err != nil {
		return err
	}
	// Clean abnormal match records (corrupt status/score/empty reports on finished matches).
	if err := tx.Where("status NOT IN ?", []string{"preparing", "locked", "played", "bye"}).Delete(&GachaBountyMatch{}).Error; err != nil {
		return err
	}
	if err := tx.Where("status = ? AND (reports = ? OR reports = ? OR (left_score < 2 AND right_score < 2))", "played", "", "[]").Delete(&GachaBountyMatch{}).Error; err != nil {
		return err
	}
	// Clean abnormal or invalid day rows that would otherwise stall settlement.
	var abnormalDays []GachaBountyDay
	if err := tx.Where("status NOT IN ? OR ((status = ? OR status = ?) AND (round < 1 OR round > 64 OR wait_seconds <= 30))",
		[]string{"open", "preparing", "locked", "completed", "settled"}, "preparing", "locked").Find(&abnormalDays).Error; err != nil {
		return err
	}
	for _, d := range abnormalDays {
		if err := tx.Where("day = ?", d.Day).Delete(&GachaBountyMatch{}).Error; err != nil {
			return err
		}
		if err := tx.Where("day = ?", d.Day).Delete(&GachaBountyEntry{}).Error; err != nil {
			return err
		}
		if err := tx.Where("day = ?", d.Day).Delete(&GachaBountyDay{}).Error; err != nil {
			return err
		}
	}
	return nil
}

// Commit the freeze before running Node. A worker error leaves a locked
// round for the next poll, with no speculative scores or player writes.
func gachaBountyTransaction(now time.Time, apply func(*gorm.DB) error) error {
	return gachaBountyTransactionWithContext(context.Background(), now, apply)
}

func gachaBountyTransactionWithContext(ctx context.Context, now time.Time, apply func(*gorm.DB) error) error {
	var step bountyRoundStep
	defer func() { step.completed.release() }()
	for attempt := 0; attempt <= 64*gachaBountyRetentionDays; attempt++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		err := gachaTransaction(func(tx *gorm.DB) error {
			tx = tx.WithContext(ctx)
			step.pending = nil
			if err := settleGachaBounty(tx, now, &step); err != nil {
				return err
			}
			if step.pending != nil || apply == nil {
				return nil
			}
			return apply(tx)
		})
		if err != nil || step.pending == nil {
			return err
		}
		// Hold the shared result through the commit, including DB retries.
		step.completed.release()
		step.completed = nil
		if err := ctx.Err(); err != nil {
			return err
		}
		if err := simulateBountyRound(step.pending); err != nil {
			return err
		}
		step.completed = step.pending
	}
	return ErrGachaConcurrent
}

func settleGachaBounty(tx *gorm.DB, now time.Time, step *bountyRoundStep) error {
	if _, err := lockGachaCompetition(tx, "bounty", now); err != nil {
		return err
	}
	if err := cleanupGachaBountyRecords(tx, now); err != nil {
		return err
	}
	var days []GachaBountyDay
	if err := tx.Where("status <> ? AND day >= ? AND day <= ?", "settled", bountyRetentionCutoffDay(now), gachaDay(now)).Order("day ASC").Find(&days).Error; err != nil {
		return err
	}
	for _, day := range days {
		cutoff, start, settlement := bountyTimes(day.Day)
		if now.Before(cutoff) {
			continue
		}
		if day.RuleVersion == "" || day.WaitSeconds <= 30 {
			day.RuleVersion, day.WaitSeconds = gachaBountyRules.Version, gachaBountyRules.WaitSeconds
		}
		if day.Status == "open" {
			if err := prepareGachaBountyRound(tx, &day, start); err != nil {
				return err
			}
		}
		// Catch up every due round after downtime using the published schedule
		// and saved snapshots. Never read current cultivation to replay the past.
		for day.Status == "preparing" || day.Status == "locked" {
			if day.Round < 1 || day.Round > 64 || day.WaitSeconds <= 30 {
				day.Status, day.CompletedAt = "completed", now.UnixMilli()
				break
			}
			if day.Status == "preparing" {
				if now.UnixMilli() < day.LockAt {
					break
				}
				if err := lockGachaBountyRound(tx, &day); err != nil {
					return err
				}
			}
			if now.UnixMilli() < day.StartAt {
				break
			}
			if err := playGachaBountyRound(tx, &day, step); err != nil {
				return err
			}
			if step.pending != nil {
				return tx.Save(&day).Error
			}
		}
		if day.Status == "completed" && !now.Before(settlement) {
			board := []GachaBountyEntry{}
			if err := tx.Omit("Teams").Where("day = ?", day.Day).
				Where(clause.Gt{Column: clause.Column{Name: "rank"}, Value: 0}).
				Order(clause.OrderByColumn{Column: clause.Column{Name: "rank"}}).
				Order(clause.OrderByColumn{Column: clause.Column{Name: "user_id"}}).
				Find(&board).Error; err != nil {
				return err
			}
			awardAt := time.UnixMilli(max(settlement.UnixMilli(), day.CompletedAt))
			for _, e := range board {
				for _, r := range gachaBountyRewards {
					if r.MaxRank == 0 || e.Rank <= r.MaxRank {
						if err := queueGachaCompetitionMail(tx, e.UserID, "bounty:"+day.Day, "赏金淘汰赛排名奖励", e.Rank, map[string]int{"limited_ticket": r.Tickets, "gem_ticket": r.Tickets, "chip_ticket": r.Tickets, "bounty_coin": r.Coins}, awardAt); err != nil {
							return err
						}
						break
					}
				}
			}
			day.Status = "settled"
		}
		if err := tx.Save(&day).Error; err != nil {
			return err
		}
	}
	return nil
}
