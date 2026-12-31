package model

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Every score mutation settles due boundaries while holding this gate before
// locking a player. Offline workers and requests therefore share one ordering.
type GachaCompetitionGate struct {
	Kind     string `gorm:"type:varchar(16);primaryKey"`
	Revision int64  `gorm:"not null"`
	Through  int64  `gorm:"not null"`
}

type GachaCompetitionMail struct {
	UserID          int           `gorm:"primaryKey;autoIncrement:false;index:idx_gacha_comp_mail_pending,priority:1"`
	ID              string        `gorm:"type:varchar(80);primaryKey"`
	Title           string        `gorm:"type:varchar(128)"`
	Body            string        `gorm:"type:text"`
	Resources       GachaDocument `gorm:"not null"`
	Rank            int
	SettledAt       int64 `gorm:"index:idx_gacha_comp_mail_pending,priority:3"`
	DeliveredAt     int64 `gorm:"not null;default:0;index:idx_gacha_comp_mail_pending,priority:2"`
	GoldUnitVersion int   `gorm:"not null;default:0"`
}

func lockGachaCompetition(tx *gorm.DB, kind string, initial time.Time) (*GachaCompetitionGate, error) {
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&GachaCompetitionGate{Kind: kind, Revision: 1, Through: initial.UnixMilli()}).Error; err != nil {
		return nil, err
	}
	var gate GachaCompetitionGate
	if err := lockForUpdate(tx).Where("kind = ?", kind).First(&gate).Error; err != nil {
		return nil, err
	}
	updated := tx.Model(&GachaCompetitionGate{}).Where("kind = ? AND revision = ?", kind, gate.Revision).Update("revision", gate.Revision+1)
	if updated.Error != nil {
		return nil, updated.Error
	}
	if updated.RowsAffected != 1 {
		return nil, ErrGachaConcurrent
	}
	gate.Revision++
	return &gate, nil
}

func queueGachaCompetitionMail(tx *gorm.DB, userID int, id, title string, rank int, prizes map[string]int, at time.Time) error {
	var count int64
	if err := tx.Model(&GachaCompetitionMail{}).Where("user_id = ? AND id = ?", userID, id).Count(&count).Error; err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	raw, err := common.Marshal(prizes)
	if err != nil {
		return err
	}
	return tx.Create(&GachaCompetitionMail{UserID: userID, ID: id, Title: title, Rank: rank, Resources: GachaDocument(raw), SettledAt: at.UnixMilli(), GoldUnitVersion: gachaGoldUnitVersion}).Error
}

func syncGachaCompetitionMailbox(tx *gorm.DB, userID int, s *GachaGameState, now time.Time) (bool, error) {
	var pending []GachaCompetitionMail
	if err := tx.Where("user_id = ? AND delivered_at = ?", userID, 0).Order("settled_at ASC, id ASC").Limit(100).Find(&pending).Error; err != nil {
		return false, err
	}
	changed := false
	for _, mail := range pending {
		var resources map[string]int
		if err := common.Unmarshal([]byte(mail.Resources), &resources); err != nil {
			return false, err
		}
		if err := restoreEquipmentChests(resources); err != nil {
			return false, err
		}
		switch mail.GoldUnitVersion {
		case 0, gachaGoldUnitVersion:
			// Unversioned outbox rewards were issued at the original gold unit.
		case 1:
			if err := convertGachaResourceGold(resources, gachaLegacyGoldUnit); err != nil {
				return false, err
			}
		default:
			return false, ErrGachaRunState
		}
		updated := tx.Model(&GachaCompetitionMail{}).Where("user_id = ? AND id = ? AND delivered_at = ?", userID, mail.ID, 0).Update("delivered_at", now.UnixMilli())
		if updated.Error != nil {
			return false, updated.Error
		}
		if updated.RowsAffected == 0 {
			continue
		}
		// The daily prefix allows the existing overflow mailbox to preserve
		// offline rewards; the durable outbox marker survives message deletion.
		body := strings.TrimSpace(mail.Body)
		if body == "" {
			body = fmt.Sprintf("最终名次第%d名，奖励按结算快照发放。", mail.Rank)
			if mail.Rank == 0 {
				body = "助战奖励已由服务器确认，每日最多五次。"
			}
		}
		if err := sendGachaMail(s, "daily:competition:"+mail.ID, mail.Title, body, resources, 0, now); err != nil {
			return false, err
		}
		changed = true
	}
	return changed, nil
}

func SettleGachaCompetitions(ctx context.Context, now time.Time) error {
	// Each mode owns a separate gate and outbox. Commit them independently so
	// a failed bounty round cannot roll back tower mail or block later retries.
	var failures []error
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := gachaTransaction(func(tx *gorm.DB) error {
		return settleGachaTower(tx.WithContext(ctx), now)
	}); err != nil {
		failures = append(failures, fmt.Errorf("tower settlement: %w", err))
	}
	if err := gachaBountyTransactionWithContext(ctx, now, nil); err != nil {
		failures = append(failures, fmt.Errorf("bounty settlement: %w", err))
	}
	if err := settleGuildSuccession(ctx, now); err != nil {
		failures = append(failures, fmt.Errorf("guild succession: %w", err))
	}
	return errors.Join(failures...)
}

func GetGachaActivityReplay(userID int, requestID string) (*GachaActivityBattle, error) {
	view, _, _, err := GetGachaActivityReplayIfModified(userID, requestID, "")
	return view, err
}

func GetGachaActivityReplayIfModified(userID int, requestID, ifNoneMatch string) (*GachaActivityBattle, string, bool, error) {
	if userID <= 0 || !validateGachaUUID(requestID) {
		return nil, "", false, ErrGachaIntent
	}
	normID := strings.ToLower(requestID)
	etag := fmt.Sprintf(`"activity-replay-v4-%d-%s"`, userID, normID)
	if ifNoneMatch != "" && gachaETagMatches(ifNoneMatch, etag) {
		var action struct{ RequestID string }
		if err := DB.Model(&GachaAction{}).Select("request_id").Where("user_id = ? AND request_id = ? AND result LIKE ?", userID, normID, `%"activity_battle"%`).Take(&action).Error; err == nil {
			return nil, etag, true, nil
		}
	}
	var action GachaAction
	if err := DB.Where("user_id = ? AND request_id = ?", userID, normID).First(&action).Error; err != nil {
		return nil, "", false, ErrGachaIntent
	}
	var result struct {
		ActivityBattle *GachaActivityBattle `json:"activity_battle"`
	}
	if err := common.Unmarshal([]byte(action.Result), &result); err != nil {
		return nil, "", false, err
	}
	if result.ActivityBattle == nil || result.ActivityBattle.Report == nil {
		return nil, "", false, ErrGachaIntent
	}
	return result.ActivityBattle, etag, false, nil
}
