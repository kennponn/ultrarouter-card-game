package model

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

//go:embed catalogs/gacha_world_boss.json
var gachaWorldBossJSON []byte

var (
	ErrGachaWorldBoss       = errors.New("world boss state changed or unavailable")
	ErrGachaWorldBossClosed = errors.New("world boss battle window is currently closed")
	ErrGachaWorldBossLimit  = errors.New("world boss daily attempts exhausted")
)

type GachaWorldBossScheduleCfg struct {
	Timezone                        string  `json:"timezone"`
	OpenHour                        int     `json:"openHour"`
	CloseHour                       int     `json:"closeHour"`
	SettlementHour                  int     `json:"settlementHour"`
	SettlementMinute                int     `json:"settlementMinute"`
	DailyFreeAttempts               int     `json:"dailyFreeAttempts"`
	AllowExtraAttemptPurchase       bool    `json:"allowExtraAttemptPurchase"`
	AllowPracticeMode               bool    `json:"allowPracticeMode"`
	QuickChaseUnlockAfterManualRuns int     `json:"quickChaseUnlockAfterManualRuns"`
	QuickChaseDamageRatio           float64 `json:"quickChaseDamageRatio"`
	PostKillPhantomPracticeEnabled  bool    `json:"postKillPhantomPracticeEnabled"`
}

type GachaWorldBossNormalSkillCfg struct {
	Name                      string  `json:"name"`
	Target                    string  `json:"target"`
	DamageMultiplier          float64 `json:"damageMultiplier"`
	SecondaryMultiplier       float64 `json:"secondaryMultiplier,omitempty"`
	DefPenetration            float64 `json:"defPenetration"`
	RageSteal                 int     `json:"rageSteal,omitempty"`
	ApplyStarErosionStacks    int     `json:"applyStarErosionStacks,omitempty"`
	SplashTrueDmgIfErosionGe3 float64 `json:"splashTrueDmgIfErosionGe3,omitempty"`
}

type GachaWorldBossUltSkillCfg struct {
	Name                        string  `json:"name"`
	Target                      string  `json:"target"`
	ShieldShredRatio            float64 `json:"shieldShredRatio"`
	DispelBuffCount             int     `json:"dispelBuffCount"`
	DamageMultiplier            float64 `json:"damageMultiplier"`
	DefPenetration              float64 `json:"defPenetration"`
	StarErosionDetonatePerStack float64 `json:"starErosionDetonatePerStack"`
	SelfStackBuff               string  `json:"selfStackBuff"`
}

type GachaWorldBossPhaseCfg struct {
	Phase          int                          `json:"phase"`
	HpThresholdMax float64                      `json:"hpThresholdMax"`
	HpThresholdMin float64                      `json:"hpThresholdMin"`
	Name           string                       `json:"name"`
	AtkM           float64                      `json:"atkM"`
	DefM           float64                      `json:"defM"`
	Spd            int                          `json:"spd"`
	CritRate       float64                      `json:"critRate"`
	CritDmg        float64                      `json:"critDmg"`
	Toughness      int                          `json:"toughness"`
	NormalSkill    GachaWorldBossNormalSkillCfg `json:"normalSkill"`
	UltimateSkill  GachaWorldBossUltSkillCfg    `json:"ultimateSkill"`
}

type GachaWorldBossPartCfg struct {
	ID            string  `json:"id"`
	Name          string  `json:"name"`
	HpRatioToTeam float64 `json:"hpRatioToTeam"`
	RespawnRounds int     `json:"respawnRounds"`
	Aura          struct {
		BossFinalDamageReduction  float64 `json:"bossFinalDamageReduction"`
		EndOfRoundDrainAlliesRage int     `json:"endOfRoundDrainAlliesRage"`
		BossSpeedBonus            int     `json:"bossSpeedBonus"`
		ExtraStarErosionPerAttack int     `json:"extraStarErosionPerAttack"`
	} `json:"aura"`
	OnBreak struct {
		BossToughnessDamage  int     `json:"bossToughnessDamage"`
		AlliesGainRage       int     `json:"alliesGainRage"`
		AlliesCleanseDebuffs int     `json:"alliesCleanseDebuffs"`
		BossDefDebuff        float64 `json:"bossDefDebuff"`
		BossDefDebuffRounds  int     `json:"bossDefDebuffRounds"`
	} `json:"onBreak"`
}

type GachaWorldBossSpecCfg struct {
	ID                       string  `json:"id"`
	Name                     string  `json:"name"`
	Title                    string  `json:"title"`
	Faction                  string  `json:"faction"`
	Elem                     string  `json:"elem"`
	AtkType                  string  `json:"atkType"`
	MaxRounds                int     `json:"maxRounds"`
	EnrageRound              int     `json:"enrageRound"`
	FrenzyHpPercent          int     `json:"frenzyHpPercent"`
	FrenzyDamageBonus        float64 `json:"frenzyDamageBonus"`
	FxColor                  string  `json:"fxColor"`
	FxAccent                 string  `json:"fxAccent"`
	UltSeal                  string  `json:"ultSeal"`
	Motif                    string  `json:"motif"`
	PercentDamageCapAtkRatio float64 `json:"percentDamageCapAtkRatio"`
	DynamicTierScaling       struct {
		MinLevel             int     `json:"minLevel"`
		MaxLevel             int     `json:"maxLevel"`
		BaseHpLv1            int64   `json:"baseHpLv1"`
		MinServerHp          int64   `json:"minServerHp"`
		MaxServerHp          int64   `json:"maxServerHp"`
		HpGrowthPerLevel     float64 `json:"hpGrowthPerLevel"`
		FastKillHoursLevelUp int     `json:"fastKillHoursLevelUp"`
		RewardBonusPerLevel  float64 `json:"rewardBonusPerLevel"`
		VisualHpBars         int     `json:"visualHpBars"`
	} `json:"dynamicTierScaling"`
	Phases           []GachaWorldBossPhaseCfg `json:"phases"`
	Parts            []GachaWorldBossPartCfg  `json:"parts"`
	SpecialMechanics struct {
		ToughnessBreak struct {
			ActionBarPushback              float64 `json:"actionBarPushback"`
			DurationRounds                 int     `json:"durationRounds"`
			BossDefDebuff                  float64 `json:"bossDefDebuff"`
			BossDamageTakenIncrease        float64 `json:"bossDamageTakenIncrease"`
			BossDamageTakenIncreaseEnraged float64 `json:"bossDamageTakenIncreaseEnraged"`
			BossCritDamageTakenIncrease    float64 `json:"bossCritDamageTakenIncrease"`
			AlliesGainRage                 int     `json:"alliesGainRage"`
			AlliesAtkBonus                 float64 `json:"alliesAtkBonus"`
			ToughnessIncrementAfterRecover int     `json:"toughnessIncrementAfterRecover"`
			ToughnessMaxCap                int     `json:"toughnessMaxCap"`
		} `json:"toughnessBreak"`
		BlackSunGaze struct {
			TriggerRounds                  []int   `json:"triggerRounds"`
			DurationRounds                 int     `json:"durationRounds"`
			AllyDamageBonus                float64 `json:"allyDamageBonus"`
			AllyRagePerAction              int     `json:"allyRagePerAction"`
			AllyDamageTakenIncrease        float64 `json:"allyDamageTakenIncrease"`
			ExecutionMultiplierIfNotBroken float64 `json:"executionMultiplierIfNotBroken"`
		} `json:"blackSunGaze"`
		StarDevourOverload struct {
			HitThreshold                         int     `json:"hitThreshold"`
			BossCounterAoeMultiplier             float64 `json:"bossCounterAoeMultiplier"`
			BossCounterStealRage                 int     `json:"bossCounterStealRage"`
			PlayerBacklashToughnessDamage        int     `json:"playerBacklashToughnessDamage"`
			PlayerBacklashTrueDamageTeamAtkRatio float64 `json:"playerBacklashTrueDamageTeamAtkRatio"`
		} `json:"starDevourOverload"`
		CrimsonEclipseEnrage struct {
			StartRound        int     `json:"startRound"`
			AtkBonusPerRound  float64 `json:"atkBonusPerRound"`
			DefIgnorePerRound float64 `json:"defIgnorePerRound"`
			DefIgnoreCap      float64 `json:"defIgnoreCap"`
		} `json:"crimsonEclipseEnrage"`
	} `json:"specialMechanics"`
}

type GachaWorldBossMilestoneCfg struct {
	Tier   int            `json:"tier"`
	Damage int64          `json:"damage"`
	Items  map[string]int `json:"items"`
}

type GachaWorldBossRankTierCfg struct {
	From  int            `json:"from"`
	To    int            `json:"to"`
	Label string         `json:"label"`
	Items map[string]int `json:"items"`
}

type GachaWorldBossCatalog struct {
	SchemaVersion int                       `json:"schemaVersion"`
	FeatureID     string                    `json:"featureId"`
	FeatureName   string                    `json:"featureName"`
	RoutePage     string                    `json:"routePage"`
	Schedule      GachaWorldBossScheduleCfg `json:"schedule"`
	Boss          GachaWorldBossSpecCfg     `json:"boss"`
	Rewards       struct {
		PerAttempt            map[string]int               `json:"perAttempt"`
		DailyDamageMilestones []GachaWorldBossMilestoneCfg `json:"dailyDamageMilestones"`
		DailyRankTiers        []GachaWorldBossRankTierCfg  `json:"dailyRankTiers"`
		KillingBlowBonus      struct {
			Items              map[string]int `json:"items"`
			FirstKillKeepsakes []string       `json:"firstKillKeepsakes"`
		} `json:"killingBlowBonus"`
		DawnAssistBonus struct {
			WindowSecondsBeforeKill int            `json:"windowSecondsBeforeKill"`
			Items                   map[string]int `json:"items"`
		} `json:"dawnAssistBonus"`
		ServerKillCelebrationBonus struct {
			Items map[string]int `json:"items"`
		} `json:"serverKillCelebrationBonus"`
	} `json:"rewards"`
}

var gachaWorldBossCfg = mustLoadGachaWorldBossCatalog()

func mustLoadGachaWorldBossCatalog() GachaWorldBossCatalog {
	var cfg GachaWorldBossCatalog
	if err := common.Unmarshal(gachaWorldBossJSON, &cfg); err != nil {
		panic("invalid gacha_world_boss.json: " + err.Error())
	}
	return cfg
}

type GachaWorldBossDay struct {
	Day          string        `gorm:"type:varchar(10);primaryKey" json:"day"`
	Level        int           `gorm:"not null" json:"level"`
	MaxHP        int64         `gorm:"not null" json:"max_hp"`
	CurrentHP    int64         `gorm:"not null" json:"current_hp"`
	TotalDamage  int64         `gorm:"not null" json:"total_damage"`
	Status       string        `gorm:"type:varchar(16);not null" json:"status"`
	OpenedAt     int64         `json:"opened_at"`
	CloseAt      int64         `json:"close_at"`
	KilledAt     int64         `json:"killed_at"`
	SettledAt    int64         `json:"settled_at"`
	SlayerUserID int           `json:"slayer_user_id"`
	SlayerName   string        `gorm:"type:varchar(128)" json:"slayer_name"`
	SlayerDamage int64         `json:"slayer_damage"`
	SlayerSquad  GachaDocument `gorm:"not null" json:"-"`
	DawnAssists  GachaDocument `gorm:"not null" json:"-"`
}

type GachaWorldBossEntry struct {
	Day                 string        `gorm:"type:varchar(10);primaryKey;index:idx_gacha_wb_rank,priority:1;index:idx_gacha_wb_dawn,priority:1" json:"day"`
	UserID              int           `gorm:"primaryKey;autoIncrement:false" json:"user_id"`
	Name                string        `gorm:"type:varchar(128)" json:"name"`
	Attempts            int           `json:"attempts"`
	ManualRuns          int           `json:"manual_runs"`
	TotalDamage         int64         `gorm:"index:idx_gacha_wb_rank,priority:2" json:"total_damage"`
	BestDamage          int64         `json:"best_damage"`
	Power               int           `json:"power"`
	Squad               GachaDocument `gorm:"not null" json:"-"`
	ClaimedMilestones   GachaDocument `gorm:"not null" json:"-"`
	CelebrationClaimed  bool          `json:"celebration_claimed"`
	DawnAssistGranted   bool          `gorm:"index:idx_gacha_wb_dawn,priority:2" json:"dawn_assist_granted"`
	SlayerRewardGranted bool          `json:"slayer_reward_granted"`
	SettledRank         int           `json:"settled_rank"`
	SettledMailSent     bool          `json:"settled_mail_sent"`
	LastHitAt           int64         `gorm:"index:idx_gacha_wb_dawn,priority:3" json:"last_hit_at"`
	UpdatedAt           int64         `json:"updated_at"`
}

// A scored attempt has exactly one server-only audit row. The day and
// entry locks serialize the attempt number. A rollback also removes the row.
// Practice has an ordinary action receipt only and never enters the ranking.
type GachaWorldBossAudit struct {
	Day         string `gorm:"type:varchar(10);primaryKey"`
	UserID      int    `gorm:"primaryKey;autoIncrement:false"`
	Attempt     int    `gorm:"primaryKey;autoIncrement:false"`
	Level       int
	Phase       int
	StartHP     int64
	EndHP       int64
	Damage      int64
	TotalDamage int64
	BestBefore  int64
	Quick       bool
	Phantom     bool
	KillingBlow bool
	Power       int
	Squad       GachaDocument `gorm:"not null"`
	Rounds      int
	PeakHit     int64
	Stats       GachaDocument `gorm:"not null"`
	CreatedAt   int64
}

type GachaWorldBossRankRow struct {
	Rank        int      `json:"rank"`
	UserID      int      `json:"user_id"`
	Name        string   `json:"name"`
	TotalDamage int64    `json:"total_damage"`
	BestDamage  int64    `json:"best_damage"`
	SharePct    float64  `json:"share_pct"`
	Power       int      `json:"power"`
	Squad       []string `json:"squad"`
	IsSlayer    bool     `json:"is_slayer,omitempty"`
}

type GachaWorldBossSlayerSummary struct {
	Day      string   `json:"day"`
	UserID   int      `json:"user_id"`
	Name     string   `json:"name"`
	Damage   int64    `json:"damage"`
	KilledAt int64    `json:"killed_at"`
	Level    int      `json:"level"`
	Squad    []string `json:"squad"`
}

type GachaWorldBossMyView struct {
	Rank                int      `json:"rank"`
	Attempts            int      `json:"attempts"`
	MaxAttempts         int      `json:"max_attempts"`
	ManualRuns          int      `json:"manual_runs"`
	CanQuickChase       bool     `json:"can_quick_chase"`
	TotalDamage         int64    `json:"total_damage"`
	BestDamage          int64    `json:"best_damage"`
	SharePct            float64  `json:"share_pct"`
	Squad               []string `json:"squad"`
	ClaimedMilestones   []int    `json:"claimed_milestones"`
	CelebrationClaimed  bool     `json:"celebration_claimed"`
	CanClaimCelebration bool     `json:"can_claim_celebration"`
}

type GachaWorldBossView struct {
	Day               string                       `json:"day"`
	ServerNow         int64                        `json:"server_now"`
	Status            string                       `json:"status"`
	IsOpenWindow      bool                         `json:"is_open_window"`
	PhantomMode       bool                         `json:"phantom_mode"`
	OpenAt            int64                        `json:"open_at"`
	CloseAt           int64                        `json:"close_at"`
	SettlementAt      int64                        `json:"settlement_at"`
	Level             int                          `json:"level"`
	RewardBonusPct    int                          `json:"reward_bonus_pct"`
	MaxHP             int64                        `json:"max_hp"`
	CurrentHP         int64                        `json:"current_hp"`
	HpPercent         float64                      `json:"hp_percent"`
	Phase             int                          `json:"phase"`
	PhaseName         string                       `json:"phase_name"`
	FrenzyActive      bool                         `json:"frenzy_active"`
	TotalServerDamage int64                        `json:"total_server_damage"`
	Participants      int64                        `json:"participants"`
	Slayer            *GachaWorldBossSlayerSummary `json:"slayer,omitempty"`
	YesterdaySlayer   *GachaWorldBossSlayerSummary `json:"yesterday_slayer,omitempty"`
	Me                GachaWorldBossMyView         `json:"me"`
	Leaderboard       []GachaWorldBossRankRow      `json:"leaderboard"`
	Config            GachaWorldBossCatalog        `json:"config"`
	Save              *GachaGameState              `json:"save"`
	Revision          int64                        `json:"revision"`
}

type GachaWorldBossResult struct {
	Action       string                `json:"action"`
	Damage       int64                 `json:"damage,omitempty"`
	NewRecord    bool                  `json:"new_record,omitempty"`
	KillingBlow  bool                  `json:"killing_blow,omitempty"`
	DawnAssist   bool                  `json:"dawn_assist,omitempty"`
	Phantom      bool                  `json:"phantom,omitempty"`
	Practice     bool                  `json:"practice,omitempty"`
	Rewards      map[string]int        `json:"rewards,omitempty"`
	Keepsakes    []string              `json:"keepsakes,omitempty"`
	ClaimedTiers []int                 `json:"claimed_tiers,omitempty"`
	Replay       *GachaWorldBossReplay `json:"replay,omitempty"`
	View         *GachaWorldBossView   `json:"view,omitempty"`
}

func worldBossScheduleTimes(now time.Time) (string, time.Time, time.Time, time.Time) {
	day := gachaDay(now)
	base, _ := gachaCalendarDay(day)
	openAt := base.Add(time.Duration(gachaWorldBossCfg.Schedule.OpenHour) * time.Hour)
	closeAt := base.Add(time.Duration(gachaWorldBossCfg.Schedule.CloseHour) * time.Hour)
	settleAt := base.Add(time.Duration(gachaWorldBossCfg.Schedule.SettlementHour)*time.Hour + time.Duration(gachaWorldBossCfg.Schedule.SettlementMinute)*time.Minute)
	return day, openAt, closeAt, settleAt
}

func worldBossScaledMaxHP(level int) int64 {
	sc := gachaWorldBossCfg.Boss.DynamicTierScaling
	if level < sc.MinLevel {
		level = sc.MinLevel
	}
	if level > sc.MaxLevel {
		level = sc.MaxLevel
	}
	raw := float64(sc.BaseHpLv1) * math.Pow(sc.HpGrowthPerLevel, float64(level-1))
	hp := int64(math.Round(raw))
	if hp < sc.MinServerHp {
		hp = sc.MinServerHp
	}
	if hp > sc.MaxServerHp {
		hp = sc.MaxServerHp
	}
	return hp
}

func scaleWorldBossRewards(items map[string]int, level int) map[string]int {
	out := make(map[string]int, len(items))
	mult := 1.0 + float64(max(0, level-1))*gachaWorldBossCfg.Boss.DynamicTierScaling.RewardBonusPerLevel
	for id, amount := range items {
		if amount <= 0 {
			continue
		}
		if id == "stellar_core" || id == "weapon_core" || id == "gold_pouch" {
			out[id] = amount
			continue
		}
		out[id] = max(1, int(math.Round(float64(amount)*mult)))
	}
	return out
}

func ensureWorldBossDay(tx *gorm.DB, now time.Time, lock bool) (*GachaWorldBossDay, error) {
	dayStr, openAt, closeAt, _ := worldBossScheduleTimes(now)
	var day GachaWorldBossDay
	q := tx
	if lock {
		q = lockForUpdate(tx)
	}
	err := q.Where("day = ?", dayStr).Take(&day).Error
	if err == nil {
		return &day, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}

	level := 1
	var prev GachaWorldBossDay
	if prevErr := tx.Where("day < ?", dayStr).Order("day DESC").Take(&prev).Error; prevErr == nil {
		level = max(1, prev.Level)
		sc := gachaWorldBossCfg.Boss.DynamicTierScaling
		if prev.CurrentHP == 0 && prev.KilledAt > 0 && prev.OpenedAt > 0 {
			killHours := float64(prev.KilledAt-prev.OpenedAt) / 3600000.0
			if killHours <= float64(sc.FastKillHoursLevelUp) {
				level = min(sc.MaxLevel, level+1)
			}
		} else if prev.CurrentHP > 0 && prev.MaxHP > 0 && float64(prev.CurrentHP)/float64(prev.MaxHP) > 0.35 {
			level = max(sc.MinLevel, level-1)
		}
	}
	maxHP := worldBossScaledMaxHP(level)
	day = GachaWorldBossDay{
		Day:         dayStr,
		Level:       level,
		MaxHP:       maxHP,
		CurrentHP:   maxHP,
		Status:      "open",
		OpenedAt:    openAt.UnixMilli(),
		CloseAt:     closeAt.UnixMilli(),
		SlayerSquad: GachaDocument("[]"),
		DawnAssists: GachaDocument("[]"),
	}
	if createErr := tx.Create(&day).Error; createErr != nil {
		if lock {
			q = lockForUpdate(tx)
		} else {
			q = tx
		}
		if fetchErr := q.Where("day = ?", dayStr).Take(&day).Error; fetchErr != nil {
			return nil, createErr
		}
	}
	return &day, nil
}

func decodeStringSlice(doc GachaDocument) []string {
	var list []string
	if len(doc) > 0 {
		_ = common.Unmarshal([]byte(doc), &list)
	}
	if list == nil {
		return []string{}
	}
	return list
}

func decodeIntSlice(doc GachaDocument) []int {
	var list []int
	if len(doc) > 0 {
		_ = common.Unmarshal([]byte(doc), &list)
	}
	if list == nil {
		return []int{}
	}
	return list
}

func encodeGachaDoc(v any) GachaDocument {
	raw, err := common.Marshal(v)
	if err != nil {
		return GachaDocument("[]")
	}
	return GachaDocument(raw)
}

func worldBossSquadForState(state *GachaGameState) []string {
	if state == nil {
		return []string{}
	}
	if ids, ok := state.ModeSquads["world_boss"]; ok && len(ids) > 0 {
		valid := make([]string, 0, len(ids))
		for _, id := range ids {
			if gachaCardOwned(state.Girls[id]) && gachaGirl(id) != nil && !slices.Contains(valid, id) {
				valid = append(valid, id)
			}
		}
		if len(valid) > 0 {
			return valid
		}
	}
	return slices.Clone(state.Squad)
}

func buildWorldBossView(tx *gorm.DB, userID int, state *GachaGameState, revision int64, now time.Time) (*GachaWorldBossView, error) {
	return buildWorldBossViewMode(tx, userID, state, revision, now, false)
}

func loadWorldBossBoardCached(db *gorm.DB, dayStr string) (gachaWorldBossBoardSnapshot, error) {
	return gachaWorldBossBoardCache.GetOrLoad(db, "wb:"+dayStr, gachaWorldBossBoardCacheTTL, func() (gachaWorldBossBoardSnapshot, error) {
		var snap gachaWorldBossBoardSnapshot
		if err := db.Where("day = ? AND total_damage > 0", dayStr).
			Order("total_damage DESC, last_hit_at ASC, user_id ASC").
			Limit(100).Find(&snap.Entries).Error; err != nil {
			return snap, err
		}
		_ = db.Model(&GachaWorldBossEntry{}).Where("day = ? AND total_damage > 0", dayStr).Count(&snap.Participants).Error
		return snap, nil
	})
}

func buildWorldBossViewMode(tx *gorm.DB, userID int, state *GachaGameState, revision int64, now time.Time, useBoardCache bool) (*GachaWorldBossView, error) {
	day, err := ensureWorldBossDay(tx, now, false)
	if err != nil {
		return nil, err
	}
	_, openAt, closeAt, settleAt := worldBossScheduleTimes(now)
	isOpen := !now.Before(openAt) && now.Before(closeAt)
	phantom := day.CurrentHP <= 0
	hpPct := 0.0
	if day.MaxHP > 0 {
		hpPct = math.Max(0, math.Min(100, float64(day.CurrentHP)*100.0/float64(day.MaxHP)))
	}
	phase := wbPhaseForPercent(hpPct)

	var entries []GachaWorldBossEntry
	var participants int64
	if useBoardCache {
		snap, err := loadWorldBossBoardCached(tx, day.Day)
		if err != nil {
			return nil, err
		}
		entries = slices.Clone(snap.Entries)
		participants = snap.Participants
	} else {
		if err := tx.Where("day = ? AND total_damage > 0", day.Day).
			Order("total_damage DESC, last_hit_at ASC, user_id ASC").
			Limit(100).Find(&entries).Error; err != nil {
			return nil, err
		}
		_ = tx.Model(&GachaWorldBossEntry{}).Where("day = ? AND total_damage > 0", day.Day).Count(&participants).Error
	}

	denom := float64(max(int64(1), day.TotalDamage))
	if day.MaxHP > day.TotalDamage {
		denom = float64(day.MaxHP)
	}
	board := make([]GachaWorldBossRankRow, 0, len(entries))
	myRank := 0
	for idx, entry := range entries {
		rank := idx + 1
		if entry.UserID == userID {
			myRank = rank
		}
		board = append(board, GachaWorldBossRankRow{
			Rank:        rank,
			UserID:      entry.UserID,
			Name:        entry.Name,
			TotalDamage: entry.TotalDamage,
			BestDamage:  entry.BestDamage,
			SharePct:    math.Round(float64(entry.TotalDamage)*10000.0/denom) / 100.0,
			Power:       entry.Power,
			Squad:       decodeStringSlice(entry.Squad),
			IsSlayer:    day.SlayerUserID > 0 && entry.UserID == day.SlayerUserID,
		})
	}

	var mine GachaWorldBossEntry
	hasMine := tx.Where("day = ? AND user_id = ?", day.Day, userID).Take(&mine).Error == nil
	if hasMine && mine.TotalDamage > 0 && myRank == 0 {
		var higher int64
		_ = tx.Model(&GachaWorldBossEntry{}).Where(
			"day = ? AND (total_damage > ? OR (total_damage = ? AND (last_hit_at < ? OR (last_hit_at = ? AND user_id < ?))))",
			day.Day, mine.TotalDamage, mine.TotalDamage, mine.LastHitAt, mine.LastHitAt, mine.UserID,
		).Count(&higher).Error
		myRank = int(higher) + 1
	}

	mySquad := worldBossSquadForState(state)
	claimed := decodeIntSlice(mine.ClaimedMilestones)
	myView := GachaWorldBossMyView{
		Rank:                myRank,
		Attempts:            mine.Attempts,
		MaxAttempts:         gachaWorldBossCfg.Schedule.DailyFreeAttempts,
		ManualRuns:          mine.ManualRuns,
		CanQuickChase:       mine.ManualRuns >= gachaWorldBossCfg.Schedule.QuickChaseUnlockAfterManualRuns && mine.Attempts < gachaWorldBossCfg.Schedule.DailyFreeAttempts && mine.BestDamage > 0,
		TotalDamage:         mine.TotalDamage,
		BestDamage:          mine.BestDamage,
		SharePct:            math.Round(float64(mine.TotalDamage)*10000.0/denom) / 100.0,
		Squad:               mySquad,
		ClaimedMilestones:   claimed,
		CelebrationClaimed:  mine.CelebrationClaimed,
		CanClaimCelebration: day.CurrentHP == 0 && !mine.CelebrationClaimed,
	}

	var slayer *GachaWorldBossSlayerSummary
	if day.SlayerUserID > 0 {
		slayer = &GachaWorldBossSlayerSummary{
			Day:      day.Day,
			UserID:   day.SlayerUserID,
			Name:     day.SlayerName,
			Damage:   day.SlayerDamage,
			KilledAt: day.KilledAt,
			Level:    day.Level,
			Squad:    decodeStringSlice(day.SlayerSquad),
		}
	}
	var yesterday *GachaWorldBossSlayerSummary
	var prev GachaWorldBossDay
	if tx.Where("day < ? AND slayer_user_id > 0", day.Day).Order("day DESC").Take(&prev).Error == nil {
		yesterday = &GachaWorldBossSlayerSummary{
			Day:      prev.Day,
			UserID:   prev.SlayerUserID,
			Name:     prev.SlayerName,
			Damage:   prev.SlayerDamage,
			KilledAt: prev.KilledAt,
			Level:    prev.Level,
			Squad:    decodeStringSlice(prev.SlayerSquad),
		}
	}

	status := day.Status
	if !isOpen && status == "open" {
		status = "closed"
	}
	return &GachaWorldBossView{
		Day:               day.Day,
		ServerNow:         now.UnixMilli(),
		Status:            status,
		IsOpenWindow:      isOpen,
		PhantomMode:       phantom,
		OpenAt:            openAt.UnixMilli(),
		CloseAt:           closeAt.UnixMilli(),
		SettlementAt:      settleAt.UnixMilli(),
		Level:             day.Level,
		RewardBonusPct:    max(0, (day.Level-1)*int(math.Round(gachaWorldBossCfg.Boss.DynamicTierScaling.RewardBonusPerLevel*100))),
		MaxHP:             day.MaxHP,
		CurrentHP:         day.CurrentHP,
		HpPercent:         math.Round(hpPct*100) / 100,
		Phase:             phase.Phase,
		PhaseName:         phase.Name,
		FrenzyActive:      !phantom && hpPct <= float64(gachaWorldBossCfg.Boss.FrenzyHpPercent),
		TotalServerDamage: day.TotalDamage,
		Participants:      participants,
		Slayer:            slayer,
		YesterdaySlayer:   yesterday,
		Me:                myView,
		Leaderboard:       board,
		Config:            gachaWorldBossCfg,
		Save:              state,
		Revision:          revision,
	}, nil
}

func GetGachaWorldBoss(userID int, now time.Time) (*GachaWorldBossView, error) {
	dayStr, _, _, _ := worldBossScheduleTimes(now)
	var existingDay GachaWorldBossDay
	if err := DB.Select("day").Where("day = ?", dayStr).Take(&existingDay).Error; err == nil {
		player, state, dirty, needsInit, err := loadGachaPlayerReadOnly(DB, userID, now)
		if err != nil {
			return nil, err
		}
		if !dirty && !needsInit {
			if !captainCanUse(state, "worldboss") {
				return nil, ErrGachaCultivationLocked
			}
			return buildWorldBossViewMode(DB, userID, state, player.Revision, now, true)
		}
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	var view *GachaWorldBossView
	err := gachaTransaction(func(tx *gorm.DB) error {
		player, state, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		if !captainCanUse(state, "worldboss") {
			return ErrGachaCultivationLocked
		}
		view, err = buildWorldBossView(tx, userID, state, player.Revision, now)
		return err
	})
	return view, err
}

func isGachaWorldBossAction(action string) bool {
	return strings.HasPrefix(action, "world_boss_")
}

func validateGachaWorldBossIntent(intent GachaActionIntent) error {
	if intent.GirlID != nil || intent.ItemID != nil || intent.Enabled != nil || intent.Materials != nil || intent.Config != nil || intent.OpponentID != nil || intent.StakeE != nil || intent.QueueID != nil || intent.RoomID != nil {
		return ErrGachaIntent
	}
	switch intent.Action {
	case "world_boss_squad":
		if intent.Squad == nil || len(*intent.Squad) < 1 || len(*intent.Squad) > GachaSquadLimit || intent.Count != nil || intent.Choice != nil {
			return ErrGachaIntent
		}
		for i, id := range *intent.Squad {
			if gachaGirl(id) == nil || slices.Contains((*intent.Squad)[:i], id) {
				return ErrGachaIntent
			}
		}
		return nil
	case "world_boss_challenge", "world_boss_practice", "world_boss_quick_chase", "world_boss_celebration":
		if intent.Squad != nil || intent.Count != nil || intent.Choice != nil {
			return ErrGachaIntent
		}
		return nil
	case "world_boss_milestone":
		if intent.Squad != nil || intent.Choice != nil {
			return ErrGachaIntent
		}
		if intent.Count != nil && (*intent.Count < 0 || *intent.Count > len(gachaWorldBossCfg.Rewards.DailyDamageMilestones)) {
			return ErrGachaIntent
		}
		return nil
	default:
		return ErrGachaIntent
	}
}

func loadOrCreateWorldBossEntry(tx *gorm.DB, dayStr string, userID int, name string, squad []string, now time.Time) (*GachaWorldBossEntry, error) {
	var entry GachaWorldBossEntry
	err := lockForUpdate(tx).Where("day = ? AND user_id = ?", dayStr, userID).Take(&entry).Error
	if err == nil {
		if name != "" {
			entry.Name = name
		}
		return &entry, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	entry = GachaWorldBossEntry{
		Day:               dayStr,
		UserID:            userID,
		Name:              name,
		Squad:             encodeGachaDoc(squad),
		ClaimedMilestones: GachaDocument("[]"),
		UpdatedAt:         now.UnixMilli(),
	}
	if createErr := tx.Create(&entry).Error; createErr != nil {
		if fetchErr := lockForUpdate(tx).Where("day = ? AND user_id = ?", dayStr, userID).Take(&entry).Error; fetchErr != nil {
			return nil, createErr
		}
	}
	return &entry, nil
}

func worldBossDisplayName(tx *gorm.DB, userID int) string {
	var user User
	if err := tx.Select("username", "display_name").First(&user, userID).Error; err == nil {
		if strings.TrimSpace(user.DisplayName) != "" {
			return strings.TrimSpace(user.DisplayName)
		}
		if strings.TrimSpace(user.Username) != "" {
			return strings.TrimSpace(user.Username)
		}
	}
	return fmt.Sprintf("星海舰长 #%d", userID)
}

func mergeWorldBossRewardMap(dst, src map[string]int) {
	for k, v := range src {
		if v > 0 {
			dst[k] += v
		}
	}
}

func applyGachaWorldBossAction(tx *gorm.DB, userID int, state *GachaGameState, intent GachaActionIntent, result *GachaActionResult, now time.Time) error {
	switch intent.Action {
	case "world_boss_squad":
		for _, id := range *intent.Squad {
			if !gachaCardOwned(state.Girls[id]) {
				return ErrGachaTeam
			}
		}
		if state.ModeSquads == nil {
			state.ModeSquads = map[string][]string{}
		}
		state.ModeSquads["world_boss"] = slices.Clone(*intent.Squad)
		view, err := buildWorldBossView(tx, userID, state, 0, now)
		if err != nil {
			return err
		}
		result.WorldBoss = &GachaWorldBossResult{Action: intent.Action, View: view}
		return nil

	case "world_boss_practice":
		day, err := ensureWorldBossDay(tx, now, false)
		if err != nil {
			return err
		}
		squad := worldBossSquadForState(state)
		replay, err := simulateGachaWorldBoss(state, squad, day.Level, day.CurrentHP, day.MaxHP, true, day.CurrentHP <= 0)
		if err != nil {
			return err
		}
		view, err := buildWorldBossView(tx, userID, state, 0, now)
		if err != nil {
			return err
		}
		result.WorldBoss = &GachaWorldBossResult{
			Action:   intent.Action,
			Damage:   replay.TotalDamage,
			Practice: true,
			Phantom:  day.CurrentHP <= 0,
			Replay:   replay,
			View:     view,
		}
		return nil

	case "world_boss_challenge", "world_boss_quick_chase":
		_, openAt, closeAt, _ := worldBossScheduleTimes(now)
		if now.Before(openAt) || !now.Before(closeAt) {
			return ErrGachaWorldBossClosed
		}
		day, err := ensureWorldBossDay(tx, now, true)
		if err != nil {
			return err
		}
		squad := worldBossSquadForState(state)
		if len(squad) == 0 {
			return ErrGachaTeam
		}
		name := worldBossDisplayName(tx, userID)
		entry, err := loadOrCreateWorldBossEntry(tx, day.Day, userID, name, squad, now)
		if err != nil {
			return err
		}
		if entry.Attempts >= gachaWorldBossCfg.Schedule.DailyFreeAttempts {
			return ErrGachaWorldBossLimit
		}
		isQuick := intent.Action == "world_boss_quick_chase"
		if isQuick && (entry.ManualRuns < gachaWorldBossCfg.Schedule.QuickChaseUnlockAfterManualRuns || entry.BestDamage <= 0) {
			return ErrGachaWorldBoss
		}

		phantom := day.CurrentHP <= 0
		var replay *GachaWorldBossReplay
		var dealt int64
		if isQuick {
			dealt = max(int64(1), int64(math.Round(float64(entry.BestDamage)*gachaWorldBossCfg.Schedule.QuickChaseDamageRatio)))
		} else {
			replay, err = simulateGachaWorldBoss(state, squad, day.Level, day.CurrentHP, day.MaxHP, false, phantom)
			if err != nil {
				return err
			}
			dealt = replay.TotalDamage
		}

		// A quick chase is derived from the best manual run, even if the
		// player subsequently changed their formation or equipment.
		audit := GachaWorldBossAudit{
			Day: day.Day, UserID: userID, Attempt: entry.Attempts + 1, Level: day.Level,
			StartHP: day.CurrentHP, Damage: dealt, BestBefore: entry.BestDamage,
			Quick: isQuick, Phantom: phantom, CreatedAt: now.UnixMilli(),
			Squad: entry.Squad, Power: entry.Power, Stats: GachaDocument("null"),
		}
		if replay != nil {
			clone := *state
			clone.Squad = slices.Clone(squad)
			audit.Power, err = GachaSquadPower(&clone)
			if err != nil {
				return err
			}
			audit.Squad = encodeGachaDoc(squad)
			audit.Phase, audit.Rounds, audit.PeakHit = replay.Boss.Phase, replay.RoundsPlayed, replay.PeakHit
			data, err := common.Marshal(replay.Stats)
			if err != nil {
				return err
			}
			audit.Stats = GachaDocument(data)
		}
		newRecord := !isQuick && dealt > entry.BestDamage
		if newRecord {
			entry.BestDamage, entry.Squad, entry.Power = dealt, audit.Squad, audit.Power
		}
		entry.Attempts++
		if !isQuick {
			entry.ManualRuns++
		}
		entry.TotalDamage += dealt
		entry.LastHitAt = now.UnixMilli()
		entry.UpdatedAt = now.UnixMilli()
		day.TotalDamage += dealt

		granted := map[string]int{}
		mergeWorldBossRewardMap(granted, gachaWorldBossCfg.Rewards.PerAttempt)
		keepsakes := []string{}
		killingBlow := false

		if !phantom && day.CurrentHP > 0 {
			if dealt >= day.CurrentHP {
				day.CurrentHP = 0
				day.Status = "defeated"
				day.KilledAt = now.UnixMilli()
				day.SlayerUserID = userID
				day.SlayerName = name
				day.SlayerDamage = dealt
				day.SlayerSquad = audit.Squad
				killingBlow = true
				entry.SlayerRewardGranted = true
				if replay != nil {
					replay.KillingBlow = true
					replay.Boss.ServerEndHP = 0
				}
				mergeWorldBossRewardMap(granted, gachaWorldBossCfg.Rewards.KillingBlowBonus.Items)
				for _, ks := range gachaWorldBossCfg.Rewards.KillingBlowBonus.FirstKillKeepsakes {
					if state.Mats == nil {
						state.Mats = map[string]int{}
					}
					if state.Mats[ks] <= 0 {
						state.Mats[ks] = 1
						keepsakes = append(keepsakes, ks)
					}
				}
				// Grant Dawn Assist mail to recent participants within 60s before kill
				windowMs := int64(gachaWorldBossCfg.Rewards.DawnAssistBonus.WindowSecondsBeforeKill) * 1000
				if windowMs > 0 {
					var recent []GachaWorldBossEntry
					if err := tx.Where("day = ? AND user_id <> ? AND last_hit_at >= ? AND dawn_assist_granted = ?",
						day.Day, userID, now.UnixMilli()-windowMs, false).Find(&recent).Error; err != nil {
						return err
					}
					assistIDs := make([]int, 0, len(recent))
					for _, other := range recent {
						assistIDs = append(assistIDs, other.UserID)
						other.DawnAssistGranted = true
						if err := tx.Save(&other).Error; err != nil {
							return err
						}
						if err := sendWorldBossMailToUser(tx, other.UserID, "wb_dawn_"+day.Day, "世界首领 · 破晓协击礼",
							fmt.Sprintf("您在「%s」被绝杀前 60 秒内协同冲锋，特奉上破晓协击奖励！", gachaWorldBossCfg.Boss.Name),
							gachaWorldBossCfg.Rewards.DawnAssistBonus.Items, now); err != nil {
							return err
						}
					}
					day.DawnAssists = encodeGachaDoc(assistIDs)
				}
			} else {
				day.CurrentHP -= dealt
			}
		}

		audit.EndHP, audit.TotalDamage, audit.KillingBlow = day.CurrentHP, entry.TotalDamage, killingBlow
		if err := tx.Create(&audit).Error; err != nil {
			return err
		}
		if err := tx.Save(day).Error; err != nil {
			return err
		}
		if err := tx.Save(entry).Error; err != nil {
			return err
		}
		if err := grantGachaDirectResources(state, granted, result, now); err != nil {
			return err
		}
		view, err := buildWorldBossView(tx, userID, state, 0, now)
		if err != nil {
			return err
		}
		result.WorldBoss = &GachaWorldBossResult{
			Action:      intent.Action,
			Damage:      dealt,
			NewRecord:   newRecord,
			KillingBlow: killingBlow,
			Phantom:     phantom,
			Rewards:     granted,
			Keepsakes:   keepsakes,
			Replay:      replay,
			View:        view,
		}
		return nil

	case "world_boss_milestone":
		day, err := ensureWorldBossDay(tx, now, false)
		if err != nil {
			return err
		}
		var entry GachaWorldBossEntry
		if err := lockForUpdate(tx).Where("day = ? AND user_id = ?", day.Day, userID).Take(&entry).Error; err != nil {
			return ErrGachaWorldBoss
		}
		claimed := decodeIntSlice(entry.ClaimedMilestones)
		wantTier := 0
		if intent.Count != nil {
			wantTier = *intent.Count
		}
		granted := map[string]int{}
		newlyClaimed := []int{}
		for _, ms := range gachaWorldBossCfg.Rewards.DailyDamageMilestones {
			if wantTier > 0 && ms.Tier != wantTier {
				continue
			}
			if entry.TotalDamage < ms.Damage || slices.Contains(claimed, ms.Tier) {
				continue
			}
			claimed = append(claimed, ms.Tier)
			newlyClaimed = append(newlyClaimed, ms.Tier)
			mergeWorldBossRewardMap(granted, ms.Items)
		}
		if len(newlyClaimed) == 0 {
			return ErrGachaWorldBoss
		}
		slices.Sort(claimed)
		entry.ClaimedMilestones = encodeGachaDoc(claimed)
		entry.UpdatedAt = now.UnixMilli()
		if err := tx.Save(&entry).Error; err != nil {
			return err
		}
		if err := grantGachaDirectResources(state, granted, result, now); err != nil {
			return err
		}
		view, err := buildWorldBossView(tx, userID, state, 0, now)
		if err != nil {
			return err
		}
		result.WorldBoss = &GachaWorldBossResult{
			Action:       intent.Action,
			Rewards:      granted,
			ClaimedTiers: newlyClaimed,
			View:         view,
		}
		return nil

	case "world_boss_celebration":
		day, err := ensureWorldBossDay(tx, now, false)
		if err != nil {
			return err
		}
		if day.CurrentHP > 0 {
			return ErrGachaWorldBoss
		}
		squad := worldBossSquadForState(state)
		entry, err := loadOrCreateWorldBossEntry(tx, day.Day, userID, worldBossDisplayName(tx, userID), squad, now)
		if err != nil {
			return err
		}
		if entry.CelebrationClaimed {
			return ErrGachaWorldBoss
		}
		entry.CelebrationClaimed = true
		entry.UpdatedAt = now.UnixMilli()
		if err := tx.Save(entry).Error; err != nil {
			return err
		}
		granted := scaleWorldBossRewards(gachaWorldBossCfg.Rewards.ServerKillCelebrationBonus.Items, day.Level)
		if err := grantGachaDirectResources(state, granted, result, now); err != nil {
			return err
		}
		view, err := buildWorldBossView(tx, userID, state, 0, now)
		if err != nil {
			return err
		}
		result.WorldBoss = &GachaWorldBossResult{
			Action:  intent.Action,
			Rewards: granted,
			View:    view,
		}
		return nil
	}
	return ErrGachaIntent
}

func worldBossRankTierFor(rank int) *GachaWorldBossRankTierCfg {
	for i := range gachaWorldBossCfg.Rewards.DailyRankTiers {
		tier := &gachaWorldBossCfg.Rewards.DailyRankTiers[i]
		if rank >= tier.From && rank <= tier.To {
			return tier
		}
	}
	return nil
}

func sendWorldBossMailToUser(tx *gorm.DB, userID int, mailID, title, body string, items map[string]int, now time.Time) error {
	player, state, err := loadGachaPlayer(tx, userID, now)
	if err != nil {
		return err
	}
	if err := sendGachaMail(state, mailID, title, body, items, 0, now); err != nil {
		return err
	}
	return storeGachaPlayer(tx, player, state, now)
}

// SettleGachaWorldBoss settles daily rankings after 23:05 Asia/Shanghai and dispatches rank mails.
func SettleGachaWorldBoss(ctx context.Context, now time.Time) error {
	if ctx != nil && ctx.Err() != nil {
		return ctx.Err()
	}
	dayStr, _, _, settleAt := worldBossScheduleTimes(now)
	if now.Before(settleAt) {
		return nil
	}
	err := gachaTransaction(func(tx *gorm.DB) error {
		var day GachaWorldBossDay
		err := lockForUpdate(tx).Where("day = ?", dayStr).Take(&day).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		if day.Status == "settled" {
			return nil
		}
		var entries []GachaWorldBossEntry
		if err := tx.Where("day = ? AND total_damage > 0", day.Day).
			Order("total_damage DESC, last_hit_at ASC, user_id ASC").
			Find(&entries).Error; err != nil {
			return err
		}
		for idx := range entries {
			entry := &entries[idx]
			rank := idx + 1
			entry.SettledRank = rank
			if !entry.SettledMailSent {
				if tier := worldBossRankTierFor(rank); tier != nil {
					rewardItems := scaleWorldBossRewards(tier.Items, day.Level)
					title := fmt.Sprintf("葬星讨伐 · 每日伤害排名第 %d 名", rank)
					body := fmt.Sprintf("您今日在「%s（灾厄 Lv.%d）」讨伐中累计造成 %d 点伤害，位列全服第 %d 名（%s），请查收排名奖励！",
						gachaWorldBossCfg.Boss.Name, day.Level, entry.TotalDamage, rank, tier.Label)
					if err := sendWorldBossMailToUser(tx, entry.UserID, "wb_rank_"+day.Day, title, body, rewardItems, now); err != nil {
						return err
					}
				}
				entry.SettledMailSent = true
			}
			if err := tx.Save(entry).Error; err != nil {
				return err
			}
		}
		day.Status = "settled"
		day.SettledAt = now.UnixMilli()
		return tx.Save(&day).Error
	})
	if err == nil {
		InvalidateGachaWorldBossBoardCache()
	}
	return err
}
