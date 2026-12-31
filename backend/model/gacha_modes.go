package model

import (
	"bytes"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

var (
	ErrGachaMode         = errors.New("game mode is unavailable")
	ErrGachaModeLimit    = errors.New("weekly challenge limit reached")
	ErrGachaTalentLocked = errors.New("role awakening requires twelve stars")
	ErrGachaTalentPath   = errors.New("role awakening path or rank unavailable")
	ErrGachaGuild        = errors.New("guild is unavailable")
	ErrGachaGuildLimit   = errors.New("guild action limit reached")
	ErrGachaGuildRequest = errors.New("guild application changed")
)

const (
	gachaExpeditionFloors = 10
	gachaGuildMemberLimit = 10
)

type GachaActivityPayouts struct {
	FestivalAlbum       map[int]map[string]int `json:"festival_album"`
	CaravanGold         int                    `json:"caravan_gold"`
	BossGold            int                    `json:"boss_gold"`
	DualGold            int                    `json:"dual_gold"`
	ExpeditionGold      [2]int                 `json:"expedition_gold"`
	ExpeditionGoldStep  int                    `json:"expedition_gold_step"`
	ExpeditionTokens    [2]int                 `json:"expedition_tokens"`
	ExpeditionTokenStep int                    `json:"expedition_token_step"`
}

type GachaExpeditionState struct {
	Week  string `json:"week"`
	Floor int    `json:"floor"`
	Best  int    `json:"best"`
	Route string `json:"route,omitempty"`
}

type GachaWeeklyBossState struct {
	Week       string `json:"week"`
	Element    string `json:"element"`
	Attempts   int    `json:"attempts"`
	BestDamage int    `json:"best_damage"`
	Cleared    bool   `json:"cleared"`
	Mechanic   string `json:"mechanic,omitempty"`
}

type GachaGuildRequest struct {
	ID   string `json:"id"`
	Code string `json:"code"`
	Name string `json:"name"`
}

type GachaGuildApplicant struct {
	ID     string `json:"id"`
	UserID int    `json:"user_id"`
	Name   string `json:"name"`
}

type GachaGuildMember struct {
	*GachaGuildMemberStats
	LastSeenAt int64  `json:"last_seen_at,omitempty"`
	Online     bool   `json:"online"`
	UserID     int    `json:"user_id"`
	Name       string `json:"name"`
	Role       string `json:"role,omitempty"`
	CanKick    bool   `json:"can_kick,omitempty"`
}

// Populated only on the public roster projection, never stored on the founder.
type GachaGuildMemberStats struct {
	Level        int    `json:"level"`
	Power        int    `json:"power"`
	Contribution int    `json:"contribution"`
	PortraitID   string `json:"portrait_id,omitempty"`
}

// The guild row owns the roster and boss. The current leader keeps a snapshot.
// The invite code stays with the guild across changes of leadership.
type GachaGuildState struct {
	LastHandoverAt   int64                                      `json:"last_handover_at,omitempty"`
	ManualApproval   bool                                       `json:"manual_approval,omitempty"`
	Applicants       []GachaGuildApplicant                      `json:"applicants,omitempty"`
	Notice           *GachaGuildNotice                          `json:"notice,omitempty"`
	XP               int                                        `json:"xp,omitempty"`
	GrowthVersion    int                                        `json:"growth_version,omitempty"`
	GrowthRepair     *GachaGuildGrowthRepair                    `json:"growth_repair,omitempty"`
	Missions         *GachaGuildMissions                        `json:"missions,omitempty"`
	RaidVersion      int                                        `json:"raid_version,omitempty"`
	RaidCleared      int                                        `json:"raid_cleared,omitempty"`
	RaidHP           map[int]int                                `json:"raid_hp,omitempty"`
	RaidDamage       map[int]map[int]GachaGuildRaidContribution `json:"raid_damage,omitempty"`
	Code             string                                     `json:"code"`
	Name             string                                     `json:"name"`
	LeaderID         int                                        `json:"leader_id"`
	Members          []GachaGuildMember                         `json:"members,omitempty"`
	Week             string                                     `json:"week"`
	BossHP           int                                        `json:"boss_hp"`
	BossMaxHP        int                                        `json:"boss_max_hp"`
	TotalDamage      int                                        `json:"total_damage"`
	ContributionWeek string                                     `json:"contribution_week"`
	MyDamage         int                                        `json:"my_damage"`
	Listed           bool                                       `json:"listed,omitempty"`
	Cargo            [3]int                                     `json:"cargo,omitempty"`
	MyCargo          int                                        `json:"my_cargo,omitempty"`
	TreeScore        int                                        `json:"tree_score,omitempty"`
}

type GachaGuildView struct {
	ManualApproval    bool                    `json:"manual_approval"`
	CanReview         bool                    `json:"can_review"`
	Applicants        []GachaGuildApplicant   `json:"applicants,omitempty"`
	Notice            *GachaGuildNotice       `json:"notice,omitempty"`
	ServerNow         int64                   `json:"server_now"`
	Level             int                     `json:"level"`
	XP                int                     `json:"xp"`
	NextXP            int                     `json:"next_xp"`
	MemberLimit       int                     `json:"member_limit"`
	Role              string                  `json:"role"`
	CanManage         bool                    `json:"can_manage"`
	CanAssign         bool                    `json:"can_assign"`
	Activity          *GachaGuildActivityView `json:"activity,omitempty"`
	Coins             int                     `json:"coins"`
	AttemptsToday     int                     `json:"attempts_today"`
	AttemptLimit      int                     `json:"attempt_limit"`
	RaidStages        []GachaGuildRaidView    `json:"raid_stages"`
	RaidDamageRanking *GachaGuildRaidRanking  `json:"raid_damage_ranking"`
	Shop              []GachaGuildShopItem    `json:"shop"`
	Code              string                  `json:"code"`
	Name              string                  `json:"name"`
	LeaderID          int                     `json:"leader_id"`
	Members           []GachaGuildMember      `json:"members"`
	BossWeek          string                  `json:"boss_week"`
	BossHP            int                     `json:"boss_hp"`
	BossMaxHP         int                     `json:"boss_max_hp"`
	TotalDamage       int                     `json:"total_damage"`
	MyDamage          int                     `json:"my_damage"`
	AttackedToday     bool                    `json:"attacked_today"`
	CanClaim          bool                    `json:"can_claim"`
	RewardClaimed     bool                    `json:"reward_claimed"`
	BossElement       string                  `json:"boss_element"`
	Listed            bool                    `json:"listed"`
	Harbor            GachaFleetHarbor        `json:"harbor"`
}

func gachaWeekKey(now time.Time) string {
	year, week := now.In(gameZone).ISOWeek()
	return fmt.Sprintf("%04d-W%02d", year, week)
}

func validGachaWeek(week string) bool {
	if len(week) != 8 || week[4:6] != "-W" {
		return false
	}
	year, err := strconv.Atoi(week[:4])
	if err != nil || year < 2000 || year > 9999 {
		return false
	}
	number, err := strconv.Atoi(week[6:])
	if err != nil || number < 1 || number > 53 {
		return false
	}
	_, lastWeek := time.Date(year, time.December, 28, 0, 0, 0, 0, gameZone).ISOWeek()
	return number <= lastWeek
}

func weeklyBossElement(week string) string {
	elements := [...]string{"fire", "plant", "water", "star", "dark", "time"}
	number, _ := strconv.Atoi(week[6:])
	return elements[(max(1, number)-1)%len(elements)]
}

func weeklyBossMechanic(week string) string {
	return map[string]string{"fire": "fury", "plant": "regrowth", "water": "barrier", "star": "reflection", "dark": "venom", "time": "silence"}[weeklyBossElement(week)]
}

func resetGachaWeeklyModes(state *GachaGameState, now time.Time) {
	week := gachaWeekKey(now)
	if state.Expedition.Week != week {
		state.Expedition = GachaExpeditionState{Week: week, Floor: 1}
	}
	if state.WeeklyBoss.Week != week {
		state.WeeklyBoss = GachaWeeklyBossState{Week: week}
	}
	state.WeeklyBoss.Element = weeklyBossElement(week)
	state.WeeklyBoss.Mechanic = weeklyBossMechanic(week)
	if state.Guild != nil && state.Guild.ContributionWeek != week {
		state.Guild.ContributionWeek, state.Guild.MyDamage = week, 0
		state.Guild.MyCargo = 0
	}
}

func specialGachaStage(stageID string, state *GachaGameState, now time.Time) (*GachaStage, GachaRunSnapshot, error) {
	resetGachaWeeklyModes(state, now)
	snapshot := GachaRunSnapshot{Version: 1, Mode: stageID, Week: gachaWeekKey(now)}
	switch stageID {
	case "expedition":
		if state.Expedition.Floor < 1 || state.Expedition.Floor > gachaExpeditionFloors ||
			!slices.Contains([]string{"assault", "bastion", "fortune"}, state.Expedition.Route) {
			return nil, snapshot, ErrGachaMode
		}
		snapshot.Floor, snapshot.Route = state.Expedition.Floor, state.Expedition.Route
	case "weekly_boss":
		if state.WeeklyBoss.Attempts >= 3 || state.WeeklyBoss.Cleared {
			return nil, snapshot, ErrGachaModeLimit
		}
	default:
		return nil, snapshot, ErrGachaStage
	}
	stage, err := specialGachaStageFromSnapshot(snapshot, stageID)
	return stage, snapshot, err
}

func specialGachaStageFromSnapshot(snapshot GachaRunSnapshot, stageID string) (*GachaStage, error) {
	if !validGachaWeek(snapshot.Week) || snapshot.Mode != stageID {
		return nil, ErrGachaRunState
	}
	if isGachaProgressionStage(stageID) {
		stage := snapshot.ProgressionStage
		if snapshot.ProgressionVersion < 1 || stage == nil || stage.ID != stageID || stage.Exp < 0 || stage.Exp > 10_000 || stage.Cost < 0 || stage.Cost > 24 ||
			stage.TokenRange != [2]int{} || stage.Gold != [2]int{} || stage.Mat != [2]int{} {
			return nil, ErrGachaRunState
		}
		return stage, nil
	}
	switch snapshot.Mode {
	case "expedition":
		floor := snapshot.Floor
		if floor < 1 || floor > gachaExpeditionFloors || !slices.Contains([]string{"assault", "bastion", "fortune"}, snapshot.Route) {
			return nil, ErrGachaRunState
		}
		payout := gachaCatalog.ActivityPayouts
		stage := &GachaStage{ID: stageID, Name: fmt.Sprintf("星穹远征 · 第 %d 层", floor), Img: "assets/d06-observatory.webp", Cost: 12 + floor,
			EnemyLv: 10 + floor*3, Waves: 1, EnemyCount: 2 + floor/4, StarRound: 4 + floor, Exp: 20 + floor*10,
			HasBoss: floor%5 == 0, TokenRange: [2]int{payout.ExpeditionTokens[0] + floor*payout.ExpeditionTokenStep, payout.ExpeditionTokens[1] + floor*payout.ExpeditionTokenStep}, Gold: [2]int{payout.ExpeditionGold[0] + floor*payout.ExpeditionGoldStep, payout.ExpeditionGold[1] + floor*payout.ExpeditionGoldStep}, Mat: [2]int{1, 2}, MatKey: "mat_r"}
		if floor >= 4 && floor <= 6 {
			stage.MatKey = "mat_sr"
		} else if floor >= 7 {
			stage.MatKey = "mat_ssr"
		}
		if stage.HasBoss {
			stage.EnemyCount, stage.BossName, stage.BossElem = 1, "星穹守关者", weeklyBossElement(snapshot.Week)
			stage.BossHPM, stage.BossAtkM = 1+float64(floor)*0.12, 1+float64(floor)*0.04
		}
		return stage, nil
	case "weekly_boss":
		if snapshot.Floor != 0 || snapshot.Route != "" {
			return nil, ErrGachaRunState
		}
		return &GachaStage{ID: stageID, Name: "每周元素首领 · 星蚀巨像", Img: "assets/d06-observatory.webp", Cost: 20, EnemyLv: 42,
			Waves: 1, EnemyCount: 1, StarRound: 12, HasBoss: true, BossElem: weeklyBossElement(snapshot.Week), BossName: "星蚀巨像", BossHPM: 2.2, BossAtkM: 1.15, Mechanic: weeklyBossMechanic(snapshot.Week)}, nil
	default:
		return nil, ErrGachaRunState
	}
}

// Special modes award game resources only; ordinary dungeon wallet rewards stay
// on their existing path. Settlement uses the issued week, even across rollover.
func settleGachaMode(state *GachaGameState, stage *GachaStage, snapshot *GachaRunSnapshot, report *GachaBattleReport, result *GachaFinishResult, abandon bool) error {
	if snapshot.Mode == "weekly_boss" {
		if !abandon && state.WeeklyBoss.Week == snapshot.Week {
			state.WeeklyBoss.BestDamage = max(state.WeeklyBoss.BestDamage, gachaReportDamage(report))
		}
		if !result.Win {
			return nil
		}
		gold := gachaCatalog.ActivityPayouts.BossGold * gachaGoldUnit
		if state.Gold > gachaMaxGold-gold || state.Mats["mat_ssr"] > gachaMaxResource-8 {
			return ErrGachaFunds
		}
		state.Gold += gold
		state.Mats["mat_ssr"] += 8
		if state.WeeklyBoss.Week == snapshot.Week {
			state.WeeklyBoss.Cleared = true
		}
		result.Drops = append(result.Drops, fmt.Sprintf("首领首通奖励：金币 +%d、星屑 x8", gold))
		return nil
	}
	if snapshot.Mode != "expedition" {
		return ErrGachaRunState
	}
	if !result.Win {
		return nil
	}
	if state.Expedition.Week == snapshot.Week && state.Expedition.Floor != snapshot.Floor {
		return ErrGachaRunState
	}
	coins := gachaMarket.ExpeditionBase + gachaMarket.ExpeditionPerFloor*snapshot.Floor
	if snapshot.Floor < 1 || snapshot.Floor > gachaExpeditionFloors || state.Mats["expedition_coin"] > gachaMaxResource-coins {
		return ErrGachaCapacity
	}
	token, err := gachaRandomRange(stage.TokenRange)
	if err != nil {
		return err
	}
	gold, err := gachaRandomRange(stage.Gold)
	if err != nil {
		return err
	}
	if snapshot.Route == "fortune" {
		token = (token*125 + 99) / 100
		gold = (gold*125 + 99) / 100
	}
	if snapshot.MultiUsed {
		token *= 2
	}
	material, err := gachaRandomRange(stage.Mat)
	if err != nil {
		return err
	}
	gold *= gachaGoldUnit
	if state.Gold > gachaMaxGold-gold || state.Mats[stage.MatKey] > gachaMaxResource-material {
		return ErrGachaFunds
	}
	if err := earnGachaBattleTokens(state, token); err != nil {
		return err
	}
	state.Gold += gold
	state.Mats[stage.MatKey] += material
	state.Mats["expedition_coin"] += coins
	recordAlmanac(state, "return", 1)
	result.Drops = append(result.Drops, fmt.Sprintf("远征币 +%d", coins))
	if token > 0 {
		result.Drops = append(result.Drops, fmt.Sprintf("游戏代币 +%d", token))
	}
	result.Drops = append(result.Drops, fmt.Sprintf("金币 +%d", gold))
	matName := map[string]string{"mat_r": "微光结晶", "mat_sr": "元素结晶", "mat_ssr": "星屑"}[stage.MatKey]
	result.Drops = append(result.Drops, fmt.Sprintf("%s x%d", matName, material))
	if err := awardGachaExperience(state, snapshot.Squad, stage.Exp, &result.Drops); err != nil {
		return err
	}
	if state.Expedition.Week == snapshot.Week {
		state.Expedition.Best = max(state.Expedition.Best, snapshot.Floor)
		state.Expedition.Floor++
	}
	if snapshot.Floor == gachaExpeditionFloors {
		gemIDs := []string{"ruby", "jade", "sapphire", "wind", "amethyst"}
		index, err := gachaRandom(len(gemIDs))
		if err != nil {
			return err
		}
		gemID := gemIDs[index]
		item, err := newGachaGem(gemID, gachaArtifactGrades.GemDefault)
		if err != nil {
			return err
		}
		gemID = item.id()
		if state.GemInventory[gemID] >= gachaMaxResource {
			return ErrGachaFunds
		}
		state.GemInventory[gemID]++
		result.Drops = append(result.Drops, item.name()+" x1 · 远征全通")
	}
	return nil
}

func gachaReportDamage(report *GachaBattleReport) int {
	damage := 0
	for _, event := range report.Events {
		for _, target := range event.Targets {
			if strings.HasPrefix(target.UID, "e") {
				damage += target.Damage
			}
		}
	}
	return damage
}

func gachaGuildLeaderFromCode(code string) int {
	if len(code) != 8 {
		return 0
	}
	number, err := strconv.ParseUint(code, 16, 32)
	if err != nil || number == 0 {
		return 0
	}
	return int(number)
}

func validGachaGuildName(name string) bool {
	name = strings.TrimSpace(name)
	if !utf8.ValidString(name) || utf8.RuneCountInString(name) < 2 || utf8.RuneCountInString(name) > 12 {
		return false
	}
	return !strings.ContainsFunc(name, unicode.IsControl)
}

func resetGuildBoss(guild *GachaGuildState, now time.Time) {
	if !migrateGuildOwner(guild) {
		return
	}
	week := gachaWeekKey(now)
	if guild.Week != week {
		guild.Week, guild.BossMaxHP, guild.BossHP, guild.TotalDamage = week, guildRaids[0].HP, guildRaids[0].HP, 0
		guild.Cargo = [3]int{}
		guild.TreeScore = 0
		guild.RaidCleared = 0
		guild.RaidHP = newGuildRaidHP(0)
		guild.RaidDamage = nil
		guild.RaidVersion = guildRaidVersion
	}
}

func validGachaGuildOwner(guild *GachaGuildState, leaderID int, code string) bool {
	if guild == nil {
		return false
	}
	copy := *guild
	if !migrateGuildOwner(&copy) {
		return false
	}
	guild = &copy
	if guild == nil || guild.LeaderID != leaderID || guild.Code != code || len(guild.Members) < 1 || len(guild.Members) > guildCapacity(guild) {
		return false
	}
	if !validGuildRaidHP(guild) {
		return false
	}
	if !validGuildRaidContributions(guild) {
		return false
	}
	if !validGachaWeek(guild.Week) || guild.BossHP < 0 || guild.TotalDamage < 0 || guild.TotalDamage > guildRaidTotalHP() || guild.TreeScore < 0 || guild.TreeScore > gachaMaxResource {
		return false
	}
	stage := guildActiveStage(guild)
	if stage == len(guildRaids) {
		if guild.BossHP != 0 || guild.BossMaxHP != guildRaids[len(guildRaids)-1].HP {
			return false
		}
	} else if guild.BossHP <= 0 || guild.BossHP > guildRaids[stage].HP || guild.BossMaxHP != guildRaids[stage].HP {
		return false
	}
	seen := make(map[int]bool, len(guild.Members))
	deputies, elders := 0, 0
	for _, member := range guild.Members {
		if member.UserID <= 0 || seen[member.UserID] || !slices.Contains([]string{"", "leader", "deputy", "elder", "member"}, member.Role) || member.Role == "leader" && member.UserID != leaderID {
			return false
		}
		if member.UserID == leaderID && member.Role != "" && member.Role != "leader" {
			return false
		}
		if member.Role == "deputy" {
			deputies++
		}
		if member.Role == "elder" {
			elders++
		}
		seen[member.UserID] = true
	}
	return seen[leaderID] && deputies <= 2 && elders <= 4
}

func getGachaGuildView(tx *gorm.DB, userID int, state *GachaGameState, now time.Time) (*GachaGuildView, error) {
	if state.Guild == nil {
		return nil, nil
	}
	_, owner, missing, err := loadGachaGuildReadOnly(tx, state.Guild.Code, state.Guild.LeaderID)
	if err != nil {
		return nil, err
	}
	if missing || owner == nil {
		return nil, nil
	}
	if !migrateGuildOwner(owner) {
		return nil, ErrGachaRunState
	}
	if !validGachaGuildOwner(owner, state.Guild.LeaderID, state.Guild.Code) || !slices.ContainsFunc(owner.Members, func(member GachaGuildMember) bool { return member.UserID == userID }) {
		return nil, nil
	}
	if userID == owner.LeaderID {
		syncFounderGuildSnapshot(state.Guild, owner)
	}
	viewOwner := *owner
	resetGuildBoss(&viewOwner, now)
	owner = &viewOwner
	week := gachaWeekKey(now)
	myDamage := 0
	if state.Guild.ContributionWeek == week {
		myDamage = state.Guild.MyDamage
	}
	progress := guildProgress(state, now)
	raids := guildRaidViews(state, &viewOwner, now)
	canClaim := slices.ContainsFunc(raids, func(stage GachaGuildRaidView) bool { return stage.CanClaim })
	claimed := progress.Claims&1 != 0
	level, nextXP := guildLevel(&viewOwner), 0
	if level < len(guildLevelXP) {
		nextXP = guildLevelXP[level]
	}
	members := slices.Clone(owner.Members)
	if err := guildMemberProfiles(tx, members, owner.Code, now); err != nil {
		return nil, err
	}
	for i := range members {
		members[i].Role = guildRole(owner, members[i].UserID)
		members[i].CanKick = guildCanKick(owner, userID, members[i].UserID)
	}
	activity := guildActivityView(state, owner, now)
	if activity != nil {
		var enrolled GachaGuildWarEntry
		if err := tx.Select("user_id", "status", "team").Where("edition = ? AND user_id = ? AND guild_code = ? AND status = ?", activity.War.Edition, userID, owner.Code, "open").Limit(1).Find(&enrolled).Error; err != nil {
			return nil, err
		}
		activity.War.Registered = enrolled.UserID == userID
		if activity.War.Registered {
			// An unreadable historical snapshot should not block loading the player profile.
			if entry, err := publicGuildWarEntry(enrolled, userID); err == nil {
				activity.War.Power = entry.Power
			}
		}
	}
	canReview := guildCanReview(owner, userID)
	var applicants []GachaGuildApplicant
	if canReview {
		applicants = slices.Clone(owner.Applicants)
	}
	return &GachaGuildView{Notice: owner.Notice, ServerNow: now.UnixMilli(), Code: owner.Code, Name: owner.Name, LeaderID: owner.LeaderID, Members: members,
		ManualApproval: owner.ManualApproval, CanReview: canReview, Applicants: applicants,
		Level: level, XP: owner.XP, NextXP: nextXP, MemberLimit: guildCapacity(owner), Role: guildRole(owner, userID),
		CanManage: guildCanManage(owner, userID), CanAssign: owner.LeaderID == userID,
		Activity:          activity,
		RaidDamageRanking: guildRaidRanking(owner),
		Coins:             progress.Coins, AttemptsToday: progress.Attempts, AttemptLimit: 2, RaidStages: raids, Shop: guildShopViews(state, owner, now),
		BossWeek: week, BossHP: viewOwner.BossHP, BossMaxHP: viewOwner.BossMaxHP, TotalDamage: viewOwner.TotalDamage,
		MyDamage: myDamage, AttackedToday: progress.Attempts >= 2, RewardClaimed: claimed, Listed: owner.Listed,
		Harbor:   fleetHarborView(state, &viewOwner, week),
		CanClaim: canClaim, BossElement: weeklyBossElement(week)}, nil
}

func gachaGuildActionNeedsWarGate(action string) bool {
	switch action {
	case "guild_create", "guild_join", "guild_leave", "guild_withdraw":
		return true
	default:
		return false
	}
}

func lookupGachaGuildCode(db *gorm.DB, userID int) (string, error) {
	var current struct {
		FleetIndexed bool
		FleetLeader  int
		GuildCode    string
	}
	res := db.Model(&GachaPlayer{}).Select("fleet_indexed, fleet_leader, guild_code").
		Joins("LEFT JOIN gacha_guilds ON gacha_guilds.leader_user_id = gacha_players.fleet_leader").
		Where("gacha_players.user_id = ?", userID).Limit(1).Scan(&current)
	if res.Error != nil || res.RowsAffected == 0 || current.FleetIndexed && (current.GuildCode != "" || current.FleetLeader == 0) {
		return current.GuildCode, res.Error
	}
	// Older saves may not have a guild row or a populated fleet index yet.
	var player GachaPlayer
	if err := db.Select("state").Where("user_id = ?", userID).First(&player).Error; err != nil {
		return "", err
	}
	member, _ := decodeGuildMembership(player.State, "", true)
	return member.Code, nil
}

func newGachaGuildCode(tx *gorm.DB, userID int) (string, error) {
	// A former leader may have left a guild that still uses their original code.
	code := fmt.Sprintf("%08X", userID)
	for attempt := 0; attempt < 8; attempt++ {
		var count int64
		if err := tx.Model(&GachaGuild{}).Where("guild_code = ?", code).Count(&count).Error; err != nil {
			return "", err
		}
		if count == 0 {
			return code, nil
		}
		n, err := gachaRandom(1 << 30)
		if err != nil {
			return "", err
		}
		code = fmt.Sprintf("%08X", (1<<30)+n)
	}
	return "", ErrGachaConcurrent
}

func applyGachaGuildAction(userID int, intent GachaActionIntent, now time.Time) (*GachaActionResult, error) {
	if intent.Action == "guild_kick" || intent.Action == "guild_review" {
		return applyGachaGuildMemberAction(userID, intent, now)
	}
	intent.RequestID = strings.ToLower(intent.RequestID)
	hash, err := gachaIntentHash(intent)
	if err != nil {
		return nil, err
	}
	guildCode := ""
	if intent.Action == "guild_join" || intent.Action == "guild_withdraw" {
		guildCode = strings.ToUpper(*intent.ItemID)
	} else if intent.Action != "guild_create" {
		guildCode, err = lookupGachaGuildCode(DB, userID)
		if err != nil {
			return nil, err
		}
	}
	needsWarGate := gachaGuildActionNeedsWarGate(intent.Action)
	result := &GachaActionResult{}
	err = gachaTransaction(func(tx *gorm.DB) error {
		if needsWarGate {
			if err := lockDueGachaGuildWars(tx, now); err != nil {
				return err
			}
		}
		// Unified lock order: always lock gacha_guilds BEFORE any gacha_players row.
		var guildRow *GachaGuild
		var guildState *GachaGuildState
		leaderID := 0
		guildMissing := true
		guildMigrated := false
		if intent.Action != "guild_create" && guildCode != "" {
			var gErr error
			guildRow, guildState, guildMissing, gErr = lockGachaGuildForUpdate(tx, guildCode, 0, now)
			if gErr != nil {
				return gErr
			}
			if !guildMissing && guildState != nil {
				leaderID = guildRow.LeaderUserID
				beforeGuild, _ := common.Marshal(guildState)
				if !migrateGuildOwner(guildState) {
					return ErrGachaRunState
				}
				afterGuild, _ := common.Marshal(guildState)
				guildMigrated = !bytes.Equal(beforeGuild, afterGuild)
			}
		}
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
		if intent.Action != "guild_create" && intent.Action != "guild_join" && intent.Action != "guild_withdraw" && state.Guild != nil && (state.Guild.Code != guildCode || !guildMissing && state.Guild.LeaderID != leaderID) {
			return ErrGachaConcurrent
		}
		week := gachaWeekKey(now)
		guildChanged := guildMigrated
		guildDeleted := false
		goldBefore := state.Gold
		switch intent.Action {
		case "guild_create":
			if state.GuildRequest != nil {
				return ErrGachaGuildRequest
			}
			if state.Guild != nil || uint64(userID) > uint64(^uint32(0)) {
				return ErrGachaGuild
			}
			var user User
			if err := tx.Select("display_name").First(&user, userID).Error; err != nil {
				return err
			}
			code, err := newGachaGuildCode(tx, userID)
			if err != nil {
				return err
			}
			createdGuild := &GachaGuildState{Code: code, Name: strings.TrimSpace(*intent.ItemID), LeaderID: userID,
				Listed: intent.Enabled != nil && *intent.Enabled, GrowthVersion: guildGrowthVersion, RaidVersion: guildRaidVersion, RaidHP: newGuildRaidHP(0), Members: []GachaGuildMember{{UserID: userID, Name: fleetPublicName(user.DisplayName, userID), Role: "leader"}}, Week: week, BossHP: guildRaids[0].HP, BossMaxHP: guildRaids[0].HP, ContributionWeek: week}
			record, err := buildGachaGuildRecord(createdGuild, 1, now.UnixMilli(), now.UnixMilli())
			if err != nil {
				return err
			}
			if err := tx.Create(record).Error; err != nil {
				return err
			}
			state.Guild = createdGuild
		case "guild_withdraw":
			pending := state.GuildRequest
			if state.Guild != nil || pending == nil || pending.Code != strings.ToUpper(*intent.ItemID) || pending.ID != *intent.Choice {
				return ErrGachaGuildRequest
			}
			if !guildMissing && guildState != nil && guildState.Code == pending.Code {
				guildState.Applicants = slices.DeleteFunc(guildState.Applicants, func(a GachaGuildApplicant) bool { return a.UserID == userID && a.ID == pending.ID })
				guildChanged = true
			}
			state.GuildRequest = nil
			result.Drops = append(result.Drops, "已撤回入会申请")
		case "guild_join":
			code := strings.ToUpper(*intent.ItemID)
			if state.GuildRequest != nil {
				return ErrGachaGuildRequest
			}
			if state.Guild != nil || guildMissing || leaderID == userID || !validGachaGuildOwner(guildState, leaderID, code) {
				return ErrGachaGuild
			}
			if len(guildState.Members) >= guildCapacity(guildState) {
				return ErrGachaGuildLimit
			}
			var leader User
			if err := tx.Select("status").First(&leader, leaderID).Error; err != nil {
				return err
			}
			if leader.Status != common.UserStatusEnabled {
				return ErrGachaGuild
			}
			if slices.ContainsFunc(guildState.Members, func(member GachaGuildMember) bool { return member.UserID == userID }) {
				return ErrGachaGuild
			}
			var user User
			if err := tx.Select("display_name").First(&user, userID).Error; err != nil {
				return err
			}
			name := fleetPublicName(user.DisplayName, userID)
			if guildState.ManualApproval {
				if len(guildState.Applicants) >= 100 {
					return ErrGachaGuildLimit
				}
				id := uuid.NewString()
				guildState.Applicants = append(guildState.Applicants, GachaGuildApplicant{ID: id, UserID: userID, Name: name})
				state.GuildRequest = &GachaGuildRequest{ID: id, Code: code, Name: guildState.Name}
				result.Drops = append(result.Drops, "入会申请已提交，等待公会审核")
			} else {
				joinGachaGuild(guildState, state, userID, name, now)
			}
			guildChanged = true
		case "guild_approval":
			if state.Guild == nil || guildMissing || leaderID != userID || !validGachaGuildOwner(guildState, userID, state.Guild.Code) {
				return ErrGachaGuild
			}
			guildState.ManualApproval = *intent.Enabled
			guildChanged = true
		case "guild_leave":
			if err := invalidateGuildWarRegistration(tx, userID, now); err != nil {
				return err
			}
			if state.Guild == nil {
				return ErrGachaGuild
			}
			if !guildMissing && validGachaGuildOwner(guildState, leaderID, state.Guild.Code) {
				if leaderID == userID && len(guildState.Members) > 1 {
					return ErrGachaGuildLimit
				}
				if leaderID == userID {
					guildDeleted = true
				} else {
					guildState.Members = slices.DeleteFunc(guildState.Members, func(member GachaGuildMember) bool { return member.UserID == userID })
					guildChanged = true
				}
			}
			state.Guild = nil
			state.Daily.GuildTreeBP = 0
		case "guild_notice", "guild_attack", "guild_claim", "guild_listing", "guild_supply", "guild_supply_claim", "guild_water", "guild_shop", "guild_role", "guild_checkin", "guild_activity_claim", "guild_mission_claim":
			if state.Guild == nil || guildMissing || !validGachaGuildOwner(guildState, leaderID, state.Guild.Code) ||
				!slices.ContainsFunc(guildState.Members, func(member GachaGuildMember) bool { return member.UserID == userID }) {
				return ErrGachaGuild
			}
			beforeResetWeek := guildState.Week
			resetGuildBoss(guildState, now)
			if guildState.Week != beforeResetWeek {
				guildChanged = true
			}
			switch intent.Action {
			case "guild_notice":
				if err := applyGuildNotice(guildState, userID, intent, now); err != nil {
					return err
				}
				guildChanged = true
				result.Drops = append(result.Drops, "公会公告已更新")
			case "guild_checkin", "guild_activity_claim", "guild_mission_claim":
				if err := applyGuildActivity(state, guildState, intent, result, now); err != nil {
					return err
				}
				guildChanged = true
			case "guild_listing":
				if !guildCanManage(guildState, userID) {
					return ErrGachaGuild
				}
				guildState.Listed = *intent.Enabled
				guildChanged = true
			case "guild_role":
				if err := applyGuildRole(guildState, userID, *intent.OpponentID, *intent.ItemID); err != nil {
					return err
				}
				guildChanged = true
			case "guild_water":
				if err := applyGuildWater(state, guildState, *intent.ItemID, result, now); err != nil {
					return err
				}
				guildChanged = true
			case "guild_supply", "guild_supply_claim":
				if err := applyFleetCargo(state, guildState, intent, result, now); err != nil {
					return err
				}
				if intent.Action == "guild_supply" {
					guildChanged = true
				}
			case "guild_shop":
				if err := applyGuildShop(state, guildState, *intent.ItemID, gachaShopQuantity(intent.Count), result, now); err != nil {
					return err
				}
			case "guild_claim":
				if err := applyGuildClaim(state, guildState, intent.Count, result, now); err != nil {
					return err
				}
			case "guild_attack":
				if err := applyGuildRaidStage(state, guildState, userID, intent.Count, result, now); err != nil {
					return err
				}
				guildChanged = true
			}
		default:
			return ErrGachaIntent
		}
		if err := applyGachaGoldRebate(state, goldBefore-state.Gold, result); err != nil {
			return err
		}
		if guildDeleted && guildRow != nil {
			if err := tx.Where("guild_code = ?", guildRow.Code).Delete(&GachaGuild{}).Error; err != nil {
				return err
			}
		} else if guildChanged && guildRow != nil && guildState != nil {
			if err := updateGachaGuildRow(tx, guildRow, guildState, now); err != nil {
				return err
			}
		}
		if leaderID == userID && state.Guild != nil && guildState != nil {
			syncFounderGuildSnapshot(state.Guild, guildState)
		}
		if intent.Action == "guild_attack" {
			recordGachaProgressionActivity(state, "weekly", now)
		}
		if err := storeGachaPlayer(tx, player, state, now); err != nil {
			return err
		}
		result.Save, result.Revision = state, player.Revision
		result.Guild, err = getGachaGuildView(tx, userID, state, now)
		if err != nil {
			return err
		}
		return recordGachaAction(tx, userID, intent.RequestID, hash, result, now)
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}

func joinGachaGuild(owner *GachaGuildState, state *GachaGameState, userID int, name string, now time.Time) {
	owner.Members = append(owner.Members, GachaGuildMember{UserID: userID, Name: name, Role: "member"})
	state.Guild = &GachaGuildState{Code: owner.Code, Name: owner.Name, LeaderID: owner.LeaderID, ContributionWeek: gachaWeekKey(now)}
	state.GuildRequest = nil
}

// Lock gacha_guilds first, then acting officer and target in ascending user-ID order.
func applyGachaGuildMemberAction(userID int, intent GachaActionIntent, now time.Time) (*GachaActionResult, error) {
	intent.RequestID = strings.ToLower(intent.RequestID)
	hash, err := gachaIntentHash(intent)
	if err != nil {
		return nil, err
	}
	targetID := *intent.OpponentID
	guildCode, err := lookupGachaGuildCode(DB, userID)
	if err != nil {
		return nil, err
	}
	ids := []int{userID, targetID}
	slices.Sort(ids)
	ids = slices.Compact(ids)
	result := &GachaActionResult{}
	err = gachaTransaction(func(tx *gorm.DB) error {
		players := map[int]*GachaPlayer{}
		if err := lockDueGachaGuildWars(tx, now); err != nil {
			return err
		}
		var guildRow *GachaGuild
		var owner *GachaGuildState
		leaderID := 0
		guildMissing := true
		if guildCode != "" {
			var gErr error
			guildRow, owner, guildMissing, gErr = lockGachaGuildForUpdate(tx, guildCode, 0, now)
			if gErr != nil {
				return gErr
			}
			if !guildMissing && owner != nil {
				leaderID = guildRow.LeaderUserID
				if !migrateGuildOwner(owner) {
					return ErrGachaRunState
				}
			}
		}
		for _, id := range ids {
			player := &GachaPlayer{}
			if err := lockForUpdate(tx).Where("user_id = ?", id).First(player).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) && id != userID {
					continue
				}
				return err
			}
			players[id] = player
		}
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
		if state.Guild == nil || state.Guild.LeaderID != leaderID || guildMissing || owner == nil || players[targetID] == nil || targetID == userID {
			return ErrGachaGuild
		}
		players[userID] = player
		states := map[int]*GachaGameState{userID: state}
		for _, id := range ids {
			if id == userID {
				continue
			}
			other := &GachaGameState{}
			if err := decodeGachaCipherDocument([]byte(players[id].State), other); err != nil {
				return err
			}
			if err := migrateGachaEffort(other); err != nil {
				return err
			}
			resetGachaWeeklyModes(other, now)
			if err := syncGachaGuildProgress(other, now); err != nil {
				return err
			}
			states[id] = other
		}
		if !validGachaGuildOwner(owner, leaderID, state.Guild.Code) || guildRole(owner, userID) == "" {
			return ErrGachaGuild
		}
		resetGuildBoss(owner, now)
		message := "已移出该成员，个人公会币与领奖记录保留"
		if intent.Action == "guild_review" {
			target := states[targetID]
			pending := target.GuildRequest
			index := slices.IndexFunc(owner.Applicants, func(a GachaGuildApplicant) bool { return a.UserID == targetID && a.ID == *intent.ItemID })
			if !guildCanReview(owner, userID) || index < 0 || pending == nil || pending.ID != *intent.ItemID || pending.Code != owner.Code || target.Guild != nil || guildRole(owner, targetID) != "" {
				return ErrGachaGuildRequest
			}
			if *intent.Enabled {
				if len(owner.Members) >= guildCapacity(owner) {
					return ErrGachaGuildLimit
				}
				var enabled int64
				if err := tx.Model(&User{}).Where("id IN ? AND status = ?", []int{leaderID, targetID}, common.UserStatusEnabled).Count(&enabled).Error; err != nil {
					return err
				}
				if enabled != 2 {
					return ErrGachaGuild
				}
				joinGachaGuild(owner, target, targetID, owner.Applicants[index].Name, now)
				message = "已同意入会申请"
			} else {
				target.GuildRequest = nil
				message = "已拒绝入会申请"
			}
			owner.Applicants = slices.Delete(owner.Applicants, index, index+1)
		} else {
			if err := applyGuildKick(owner, userID, targetID, states[targetID]); err != nil {
				return err
			}
			if err := invalidateGuildWarRegistration(tx, targetID, now); err != nil {
				return err
			}
		}
		if err := updateGachaGuildRow(tx, guildRow, owner, now); err != nil {
			return err
		}
		if leaderID == userID && state.Guild != nil {
			syncFounderGuildSnapshot(state.Guild, owner)
		}
		for _, id := range ids {
			if err := storeGachaPlayer(tx, players[id], states[id], now); err != nil {
				return err
			}
		}
		*result = GachaActionResult{Save: state, Revision: player.Revision, Drops: []string{message}}
		result.Guild, err = getGachaGuildView(tx, userID, state, now)
		if err != nil {
			return err
		}
		return recordGachaAction(tx, userID, intent.RequestID, hash, result, now)
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}
