package model

import (
	"time"

	"gorm.io/gorm"
)

const (
	GachaReplayRetention                 = 3 * 24 * time.Hour
	GachaGuildWarReplayRetentionEditions = 3
)

type GachaReplayPurgeReport struct {
	Actions       int64
	Runs          int64
	LadderBattles int64
	ArenaDuels    int64
	BountyMatches int64
	GuildWarBouts int64
}

func (r GachaReplayPurgeReport) Total() int64 {
	return r.Actions + r.Runs + r.LadderBattles + r.ArenaDuels + r.BountyMatches + r.GuildWarBouts
}

func normalizeReplayRetention(olderThan time.Duration) time.Duration {
	if olderThan <= 0 {
		return GachaReplayRetention
	}
	return olderThan
}

func normalizePurgeBatchSize(batchSize int) int {
	if batchSize <= 0 {
		return 500
	}
	return batchSize
}

func PurgeExpiredGachaRuns(db *gorm.DB, olderThan time.Duration, batchSize int, now time.Time) (int64, error) {
	if db == nil {
		return 0, nil
	}
	olderThan = normalizeReplayRetention(olderThan)
	batchSize = normalizePurgeBatchSize(batchSize)
	const maxBatches = 20
	cutoff := now.Add(-olderThan).UnixMilli()
	var totalDeleted int64
	for range maxBatches {
		var ids []string
		err := db.Model(&GachaRun{}).
			Select("id").
			Where("status <> ? AND ((finished_at > 0 AND finished_at < ?) OR (finished_at = 0 AND expire_at > 0 AND expire_at < ?) OR (finished_at = 0 AND expire_at = 0 AND started_at < ?))",
				"running", cutoff, cutoff, cutoff).
			Order("finished_at ASC, started_at ASC, id ASC").
			Limit(batchSize).
			Pluck("id", &ids).Error
		if err != nil {
			return totalDeleted, err
		}
		if len(ids) == 0 {
			break
		}
		var batchDeleted int64
		err = db.Transaction(func(tx *gorm.DB) error {
			res := tx.Where("id IN ? AND status <> ?", ids, "running").Delete(&GachaRun{})
			if res.Error != nil {
				return res.Error
			}
			batchDeleted = res.RowsAffected
			return nil
		})
		if err != nil {
			return totalDeleted, err
		}
		totalDeleted += batchDeleted
		if len(ids) < batchSize {
			break
		}
	}
	return totalDeleted, nil
}

func PurgeExpiredGachaLadderReplays(db *gorm.DB, olderThan time.Duration, batchSize int, now time.Time) (int64, error) {
	if db == nil {
		return 0, nil
	}
	olderThan = normalizeReplayRetention(olderThan)
	batchSize = normalizePurgeBatchSize(batchSize)
	const maxBatches = 20
	cutoff := now.Add(-olderThan).UnixMilli()
	var totalDeleted int64
	for range maxBatches {
		var ids []string
		err := db.Model(&GachaLadderBattle{}).
			Select("id").
			Where("played_at < ?", cutoff).
			Order("played_at ASC, id ASC").
			Limit(batchSize).
			Pluck("id", &ids).Error
		if err != nil {
			return totalDeleted, err
		}
		if len(ids) == 0 {
			break
		}
		var batchDeleted int64
		err = db.Transaction(func(tx *gorm.DB) error {
			res := tx.Where("id IN ?", ids).Delete(&GachaLadderBattle{})
			if res.Error != nil {
				return res.Error
			}
			batchDeleted = res.RowsAffected
			return nil
		})
		if err != nil {
			return totalDeleted, err
		}
		totalDeleted += batchDeleted
		if len(ids) < batchSize {
			break
		}
	}
	return totalDeleted, nil
}

func PurgeExpiredGachaArenaReplays(db *gorm.DB, olderThan time.Duration, batchSize int, now time.Time) (int64, error) {
	if db == nil {
		return 0, nil
	}
	olderThan = normalizeReplayRetention(olderThan)
	batchSize = normalizePurgeBatchSize(batchSize)
	const maxBatches = 20
	cutoff := now.Add(-olderThan).UnixMilli()
	var totalDeleted int64
	for range maxBatches {
		var ids []string
		err := db.Model(&GachaArenaDuel{}).
			Select("id").
			Where("played_at < ?", cutoff).
			Order("played_at ASC, id ASC").
			Limit(batchSize).
			Pluck("id", &ids).Error
		if err != nil {
			return totalDeleted, err
		}
		if len(ids) == 0 {
			break
		}
		var batchDeleted int64
		err = db.Transaction(func(tx *gorm.DB) error {
			res := tx.Where("id IN ?", ids).Delete(&GachaArenaDuel{})
			if res.Error != nil {
				return res.Error
			}
			batchDeleted = res.RowsAffected
			return nil
		})
		if err != nil {
			return totalDeleted, err
		}
		totalDeleted += batchDeleted
		if len(ids) < batchSize {
			break
		}
	}
	return totalDeleted, nil
}

func PurgeExpiredGachaBountyReplays(db *gorm.DB, olderThan time.Duration, batchSize int, now time.Time) (int64, error) {
	if db == nil {
		return 0, nil
	}
	olderThan = normalizeReplayRetention(olderThan)
	batchSize = normalizePurgeBatchSize(batchSize)
	days := int(olderThan / (24 * time.Hour))
	if days < 1 {
		days = 1
	}
	cutoffDay := gachaDay(now.AddDate(0, 0, -(days - 1)))
	const maxBatches = 20
	var totalDeleted int64
	type bountyMatchKey struct {
		Day    string
		Round  int
		LeftID int
	}
	for range maxBatches {
		var rows []bountyMatchKey
		err := db.Model(&GachaBountyMatch{}).
			Select("day", "round", "left_id").
			Where("day < ?", cutoffDay).
			Order("day ASC, round ASC, left_id ASC").
			Limit(batchSize).
			Find(&rows).Error
		if err != nil {
			return totalDeleted, err
		}
		if len(rows) == 0 {
			break
		}
		var batchDeleted int64
		err = db.Transaction(func(tx *gorm.DB) error {
			for _, row := range rows {
				res := tx.Where("day = ? AND round = ? AND left_id = ?", row.Day, row.Round, row.LeftID).Delete(&GachaBountyMatch{})
				if res.Error != nil {
					return res.Error
				}
				batchDeleted += res.RowsAffected
			}
			return nil
		})
		if err != nil {
			return totalDeleted, err
		}
		totalDeleted += batchDeleted
		if len(rows) < batchSize {
			break
		}
	}
	return totalDeleted, nil
}

// PurgeExpiredGachaGuildWarReplays retains battle bouts for the latest N settled
// guild war editions (plus any open/active edition) and deletes older bout replays
// while keeping edition history, rankings, and unclaimed island rewards intact.
func PurgeExpiredGachaGuildWarReplays(db *gorm.DB, keepEditions int, batchSize int) (int64, error) {
	return purgeExpiredGachaGuildWarReplaysAsOf(db, keepEditions, batchSize, time.Time{})
}

func purgeExpiredGachaGuildWarReplaysAsOf(db *gorm.DB, keepEditions int, batchSize int, now time.Time) (int64, error) {
	if db == nil {
		return 0, nil
	}
	if keepEditions <= 0 {
		keepEditions = GachaGuildWarReplayRetentionEditions
	}
	batchSize = normalizePurgeBatchSize(batchSize)
	var settledEditions []string
	query := db.Model(&GachaGuildWarEdition{}).
		Select("id").
		Where("status = ?", "settled")
	if !now.IsZero() {
		query = query.Where("start_at <= ?", now.UnixMilli())
	}
	if err := query.
		Order("start_at DESC, id DESC").
		Pluck("id", &settledEditions).Error; err != nil {
		return 0, err
	}
	if len(settledEditions) <= keepEditions {
		return 0, nil
	}
	expiredEditions := settledEditions[keepEditions:]
	const maxBatches = 20
	var totalDeleted int64
	type boutKey struct {
		Edition string
		Round   int
		Slot    int
		Wave    int
		Pair    int
	}
	for range maxBatches {
		var keys []boutKey
		err := db.Model(&GachaGuildWarBout{}).
			Select("edition", "round", "slot", "wave", "pair").
			Where("edition IN ?", expiredEditions).
			Order("edition ASC, round ASC, slot ASC, wave ASC, pair ASC").
			Limit(batchSize).
			Find(&keys).Error
		if err != nil {
			return totalDeleted, err
		}
		if len(keys) == 0 {
			break
		}
		var batchDeleted int64
		err = db.Transaction(func(tx *gorm.DB) error {
			for _, key := range keys {
				res := tx.Where("edition = ? AND round = ? AND slot = ? AND wave = ? AND pair = ?",
					key.Edition, key.Round, key.Slot, key.Wave, key.Pair).Delete(&GachaGuildWarBout{})
				if res.Error != nil {
					return res.Error
				}
				batchDeleted += res.RowsAffected
			}
			return nil
		})
		if err != nil {
			return totalDeleted, err
		}
		totalDeleted += batchDeleted
		if len(keys) < batchSize {
			break
		}
	}
	return totalDeleted, nil
}

func PurgeExpiredGachaReplays(db *gorm.DB, olderThan time.Duration, guildWarEditions int, batchSize int, now time.Time) (GachaReplayPurgeReport, error) {
	var report GachaReplayPurgeReport
	if db == nil {
		return report, nil
	}
	olderThan = normalizeReplayRetention(olderThan)
	if guildWarEditions <= 0 {
		guildWarEditions = GachaGuildWarReplayRetentionEditions
	}
	batchSize = normalizePurgeBatchSize(batchSize)
	var err error
	if report.Actions, err = PurgeExpiredGachaActions(db, olderThan, batchSize, now); err != nil {
		return report, err
	}
	if report.Runs, err = PurgeExpiredGachaRuns(db, olderThan, batchSize, now); err != nil {
		return report, err
	}
	if report.LadderBattles, err = PurgeExpiredGachaLadderReplays(db, olderThan, batchSize, now); err != nil {
		return report, err
	}
	if report.ArenaDuels, err = PurgeExpiredGachaArenaReplays(db, olderThan, batchSize, now); err != nil {
		return report, err
	}
	if report.BountyMatches, err = PurgeExpiredGachaBountyReplays(db, olderThan, batchSize, now); err != nil {
		return report, err
	}
	if report.GuildWarBouts, err = purgeExpiredGachaGuildWarReplaysAsOf(db, guildWarEditions, batchSize, now); err != nil {
		return report, err
	}
	return report, nil
}
