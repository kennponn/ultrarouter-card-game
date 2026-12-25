package model

import (
	"errors"
	"slices"
	"sync"
	"time"

	"gorm.io/gorm"
)

const gachaPresenceThrottleInterval = 60 * time.Second

type gachaPresenceKey struct {
	db     *gorm.DB
	userID int
}

type gachaPresenceMemo struct {
	lastSeenAt      int64
	onlineMillis    int64
	lastPersistedAt int64
}

var (
	gachaPresenceMu    sync.Mutex
	gachaPresenceMemos = map[gachaPresenceKey]gachaPresenceMemo{}
)

func resetGachaPresenceThrottle() {
	gachaPresenceMu.Lock()
	clear(gachaPresenceMemos)
	gachaPresenceMu.Unlock()
}

func loadGachaPresenceMemo(userID int) (gachaPresenceMemo, bool) {
	if DB == nil || userID <= 0 {
		return gachaPresenceMemo{}, false
	}
	gachaPresenceMu.Lock()
	memo, ok := gachaPresenceMemos[gachaPresenceKey{db: DB, userID: userID}]
	gachaPresenceMu.Unlock()
	return memo, ok
}

func storeGachaPresenceMemo(userID int, memo gachaPresenceMemo) {
	if DB == nil || userID <= 0 {
		return
	}
	gachaPresenceMu.Lock()
	gachaPresenceMemos[gachaPresenceKey{db: DB, userID: userID}] = memo
	gachaPresenceMu.Unlock()
}

type GachaOnlineTier struct {
	Minutes   int            `json:"minutes"`
	Resources map[string]int `json:"resources"`
}

type GachaOnlineView struct {
	Day     string            `json:"day"`
	Minutes int               `json:"minutes"`
	Tiers   []GachaOnlineTier `json:"tiers"`
}

var ErrGachaOnlineClaim = errors.New("online reward unavailable")

var onlineTiers = []GachaOnlineTier{
	{10, map[string]int{"gold": 50 * gachaGoldUnit, "mat_r": 1}},
	{30, map[string]int{"break_seal": 2, "mat_r": 2}},
	{60, map[string]int{"gold": 100 * gachaGoldUnit, "mat_r": 3}},
	{120, map[string]int{"break_seal": 4, "mat_r": 5}},
}

func onlineProgress(player *GachaPlayer, now time.Time) (GachaOnlineView, int64) {
	last := time.UnixMilli(player.LastSeenAt)
	if now.Before(last) {
		now = last
	}
	day, elapsed := gachaDay(now), player.OnlineMillis
	if player.LastSeenAt == 0 || gachaDay(last) != day {
		elapsed = 0
	}
	if delta := now.Sub(last); player.LastSeenAt > 0 && delta > 0 && delta <= 90*time.Second {
		year, month, date := now.In(gameZone).Date()
		midnight := time.Date(year, month, date, 0, 0, 0, 0, gameZone)
		elapsed += min(delta, now.Sub(midnight)).Milliseconds()
	}
	return GachaOnlineView{day, int(elapsed / 60000), onlineTiers}, elapsed
}

func onlineViewReadOnly(player *GachaPlayer, now time.Time) GachaOnlineView {
	effective := *player
	if memo, ok := loadGachaPresenceMemo(player.UserID); ok && memo.lastSeenAt > effective.LastSeenAt {
		effective.LastSeenAt = memo.lastSeenAt
		effective.OnlineMillis = memo.onlineMillis
	}
	view, _ := onlineProgress(&effective, now)
	return view
}

func touchGachaPresence(tx *gorm.DB, player *GachaPlayer, now time.Time) (GachaOnlineView, error) {
	return touchGachaPresenceWithBase(tx, player, player.LastSeenAt, player.OnlineMillis, now)
}

func touchGachaPresenceWithBase(tx *gorm.DB, player *GachaPlayer, baseLastSeen, baseMillis int64, now time.Time) (GachaOnlineView, error) {
	base := GachaPlayer{UserID: player.UserID, LastSeenAt: baseLastSeen, OnlineMillis: baseMillis}
	view, elapsed := onlineProgress(&base, now)
	if now.UnixMilli() <= player.LastSeenAt && elapsed <= player.OnlineMillis {
		return view, nil
	}
	nextSeen := max(now.UnixMilli(), baseLastSeen)
	update := tx.Model(&GachaPlayer{}).Where("user_id = ? AND last_seen_at = ?", player.UserID, player.LastSeenAt).UpdateColumns(map[string]any{"last_seen_at": nextSeen, "online_millis": elapsed})
	if update.Error != nil {
		return view, update.Error
	}
	if update.RowsAffected != 1 {
		return view, ErrGachaConcurrent
	}
	player.LastSeenAt, player.OnlineMillis = nextSeen, elapsed
	return view, nil
}

func flushGachaPresenceForClaim(tx *gorm.DB, player *GachaPlayer, now time.Time) error {
	memo, ok := loadGachaPresenceMemo(player.UserID)
	if !ok || memo.lastSeenAt <= player.LastSeenAt {
		return nil
	}
	if gachaDay(time.UnixMilli(memo.lastSeenAt)) != gachaDay(now) {
		return nil
	}
	_, err := touchGachaPresenceWithBase(tx, player, memo.lastSeenAt, memo.onlineMillis, time.UnixMilli(memo.lastSeenAt))
	return err
}

func GachaOnlinePresence(userID int, now time.Time) (GachaOnlineView, error) {
	var view GachaOnlineView
	if userID <= 0 {
		return view, ErrGachaIntent
	}
	nowMs := now.UnixMilli()
	if DB != nil {
		key := gachaPresenceKey{db: DB, userID: userID}
		gachaPresenceMu.Lock()
		memo, ok := gachaPresenceMemos[key]
		if ok && memo.lastPersistedAt > 0 {
			if nowMs <= memo.lastSeenAt {
				base := GachaPlayer{UserID: userID, LastSeenAt: memo.lastSeenAt, OnlineMillis: memo.onlineMillis}
				view, _ = onlineProgress(&base, now)
				gachaPresenceMu.Unlock()
				return view, nil
			}
			sameDay := gachaDay(now) == gachaDay(time.UnixMilli(memo.lastPersistedAt))
			if sameDay && nowMs-memo.lastPersistedAt < gachaPresenceThrottleInterval.Milliseconds() {
				base := GachaPlayer{UserID: userID, LastSeenAt: memo.lastSeenAt, OnlineMillis: memo.onlineMillis}
				var elapsed int64
				view, elapsed = onlineProgress(&base, now)
				memo.lastSeenAt = nowMs
				memo.onlineMillis = elapsed
				gachaPresenceMemos[key] = memo
				gachaPresenceMu.Unlock()
				return view, nil
			}
		}
		gachaPresenceMu.Unlock()
	}
	var persistedLastSeen, persistedMillis int64
	err := gachaTransaction(func(tx *gorm.DB) error {
		var player GachaPlayer
		if err := lockForUpdate(tx).Select("user_id", "last_seen_at", "online_millis").Where("user_id = ?", userID).First(&player).Error; err != nil {
			return err
		}
		baseLastSeen, baseMillis := player.LastSeenAt, player.OnlineMillis
		if memo, ok := loadGachaPresenceMemo(userID); ok && memo.lastSeenAt > baseLastSeen && memo.lastSeenAt <= nowMs {
			baseLastSeen, baseMillis = memo.lastSeenAt, memo.onlineMillis
		}
		var err error
		view, err = touchGachaPresenceWithBase(tx, &player, baseLastSeen, baseMillis, now)
		if err != nil {
			return err
		}
		persistedLastSeen, persistedMillis = player.LastSeenAt, player.OnlineMillis
		return err
	})
	if err == nil && persistedLastSeen > 0 {
		storeGachaPresenceMemo(userID, gachaPresenceMemo{
			lastSeenAt:      persistedLastSeen,
			onlineMillis:    persistedMillis,
			lastPersistedAt: persistedLastSeen,
		})
	}
	return view, err
}

func validateOnlineClaim(in GachaActionIntent) error {
	if in.ItemID == nil || in.Count == nil || in.GirlID != nil || in.Squad != nil || in.Enabled != nil || in.Choice != nil || in.Config != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil || in.Materials != nil || in.StopOnContract != nil {
		return ErrGachaIntent
	}
	if _, err := time.Parse(time.DateOnly, *in.ItemID); err != nil {
		return ErrGachaIntent
	}
	for _, tier := range onlineTiers {
		if tier.Minutes == *in.Count {
			return nil
		}
	}
	return ErrGachaIntent
}

func claimOnlineReward(player *GachaPlayer, state *GachaGameState, in GachaActionIntent, out *GachaActionResult, now time.Time) error {
	if *in.ItemID != gachaDay(now) || state.Daily.Date != *in.ItemID || gachaDay(time.UnixMilli(player.LastSeenAt)) != *in.ItemID || player.OnlineMillis < int64(*in.Count)*60000 || slices.Contains(state.Daily.OnlineClaimed, *in.Count) {
		return ErrGachaOnlineClaim
	}
	for _, tier := range onlineTiers {
		if tier.Minutes != *in.Count {
			continue
		}
		if err := grantGachaDirectResources(state, tier.Resources, out, now); err != nil {
			return err
		}
		state.Daily.OnlineClaimed = append(state.Daily.OnlineClaimed, tier.Minutes)
		return nil
	}
	return ErrGachaIntent
}
