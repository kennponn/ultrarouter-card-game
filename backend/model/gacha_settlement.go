package model

import (
	"context"
	"errors"
	"math"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

func FinishGachaRun(userID int, runID string, abandon bool, now time.Time) (*GachaFinishResult, error) {
	if len(runID) == 0 || len(runID) > 40 {
		return nil, ErrGachaIntent
	}
	result := &GachaFinishResult{Drops: []string{}}
	credited := 0
	err := gachaTransaction(func(tx *gorm.DB) error {
		credited = 0
		player, state, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		var run GachaRun
		if err := lockForUpdate(tx).Where("id = ? AND user_id = ?", runID, userID).First(&run).Error; err != nil {
			return ErrGachaRunState
		}
		if run.Result != "" {
			if err := common.Unmarshal([]byte(run.Result), result); err != nil {
				return err
			}
			if result.Save == nil {
				slimState, _, err := loadGachaPlayerStateForSlimReplay(tx, userID)
				if err != nil {
					return err
				}
				result.Save = slimState
			}
			result.ReceiptSlim = false
			return nil
		}
		if run.Status != "running" || run.Snapshot == "" || run.BattleReport == "" || run.ReadyAt <= 0 {
			return ErrGachaRunState
		}
		if run.ExpireAt <= now.UnixMilli() {
			return ErrGachaRunState
		}
		if !abandon && now.UnixMilli() < run.ReadyAt {
			return ErrGachaNotReady
		}
		var snapshot GachaRunSnapshot
		var report GachaBattleReport
		if err := common.Unmarshal([]byte(run.Snapshot), &snapshot); err != nil {
			return err
		}
		if err := common.Unmarshal([]byte(run.BattleReport), &report); err != nil {
			return err
		}
		if snapshot.Version != 1 || len(snapshot.Squad) == 0 || report.Stars < 0 || report.Stars > 3 {
			return ErrGachaRunState
		}
		stage := gachaStage(run.Stage)
		cardRate, exists := gachaStageCardRates[run.Stage]
		point := gachaVoyage.Stages[run.Stage]
		directed := point != nil && len(point.Prize) != 0 && snapshot.VoyageVersion == 1
		dailyRift := point != nil && point.Kind == "rift" && stage != nil && stage.RelicTier > 0 && snapshot.VoyageVersion == 1
		if snapshot.Mode == "" {
			if stage == nil || !exists && !directed && !dailyRift {
				return ErrGachaStage
			}
		} else {
			stage, err = specialGachaStageFromSnapshot(snapshot, run.Stage)
			if err != nil {
				return err
			}
		}
		daily, err := gachaDailyLocked(tx, userID, gachaDay(now), now)
		if err != nil {
			return err
		}
		*result = GachaFinishResult{Win: report.Win && !abandon, Drops: []string{}, Rounds: report.Rounds, AliveN: report.AliveN, TotalN: report.TotalN, Fast: report.Rounds <= stage.StarRound}
		settleGachaCaptainRun(state, stage, &snapshot, result)
		if result.Win && snapshot.Mode == "" {
			almanacVoyage(state, point, 1)
		}
		if snapshot.RulesVersion >= gachaExperienceLootVersion {
			settleGachaDispatch(state, stage, &snapshot, &report, result, now)
		}
		if result.Win && stage.Cost > 0 {
			if err := recordGuildPersonalActivity(state, "sortie", now); err != nil {
				return err
			}
		}
		if snapshot.Mode != "" {
			if result.Win {
				result.Stars = report.Stars
			}
			if isGachaProgressionStage(snapshot.Mode) {
				if err := settleGachaProgressionMode(state, &snapshot, result, now); err != nil {
					return err
				}
			} else {
				if err := settleGachaMode(state, stage, &snapshot, &report, result, abandon); err != nil {
					return err
				}
				if result.Win {
					recordGachaProgressionActivity(state, "weekly", now)
				}
			}
		} else if result.Win && directed {
			if err := awardGachaVoyageMilestones(state, point, report.Stars, result); err != nil {
				return err
			}
			if err := settleGachaVoyagePoint(state, point, &snapshot, &report, result); err != nil {
				return err
			}
			if point.Kind != "resources" {
				recordGachaProgressionActivity(state, "campaign", now)
			}
		} else if result.Win {
			result.Stars = report.Stars
			if snapshot.VoyageVersion == 1 {
				if err := awardGachaVoyageMilestones(state, point, report.Stars, result); err != nil {
					return err
				}
			}
			if snapshot.RulesVersion >= gachaExperienceLootVersion {
				settleGachaVigil(state, stage, &snapshot, &report, result)
			}
			if err := awardGachaLegacyLoot(tx, userID, state, stage, &snapshot, &report, daily, cardRate, result, now); err != nil {
				return err
			}
			if result.Card != nil {
				run.CardID = result.Card.ID
			}
			kind := "campaign"
			if stage.RelicTier > 0 {
				kind = "rift"
			}
			recordGachaProgressionActivity(state, kind, now)
		}
		// Publish the updated welcome attachment in the same receipt as the first clear.
		if result.Win && snapshot.Mode == "" && run.Stage == gachaVoyage.Chapters[0].Routes["story"][0] {
			if err := syncGachaMailbox(state); err != nil {
				return err
			}
		}
		if result.Win && snapshot.Mode == "" && point != nil && point.WinQuota > 0 {
			result.Quota = point.WinQuota
			if _, err := creditGachaVoyageQuota(tx, userID, daily, result.Quota); err != nil {
				return err
			}
			credited = result.Quota
			result.Drops = append(result.Drops, "站点额度 +"+formatGachaQuota(result.Quota))
		}
		if err := tx.Model(&GachaDaily{}).Where("day = ? AND user_id = ?", daily.Day, userID).Updates(map[string]any{"quota": daily.Quota, "cards": daily.Cards, "updated_at": now.UnixMilli()}).Error; err != nil {
			return err
		}
		if err := storeGachaPlayer(tx, player, state, now); err != nil {
			return err
		}
		result.Save = state
		result.Revision = player.Revision
		result.Today = gachaDailyView(daily)
		if err := tx.Model(&User{}).Where("id = ?", userID).Select("quota").Scan(&result.WalletQuota).Error; err != nil {
			return err
		}
		slimResult := *result
		slimResult.Save = nil
		slimResult.BaseRevision = nil
		slimResult.ETag = ""
		slimResult.FullSave = nil
		slimResult.Patch = nil
		slimResult.Deleted = nil
		slimResult.ReceiptSlim = true
		data, err := common.Marshal(&slimResult)
		if err != nil {
			return err
		}
		up := tx.Model(&GachaRun{}).Where("id = ? AND user_id = ? AND status = ? AND result = ?", run.ID, userID, "running", "").Updates(map[string]any{"status": "settled", "finished_at": now.UnixMilli(), "stars": result.Stars, "quota": result.Quota, "card_id": run.CardID, "result": GachaDocument(data)})
		if up.Error != nil {
			return up.Error
		}
		if up.RowsAffected != 1 {
			return ErrGachaConcurrent
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	InvalidateGachaSocialCache()
	if credited > 0 {
		syncCreditUserQuotaCache(userID, credited, "gacha dungeon")
		RecordLog(userID, LogTypeSystem, "副本产出站点额度 +"+formatGachaQuota(credited))
	}
	return result, nil
}

// Completed battles are settled even if the browser is suspended or offline.
// Expired historical runs are excluded; the worker never invents compensation.
func HasCompletedGachaRuns(now time.Time) bool {
	var run GachaRun
	return DB.Select("id").Where("status = ? AND ready_at > 0 AND ready_at <= ? AND expire_at > ? AND result = ?", "running", now.UnixMilli(), now.UnixMilli(), "").Take(&run).Error == nil
}

func SettleCompletedGachaRuns(ctx context.Context, now time.Time) error {
	var runs []GachaRun
	if err := DB.WithContext(ctx).Select("id", "user_id").Where("status = ? AND ready_at > 0 AND ready_at <= ? AND expire_at > ? AND result = ?", "running", now.UnixMilli(), now.UnixMilli(), "").Order("ready_at ASC").Limit(50).Find(&runs).Error; err != nil {
		return err
	}
	var failure error
	for _, run := range runs {
		if err := ctx.Err(); err != nil {
			return err
		}
		_, err := FinishGachaRun(run.UserID, run.ID, false, now)
		failure = errors.Join(failure, err)
	}
	return failure
}

func awardGachaLegacyLoot(tx *gorm.DB, userID int, state *GachaGameState, stage *GachaStage, snapshot *GachaRunSnapshot, report *GachaBattleReport, daily *GachaDaily, cardRate float64, result *GachaFinishResult, now time.Time) error {
	if snapshot.RulesVersion >= gachaExperienceLootVersion {
		if err := awardGachaExperienceMaterials(state, stage, result); err != nil {
			return err
		}
	}
	if snapshot.RulesVersion >= gachaMasteryLootVersion {
		if err := awardGachaMasteryLoot(state, stage, result); err != nil {
			return err
		}
	}
	if snapshot.RulesVersion >= gachaEquipmentLootVersion {
		if err := awardGachaEquipmentMaterials(state, stage, result); err != nil {
			return err
		}
	}
	if snapshot.RulesVersion >= gachaArtifactLootVersion {
		if err := awardGachaArtifactTicket(state, stage, result); err != nil {
			return err
		}
	}
	if snapshot.RulesVersion >= gachaCultivationLootVersion {
		if err := awardGachaCultivationLoot(state, stage, result); err != nil {
			return err
		}
	}
	if err := awardGachaGameRewards(state, stage, snapshot, report, result); err != nil {
		return err
	}
	cardDrop, err := gachaChance(cardRate)
	if err != nil {
		return err
	}
	if cardDrop {
		total := 0
		for _, kind := range gachaCardKinds {
			total += kind.Weight
		}
		roll, err := gachaRandom(total)
		if err != nil {
			return err
		}
		kind := gachaCardKinds[0]
		for _, candidate := range gachaCardKinds {
			if roll < candidate.Weight {
				kind = candidate
				break
			}
			roll -= candidate.Weight
		}
		id, err := uuid.NewRandom()
		if err != nil {
			return err
		}
		card := GachaCard{ID: "card_" + strings.ReplaceAll(id.String(), "-", ""), UserID: userID, Kind: kind.Kind, Name: kind.Name, Discount: kind.Discount, DurationMin: kind.DurationMin, Status: "stored", Stage: stage.ID, ObtainedAt: now.UnixMilli()}
		if err := tx.Create(&card).Error; err != nil {
			return err
		}
		daily.Cards++
		result.Card = gachaCardView(&card, now)
		result.Drops = append(result.Drops, "倍率卡："+card.Name)
	}
	return nil
}

func creditGachaVoyageQuota(tx *gorm.DB, userID int, daily *GachaDaily, amount int) (int, error) {
	var user User
	if err := lockForUpdate(tx).First(&user, userID).Error; err != nil {
		return 0, err
	}
	if amount <= 0 || daily.Quota > math.MaxInt-amount || user.Status != common.UserStatusEnabled || user.Quota > common.MaxWalletQuota-amount || user.Quota < -common.MaxWalletQuota {
		return 0, ErrGachaRunState
	}
	update := tx.Model(&User{}).Where("id = ? AND quota <= ?", userID, common.MaxWalletQuota-amount).Update("quota", gorm.Expr("quota + ?", amount))
	if update.Error != nil {
		return 0, update.Error
	}
	if update.RowsAffected != 1 {
		return 0, ErrGachaConcurrent
	}
	daily.Quota += amount
	return user.Quota + amount, nil
}
