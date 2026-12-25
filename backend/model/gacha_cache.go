package model

import (
	"maps"
	"sync"
	"sync/atomic"
	"time"

	"gorm.io/gorm"
)

const (
	gachaOptionsCacheTTL        = 30 * time.Second
	gachaSocialCacheTTL         = 15 * time.Second
	gachaFleetCacheTTL          = 15 * time.Second
	gachaLadderBoardCacheTTL    = 10 * time.Second
	gachaWorldBossBoardCacheTTL = 8 * time.Second
)

type gachaFlightCall[T any] struct {
	wg  sync.WaitGroup
	val T
	err error
}

type gachaSingleflight[T any] struct {
	mu    sync.Mutex
	calls map[string]*gachaFlightCall[T]
}

func (g *gachaSingleflight[T]) Do(key string, fn func() (T, error)) (T, error) {
	g.mu.Lock()
	if g.calls == nil {
		g.calls = make(map[string]*gachaFlightCall[T])
	}
	if call, ok := g.calls[key]; ok {
		g.mu.Unlock()
		call.wg.Wait()
		return call.val, call.err
	}
	call := &gachaFlightCall[T]{}
	call.wg.Add(1)
	g.calls[key] = call
	g.mu.Unlock()

	defer func() {
		call.wg.Done()
		g.mu.Lock()
		if g.calls[key] == call {
			delete(g.calls, key)
		}
		g.mu.Unlock()
	}()

	call.val, call.err = fn()
	return call.val, call.err
}

type gachaCacheEntry[V any] struct {
	value     V
	expiresAt int64
}

type gachaTTLCache[V any] struct {
	mu      sync.RWMutex
	db      *gorm.DB
	entries map[string]gachaCacheEntry[V]
	epoch   uint64
	flight  gachaSingleflight[V]
}

func (c *gachaTTLCache[V]) resetLocked(db *gorm.DB) {
	c.db = db
	c.entries = make(map[string]gachaCacheEntry[V])
	c.epoch++
}

func (c *gachaTTLCache[V]) GetOrLoad(db *gorm.DB, key string, ttl time.Duration, load func() (V, error)) (V, error) {
	nowNs := time.Now().UnixNano()
	c.mu.RLock()
	if c.db == db && c.entries != nil {
		if entry, ok := c.entries[key]; ok && nowNs < entry.expiresAt {
			val := entry.value
			c.mu.RUnlock()
			return val, nil
		}
	}
	epoch := c.epoch
	c.mu.RUnlock()

	return c.flight.Do(key, func() (V, error) {
		nowNs := time.Now().UnixNano()
		c.mu.RLock()
		if c.db == db && c.entries != nil {
			if entry, ok := c.entries[key]; ok && nowNs < entry.expiresAt {
				val := entry.value
				c.mu.RUnlock()
				return val, nil
			}
		}
		c.mu.RUnlock()

		val, err := load()
		if err != nil {
			var zero V
			return zero, err
		}
		c.mu.Lock()
		if c.db != db {
			c.resetLocked(db)
			c.entries[key] = gachaCacheEntry[V]{
				value:     val,
				expiresAt: time.Now().UnixNano() + int64(ttl),
			}
		} else if c.epoch == epoch {
			if c.entries == nil {
				c.entries = make(map[string]gachaCacheEntry[V])
			}
			c.entries[key] = gachaCacheEntry[V]{
				value:     val,
				expiresAt: time.Now().UnixNano() + int64(ttl),
			}
		}
		c.mu.Unlock()
		return val, nil
	})
}

func (c *gachaTTLCache[V]) Invalidate() {
	c.mu.Lock()
	c.entries = nil
	c.epoch++
	c.mu.Unlock()
}

var (
	gachaContractFeaturesCache  gachaTTLCache[map[string]bool]
	gachaProgressionConfigCache gachaTTLCache[GachaProgressionConfig]
	gachaOptionsEpoch           atomic.Int64

	gachaSocialBoardCache    gachaTTLCache[[]GachaCompetitor]
	gachaSocialRankCache     gachaTTLCache[gachaSocialRankSnapshot]
	gachaFleetBoardCache     gachaTTLCache[gachaFleetBoardSnapshot]
	gachaLadderBoardCache    gachaTTLCache[gachaLadderBoardSnapshot]
	gachaWorldBossBoardCache gachaTTLCache[gachaWorldBossBoardSnapshot]
)

type gachaSocialRankSnapshot struct {
	PowerRank int64
	ArenaRank int64
}

type gachaFleetBoardSnapshot struct {
	Entries []GachaFleetEntry
	Next    int
}

type gachaLadderBoardSnapshot struct {
	Total int64
	Board []GachaLadderEntry
}

type gachaWorldBossBoardSnapshot struct {
	Participants int64
	Entries      []GachaWorldBossEntry
}

func gachaOptionsCacheEpoch() int64 {
	return gachaOptionsEpoch.Load()
}

func InvalidateGachaOptionsCache() {
	gachaContractFeaturesCache.Invalidate()
	gachaProgressionConfigCache.Invalidate()
	gachaOptionsEpoch.Add(1)
}

func InvalidateGachaSocialCache() {
	gachaSocialBoardCache.Invalidate()
	gachaSocialRankCache.Invalidate()
}

func InvalidateGachaFleetCache() {
	gachaFleetBoardCache.Invalidate()
}

func InvalidateGachaLadderBoardCache() {
	gachaLadderBoardCache.Invalidate()
}

func InvalidateGachaWorldBossBoardCache() {
	gachaWorldBossBoardCache.Invalidate()
}

func ResetGachaRuntimeCachesForTest() {
	InvalidateGachaOptionsCache()
	InvalidateGachaSocialCache()
	InvalidateGachaFleetCache()
	InvalidateGachaLadderBoardCache()
	InvalidateGachaWorldBossBoardCache()
	resetGachaPresenceThrottle()
	resetContractPreviewGuard()
	gachaCardCache.Range(func(key, _ any) bool {
		gachaCardCache.Delete(key)
		return true
	})
}

func loadContractFeaturesCached(tx *gorm.DB) (map[string]bool, error) {
	queryDB := tx
	if queryDB == nil {
		queryDB = DB
	}
	if DB == nil {
		return loadContractFeaturesDB(queryDB)
	}
	flags, err := gachaContractFeaturesCache.GetOrLoad(DB, "GachaContractFeatures", gachaOptionsCacheTTL, func() (map[string]bool, error) {
		return loadContractFeaturesDB(queryDB)
	})
	if err != nil {
		return nil, err
	}
	return maps.Clone(flags), nil
}

func loadGachaProgressionConfigCached(tx *gorm.DB) (GachaProgressionConfig, error) {
	queryDB := tx
	if queryDB == nil {
		queryDB = DB
	}
	if DB == nil {
		return loadGachaProgressionConfigDB(queryDB)
	}
	return gachaProgressionConfigCache.GetOrLoad(DB, gachaProgressionOption, gachaOptionsCacheTTL, func() (GachaProgressionConfig, error) {
		return loadGachaProgressionConfigDB(queryDB)
	})
}
