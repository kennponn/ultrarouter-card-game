package model

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const GachaArenaQueueTTL = 2 * time.Minute
const GachaArenaQuotaPerE = 500_000
const GachaArenaSettlingTTL = 30 * time.Second

var gachaArenaSimulateFn = SimulateGachaArena

var (
	ErrGachaArenaWaiting = errors.New("already queued for a match")
	ErrGachaArenaFunds   = errors.New("insufficient available wallet balance")
)

// A shared SQL gate serializes pairing, cancellation and expiry across nodes.
// The UPDATE also acquires SQLite's write lock before any snapshot is read.
type GachaArenaGate struct {
	ID       int   `gorm:"primaryKey;autoIncrement:false"`
	Revision int64 `gorm:"not null"`
}

// A waiting seat owns exactly StakeE of escrow. Only a committed transition to
// matched/cancelled/expired may release it. The ticket prevents stale cancels.
type GachaArenaSeat struct {
	UserID    int    `gorm:"primaryKey;autoIncrement:false"`
	ID        string `gorm:"type:varchar(36);not null;uniqueIndex"`
	Status    string `gorm:"type:varchar(16);not null;index:idx_gacha_queue,priority:1"`
	StakeE    int    `gorm:"not null;index:idx_gacha_queue,priority:2"`
	Power     int    `gorm:"not null;index:idx_gacha_queue,priority:3"`
	CreatedAt int64
	ExpireAt  int64         `gorm:"index"`
	Snapshot  GachaDocument `gorm:"not null"`
	MatchID   string        `gorm:"type:varchar(36)"`
	RoomID    string        `gorm:"type:varchar(36);not null;default:'';index"`
}

type GachaArenaDuel struct {
	ID        string        `gorm:"type:varchar(36);primaryKey"`
	LeftID    int           `gorm:"not null;index"`
	RightID   int           `gorm:"not null;index"`
	LeftName  string        `gorm:"type:text;not null"`
	RightName string        `gorm:"type:text;not null"`
	StakeE    int           `gorm:"not null"`
	WinnerID  int           `gorm:"not null"`
	PlayedAt  int64         `gorm:"index"`
	Report    GachaDocument `gorm:"not null"`
}

// Permanent wallet journal survives replacement of a user's latest queue seat.
// One reserve and one release per ticket also fence duplicate economic effects.
type GachaArenaEntry struct {
	QueueID    string `gorm:"type:varchar(36);primaryKey"`
	Phase      string `gorm:"type:varchar(16);primaryKey"`
	UserID     int    `gorm:"not null;index"`
	DeltaQuota int    `gorm:"not null"`
	Reason     string `gorm:"type:varchar(16);not null"`
	CreatedAt  int64
}

type GachaArenaQueueView struct {
	ID       string            `json:"id"`
	Status   string            `json:"status"`
	StakeE   int               `json:"stake_e"`
	ExpireAt int64             `json:"expire_at"`
	Power    int               `json:"power"`
	MinPower int               `json:"min_power"`
	MaxPower int               `json:"max_power"`
	Quota    int               `json:"quota"`
	Match    *GachaArenaResult `json:"match,omitempty"`
	RoomID   string            `json:"room_id,omitempty"`
}

func GachaArenaEnabled() bool {
	// Batch relay deductions may still be ahead of SQL. Do not reserve game
	// funds against that stale snapshot or change the site's billing settings.
	return common.GetEnvOrDefaultBool("GACHA_MATCHMAKING_ENABLED", true) && !common.BatchUpdateEnabled
}

func InitializeGachaArena() error {
	return DB.Clauses(clause.OnConflict{DoNothing: true}).Create(&GachaArenaGate{ID: 1}).Error
}

// max(a,b) <= min(a,b)*1.2, using integers and inclusive bounds.
// This is symmetric: the weaker side defines the 20% ceiling.
func gachaArenaPowerRange(power int) (int, int) {
	return int((int64(power)*5 + 5) / 6), int(int64(power) * 6 / 5)
}

func lockGachaArena(tx *gorm.DB) error {
	r := tx.Model(&GachaArenaGate{}).Where("id = ?", 1).Update("revision", gorm.Expr("revision + 1"))
	if r.Error != nil {
		return r.Error
	}
	if r.RowsAffected != 1 {
		return ErrGachaRunState
	}
	return nil
}

// Every wallet change is in the same transaction as its escrow transition.
// Cache deltas are applied only for a committed attempt, never on a retry.
func gachaArenaTransaction(run func(*gorm.DB, map[int]int) error) error {
	var deltas map[int]int
	err := gachaTransaction(func(tx *gorm.DB) error {
		deltas = map[int]int{}
		if err := lockGachaArena(tx); err != nil {
			return err
		}
		return run(tx, deltas)
	})
	if err == nil {
		for id, delta := range deltas {
			if delta != 0 {
				if cacheErr := cacheIncrUserQuota(id, int64(delta)); cacheErr != nil {
					common.SysError(fmt.Sprintf("gacha escrow cache sync failed for user %d: %v", id, cacheErr))
				}
			}
		}
	}
	return err
}

func refundGachaArenaSeat(tx *gorm.DB, seat *GachaArenaSeat, status string, deltas map[int]int) error {
	if seat.Status != "waiting" && seat.Status != "settling" {
		return nil
	}
	prevStatus := seat.Status
	if seat.StakeE < 1 || seat.StakeE > 5 {
		return ErrGachaRunState
	}
	amount := seat.StakeE * GachaArenaQuotaPerE
	// Returning the owner's escrow must also work after an account is disabled.
	r := tx.Unscoped().Model(&User{}).Where("id = ? AND quota <= ? AND quota >= ?", seat.UserID, common.MaxWalletQuota-amount, -common.MaxWalletQuota).
		Update("quota", gorm.Expr("quota + ?", amount))
	if r.Error != nil {
		return r.Error
	}
	if r.RowsAffected != 1 {
		return ErrGachaCapacity
	}
	r = tx.Model(&GachaArenaSeat{}).Where("user_id = ? AND id = ? AND status = ?", seat.UserID, seat.ID, prevStatus).Updates(map[string]any{"status": status, "match_id": "", "snapshot": ""})
	if r.Error != nil {
		return r.Error
	}
	if r.RowsAffected != 1 {
		return ErrGachaConcurrent
	}
	seat.Status, seat.MatchID, seat.Snapshot = status, "", ""
	deltas[seat.UserID] += amount
	return tx.Create(&GachaArenaEntry{QueueID: seat.ID, Phase: "release", UserID: seat.UserID, DeltaQuota: amount, Reason: status, CreatedAt: time.Now().UnixMilli()}).Error
}

type gachaArenaSettlingPlan struct {
	duelID      string
	roomID      string
	seatUserID  int
	otherUserID int
	seatID      string
	otherID     string
	stakeE      int
	leftName    string
	rightName   string
	otherFrozen *GachaGameState
	ownFrozen   *GachaGameState
}

func prepareGachaArenaSettling(tx *gorm.DB, state *GachaGameState, seat, other *GachaArenaSeat, room *GachaArenaRoom, now time.Time) (*gachaArenaSettlingPlan, error) {
	if seat.UserID == other.UserID || seat.Status != "waiting" || other.Status != "waiting" || seat.StakeE != other.StakeE || other.ExpireAt <= now.UnixMilli() || seat.ExpireAt <= now.UnixMilli() || seat.RoomID != other.RoomID {
		return nil, ErrGachaIntent
	}
	_, otherState, err := loadGachaPlayer(tx, other.UserID, now)
	if err != nil {
		return nil, err
	}
	if state.Daily.ArenaPlayed >= GachaArenaDailyLimit || otherState.Daily.ArenaPlayed >= GachaArenaDailyLimit {
		return nil, ErrGachaArenaLimit
	}
	frozen, err := thawGachaRoster(other.Snapshot)
	if err != nil {
		return nil, err
	}
	minimum, maximum := gachaArenaPowerRange(seat.Power)
	frozenPower, err := GachaSquadPower(frozen)
	if err != nil || frozenPower != other.Power || frozenPower < minimum || frozenPower > maximum {
		return nil, ErrGachaOpponent
	}
	ownFrozen, err := thawGachaRoster(seat.Snapshot)
	if err != nil {
		return nil, err
	}
	ownPower, err := GachaSquadPower(ownFrozen)
	if err != nil || ownPower != seat.Power {
		return nil, ErrGachaOpponent
	}
	users := []User{}
	if err := lockForUpdate(tx).Select("id", "username", "display_name", "status", "quota").Where("id IN ?", []int{seat.UserID, other.UserID}).Order("id ASC").Find(&users).Error; err != nil {
		return nil, err
	}
	if len(users) != 2 {
		return nil, ErrGachaOpponent
	}
	names := map[int]string{}
	for _, user := range users {
		if user.Status != common.UserStatusEnabled {
			return nil, ErrGachaOpponent
		}
		names[user.Id] = user.DisplayName
		if names[user.Id] == "" {
			names[user.Id] = user.Username
		}
	}
	duelID := uuid.NewString()
	settlingExpireAt := now.Add(GachaArenaSettlingTTL).UnixMilli()
	for _, s := range []*GachaArenaSeat{other, seat} {
		r := tx.Model(&GachaArenaSeat{}).Where("user_id = ? AND id = ? AND status = ?", s.UserID, s.ID, "waiting").
			Updates(map[string]any{"status": "settling", "match_id": duelID, "expire_at": settlingExpireAt})
		if r.Error != nil {
			return nil, r.Error
		}
		if r.RowsAffected != 1 {
			return nil, ErrGachaConcurrent
		}
		s.Status, s.MatchID, s.ExpireAt = "settling", duelID, settlingExpireAt
	}
	roomID := ""
	if room != nil {
		r := tx.Model(&GachaArenaRoom{}).Where("id = ? AND status = ?", room.ID, "open").
			Updates(map[string]any{"status": "settling", "match_id": duelID, "expire_at": settlingExpireAt})
		if r.Error != nil {
			return nil, r.Error
		}
		if r.RowsAffected != 1 {
			return nil, ErrGachaConcurrent
		}
		room.Status, room.MatchID, room.ExpireAt = "settling", duelID, settlingExpireAt
		roomID = room.ID
	}
	return &gachaArenaSettlingPlan{
		duelID:      duelID,
		roomID:      roomID,
		seatUserID:  seat.UserID,
		otherUserID: other.UserID,
		seatID:      seat.ID,
		otherID:     other.ID,
		stakeE:      seat.StakeE,
		leftName:    names[other.UserID],
		rightName:   names[seat.UserID],
		otherFrozen: frozen,
		ownFrozen:   ownFrozen,
	}, nil
}

func abortGachaArenaSettling(plan *gachaArenaSettlingPlan, reason string) error {
	if plan == nil {
		return nil
	}
	return gachaArenaTransaction(func(tx *gorm.DB, deltas map[int]int) error {
		ids := []int{plan.seatUserID, plan.otherUserID}
		if ids[0] > ids[1] {
			ids[0], ids[1] = ids[1], ids[0]
		}
		for _, uid := range ids {
			var seat GachaArenaSeat
			if err := tx.First(&seat, "user_id = ?", uid).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					continue
				}
				return err
			}
			if seat.Status == "settling" && seat.MatchID == plan.duelID {
				if err := refundGachaArenaSeat(tx, &seat, reason, deltas); err != nil {
					return err
				}
			}
		}
		if plan.roomID != "" {
			if err := tx.Model(&GachaArenaRoom{}).Where("id = ? AND status = ? AND match_id = ?", plan.roomID, "settling", plan.duelID).
				Updates(map[string]any{"status": reason, "match_id": ""}).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

func refundGachaArenaSettlingPair(tx *gorm.DB, seat *GachaArenaSeat, status string, deltas map[int]int) error {
	if seat.Status != "settling" {
		return nil
	}
	if seat.MatchID == "" {
		return refundGachaArenaSeat(tx, seat, status, deltas)
	}
	var pairSeats []GachaArenaSeat
	if err := tx.Where("status = ? AND match_id = ?", "settling", seat.MatchID).Order("user_id ASC").Find(&pairSeats).Error; err != nil {
		return err
	}
	for i := range pairSeats {
		if err := refundGachaArenaSeat(tx, &pairSeats[i], status, deltas); err != nil {
			return err
		}
	}
	seat.Status, seat.MatchID, seat.Snapshot = status, "", ""
	return nil
}

func finishGachaArenaSettling(plan *gachaArenaSettlingPlan, userID int, requestID, hash string, now time.Time, result *GachaActionResult) error {
	report, simErr := gachaArenaSimulateFn(plan.otherFrozen, plan.ownFrozen)
	if simErr != nil {
		if abortErr := abortGachaArenaSettling(plan, "cancelled"); abortErr != nil {
			return errors.Join(simErr, abortErr)
		}
		return simErr
	}
	reportJSON, marshalErr := common.Marshal(report)
	if marshalErr != nil {
		if abortErr := abortGachaArenaSettling(plan, "cancelled"); abortErr != nil {
			return errors.Join(marshalErr, abortErr)
		}
		return marshalErr
	}
	commitErr := gachaArenaTransaction(func(tx *gorm.DB, deltas map[int]int) error {
		var seat, other GachaArenaSeat
		if err := tx.First(&seat, "user_id = ?", plan.seatUserID).Error; err != nil {
			return ErrGachaConcurrent
		}
		if err := tx.First(&other, "user_id = ?", plan.otherUserID).Error; err != nil {
			return ErrGachaConcurrent
		}
		if seat.ID != plan.seatID || other.ID != plan.otherID || seat.Status != "settling" || other.Status != "settling" || seat.MatchID != plan.duelID || other.MatchID != plan.duelID {
			return ErrGachaConcurrent
		}
		var room GachaArenaRoom
		if plan.roomID != "" {
			if err := tx.First(&room, "id = ?", plan.roomID).Error; err != nil || room.Status != "settling" || room.MatchID != plan.duelID {
				return ErrGachaConcurrent
			}
		}
		var player, otherPlayer *GachaPlayer
		var state, otherState *GachaGameState
		var err error
		if plan.seatUserID < plan.otherUserID {
			player, state, err = loadGachaPlayer(tx, plan.seatUserID, now)
			if err != nil {
				return err
			}
			otherPlayer, otherState, err = loadGachaPlayer(tx, plan.otherUserID, now)
			if err != nil {
				return err
			}
		} else {
			otherPlayer, otherState, err = loadGachaPlayer(tx, plan.otherUserID, now)
			if err != nil {
				return err
			}
			player, state, err = loadGachaPlayer(tx, plan.seatUserID, now)
			if err != nil {
				return err
			}
		}
		if replay, err := gachaReplayResult(tx, userID, requestID, hash, result); replay || err != nil {
			return err
		}
		users := []User{}
		if err := lockForUpdate(tx).Select("id", "username", "display_name", "status", "quota").Where("id IN ?", []int{seat.UserID, other.UserID}).Order("id ASC").Find(&users).Error; err != nil {
			return err
		}
		if len(users) != 2 {
			return ErrGachaOpponent
		}
		duel := GachaArenaDuel{
			ID:        plan.duelID,
			LeftID:    other.UserID,
			RightID:   seat.UserID,
			LeftName:  plan.leftName,
			RightName: plan.rightName,
			StakeE:    plan.stakeE,
			PlayedAt:  now.UnixMilli(),
			Report:    GachaDocument(reportJSON),
		}
		if !report.TimedOut {
			duel.WinnerID = seat.UserID
			if report.Win {
				duel.WinnerID = other.UserID
			}
		}
		for _, pair := range []struct {
			seat  *GachaArenaSeat
			state *GachaGameState
		}{{&other, otherState}, {&seat, state}} {
			amount := 0
			if duel.WinnerID == 0 {
				amount = duel.StakeE * GachaArenaQuotaPerE
			} else if duel.WinnerID == pair.seat.UserID {
				amount = 2 * duel.StakeE * GachaArenaQuotaPerE
			}
			if amount > 0 {
				r := tx.Unscoped().Model(&User{}).Where("id = ? AND quota <= ? AND quota >= ?", pair.seat.UserID, common.MaxWalletQuota-amount, -common.MaxWalletQuota).Update("quota", gorm.Expr("quota + ?", amount))
				if r.Error != nil {
					return r.Error
				}
				if r.RowsAffected != 1 {
					return ErrGachaCapacity
				}
				deltas[pair.seat.UserID] += amount
			}
			r := tx.Model(&GachaArenaSeat{}).Where("user_id = ? AND id = ? AND status = ? AND match_id = ?", pair.seat.UserID, pair.seat.ID, "settling", plan.duelID).
				Updates(map[string]any{"status": "matched", "match_id": duel.ID, "snapshot": ""})
			if r.Error != nil {
				return r.Error
			}
			if r.RowsAffected != 1 {
				return ErrGachaConcurrent
			}
			pair.seat.Status, pair.seat.MatchID, pair.seat.Snapshot = "matched", duel.ID, ""
			if err := tx.Create(&GachaArenaEntry{QueueID: pair.seat.ID, Phase: "release", UserID: pair.seat.UserID, DeltaQuota: amount, Reason: "matched", CreatedAt: now.UnixMilli()}).Error; err != nil {
				return err
			}
			match := duel.matchFor(pair.seat.UserID)
			pair.state.Arena.Played++
			pair.state.Daily.ArenaPlayed++
			if match.Win {
				pair.state.Arena.Wins++
			}
			pair.state.Arena.History = append([]GachaArenaMatch{match}, pair.state.Arena.History...)
			if len(pair.state.Arena.History) > 10 {
				pair.state.Arena.History = pair.state.Arena.History[:10]
			}
		}
		if err := tx.Create(&duel).Error; err != nil {
			return err
		}
		if plan.roomID != "" {
			r := tx.Model(&GachaArenaRoom{}).Where("id = ? AND status = ? AND match_id = ?", plan.roomID, "settling", plan.duelID).
				Updates(map[string]any{"status": "matched", "match_id": duel.ID})
			if r.Error != nil {
				return r.Error
			}
			if r.RowsAffected != 1 {
				return ErrGachaConcurrent
			}
			room.Status, room.MatchID = "matched", duel.ID
		}
		if err := storeGachaPlayer(tx, otherPlayer, otherState, now); err != nil {
			return err
		}
		if err := storeGachaPlayer(tx, player, state, now); err != nil {
			return err
		}
		*result = GachaActionResult{Save: state, Revision: player.Revision}
		if plan.roomID != "" {
			result.Room, err = gachaRoomView(tx, userID, &room)
			if err != nil {
				return err
			}
		}
		result.Queue, err = gachaArenaQueueView(tx, userID, &seat)
		if err != nil {
			return err
		}
		if plan.roomID != "" {
			result.Arena = result.Room.Match
		} else {
			result.Arena = result.Queue.Match
		}
		return recordGachaAction(tx, userID, requestID, hash, result, now)
	})
	if commitErr != nil {
		if abortErr := abortGachaArenaSettling(plan, "cancelled"); abortErr != nil {
			return errors.Join(commitErr, abortErr)
		}
		return commitErr
	}
	return nil
}

func applyGachaQueueAction(userID int, intent GachaActionIntent, now time.Time) (*GachaActionResult, error) {
	intent.RequestID = strings.ToLower(intent.RequestID)
	hash, err := gachaIntentHash(intent)
	if err != nil {
		return nil, err
	}
	result := &GachaActionResult{}
	var plan *gachaArenaSettlingPlan
	err = gachaArenaTransaction(func(tx *gorm.DB, deltas map[int]int) error {
		plan = nil
		player, state, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		if replay, err := gachaReplayResult(tx, userID, intent.RequestID, hash, result); replay || err != nil {
			return err
		}
		if err := checkGachaAccess(state, intent); err != nil {
			return err
		}
		*result = GachaActionResult{}
		var seat GachaArenaSeat
		err = tx.First(&seat, "user_id = ?", userID).Error
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if intent.Action == "arena_cancel" {
			if seat.RoomID != "" {
				return ErrGachaIntent
			}
			if seat.ID != strings.ToLower(*intent.QueueID) {
				return ErrGachaIntent
			}
			if seat.Status == "settling" {
				return ErrGachaArenaWaiting
			}
			if err := refundGachaArenaSeat(tx, &seat, "cancelled", deltas); err != nil {
				return err
			}
		} else {
			if !GachaArenaEnabled() {
				return ErrGachaArenaPending
			}
			if seat.Status == "waiting" || seat.Status == "room" || seat.Status == "settling" {
				return ErrGachaArenaWaiting
			}
			if state.Daily.ArenaPlayed >= GachaArenaDailyLimit {
				return ErrGachaArenaLimit
			}
			roster := arenaRoster(state)
			power, err := GachaSquadPower(roster)
			if err != nil || power <= 0 {
				return ErrGachaTeam
			}
			amount := *intent.StakeE * GachaArenaQuotaPerE
			r := tx.Model(&User{}).Where("id = ? AND status = ? AND quota >= ? AND quota <= ?", userID, common.UserStatusEnabled, amount, common.MaxWalletQuota-amount).
				Update("quota", gorm.Expr("quota - ?", amount))
			if r.Error != nil {
				return r.Error
			}
			if r.RowsAffected != 1 {
				return ErrGachaArenaFunds
			}
			deltas[userID] -= amount
			snapshot, err := freezeGachaRoster(roster)
			if err != nil {
				return err
			}
			seat = GachaArenaSeat{UserID: userID, ID: uuid.NewString(), Status: "waiting", StakeE: *intent.StakeE, Power: power, CreatedAt: now.UnixMilli(), ExpireAt: now.Add(GachaArenaQueueTTL).UnixMilli(), Snapshot: GachaDocument(snapshot)}
			if err := tx.Save(&seat).Error; err != nil {
				return err
			}
			if err := tx.Create(&GachaArenaEntry{QueueID: seat.ID, Phase: "reserve", UserID: userID, DeltaQuota: -amount, Reason: "waiting", CreatedAt: now.UnixMilli()}).Error; err != nil {
				return err
			}
			var other GachaArenaSeat
			minimum, maximum := gachaArenaPowerRange(power)
			err = tx.Model(&GachaArenaSeat{}).Select("gacha_arena_seats.*").Joins("JOIN users ON users.id = gacha_arena_seats.user_id").
				Where("gacha_arena_seats.room_id = ?", "").
				Where("gacha_arena_seats.status = ? AND gacha_arena_seats.stake_e = ? AND gacha_arena_seats.user_id <> ? AND gacha_arena_seats.expire_at > ? AND users.status = ? AND users.deleted_at IS NULL", "waiting", seat.StakeE, userID, now.UnixMilli(), common.UserStatusEnabled).
				Where("gacha_arena_seats.power >= ? AND gacha_arena_seats.power <= ?", minimum, maximum).
				Clauses(clause.OrderBy{Expression: clause.Expr{SQL: "ABS(gacha_arena_seats.power - ?) ASC, gacha_arena_seats.created_at ASC, gacha_arena_seats.user_id ASC", Vars: []any{power}}}).
				Take(&other).Error
			if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
			if err == nil {
				plan, err = prepareGachaArenaSettling(tx, state, &seat, &other, nil, now)
				if err != nil {
					return err
				}
				return storeGachaPlayer(tx, player, state, now)
			}
		}
		if err := storeGachaPlayer(tx, player, state, now); err != nil {
			return err
		}
		result.Save, result.Revision = state, player.Revision
		result.Queue, err = gachaArenaQueueView(tx, userID, &seat)
		if err != nil {
			return err
		}
		result.Arena = result.Queue.Match
		return recordGachaAction(tx, userID, intent.RequestID, hash, result, now)
	})
	if err != nil {
		return nil, err
	}
	if plan != nil {
		if err := finishGachaArenaSettling(plan, userID, intent.RequestID, hash, now, result); err != nil {
			return nil, err
		}
	}
	return result, nil
}

func (d *GachaArenaDuel) matchFor(userID int) GachaArenaMatch {
	m := GachaArenaMatch{ID: d.ID, OpponentID: d.RightID, Name: d.RightName, Win: d.WinnerID == userID, Draw: d.WinnerID == 0, PlayedAt: d.PlayedAt, StakeE: d.StakeE}
	if userID == d.RightID {
		m.OpponentID, m.Name = d.LeftID, d.LeftName
	}
	if m.Win {
		m.DeltaQuota = d.StakeE * GachaArenaQuotaPerE
	} else if !m.Draw {
		m.DeltaQuota = -d.StakeE * GachaArenaQuotaPerE
	}
	return m
}

func gachaArenaResult(tx *gorm.DB, userID int, id string) (*GachaArenaResult, error) {
	var duel GachaArenaDuel
	if err := tx.Where("id = ? AND (left_id = ? OR right_id = ?)", id, userID, userID).First(&duel).Error; err != nil {
		return nil, ErrGachaIntent
	}
	var report GachaBattleReport
	if err := common.Unmarshal([]byte(duel.Report), &report); err != nil {
		return nil, err
	}
	match := duel.matchFor(userID)
	if userID == duel.RightID {
		// Keep each viewer on the left; remap all references to the same report.
		flip := func(uid string) string {
			if strings.HasPrefix(uid, "a") {
				return "e" + uid[1:]
			}
			if strings.HasPrefix(uid, "e") {
				return "a" + uid[1:]
			}
			return uid
		}
		report.Allies, report.Waves[0] = report.Waves[0], report.Allies
		for i := range report.Allies {
			report.Allies[i].UID = flip(report.Allies[i].UID)
			report.Allies[i].Side = "ally"
		}
		for i := range report.Waves[0] {
			report.Waves[0][i].UID = flip(report.Waves[0][i].UID)
			report.Waves[0][i].Side = "enemy"
		}
		var flipHits func([]GachaBattleTarget)
		flipHits = func(hits []GachaBattleTarget) {
			for i := range hits {
				hits[i].UID = flip(hits[i].UID)
				flipHits(hits[i].Parts)
			}
		}
		for i := range report.Events {
			e := &report.Events[i]
			e.Src = flip(e.Src)
			flipHits(e.Targets)
			for _, ids := range [][]string{e.Order, e.FXHeals, e.FXMarked} {
				for j := range ids {
					ids[j] = flip(ids[j])
				}
			}
			if len(e.FXOutcomes) > 0 {
				outcomes := make(map[string]string, len(e.FXOutcomes))
				for id, value := range e.FXOutcomes {
					outcomes[flip(id)] = value
				}
				e.FXOutcomes = outcomes
			}
			for j := range e.Units {
				e.Units[j].UID = flip(e.Units[j].UID)
			}
		}
		report.Win, report.Stars = match.Win, 0
		report.TotalN, report.AliveN = len(report.Allies), 0
		if len(report.Events) > 0 {
			for _, u := range report.Events[len(report.Events)-1].Units {
				if strings.HasPrefix(u.UID, "a") && u.Alive {
					report.AliveN++
				}
			}
		}
	}
	return &GachaArenaResult{GachaArenaMatch: match, Report: &report}, nil
}

func gachaArenaQueueView(tx *gorm.DB, userID int, seat *GachaArenaSeat) (*GachaArenaQueueView, error) {
	var user User
	if err := tx.Select("id", "quota", "status").First(&user, userID).Error; err != nil {
		return nil, err
	}
	if user.Status != common.UserStatusEnabled {
		return nil, ErrGachaIntent
	}
	view := &GachaArenaQueueView{ID: seat.ID, Status: seat.Status, StakeE: seat.StakeE, Power: seat.Power, ExpireAt: seat.ExpireAt, Quota: user.Quota}
	view.RoomID = seat.RoomID
	if seat.RoomID != "" && (seat.Status == "waiting" || seat.Status == "room") {
		view.Status = "room"
	}
	view.MinPower, view.MaxPower = gachaArenaPowerRange(seat.Power)
	if seat.ID == "" {
		view.Status = "idle"
	}
	if seat.Status == "matched" && seat.MatchID != "" {
		var err error
		view.Match, err = gachaArenaResult(tx, userID, seat.MatchID)
		if err != nil {
			return nil, err
		}
	}
	return view, nil
}

func GetGachaArenaQueue(userID int, now time.Time) (*GachaArenaQueueView, error) {
	if userID <= 0 {
		return nil, ErrGachaIntent
	}
	var roSeat GachaArenaSeat
	roErr := DB.First(&roSeat, "user_id = ?", userID).Error
	if roErr != nil && !errors.Is(roErr, gorm.ErrRecordNotFound) {
		return nil, roErr
	}
	needsCleanup := (roSeat.Status == "waiting" && (roSeat.ExpireAt <= now.UnixMilli() || !GachaArenaEnabled())) ||
		(roSeat.Status == "settling" && roSeat.ExpireAt <= now.UnixMilli())
	if !needsCleanup {
		return gachaArenaQueueView(DB, userID, &roSeat)
	}
	var view *GachaArenaQueueView
	err := gachaArenaTransaction(func(tx *gorm.DB, deltas map[int]int) error {
		var seat GachaArenaSeat
		err := tx.First(&seat, "user_id = ?", userID).Error
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if seat.Status == "waiting" && (seat.ExpireAt <= now.UnixMilli() || !GachaArenaEnabled()) {
			if seat.RoomID != "" {
				if err := closeGachaRoom(tx, seat.RoomID, "expired", deltas); err != nil {
					return err
				}
				if err := tx.First(&seat, "user_id = ?", userID).Error; err != nil {
					return err
				}
			} else if err := refundGachaArenaSeat(tx, &seat, "expired", deltas); err != nil {
				return err
			}
		} else if seat.Status == "settling" && seat.ExpireAt <= now.UnixMilli() {
			if seat.RoomID != "" {
				if err := closeGachaRoomWithSettling(tx, seat.RoomID, "expired", true, deltas); err != nil {
					return err
				}
				if err := tx.First(&seat, "user_id = ?", userID).Error; err != nil {
					return err
				}
			} else if err := refundGachaArenaSettlingPair(tx, &seat, "expired", deltas); err != nil {
				return err
			}
		}
		view, err = gachaArenaQueueView(tx, userID, &seat)
		return err
	})
	return view, err
}

func GetGachaArenaReplay(userID int, id string) (*GachaArenaResult, error) {
	if userID <= 0 || !validateGachaUUID(id) {
		return nil, ErrGachaIntent
	}
	var user User
	if err := DB.Select("id", "status").First(&user, userID).Error; err != nil || user.Status != common.UserStatusEnabled {
		return nil, ErrGachaIntent
	}
	return gachaArenaResult(DB, userID, strings.ToLower(id))
}

func GetGachaArenaReplayIfModified(userID int, id, ifNoneMatch string) (*GachaArenaResult, string, bool, error) {
	if userID <= 0 || !validateGachaUUID(id) {
		return nil, "", false, ErrGachaIntent
	}
	var user User
	if err := DB.Select("id", "status").First(&user, userID).Error; err != nil || user.Status != common.UserStatusEnabled {
		return nil, "", false, ErrGachaIntent
	}
	normID := strings.ToLower(id)
	etag := fmt.Sprintf(`"arena-replay-v4-%d-%s"`, userID, normID)
	if ifNoneMatch != "" && gachaETagMatches(ifNoneMatch, etag) {
		var duel struct{ ID string }
		if err := DB.Model(&GachaArenaDuel{}).Select("id").Where("id = ? AND (left_id = ? OR right_id = ?)", normID, userID, userID).Take(&duel).Error; err != nil {
			return nil, "", false, ErrGachaIntent
		}
		return nil, etag, true, nil
	}
	res, err := gachaArenaResult(DB, userID, normID)
	if err != nil {
		return nil, "", false, err
	}
	return res, etag, false, nil
}

func HasExpiredGachaArenaSeats(now time.Time) bool {
	query := DB.Model(&GachaArenaSeat{}).Where("status IN ?", []string{"waiting", "room", "settling"})
	if GachaArenaEnabled() {
		query = query.Where("expire_at <= ?", now.UnixMilli())
	}
	var count int64
	return query.Limit(1).Count(&count).Error == nil && count > 0
}

func ExpireGachaArenaSeats(ctx context.Context, now time.Time) error {
	query := DB.WithContext(ctx).Where("status IN ?", []string{"waiting", "room", "settling"})
	if GachaArenaEnabled() {
		query = query.Where("expire_at <= ?", now.UnixMilli())
	}
	var seats []GachaArenaSeat
	if err := query.Order("expire_at ASC").Limit(50).Find(&seats).Error; err != nil {
		return err
	}
	var failure error
	for _, candidate := range seats {
		if err := ctx.Err(); err != nil {
			return err
		}
		err := gachaArenaTransaction(func(tx *gorm.DB, deltas map[int]int) error {
			tx = tx.WithContext(ctx)
			var seat GachaArenaSeat
			if err := tx.Where("user_id = ?", candidate.UserID).First(&seat).Error; err != nil {
				return err
			}
			if seat.ID != candidate.ID || (seat.Status != "waiting" && seat.Status != "room" && seat.Status != "settling") {
				return nil
			}
			if seat.Status == "settling" {
				if seat.ExpireAt > now.UnixMilli() {
					return nil
				}
				if seat.RoomID != "" {
					return closeGachaRoomWithSettling(tx, seat.RoomID, "expired", true, deltas)
				}
				return refundGachaArenaSettlingPair(tx, &seat, "expired", deltas)
			}
			if GachaArenaEnabled() && seat.ExpireAt > now.UnixMilli() {
				return nil
			}
			if seat.RoomID != "" {
				return closeGachaRoom(tx, seat.RoomID, "expired", deltas)
			}
			return refundGachaArenaSeat(tx, &seat, "expired", deltas)
		})
		failure = errors.Join(failure, err)
	}
	return failure
}
