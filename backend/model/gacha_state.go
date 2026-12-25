package model

import (
	"slices"
	"time"
)

type GachaOwnedGirl struct {
	previousEquipmentGrowth bool                           // Only set on cards in pre-v17 frozen rosters.
	Secondary               *GachaSecondaryAwakening       `json:"secondary,omitempty"`
	UseSecondary            bool                           `json:"use_secondary,omitempty"`
	Investment              *GachaCardInvestment           `json:"investment,omitempty"`
	Vigil                   *GachaVigil                    `json:"vigil,omitempty"`
	Training                *GachaCardTraining             `json:"training,omitempty"`
	Star                    int                            `json:"star"`
	Level                   int                            `json:"level"`
	PeakLevel               int                            `json:"peak_level,omitempty"`
	Exp                     int                            `json:"exp"`
	Shards                  int                            `json:"shards"`
	Copies                  int                            `json:"copies,omitempty"`
	Sockets                 int                            `json:"sockets"`
	Gems                    []string                       `json:"gems"`
	GemResonance            string                         `json:"gem_resonance,omitempty"`
	ChipResonance           string                         `json:"chip_resonance,omitempty"`
	ChipProtocols           []string                       `json:"chip_protocols,omitempty"`
	Talent                  string                         `json:"talent,omitempty"`
	TalentNodes             []int                          `json:"talent_nodes,omitempty"`
	Sigil                   string                         `json:"sigil,omitempty"`
	Carry                   string                         `json:"carry,omitempty"`
	CarryXP                 int                            `json:"carry_xp,omitempty"`
	Curio                   string                         `json:"curio,omitempty"`
	Awakening               int                            `json:"awakening,omitempty"`
	Branch                  string                         `json:"branch,omitempty"`
	WeaponLevel             int                            `json:"weapon_level,omitempty"`
	WeaponAwake             int                            `json:"weapon_awake,omitempty"`
	RuneLevel               int                            `json:"rune_level,omitempty"`
	RuneRank                int                            `json:"rune_rank,omitempty"`
	RuneXP                  int                            `json:"rune_xp,omitempty"`
	WeaponRune              string                         `json:"weapon_rune,omitempty"`
	PotentialXP             []int                          `json:"potential_xp,omitempty"`
	Potential               int                            `json:"potential,omitempty"`
	Chips                   []string                       `json:"chips,omitempty"`
	ChipLocks               int                            `json:"chip_locks,omitempty"`
	IVValues                []int                          `json:"iv_values,omitempty"`
	IVLocks                 int                            `json:"iv_locks,omitempty"`
	Equipment               map[string]GachaEquipmentPiece `json:"equipment,omitempty"`
}
type GachaGameDaily struct {
	CheckinBonus    int                `json:"checkin_bonus,omitempty"`
	GoldSpent       int                `json:"gold_spent,omitempty"`
	OnlineClaimed   []int              `json:"online_claimed,omitempty"`
	GoldDraws       int                `json:"gold_draws,omitempty"`
	Adventure       *GachaAdventureDay `json:"adventure,omitempty"`
	CaptainLog      *GachaCaptainDay   `json:"captain_log,omitempty"`
	ArtifactFree    map[string]bool    `json:"artifact_free,omitempty"`
	VoyageAttempts  map[string]int     `json:"voyage_attempts,omitempty"`
	VoyagePurchases map[string]int     `json:"voyage_purchases,omitempty"`
	Dispatch        *GachaDispatchDay  `json:"dispatch,omitempty"`
	VigilMarks      map[string]int     `json:"vigil_marks,omitempty"`
	EffortSpent     map[string]int     `json:"effort_spent,omitempty"`
	SkillSpent      int                `json:"skill_spent,omitempty"`
	Date            string             `json:"date"`
	TokenGained     int                `json:"tokenGained"`
	ShopBought      map[string]int     `json:"shopBought,omitempty"`
	ArenaOpponents  []int              `json:"arenaOpponents,omitempty"`
	ArenaPlayed     int                `json:"arenaPlayed"`
	GuildAttacked   bool               `json:"guild_attacked"`
	GuildSupplied   bool               `json:"guild_supplied,omitempty"`
	GuildWatered    bool               `json:"guild_watered,omitempty"`
	GuildTreeBP     int                `json:"guild_tree_bp,omitempty"`
	RelicRuns       int                `json:"relic_runs"`
}
type GachaPullHistory struct {
	Name   string `json:"n"`
	Rarity string `json:"r"`
}
type GachaGameState struct {
	FirstVoyage             bool                      `json:"first_voyage,omitempty"`
	LastCheckin             string                    `json:"last_checkin,omitempty"`
	CheckinStreak           int                       `json:"checkin_streak,omitempty"`
	Whale                   *GachaWhaleMarket         `json:"whale,omitempty"`
	Almanac                 *GachaAlmanac             `json:"almanac,omitempty"`
	SevenDay                *GachaSevenDayState       `json:"seven_day,omitempty"`
	Checkins                map[string]map[string]int `json:"checkins,omitempty"`
	Friends                 *GachaFriendState         `json:"friends,omitempty"`
	borrowUnit              *gachaCombatUnit
	dualCombat              *gachaDualCombat
	ContractFeatures        map[string]bool             `json:"-"`
	AwakeningPresets        [4]map[string]bool          `json:"awakening_presets,omitempty"`
	GemMigrationDone        bool                        `json:"gem_migration_done,omitempty"`
	GemProtectionUntil      int64                       `json:"gem_protection_until,omitempty"`
	GemProtectionActive     bool                        `json:"gem_protection_active,omitempty"`
	Bounty                  *GachaBountyState           `json:"bounty,omitempty"`
	Tower                   *GachaTowerState            `json:"tower,omitempty"`
	GoldDrawHistory         []GachaGoldDrawReceipt      `json:"gold_draw_history,omitempty"`
	SquadPower              map[string]GachaPowerRating `json:"squad_power,omitempty"`
	CardPower               map[string]GachaPowerRating `json:"card_power,omitempty"`
	dirtyPowerGirls         map[string]struct{}
	powerDirtyAll           bool
	squadPowerDirty         bool
	powerGlobalHash         uint64
	powerHashSet            bool
	lastPowerRecomputed     int
	ModeSquads              map[string][]string         `json:"mode_squads,omitempty"`
	ReformEdition           int                         `json:"reform_edition,omitempty"`
	previousReform          bool
	previousStarGrowth      bool
	previousBalance         bool
	previousPrimaryGrowth   bool
	previousEquipmentGrowth bool
	previousTalent          bool
	roleSubstitute          string
	CardInvestmentEdition   int               `json:"card_investment_edition,omitempty"`
	SummonChests            int               `json:"summon_chests,omitempty"`
	Mailbox                 *GachaMailbox     `json:"mailbox,omitempty"`
	VoyageEdition           int               `json:"voyage_edition"`
	VoyagePasses            map[string]bool   `json:"voyage_passes,omitempty"`
	Captain                 *GachaCaptain     `json:"captain,omitempty"`
	VoyageClaims            map[string]bool   `json:"voyage_claims,omitempty"`
	Festival                *GachaFestivalLog `json:"festival,omitempty"`
	Cipher                  *GachaCipherState `json:"cipher,omitempty"`
	cipherSeed              string
	mirrorTactic            string
	Dispatch                *GachaDispatchState        `json:"dispatch,omitempty"`
	Casebook                *GachaCasebook             `json:"casebook,omitempty"`
	EffortVersion           int                        `json:"effort_version"`
	SkillPool               *GachaSkillPool            `json:"skill_pool,omitempty"`
	Stamina                 int                        `json:"stamina"`
	StaminaMax              int                        `json:"staminaMax"`
	StaminaTs               int64                      `json:"staminaTs"`
	Token                   int                        `json:"token"`
	Gold                    int                        `json:"gold"`
	GoldUnitVersion         int                        `json:"gold_unit_version,omitempty"`
	Multi                   int                        `json:"multi"`
	MultiOn                 bool                       `json:"multiOn"`
	Daily                   GachaGameDaily             `json:"daily"`
	Pity                    int                        `json:"pity"`
	TotalPull               int                        `json:"totalPull"`
	Girls                   map[string]*GachaOwnedGirl `json:"girls"`
	Teams                   [][]string                 `json:"teams"`
	TeamOn                  int                        `json:"team_on"`
	Squad                   []string                   `json:"squad"`
	Cleared                 map[string]bool            `json:"cleared"`
	Stars                   map[string]int             `json:"stars"`
	History                 []GachaPullHistory         `json:"history"`
	Mats                    map[string]int             `json:"mats"`
	GemInventory            map[string]int             `json:"gem_inventory"`
	CurioInventory          map[string]int             `json:"curio_inventory,omitempty"`
	CurioResonance          string                     `json:"curio_resonance,omitempty"`
	CarryInventory          map[string]int             `json:"carry_inventory"`
	CarryStoredXP           map[string]map[int]int     `json:"carry_stored_xp,omitempty"`
	Market                  GachaMarketStock           `json:"market"`
	ChipInventory           map[string]int             `json:"chip_inventory"`
	ChipForge               *GachaChipForge            `json:"chip_forge,omitempty"`
	Sigils                  map[string]*GachaSigil     `json:"sigils"`
	Activity                GachaRunActivity           `json:"activity"`
	Power                   int                        `json:"power"`
	Arena                   GachaArenaState            `json:"arena"`
	Expedition              GachaExpeditionState       `json:"expedition,omitempty"`
	WeeklyBoss              GachaWeeklyBossState       `json:"weekly_boss,omitempty"`
	Guild                   *GachaGuildState           `json:"guild,omitempty"`
	GuildRequest            *GachaGuildRequest         `json:"guild_request,omitempty"`
	GuildProgress           *GachaGuildProgress        `json:"guild_progress,omitempty"`
	GuildRewardWeek         string                     `json:"guild_reward_week,omitempty"`
	FleetClaims             *GachaFleetClaims          `json:"fleet_claims,omitempty"`
	Progression             *GachaProgressionState     `json:"progression,omitempty"`
	ProgressionRules        GachaProgressionConfig     `json:"progression_rules"`
	BattleBuff              string                     `json:"-"`
	accountCreatedAt        int64                      // From the player row, never the saved document.
	legacyArenaStats        bool
	previousAtelier         bool
	previousMastery         bool
	previousArtifactGrowth  bool
	previousTraining        bool
}

func newGachaState(now time.Time) *GachaGameState {
	s := &GachaGameState{ReformEdition: 1, CardInvestmentEdition: gachaInvestmentEdition, Captain: &GachaCaptain{Level: 1}, EffortVersion: 1, Stamina: 120, StaminaMax: 120, StaminaTs: now.UnixMilli(), Gold: 600 * gachaGoldUnit, GoldUnitVersion: gachaGoldUnitVersion, Multi: 1,
		SkillPool: &GachaSkillPool{Points: gachaTraining.SkillPool.Capacity, TickAt: now.UnixMilli()},
		Daily:     GachaGameDaily{Date: gachaDay(now)}, Girls: map[string]*GachaOwnedGirl{}, Squad: []string{"c08", "c06", "c01", "c12"},
		Cleared: map[string]bool{}, Stars: map[string]int{}, History: []GachaPullHistory{}, Mats: map[string]int{"mat_r": 0, "mat_sr": 0, "mat_ssr": 0, "shard_dust": 0}, GemInventory: map[string]int{}, ChipInventory: map[string]int{}, Sigils: map[string]*GachaSigil{}}
	s.accountCreatedAt = now.UnixMilli()
	s.VoyageEdition = 2
	s.Teams = [][]string{slices.Clone(s.Squad), {}, {}, {}}
	s.TeamOn = 1
	for _, id := range s.Squad {
		s.Girls[id] = &GachaOwnedGirl{Star: 1, Level: 1, Gems: newGachaGemSlots()}
	}
	return s
}

// normalizeGachaTeams keeps four preset slots and mirrors the active slot into
// Squad, which remains the single source every combat path consumes.
func normalizeGachaTeams(s *GachaGameState) {
	if len(s.Teams) == 0 {
		// Legacy save without presets: the live squad becomes slot one.
		s.Teams = [][]string{slices.Clone(s.Squad)}
		s.TeamOn = 1
	}
	if len(s.Teams) > 4 {
		s.Teams = s.Teams[:4]
	}
	for len(s.Teams) < 4 {
		s.Teams = append(s.Teams, []string{})
	}
	for i, team := range s.Teams {
		if team == nil {
			s.Teams[i] = []string{}
		}
	}
	if s.TeamOn < 1 || s.TeamOn > 4 {
		s.TeamOn = 1
	}
	// Squad stays authoritative: every combat path reads only it, and any
	// legacy or out-of-band write lands there. Repair the active preset from
	// Squad so the two never disagree.
	s.Teams[s.TeamOn-1] = slices.Clone(s.Squad)
	dedupeGachaTeams(s)
}

// validateGachaTeamMembers rejects a squad the player cannot field: unknown,
// unowned, duplicated or under-levelled entries.
func validateGachaTeamMembers(s *GachaGameState, team []string) error {
	for i, id := range team {
		own := s.Girls[id]
		if !gachaCardOwned(own) || gachaGirl(id) == nil || slices.Contains(team[:i], id) {
			return ErrGachaTeam
		}
	}
	return nil
}

// gachaTeamConflict lists the girls a squad shares with any other preset.
func gachaTeamConflict(s *GachaGameState, slot int, team []string) []string {
	conflict := make([]string, 0, len(team))
	for _, id := range team {
		if gachaGirlInOtherTeam(s, slot, id) {
			conflict = append(conflict, id)
		}
	}
	return conflict
}

// setGachaActiveSquad is the one write path for the live preset. Every entry
// point (the squad editor, the growth page's dual-team save) goes through it so
// a girl can never be parked in two presets and then silently dropped on load.
func setGachaActiveSquad(s *GachaGameState, team []string) error {
	if s.TeamOn < 1 || s.TeamOn > 4 {
		s.TeamOn = 1
	}
	for len(s.Teams) < 4 {
		s.Teams = append(s.Teams, []string{})
	}
	if err := validateGachaTeamMembers(s, team); err != nil {
		return err
	}
	if len(gachaTeamConflict(s, s.TeamOn-1, team)) > 0 {
		return ErrGachaTeamShared
	}
	s.Teams[s.TeamOn-1] = slices.Clone(team)
	s.Squad = slices.Clone(team)
	restoreSecondaryPreset(s)
	return nil
}

// gachaGirlInOtherTeam reports whether another preset already fields the girl.
func gachaGirlInOtherTeam(s *GachaGameState, slot int, id string) bool {
	for i, team := range s.Teams {
		if i == slot {
			continue
		}
		if slices.Contains(team, id) {
			return true
		}
	}
	return false
}

// dedupeGachaTeams keeps a girl in exactly one preset. The active slot wins:
// a save that lists her twice keeps her where the player is actually fighting
// and repairs the other slot, so loading never strips the live team.
func dedupeGachaTeams(s *GachaGameState) {
	used := map[string]bool{}
	order := make([]int, 0, len(s.Teams))
	order = append(order, s.TeamOn-1)
	for i := range s.Teams {
		if i != s.TeamOn-1 {
			order = append(order, i)
		}
	}
	for _, i := range order {
		team := s.Teams[i]
		kept := make([]string, 0, len(team))
		for _, id := range team {
			// Drop stale entries before validation: an older save can still list
			// a girl who was later lost, and a hard validation error would lock
			// the account out of every action instead of repairing the roster.
			own := s.Girls[id]
			if id == "" || used[id] || !gachaCardOwned(own) || gachaGirl(id) == nil {
				continue
			}
			used[id] = true
			kept = append(kept, id)
		}
		if len(kept) > GachaSquadLimit {
			// Presets field up to GachaSquadLimit girls: a tampered save must not fail validation
			// and lock the account out, so clamp instead of rejecting.
			kept = kept[:GachaSquadLimit]
		}
		s.Teams[i] = kept
	}
	s.Squad = slices.Clone(s.Teams[s.TeamOn-1])
}
func regenGachaState(s *GachaGameState, now time.Time) {
	syncGachaCheckin(s, now)
	if s.Daily.Date != gachaDay(now) {
		archiveGachaContract(s, now)
		if len(s.Daily.Date) != len(time.DateOnly) || s.Daily.Date[:7] != gachaDay(now)[:7] {
			s.Checkins = nil
		}
		s.Daily = GachaGameDaily{Date: gachaDay(now)}
	}
	if s.Checkins[s.Daily.Date] == nil {
		s.Daily.CheckinBonus = checkinGoldBonus(s.CheckinStreak+1, HasStarPass(s))
	}
	nowMS := now.UnixMilli()
	if s.Stamina >= s.StaminaMax {
		s.StaminaTs = nowMS
		return
	}
	interval := int64(gachaCatalog.StaminaRegenMin) * 60_000
	if elapsed := nowMS - s.StaminaTs; elapsed >= interval {
		add := min(elapsed/interval, int64(s.StaminaMax-s.Stamina))
		s.Stamina += int(add)
		s.StaminaTs += add * interval
		if s.Stamina >= s.StaminaMax {
			s.StaminaTs = nowMS
		}
	}
}
