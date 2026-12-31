package model

import (
	"bytes"
	crand "crypto/rand"
	"encoding/hex"
	"errors"
	"maps"
	mrand "math/rand"
	"strconv"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// 副本产出与站点仓库（倍率卡）。
//
// 服务端是唯一权威：副本局由 StartGachaRun 签发，结算只认签发过的局，
// 掉落、养成和战斗结果由数据库状态生成，客户端只能提交操作意图。

var (
	ErrGachaStage     = errors.New("unknown dungeon stage")
	ErrGachaRunState  = errors.New("dungeon run is no longer valid")
	ErrGachaCardState = errors.New("card is not available")
)

const (
	// 一局的有效时间：超过即作废，避免攒一堆 run 之后批量结算
	GachaRunTTL = 15 * time.Minute
	// 结算时允许的最大星数
	gachaMaxStars = 3
)

// Legacy encounters roll site discount cards separately from voyage rewards.
var gachaStageCardRates = map[string]float64{
	"s1": 0.030, "s5": 0.040, "s2": 0.060, "s4": 0.075, "s3": 0.090, "s6": 0.110,
	"s7": 0.115, "s8": 0.120, "s9": 0.125, "s10": 0.130, "s11": 0.135, "s12": 0.140,
	"r1": 0, "r2": 0, "r3": 0, "r4": 0, "r5": 0, "r6": 0,
	"n1": 0, "n2": 0, "n3": 0, "n4": 0, "n5": 0, "n6": 0,
}

type gachaCardKind struct {
	Kind        string
	Name        string
	Discount    int
	DurationMin int
	Weight      int
}

// 折扣卡：激活后在有效期内把动态倍率按百分比下调，与动态倍率相乘生效。
var gachaCardKinds = []gachaCardKind{
	{Kind: "discount_5", Name: "微光折扣卡", Discount: 5, DurationMin: 60, Weight: 55},
	{Kind: "discount_10", Name: "元素折扣卡", Discount: 10, DurationMin: 45, Weight: 33},
	{Kind: "discount_20", Name: "星屑折扣卡", Discount: 20, DurationMin: 30, Weight: 12},
}

// ---------- 视图 ----------

type GachaCardView struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Discount    int    `json:"discount"`
	DurationMin int    `json:"duration_min"`
	Status      string `json:"status"`
	Stage       string `json:"stage"`
	ObtainedAt  int64  `json:"obtained_at"`
	ActivatedAt int64  `json:"activated_at"`
	ExpireAt    int64  `json:"expire_at"`
	RemainSec   int64  `json:"remain_sec"`
}

type GachaDailyView struct {
	Day        string `json:"day"`
	Runs       int    `json:"runs"`
	RunLimit   *int   `json:"run_limit"` // nil means unlimited.
	Quota      int    `json:"quota"`
	QuotaLimit *int   `json:"quota_limit"` // nil means unlimited.
	Cards      int    `json:"cards"`
}

type GachaProfile struct {
	CatalogVersion string                          `json:"catalog_version"`
	FeatureLevels  map[string]int                  `json:"feature_levels,omitempty"`
	Almanac        [][]almanacLoot                 `json:"almanac"`
	SevenDay       *GachaSevenDayRules             `json:"seven_day,omitempty"`
	Online         GachaOnlineView                 `json:"online"`
	AdventureRules *GachaAdventureRules            `json:"adventure_rules,omitempty"`
	TokenExchange  GachaTokenExchangeRules         `json:"token_exchange"`
	Market         *GachaMarketRules               `json:"market"`
	CaptainRules   *GachaCaptainRules              `json:"captain_rules,omitempty"`
	Voyage         *GachaVoyageCatalog             `json:"voyage,omitempty"`
	Difficulty     *GachaDifficultyCatalog         `json:"difficulty,omitempty"`
	Festival       *GachaFestivalRules             `json:"festival"`
	Dispatch       *GachaDispatchRules             `json:"dispatch,omitempty"`
	Vigil          *GachaVigilRules                `json:"vigil,omitempty"`
	Cases          *GachaCaseRules                 `json:"cases,omitempty"`
	UserID         int                             `json:"user_id"`
	Name           string                          `json:"name"`
	Quota          int                             `json:"quota"`
	Today          GachaDailyView                  `json:"today"`
	Active         *GachaCardView                  `json:"active"`
	Stored         int                             `json:"stored"`
	Save           *GachaGameState                 `json:"save"`
	Revision       int64                           `json:"revision"`
	ActiveRun      *GachaRunResult                 `json:"active_run"`
	StageRewards   map[string]GachaStageRewardView `json:"stage_rewards,omitempty"`
	Guild          *GachaGuildView                 `json:"guild,omitempty"`
	RunRules       GachaRunRules                   `json:"run_rules"`
	Progression    GachaProgressionView            `json:"progression"`
	Cultivation    *GachaCultivationRules          `json:"cultivation,omitempty"`
	Training       *GachaTrainingRules             `json:"training,omitempty"`
	Equipment      *GachaEquipmentRules            `json:"equipment,omitempty"`
	ArtifactGrades *GachaArtifactGradeRules        `json:"artifact_grades,omitempty"`
	Gems           *GachaGemRules                  `json:"gems,omitempty"`
	ChipsV4        *GachaChipRules                 `json:"chips_v4,omitempty"`
	FriendsEnabled bool                            `json:"friends_enabled"`
	Curios         *GachaCurioRules                `json:"curios,omitempty"`
	GoldDraw       *GachaGoldDrawRules             `json:"gold_draw,omitempty"`
	Items          *GachaItemAtlas                 `json:"items,omitempty"`
	Carry          *GachaCarryRules                `json:"carry,omitempty"`
}

type GachaRunRules struct {
	BurstLimit      int `json:"burst_limit"`
	BurstWindowSec  int `json:"burst_window_sec"`
	RestSeconds     int `json:"rest_seconds"`
	RelicDailyLimit int `json:"relic_daily_limit"`
	SigilCapacity   int `json:"sigil_capacity"`
}

type GachaStageRewardView struct {
	TokenMin int `json:"token_min"`
	TokenMax int `json:"token_max"`
	QuotaMin int `json:"quota_min"`
	QuotaMax int `json:"quota_max"`
}

type GachaFinishResult struct {
	Win          bool               `json:"win"`
	Rounds       int                `json:"rounds"`
	AliveN       int                `json:"alive_n"`
	TotalN       int                `json:"total_n"`
	Fast         bool               `json:"fast"`
	IsBest       bool               `json:"is_best"`
	Drops        []string           `json:"drops"`
	Save         *GachaGameState    `json:"save,omitempty"`
	Revision     int64              `json:"revision"`
	BaseRevision *int64             `json:"base_revision,omitempty"`
	ETag         string             `json:"etag,omitempty"`
	FullSave     *bool              `json:"full_save,omitempty"`
	Patch        map[string]any     `json:"patch,omitempty"`
	Deleted      *GachaStateDeleted `json:"deleted,omitempty"`
	ReceiptSlim  bool               `json:"receipt_slim,omitempty"`
	Quota        int                `json:"quota"`
	WalletQuota  int                `json:"wallet_quota"`
	Stars        int                `json:"stars"`
	Card         *GachaCardView     `json:"card"`
	Today        GachaDailyView     `json:"today"`
	QuotaLeft    *int               `json:"quota_left"` // nil means unlimited; old receipts retain their numeric value.
}

// ---------- 工具 ----------

func gachaDay(now time.Time) string {
	return now.In(gameZone).Format("2006-01-02")
}

func gachaRandID(prefix string) string {
	buf := make([]byte, 9)
	if _, err := crand.Read(buf); err != nil {
		return prefix + hex.EncodeToString([]byte(time.Now().Format("150405.000")))
	}
	return prefix + hex.EncodeToString(buf)
}

func gachaCardView(card *GachaCard, now time.Time) *GachaCardView {
	if card == nil {
		return nil
	}
	view := &GachaCardView{
		ID: card.ID, Name: card.Name, Discount: card.Discount,
		DurationMin: card.DurationMin, Status: card.Status, Stage: card.Stage,
		ObtainedAt: card.ObtainedAt, ActivatedAt: card.ActivatedAt, ExpireAt: card.ExpireAt,
	}
	if card.Status == "active" && card.ExpireAt > now.UnixMilli() {
		view.RemainSec = (card.ExpireAt - now.UnixMilli()) / 1000
	}
	return view
}

func gachaDailyView(daily *GachaDaily) GachaDailyView {
	view := GachaDailyView{}
	if daily != nil {
		view.Day = daily.Day
		view.Runs = daily.Runs
		view.Quota = daily.Quota
		view.Cards = daily.Cards
	}
	return view
}

func gachaPickCard() gachaCardKind {
	total := 0
	for _, k := range gachaCardKinds {
		total += k.Weight
	}
	roll := mrand.Intn(total)
	for _, k := range gachaCardKinds {
		if roll < k.Weight {
			return k
		}
		roll -= k.Weight
	}
	return gachaCardKinds[0]
}

// ---------- 业务 ----------

func GetGachaProfile(userID int, now time.Time) (*GachaProfile, error) {
	profile, _, _, err := GetGachaProfileIfModifiedWithOptions(userID, "", false, now)
	return profile, err
}

func GetGachaProfileIfModified(userID int, ifNoneMatch string, now time.Time) (*GachaProfile, string, bool, error) {
	return GetGachaProfileIfModifiedWithOptions(userID, ifNoneMatch, false, now)
}

func GetGachaProfileIfModifiedWithOptions(userID int, ifNoneMatch string, compact bool, now time.Time) (*GachaProfile, string, bool, error) {
	if userID <= 0 {
		return nil, "", false, ErrGachaIntent
	}
	if ifNoneMatch != "" {
		meta, err := loadGachaProfileMetaWithOptions(DB, userID, compact, now)
		if err != nil {
			return nil, "", false, err
		}
		if meta.CanUse304 && gachaETagMatches(ifNoneMatch, meta.ETag) {
			return nil, meta.ETag, true, nil
		}
	}
	player, state, dirty, needsInit, err := loadGachaPlayerReadOnly(DB, userID, now)
	if err != nil {
		return nil, "", false, err
	}
	if !dirty && !needsInit {
		profile, etag, err := buildGachaProfileView(DB, player, state, compact, now)
		if err != nil {
			return nil, "", false, err
		}
		return profile, etag, false, nil
	}
	var profile *GachaProfile
	var etag string
	socialChanged := false
	err = gachaTransaction(func(tx *gorm.DB) error {
		if player != nil && player.FleetLeader == userID && state != nil && state.Guild != nil {
			if guildRow, guildState, missing, gErr := lockGachaGuildForUpdate(tx, state.Guild.Code, userID, now); gErr != nil {
				return gErr
			} else if !missing && guildRow != nil && guildState != nil {
				beforeGuild, _ := common.Marshal(guildState)
				if !migrateGuildOwner(guildState) {
					return ErrGachaRunState
				}
				afterGuild, _ := common.Marshal(guildState)
				if !bytes.Equal(beforeGuild, afterGuild) {
					if err := updateGachaGuildRow(tx, guildRow, guildState, now); err != nil {
						return err
					}
				}
			}
		}
		lockedPlayer, lockedState, err := loadGachaPlayerForUpdate(tx, userID, now)
		if err != nil {
			return err
		}
		prevPower, prevArena := lockedPlayer.Power, lockedPlayer.ArenaPoints
		if err := storeGachaPlayer(tx, lockedPlayer, lockedState, now); err != nil {
			return err
		}
		socialChanged = lockedPlayer.Power != prevPower || lockedPlayer.ArenaPoints != prevArena
		profile, etag, err = buildGachaProfileView(tx, lockedPlayer, lockedState, compact, now)
		return err
	})
	if err != nil {
		return nil, "", false, err
	}
	if socialChanged {
		InvalidateGachaSocialCache()
	}
	return profile, etag, false, nil
}

func buildGachaProfileView(tx *gorm.DB, player *GachaPlayer, state *GachaGameState, compact bool, now time.Time) (*GachaProfile, string, error) {
	userID := player.UserID
	profile := &GachaProfile{}
	var user User
	if err := tx.Select("id", "status", "username", "quota", "role").First(&user, userID).Error; err != nil {
		return nil, "", err
	}
	day := gachaDay(now)
	profile.Online = onlineViewReadOnly(player, now)
	var daily GachaDaily
	if err := tx.Where("day = ? AND user_id = ?", day, userID).First(&daily).Error; err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, "", err
	}
	profile.UserID = user.Id
	profile.Name = user.Username
	profile.CatalogVersion = GachaCatalogVersion()
	profile.Festival = festivalEdition(now)
	profile.FriendsEnabled = true
	profile.Market = gachaMarketView(state.Market)
	profile.Almanac = state.Almanac.rewards()
	profile.Progression = GachaProgressionView{
		Features:        maps.Clone(state.ContractFeatures),
		SecondaryCosts:  gachaSecondaryCosts,
		Rules:           state.ProgressionRules,
		CanConfigure:    user.Role >= common.RoleAdminUser,
		DailyBankDays:   7,
		WeeklyBankWeeks: 2,
	}
	profile.TokenExchange = gachaTokenExchangeRules()
	profile.Quota = user.Quota
	profile.Today = gachaDailyView(dailyPointer(&daily))
	profile.RunRules = GachaRunRules{BurstLimit: gachaBurstRunLimit, BurstWindowSec: int(gachaBurstRunWindow / time.Second), RestSeconds: int(gachaBurstRestDuration / time.Second), RelicDailyLimit: gachaRelicDailyLimit, SigilCapacity: gachaSigilCapacity}
	if !compact {
		profile.FeatureLevels = gachaStaticBundle.FeatureLevels
		profile.Cultivation = gachaStaticBundle.Cultivation
		profile.Training = gachaStaticBundle.Training
		profile.CaptainRules = gachaStaticBundle.CaptainRules
		profile.Vigil = gachaStaticBundle.Vigil
		profile.Dispatch = gachaStaticBundle.Dispatch
		profile.Cases = gachaStaticBundle.Cases
		profile.Equipment = gachaStaticBundle.Equipment
		profile.ArtifactGrades = gachaStaticBundle.ArtifactGrades
		profile.Gems = gachaStaticBundle.Gems
		profile.ChipsV4 = gachaStaticBundle.ChipsV4
		profile.Curios = gachaStaticBundle.Curios
		profile.GoldDraw = gachaStaticBundle.GoldDraw
		profile.Carry = gachaStaticBundle.Carry
		profile.AdventureRules = gachaStaticBundle.AdventureRules
		profile.Items = almanacItems(state)
		if state.SevenDay != nil && !state.SevenDay.Expired {
			profile.SevenDay = gachaStaticBundle.SevenDay
		}
		profile.Voyage = gachaStaticBundle.Voyage
		profile.Difficulty = gachaStaticBundle.Difficulty
		profile.StageRewards = gachaStaticBundle.StageRewards
		profile.Progression.DualTiers = gachaStaticBundle.Progression.DualTiers
		profile.Progression.MarkOffers = gachaStaticBundle.Progression.MarkOffers
		profile.Progression.Branches = gachaStaticBundle.Progression.Branches
		profile.Progression.PowerWeights = gachaStaticBundle.Progression.PowerWeights
	}
	var active GachaCard
	activeCardID := ""
	if err := tx.Where("user_id = ? AND status = ? AND expire_at > ?", userID, "active", now.UnixMilli()).Order("discount DESC").First(&active).Error; err == nil {
		profile.Active = gachaCardView(&active, now)
		activeCardID = active.ID
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, "", err
	}
	var stored int64
	if err := tx.Model(&GachaCard{}).Where("user_id = ? AND status = ?", userID, "stored").Count(&stored).Error; err != nil {
		return nil, "", err
	}
	profile.Stored = int(stored)
	profile.Save = state
	var err error
	profile.Guild, err = getGachaGuildView(tx, userID, state, now)
	if err != nil {
		return nil, "", err
	}
	profile.Revision = player.Revision
	profile.ActiveRun = nil
	activeRunID := ""
	var run GachaRun
	if err := tx.Where("user_id = ? AND status = ? AND expire_at > ? AND ready_at > ?", userID, "running", now.UnixMilli(), 0).Order("started_at DESC").First(&run).Error; err == nil {
		view, err := gachaRunView(&run, state, player.Revision)
		if err != nil {
			return nil, "", err
		}
		profile.ActiveRun = view
		activeRunID = run.ID
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, "", err
	}
	var guildRev int64
	if player.FleetLeader > 0 {
		var guildRow struct{ GuildRevision int64 }
		if err := tx.Model(&GachaGuild{}).Select("guild_revision").Where("leader_user_id = ?", player.FleetLeader).Take(&guildRow).Error; err == nil {
			guildRev = guildRow.GuildRevision
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, "", err
		} else if player.FleetLeader == userID {
			guildRev = player.Revision
		} else {
			var leader struct{ Revision int64 }
			if err := tx.Model(&GachaPlayer{}).Select("revision").Where("user_id = ?", player.FleetLeader).Take(&leader).Error; err == nil {
				guildRev = leader.Revision
			} else if !errors.Is(err, gorm.ErrRecordNotFound) {
				return nil, "", err
			}
		}
	}
	etag := buildGachaProfileETag(gachaProfileMeta{
		Player:        *player,
		User:          user,
		TodayKey:      day,
		GuildRevision: guildRev,
		ActiveRunID:   activeRunID,
		Daily:         daily,
		ActiveCardID:  activeCardID,
		StoredCards:   stored,
		OnlineMinutes: profile.Online.Minutes,
		Compact:       compact,
	})
	return profile, etag, nil
}

func dailyPointer(d *GachaDaily) *GachaDaily {
	if d.Day == "" {
		return nil
	}
	return d
}

func formatGachaQuota(quota int) string {
	// 1E = 500000 quota，展示时保留四位小数
	return strconv.FormatFloat(float64(quota)/500000, 'f', 4, 64) + "E"
}

func ListGachaCards(userID int, now time.Time) ([]GachaCardView, *GachaCardView) {
	var cards []GachaCard
	DB.Where("user_id = ?", userID).Order("obtained_at DESC").Limit(200).Find(&cards)
	views := make([]GachaCardView, 0, len(cards))
	var active *GachaCardView
	for i := range cards {
		card := &cards[i]
		// 过期的激活卡惰性收尾
		if card.Status == "active" && card.ExpireAt < now.UnixMilli() {
			card.Status = "used"
			DB.Model(&GachaCard{}).Where("id = ?", card.ID).Update("status", "used")
		}
		view := gachaCardView(card, now)
		if card.Status == "active" && active == nil {
			active = view
		}
		views = append(views, *view)
	}
	return views, active
}

func ActivateGachaCard(userID int, cardID string, now time.Time) (*GachaCardView, error) {
	var view *GachaCardView
	err := gachaTransaction(func(tx *gorm.DB) error {
		player, state, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		var card GachaCard
		if err := lockForUpdate(tx).Where("id = ? AND user_id = ?", cardID, userID).First(&card).Error; err != nil {
			return ErrGachaCardState
		}
		if card.UserID != userID || card.Status != "stored" {
			return ErrGachaCardState
		}
		var activeCount int64
		if err := tx.Model(&GachaCard{}).
			Where("user_id = ? AND status = ? AND expire_at > ?", userID, "active", now.UnixMilli()).
			Count(&activeCount).Error; err != nil {
			return err
		}
		if activeCount > 0 {
			return ErrGachaCardState
		}
		expireAt := now.Add(time.Duration(card.DurationMin) * time.Minute).UnixMilli()
		update := tx.Model(&GachaCard{}).Where("id = ? AND user_id = ? AND status = ?", card.ID, userID, "stored").Updates(map[string]any{
			"status": "active", "activated_at": now.UnixMilli(), "expire_at": expireAt,
		})
		if update.Error != nil {
			return update.Error
		}
		if update.RowsAffected != 1 {
			return ErrGachaCardState
		}
		if err := storeGachaPlayer(tx, player, state, now); err != nil {
			return err
		}
		card.Status = "active"
		card.ActivatedAt = now.UnixMilli()
		card.ExpireAt = expireAt
		view = gachaCardView(&card, now)
		return nil
	})
	if err != nil {
		return nil, err
	}
	gachaCardCache.Store(userID, gachaCardCacheEntry{Discount: float64(view.Discount) / 100, ExpireAt: view.ExpireAt, CheckedAt: now.UnixMilli()})
	return view, nil
}

// ---------- 计价用：当前生效折扣 ----------

type gachaCardCacheEntry struct {
	Discount  float64
	ExpireAt  int64
	CheckedAt int64
}

var gachaCardCache sync.Map // userID -> gachaCardCacheEntry

const gachaCardCacheTTL = 30 * time.Second

// ActiveCardDiscount 返回该用户当前生效的折扣比例（0~1）。
// 计价链路会在每个请求上调用，所以做一个 30 秒的进程内缓存。
func ActiveCardDiscount(userID int, now time.Time) float64 {
	if userID <= 0 {
		return 0
	}
	nowMs := now.UnixMilli()
	if v, ok := gachaCardCache.Load(userID); ok {
		entry := v.(gachaCardCacheEntry)
		if nowMs-entry.CheckedAt < int64(gachaCardCacheTTL/time.Millisecond) {
			if entry.ExpireAt > nowMs {
				return entry.Discount
			}
			return 0
		}
	}
	var card GachaCard
	discount := 0.0
	expireAt := int64(0)
	if err := DB.Where("user_id = ? AND status = ? AND expire_at > ?", userID, "active", nowMs).
		Order("discount DESC").First(&card).Error; err == nil {
		discount = float64(card.Discount) / 100
		expireAt = card.ExpireAt
	}
	gachaCardCache.Store(userID, gachaCardCacheEntry{Discount: discount, ExpireAt: expireAt, CheckedAt: nowMs})
	return discount
}
