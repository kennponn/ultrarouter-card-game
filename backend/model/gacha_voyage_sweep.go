package model

import (
	"errors"
	"fmt"
	"time"

	"gorm.io/gorm"
)

var (
	ErrGachaVoyagePurchase = errors.New("voyage attempt purchase quote changed")
	ErrGachaSweepStars     = errors.New("sweep requires a three-star clearance")
	ErrGachaSweepDate      = errors.New("sweep day has changed")
	ErrGachaSweepBurst     = errors.New("sweep batch would cross the rest threshold")
)

func validateGachaSweepIntent(intent GachaActionIntent) error {
	if intent.ItemID == nil || intent.Count == nil || intent.Choice == nil || intent.Enabled != nil || intent.Materials != nil || intent.GirlID != nil || intent.Squad != nil || intent.OpponentID != nil || intent.StakeE != nil || intent.QueueID != nil || intent.RoomID != nil || intent.Config != nil {
		return ErrGachaIntent
	}
	if _, err := gachaCalendarDay(*intent.Choice); err != nil {
		return ErrGachaIntent
	}
	point, count := gachaVoyage.Stages[*intent.ItemID], *intent.Count
	if point == nil || !point.SweepEnabled || count < 1 {
		return ErrGachaIntent
	}
	if intent.Action == "voyage_attempt_buy" {
		if point.AttemptPurchasePrice <= 0 || count > gachaVoyage.AttemptPurchaseLimit {
			return ErrGachaIntent
		}
	} else if count > gachaBurstRunLimit || point.AttemptPurchasePrice > 0 && count != 1 && count != 3 {
		return ErrGachaIntent
	}
	return nil
}

func gachaVoyageAttemptLimit(state *GachaGameState, point *GachaVoyagePoint) int {
	if point.AttemptPurchasePrice <= 0 {
		return point.DailyLimit
	}
	return point.DailyLimit + min(gachaVoyage.AttemptPurchaseLimit, max(0, state.Daily.VoyagePurchases[point.ID]))*gachaVoyage.AttemptPackSize
}

func buyGachaVoyageAttempts(state *GachaGameState, intent GachaActionIntent, result *GachaActionResult, now time.Time) error {
	if *intent.Choice != state.Daily.Date || state.Daily.Date != gachaDay(now) {
		return ErrGachaSweepDate
	}
	point := gachaVoyage.Stages[*intent.ItemID]
	if err := checkGachaVoyagePoint(state, point); err != nil && !errors.Is(err, ErrGachaVoyageLimit) {
		return err
	}
	ordinal := *intent.Count
	if ordinal != state.Daily.VoyagePurchases[point.ID]+1 || ordinal > gachaVoyage.AttemptPurchaseLimit {
		return ErrGachaVoyagePurchase
	}
	price := point.AttemptPurchasePrice * ordinal
	if state.Token < price {
		return ErrGachaFunds
	}
	if state.Daily.VoyagePurchases == nil {
		state.Daily.VoyagePurchases = map[string]int{}
	}
	state.Token -= price
	state.Daily.VoyagePurchases[point.ID] = ordinal
	result.Drops = []string{fmt.Sprintf("%s挑战次数 +%d（消耗 %d 代币）", point.Name, gachaVoyage.AttemptPackSize, price)}
	return nil
}

func requireGachaRunIdle(tx *gorm.DB, userID int, now time.Time) error {
	var active GachaRun
	query := tx.Select("id").Where("user_id = ? AND status = ? AND expire_at > ? AND ready_at > ?", userID, "running", now.UnixMilli(), 0).Limit(1).Find(&active)
	if query.Error != nil {
		return query.Error
	}
	if query.RowsAffected > 0 {
		return ErrGachaRunState
	}
	return nil
}

func spendGachaVoyageAttempts(state *GachaGameState, point *GachaVoyagePoint, count int) error {
	if point == nil || point.DailyLimit == 0 {
		return nil
	}
	key := gachaVoyageAttemptKey(point)
	used := state.Daily.VoyageAttempts[key]
	if used < 0 || count < 1 || used > gachaVoyageAttemptLimit(state, point)-count {
		return ErrGachaVoyageLimit
	}
	if state.Daily.VoyageAttempts == nil {
		state.Daily.VoyageAttempts = map[string]int{}
	}
	state.Daily.VoyageAttempts[key] = used + count
	return nil
}

func sweepGachaVoyage(tx *gorm.DB, userID int, state *GachaGameState, intent GachaActionIntent, result *GachaActionResult, now time.Time) error {
	if *intent.Choice != state.Daily.Date || state.Daily.Date != gachaDay(now) {
		return ErrGachaSweepDate
	}
	point, count := gachaVoyage.Stages[*intent.ItemID], *intent.Count
	if err := checkGachaVoyagePoint(state, point); err != nil {
		return err
	}
	if !state.Cleared[point.ID] || state.Stars[point.ID] != gachaMaxStars {
		return ErrGachaSweepStars
	}
	if err := checkGachaRunRest(state, now); err != nil {
		return err
	}
	if err := requireGachaRunIdle(tx, userID, now); err != nil {
		return err
	}
	if point.Cost < 1 || state.Stamina/count < point.Cost {
		return ErrGachaFunds
	}
	budget := GachaGameState{Activity: state.Activity}
	for range count {
		if checkGachaRunRest(&budget, now) != nil {
			return ErrGachaSweepBurst
		}
		trackGachaRunStart(&budget, now, now.UnixMilli())
	}
	requested := count
	count, notices, err := verifyGachaDispatchSweep(state, point, count, intent.StopOnContract == nil || *intent.StopOnContract, now)
	if err != nil {
		return err
	}
	if count < requested {
		budget = GachaGameState{Activity: state.Activity}
		for range count {
			trackGachaRunStart(&budget, now, now.UnixMilli())
		}
		notices = append(notices, fmt.Sprintf("密约已达成，执行%d/%d场；未执行场次不扣体力和次数、不发奖励", count, requested))
	}
	if err := spendGachaVoyageAttempts(state, point, count); err != nil {
		return err
	}
	daily, err := gachaDailyLocked(tx, userID, state.Daily.Date, now)
	if err != nil {
		return err
	}
	squad, _ := gachaResolvedSquad(state, "voyage")
	snapshot := GachaRunSnapshot{Squad: squad, RulesVersion: gachaStaminaXPVersion, VoyageVersion: 1}
	report := GachaBattleReport{Win: true, Stars: gachaMaxStars}
	loot := GachaFinishResult{Win: true}
	for range count {
		if err := spendGachaStamina(state, point.Cost, now, &loot.Drops); err != nil {
			return err
		}
		if len(point.Prize) > 0 {
			if err := awardGachaDirectedLoot(state, point, &snapshot, &loot); err != nil {
				return err
			}
		} else {
			snapshot.MultiUsed = state.MultiOn && state.Multi > 0
			if snapshot.MultiUsed {
				state.Multi--
				state.MultiOn = state.Multi > 0
			}
			if err := awardGachaLegacyLoot(tx, userID, state, &point.GachaStage, &snapshot, &report, daily, gachaStageCardRates[point.ID], &loot, now); err != nil {
				return err
			}
		}
	}
	receipt := &GachaVoyageSweepReceipt{Count: count, Quota: point.WinQuota * count}
	if receipt.Quota > 0 {
		balance, err := creditGachaVoyageQuota(tx, userID, daily, receipt.Quota)
		if err != nil {
			return err
		}
		receipt.WalletQuota = &balance
		loot.Drops = append(loot.Drops, "站点额度 +"+formatGachaQuota(receipt.Quota))
	}
	daily.Runs += count
	if err := tx.Model(daily).Updates(map[string]any{"runs": daily.Runs, "cards": daily.Cards, "quota": daily.Quota, "updated_at": now.UnixMilli()}).Error; err != nil {
		return err
	}
	receipt.Today = gachaDailyView(daily)
	result.Sweep = receipt
	state.Activity = budget.Activity
	advanceGachaCaptainTaskBy(state, "voyage", count)
	if point.Kind == "resources" {
		advanceGachaCaptainTaskBy(state, "supplies", count)
	}
	result.Drops = append(loot.Drops, notices...)
	return nil
}
