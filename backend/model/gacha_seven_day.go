package model

import (
	_ "embed"
	"errors"
	"fmt"
	"maps"
	"math"
	"math/rand/v2"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

//go:embed catalogs/gacha_seven_day.json
var gachaSevenDayJSON []byte

type GachaSevenDayStep struct {
	Label     string         `json:"label,omitempty"`
	AltLabel  string         `json:"alt_label,omitempty"`
	ID        string         `json:"id"`
	Stage     string         `json:"stage"`
	Name      string         `json:"name"`
	Desc      string         `json:"desc"`
	Metric    string         `json:"metric"`
	Target    int            `json:"target"`
	AltMetric string         `json:"alt_metric,omitempty"`
	AltTarget int            `json:"alt_target,omitempty"`
	Rewards   map[string]int `json:"rewards"`
	Spark     int            `json:"spark"`
	Medals    int            `json:"medals"`
}

type GachaSevenDayTrack struct {
	ID         string         `json:"id"`
	Title      string         `json:"title"`
	ShortTitle string         `json:"short_title"`
	Name       string         `json:"name"`
	Desc       string         `json:"desc"`
	Metric     string         `json:"metric"`
	Target     int            `json:"target"`
	AltMetric  string         `json:"alt_metric,omitempty"`
	AltTarget  int            `json:"alt_target,omitempty"`
	Rewards    map[string]int `json:"rewards"`
	Spark      int            `json:"spark"`
	Medals     int            `json:"medals"`
}

type GachaSevenDayResonance struct {
	ID      string         `json:"id"`
	Name    string         `json:"name"`
	Desc    string         `json:"desc"`
	Rewards map[string]int `json:"rewards"`
	Spark   int            `json:"spark"`
	Medals  int            `json:"medals"`
}

type GachaSevenDayTrial struct {
	ID           string         `json:"id"`
	Name         string         `json:"name"`
	EnemyName    string         `json:"enemy_name"`
	Desc         string         `json:"desc"`
	TargetDamage int            `json:"target_damage"`
	Rewards      map[string]int `json:"rewards"`
	Spark        int            `json:"spark"`
	Medals       int            `json:"medals"`
}

type GachaSevenDaySupply struct {
	ID          string         `json:"id"`
	Name        string         `json:"name"`
	Tag         string         `json:"tag"`
	Recommended bool           `json:"recommended,omitempty"`
	Cost        int            `json:"cost"`
	Limit       int            `json:"limit"`
	Rewards     map[string]int `json:"rewards"`
}

type GachaSevenDayDay struct {
	Day        int                    `json:"day"`
	Theme      string                 `json:"theme"`
	Subtitle   string                 `json:"subtitle"`
	System     string                 `json:"system"`
	GuideGirl  string                 `json:"guide_girl"`
	GuideName  string                 `json:"guide_name"`
	JumpLabel  string                 `json:"jump_label"`
	JumpTarget string                 `json:"jump_target"`
	Steps      []GachaSevenDayStep    `json:"steps"`
	FocusTrack GachaSevenDayTrack     `json:"focus_track"`
	SquadTrack GachaSevenDayTrack     `json:"squad_track"`
	Resonance  GachaSevenDayResonance `json:"resonance"`
	Trial      GachaSevenDayTrial     `json:"trial"`
	Supplies   []GachaSevenDaySupply  `json:"supplies"`
}

type GachaSevenDayMilestone struct {
	ID       string         `json:"id"`
	Spark    int            `json:"spark"`
	Name     string         `json:"name"`
	Featured bool           `json:"featured,omitempty"`
	Honor    bool           `json:"honor,omitempty"`
	Rewards  map[string]int `json:"rewards"`
}

type GachaSevenDayRules struct {
	Version      int                      `json:"version"`
	DurationDays int                      `json:"duration_days"`
	UnlockDays   int                      `json:"unlock_days"`
	MaxSpark     int                      `json:"max_spark"`
	CoreSpark    int                      `json:"core_spark"`
	HonorSpark   int                      `json:"honor_spark"`
	Wishes       []string                 `json:"wishes"`
	TriChoices   []string                 `json:"tri_choices"`
	ChainBonuses []int                    `json:"chain_bonuses"`
	Days         []GachaSevenDayDay       `json:"days"`
	Milestones   []GachaSevenDayMilestone `json:"milestones"`
}

type GachaSevenDayTrialRecord struct {
	Cleared      bool `json:"cleared"`
	BestDamage   int  `json:"best_damage"`
	LastDamage   int  `json:"last_damage"`
	TargetDamage int  `json:"target_damage"`
	AtkGainPct   int  `json:"atk_gain_pct"`
	DefGainPct   int  `json:"def_gain_pct"`
	PowerBefore  int  `json:"power_before"`
	PowerNow     int  `json:"power_now"`
	Attempts     int  `json:"attempts"`
}

type GachaSevenDayState struct {
	Version       int                                  `json:"version"`
	NextUnlockAt  int64                                `json:"next_unlock_at,omitempty"`
	StartedAt     int64                                `json:"started_at"`
	StartDay      string                               `json:"start_day"`
	EndsAt        int64                                `json:"ends_at"`
	CurrentDay    int                                  `json:"current_day"`
	Expired       bool                                 `json:"expired"`
	Settled       bool                                 `json:"settled"`
	Spark         int                                  `json:"spark"`
	Medals        int                                  `json:"medals"`
	Seals         int                                  `json:"seals"`
	ChainPct      int                                  `json:"chain_pct"`
	WishGirl      string                               `json:"wish_girl"`
	WishTri       string                               `json:"wish_tri"`
	Tracks        map[string]string                    `json:"tracks"`
	Metrics       map[string]int                       `json:"metrics"`
	Claimed       map[string]bool                      `json:"claimed"`
	SealsByDay    map[string]bool                      `json:"seals_by_day"`
	Supplies      map[string]int                       `json:"supplies"`
	Trials        map[string]*GachaSevenDayTrialRecord `json:"trials"`
	BasePower     int                                  `json:"base_power"`
	BaseAtk       int                                  `json:"base_atk"`
	BaseFrontDef  int                                  `json:"base_front_def"`
	CardLevels    map[string]int                       `json:"card_levels,omitempty"`
	GearGirls     map[string]int                       `json:"gear_girls,omitempty"`
	SkillGirls    map[string]int                       `json:"skill_girls,omitempty"`
	ArtifactPeaks map[string]int                       `json:"artifact_peaks,omitempty"`
}

var gachaSevenDayRules = func() GachaSevenDayRules {
	var rules GachaSevenDayRules
	if err := common.Unmarshal(gachaSevenDayJSON, &rules); err != nil {
		panic(err)
	}
	if rules.DurationDays != 14 || rules.UnlockDays != 7 || len(rules.Days) != rules.UnlockDays || len(rules.ChainBonuses) == 0 {
		panic("invalid seven day rules")
	}
	checkRewards := func(rewards map[string]int) {
		if len(rewards) == 0 {
			panic("empty seven day rewards")
		}
		for id, qty := range rewards {
			if _, ok := gachaMailResource(&GachaGameState{}, id); !ok || qty <= 0 {
				panic("invalid seven day reward: " + id)
			}
		}
		scaleGachaGold(rewards)
	}
	for _, wish := range rules.Wishes {
		if gachaGirl(wish) == nil {
			panic("invalid seven day wish girl: " + wish)
		}
	}
	for _, choice := range rules.TriChoices {
		if _, ok := gachaItems.Items[choice]; !ok {
			panic("invalid seven day tri choice: " + choice)
		}
	}
	for dayIdx := range rules.Days {
		day := &rules.Days[dayIdx]
		if day.Day != dayIdx+1 || len(day.Steps) != 12 {
			panic("invalid seven day ordering")
		}
		for stepIdx := range day.Steps {
			checkRewards(day.Steps[stepIdx].Rewards)
		}
		checkRewards(day.FocusTrack.Rewards)
		checkRewards(day.SquadTrack.Rewards)
		checkRewards(day.Resonance.Rewards)
		checkRewards(day.Trial.Rewards)
		for supIdx := range day.Supplies {
			checkRewards(day.Supplies[supIdx].Rewards)
			if day.Supplies[supIdx].Cost <= 0 || day.Supplies[supIdx].Limit <= 0 {
				panic("invalid seven day supply: " + day.Supplies[supIdx].ID)
			}
		}
	}
	for idx := range rules.Milestones {
		checkRewards(rules.Milestones[idx].Rewards)
	}
	return rules
}()

func sevenDayDate(now time.Time) (string, time.Time) {
	shifted := now.In(gameZone).Add(-5 * time.Hour)
	dayStart := time.Date(shifted.Year(), shifted.Month(), shifted.Day(), 5, 0, 0, 0, gameZone)
	return shifted.Format("2006-01-02"), dayStart
}

func sevenDaySquadSnapshot(s *GachaGameState) (power, atk, frontDef int) {
	if s == nil || len(s.Squad) == 0 {
		return 0, 0, 0
	}
	if rating, err := GachaSquadPower(s); err == nil {
		power = rating
	}
	units, err := gachaSquadUnits(s, "ally", "sd")
	if err != nil {
		return power, 0, 0
	}
	frontSum, allDefSum := 0, 0
	for idx, unit := range units {
		atk += max(unit.Atk, unit.SpAtk)
		allDefSum += unit.Def
		if idx < 2 {
			frontSum += unit.Def
		}
	}
	if frontSum > 0 {
		frontDef = frontSum
	} else {
		frontDef = allDefSum
	}
	return power, atk, frontDef
}

func ensureSevenDayMaps(sd *GachaSevenDayState) {
	if sd.Tracks == nil {
		sd.Tracks = map[string]string{}
	}
	for day := 1; day <= gachaSevenDayRules.UnlockDays; day++ {
		key := strconv.Itoa(day)
		if sd.Tracks[key] != "focus" && sd.Tracks[key] != "squad" {
			if day%2 == 1 {
				sd.Tracks[key] = "focus"
			} else {
				sd.Tracks[key] = "squad"
			}
		}
	}
	if sd.Metrics == nil {
		sd.Metrics = map[string]int{}
	}
	if sd.Claimed == nil {
		sd.Claimed = map[string]bool{}
	}
	if sd.SealsByDay == nil {
		sd.SealsByDay = map[string]bool{}
	}
	if sd.Supplies == nil {
		sd.Supplies = map[string]int{}
	}
	if sd.Trials == nil {
		sd.Trials = map[string]*GachaSevenDayTrialRecord{}
	}
	if sd.CardLevels == nil {
		sd.CardLevels = map[string]int{}
	}
	if sd.GearGirls == nil {
		sd.GearGirls = map[string]int{}
	}
	if sd.SkillGirls == nil {
		sd.SkillGirls = map[string]int{}
	}
	if sd.ArtifactPeaks == nil {
		sd.ArtifactPeaks = map[string]int{}
	}
	if sd.WishGirl == "" || !slices.Contains(gachaSevenDayRules.Wishes, sd.WishGirl) {
		sd.WishGirl = "c07"
	}
	if sd.WishTri == "" || !slices.Contains(gachaSevenDayRules.TriChoices, sd.WishTri) {
		sd.WishTri = "gem_choice_chest_red"
	}
}

func syncSevenDay(s *GachaGameState, now time.Time) error {
	if s == nil {
		return nil
	}
	// Unlocks roll over at 05:00, but eligibility lasts exactly 336 hours
	// from game account creation, even for a late first visit.
	created := s.accountCreatedAt
	if created <= 0 || created > now.UnixMilli() {
		s.SevenDay = nil
		return nil
	}
	start := time.UnixMilli(created)
	ends := start.Add(time.Duration(gachaSevenDayRules.DurationDays) * 24 * time.Hour).UnixMilli()
	startDay, first := sevenDayDate(start)
	_, today := sevenDayDate(now)
	sd := s.SevenDay
	if now.UnixMilli() >= ends {
		// Never initialize a retroactive event. Only settle recorded progress,
		// without sampling new squad stats outside the window.
		if sd == nil || sd.Settled || sd.StartedAt <= 0 || sd.StartedAt >= ends || (sd.Version < 2 && sd.StartedAt != first.UnixMilli()) {
			s.SevenDay = nil
			return nil
		}
		ensureSevenDayMaps(sd)
		sd.Expired = true
		sd.EndsAt = ends
		sd.CurrentDay = gachaSevenDayRules.DurationDays
		if err := settleSevenDay(s, now); err != nil {
			return err
		}
		if sd.Settled {
			s.SevenDay = nil
		}
		return nil // A full mailbox keeps the frozen snapshot for the next sync.
	}
	if sd == nil {
		power, atk, frontDef := sevenDaySquadSnapshot(s)
		sd = &GachaSevenDayState{
			WishGirl: "c07", WishTri: "gem_choice_chest_red",
			BasePower: power, BaseAtk: atk, BaseFrontDef: frontDef,
		}
		s.SevenDay = sd
	}
	// Preserve claims and redeemed supplies when extending the old 10-day event.
	if sd.Version < gachaSevenDayRules.Version {
		sd.Settled, sd.Expired = false, false
	}
	ensureSevenDayMaps(sd)
	sd.Version = gachaSevenDayRules.Version
	sd.StartedAt, sd.StartDay, sd.EndsAt = created, startDay, ends
	sd.CurrentDay = min(gachaSevenDayRules.DurationDays, int(today.Sub(first)/(24*time.Hour))+1)
	sd.NextUnlockAt = 0
	if sd.CurrentDay < gachaSevenDayRules.UnlockDays {
		sd.NextUnlockAt = today.AddDate(0, 0, 1).UnixMilli()
	}
	refreshSevenDayMetrics(s)
	return nil
}

func sevenDayMetricDone(metrics map[string]int, metric string, target int, altMetric string, altTarget int) bool {
	if target > 0 && metrics[metric] >= target {
		return true
	}
	if altMetric != "" && altTarget > 0 && metrics[altMetric] >= altTarget {
		return true
	}
	return false
}

func sevenDayStepDone(sd *GachaSevenDayState, step GachaSevenDayStep) bool {
	return sevenDayMetricDone(sd.Metrics, step.Metric, step.Target, step.AltMetric, step.AltTarget)
}

func sevenDayTrackDone(sd *GachaSevenDayState, track GachaSevenDayTrack) bool {
	return sevenDayMetricDone(sd.Metrics, track.Metric, track.Target, track.AltMetric, track.AltTarget)
}

func sevenDayMaxMetric(metrics map[string]int, key string, value int) {
	if value > metrics[key] {
		metrics[key] = value
	}
}

func sevenDayGemInvestedXP(item gachaArtifactKey) int {
	xp := item.XP
	for lv := 1; lv < item.Level; lv++ {
		step := item
		step.Level = lv
		xp += gemXPNeed(step)
	}
	return xp
}

func refreshSevenDayMetrics(s *GachaGameState) {
	sd := s.SevenDay
	if sd == nil || sd.Expired {
		return
	}
	ensureSevenDayMaps(sd)
	m := sd.Metrics

	captainCap := gachaCaptainLevel(s)
	gearCap := gachaEquipmentLevelLimit(s)
	maxCarryXP := 0
	if len(gachaCarry.LevelXP) > 0 {
		maxCarryXP = gachaCarry.LevelXP[len(gachaCarry.LevelXP)-1]
	}

	singleLevelMax := 0
	squadLevel3Count := 0
	for _, lvGain := range sd.CardLevels {
		if lvGain > singleLevelMax {
			singleLevelMax = lvGain
		}
		if lvGain >= 3 {
			squadLevel3Count++
		}
	}
	sevenDayMaxMetric(m, "card_single_level", singleLevelMax)
	sevenDayMaxMetric(m, "card_squad_level3", squadLevel3Count)

	gearGirlCount, gearGirlSum := 0, 0
	for _, cnt := range sd.GearGirls {
		if cnt > 0 {
			gearGirlCount++
			gearGirlSum += cnt
		}
	}
	if gearGirlCount >= 4 {
		sevenDayMaxMetric(m, "gear_squad_30", gearGirlSum)
	} else {
		sevenDayMaxMetric(m, "gear_squad_30", min(29, gearGirlSum))
	}

	skillGirlCount := 0
	for _, cnt := range sd.SkillGirls {
		if cnt > 0 {
			skillGirlCount++
		}
	}
	skillPart := min(20, m["skill_up"])
	if skillGirlCount < 3 {
		skillPart = min(19, skillPart)
	}
	sevenDayMaxMetric(m, "day3_squad_progress", skillPart+min(20, m["effort_sessions"]))

	atCapCount := 0
	ownedCount := 0
	maxedBreakCount := 0
	maxGearLevel := 0
	maxGearStar := 0
	gearCappedGirls := 0
	gearStarMaxedGirls := 0
	day3FocusReady := 0
	effortMaxedGirls := 0
	skillMaxedGirls := 0
	potentialMaxedAny := false
	equippedGemSlots := 0
	highGemSlots := 0
	maxPurpleGemLv := 0
	maxGemRank := 0
	chipSlotSet := map[int]bool{}
	highChipSlotSet := map[int]bool{}
	maxPurpleChipLv := 0
	maxChipRank := 0
	maxPurpleCurioLv := 0
	maxCurioRank := 0
	curioEquippedGirls := 0
	highCurioGirls := 0
	day7FocusReady := 0
	maxRuneAny := false
	awakeOrVigilAny := false

	squadSet := map[string]bool{}
	for _, id := range s.Squad {
		squadSet[id] = true
	}
	squadCurioCount := 0
	squadHighCurioCount := 0
	squadCarryOrSigil := 0
	squadMaxCarry := 0

	maxGrade := len(gachaTraining.Grades) - 1
	maxEffortStage := len(gachaTraining.EffortStages) - 1
	maxGearStarCap := len(gachaEquipment.StarCosts)
	maxPotentialNodes := len(gachaCultivation.PotentialStars)
	maxPotentialLv := len(gachaCultivation.PotentialLevelXP) + 1

	for girlID, own := range s.Girls {
		if !gachaCardOwned(own) {
			continue
		}
		ownedCount++
		if captainCap > 1 && own.Level >= captainCap {
			atCapCount++
		}
		if own.Training != nil {
			if maxGrade >= 0 && own.Training.Grade >= maxGrade && own.Training.Plus >= gachaTraining.Grades[maxGrade].MaxPlus {
				maxedBreakCount++
			}
			if maxEffortStage >= 0 && own.Training.Stage >= maxEffortStage {
				stageCap := gachaTraining.EffortStages[maxEffortStage].Cap
				allEffortCap := true
				for _, stat := range gachaTraining.EffortStats {
					if own.Training.Effort[stat.ID] < stageCap {
						allEffortCap = false
						break
					}
				}
				if allEffortCap {
					effortMaxedGirls++
				}
			}
			skillLimit := own.Level
			if skillLimit >= gachaCatalog.Growth.MaxLevel {
				allSkillMax := true
				for _, line := range []string{"normal", "rage", "passive"} {
					if own.Training.Skills[line] < skillLimit {
						allSkillMax = false
						break
					}
				}
				if allSkillMax {
					skillMaxedGirls++
				}
			}
		}

		allGearCap := len(gachaEquipment.Slots) > 0
		allGearStarCap := len(gachaEquipment.Slots) > 0
		for _, slot := range gachaEquipment.Slots {
			piece := gachaEquipmentPiece(own, slot.ID)
			if piece.Level > maxGearLevel {
				maxGearLevel = piece.Level
			}
			if piece.Star > maxGearStar {
				maxGearStar = piece.Star
			}
			if piece.Level < gearCap {
				allGearCap = false
			}
			if piece.Star < maxGearStarCap {
				allGearStarCap = false
			}
		}
		if own.WeaponLevel > maxGearLevel {
			maxGearLevel = own.WeaponLevel
		}
		if gearCap >= 20 && allGearCap && own.WeaponLevel >= gearCap {
			gearCappedGirls++
		}
		if allGearStarCap && maxGearStarCap > 0 {
			gearStarMaxedGirls++
		}

		hasPotLv3 := false
		allPotMax := own.Potential >= maxPotentialNodes && maxPotentialNodes > 0
		for idx := 0; idx < own.Potential; idx++ {
			xp := 0
			if idx < len(own.PotentialXP) {
				xp = own.PotentialXP[idx]
			}
			lv, _, _ := gachaPotentialLevel(xp)
			if lv >= 3 {
				hasPotLv3 = true
			}
			if lv < maxPotentialLv {
				allPotMax = false
			}
		}
		if allPotMax {
			potentialMaxedAny = true
		}
		if own.Training != nil && own.Training.Stage >= 1 && hasPotLv3 {
			day3FocusReady = 1
		}

		trainedArtifacts := 0
		for _, gemKey := range own.Gems {
			if gemKey == "" {
				continue
			}
			equippedGemSlots++
			if item, ok := parseGachaGemKey(gemKey); ok {
				if item.Level >= 2 {
					trainedArtifacts++
				}
				if item.Level >= 100 {
					highGemSlots++
				}
				if gemQualityIndex(item.Quality) >= 3 && item.Level > maxPurpleGemLv {
					maxPurpleGemLv = item.Level
				}
				if item.Rank > maxGemRank {
					maxGemRank = item.Rank
				}
			}
		}
		for _, chipKey := range own.Chips {
			if chipKey == "" {
				continue
			}
			if item, ok := parseGachaChipV4(chipKey); ok && item.ChipV4 != nil {
				chipSlotSet[item.ChipV4.Slot] = true
				if item.Level >= 2 {
					trainedArtifacts++
				}
				if item.Level >= 100 {
					highChipSlotSet[item.ChipV4.Slot] = true
				}
				if chipQualityIndex(item.Quality) >= 3 && item.Level > maxPurpleChipLv {
					maxPurpleChipLv = item.Level
				}
				if item.Rank > maxChipRank {
					maxChipRank = item.Rank
				}
			}
		}
		if own.Curio != "" {
			curioEquippedGirls++
			if squadSet[girlID] {
				squadCurioCount++
			}
			if curio, ok := parseGachaCurio(own.Curio); ok {
				if curioQuality(curio.Quality) >= 3 && curio.Level > maxPurpleCurioLv {
					maxPurpleCurioLv = curio.Level
				}
				if curio.Rank > maxCurioRank {
					maxCurioRank = curio.Rank
				}
				if curio.Level >= 100 {
					highCurioGirls++
					if squadSet[girlID] {
						squadHighCurioCount++
					}
				}
			}
		}

		if own.Sigil != "" && own.Carry != "" && trainedArtifacts >= 3 {
			day7FocusReady = 1
		}
		if squadSet[girlID] {
			if own.Carry != "" || own.Sigil != "" {
				squadCarryOrSigil++
			}
			if own.Carry != "" && maxCarryXP > 0 && own.CarryXP >= maxCarryXP {
				squadMaxCarry++
			}
		}
		if own.RuneLevel >= 30 || own.RuneRank >= 5 {
			maxRuneAny = true
		}
		if own.Awakening >= 3 || (own.Vigil != nil && own.Vigil.Rank >= 3) {
			awakeOrVigilAny = true
		}
	}

	for gemKey, qty := range s.GemInventory {
		if qty <= 0 {
			continue
		}
		if item, ok := parseGachaGemKey(gemKey); ok {
			if gemQualityIndex(item.Quality) >= 3 && item.Level > maxPurpleGemLv {
				maxPurpleGemLv = item.Level
			}
			if item.Rank > maxGemRank {
				maxGemRank = item.Rank
			}
		}
	}
	for chipKey, qty := range s.ChipInventory {
		if qty <= 0 {
			continue
		}
		if item, ok := parseGachaChipV4(chipKey); ok && item.ChipV4 != nil {
			if item.Level > 1 {
				chipSlotSet[item.ChipV4.Slot] = true
			}
			if item.Level >= 100 {
				highChipSlotSet[item.ChipV4.Slot] = true
			}
			if chipQualityIndex(item.Quality) >= 3 && item.Level > maxPurpleChipLv {
				maxPurpleChipLv = item.Level
			}
			if item.Rank > maxChipRank {
				maxChipRank = item.Rank
			}
		}
	}
	for curioKey, qty := range s.CurioInventory {
		if qty <= 0 {
			continue
		}
		if curio, ok := parseGachaCurio(curioKey); ok {
			if curioQuality(curio.Quality) >= 3 && curio.Level > maxPurpleCurioLv {
				maxPurpleCurioLv = curio.Level
			}
			if curio.Rank > maxCurioRank {
				maxCurioRank = curio.Rank
			}
		}
	}

	m["card_at_cap"] = max(m["card_at_cap"], atCapCount)
	sevenDayMaxMetric(m, "gear_max_level", maxGearLevel)
	sevenDayMaxMetric(m, "gear_max_star", maxGearStar)
	sevenDayMaxMetric(m, "day3_focus_ready", day3FocusReady)
	sevenDayMaxMetric(m, "gem_purple_max_lv", maxPurpleGemLv)
	sevenDayMaxMetric(m, "chip_purple_max_lv", maxPurpleChipLv)
	sevenDayMaxMetric(m, "curio_purple_max_lv", maxPurpleCurioLv)
	sevenDayMaxMetric(m, "day7_focus_ready", day7FocusReady)

	if equippedGemSlots >= 6 {
		sevenDayMaxMetric(m, "gem_squad_20", m["gem_level_up"])
	} else {
		sevenDayMaxMetric(m, "gem_squad_20", min(19, m["gem_level_up"]))
	}
	if len(chipSlotSet) >= 4 {
		sevenDayMaxMetric(m, "chip_squad_20", m["chip_level_up"])
	} else {
		sevenDayMaxMetric(m, "chip_squad_20", min(19, m["chip_level_up"]))
	}
	curioSquadReady := squadCurioCount >= 3 || (len(s.Squad) < 3 && curioEquippedGirls >= 3)
	if curioSquadReady {
		sevenDayMaxMetric(m, "curio_squad_20", m["curio_level_up"])
	} else {
		sevenDayMaxMetric(m, "curio_squad_20", min(19, m["curio_level_up"]))
	}
	day7Actions := m["carry_enhance"] + m["sigil_or_carry_craft"]
	if len(s.Squad) > 0 && squadCarryOrSigil >= len(s.Squad) {
		sevenDayMaxMetric(m, "day7_squad_progress", day7Actions)
	} else {
		sevenDayMaxMetric(m, "day7_squad_progress", min(9, day7Actions))
	}

	if captainCap >= gachaCatalog.Growth.MaxLevel && ownedCount > 0 && atCapCount >= min(4, ownedCount) && atCapCount >= 4 {
		sevenDayMaxMetric(m, "card_level_up", 30)
		sevenDayMaxMetric(m, "card_squad_level3", 4)
		sevenDayMaxMetric(m, "card_single_level", 20)
	}
	if ownedCount > 0 && maxedBreakCount >= 4 {
		sevenDayMaxMetric(m, "card_break", 4)
	}
	if gearCappedGirls >= 4 {
		sevenDayMaxMetric(m, "gear_level_up", 30)
		sevenDayMaxMetric(m, "gear_squad_30", 30)
	}
	if gearStarMaxedGirls >= 1 {
		sevenDayMaxMetric(m, "gear_star_up", 2)
	}
	if effortMaxedGirls >= 3 && skillMaxedGirls >= 3 {
		sevenDayMaxMetric(m, "effort_sessions", 20)
		sevenDayMaxMetric(m, "skill_up", 20)
		sevenDayMaxMetric(m, "effort_promote", 1)
		sevenDayMaxMetric(m, "day3_squad_progress", 40)
	}
	if potentialMaxedAny {
		sevenDayMaxMetric(m, "potential_unlock", 1)
		sevenDayMaxMetric(m, "potential_up", 5)
		sevenDayMaxMetric(m, "potential_xp", 300)
		sevenDayMaxMetric(m, "day3_focus_ready", 1)
	}
	if highGemSlots >= 6 {
		sevenDayMaxMetric(m, "gem_level_up", 20)
		sevenDayMaxMetric(m, "gem_xp", 4000)
		sevenDayMaxMetric(m, "gem_squad_20", 20)
	}
	if maxGemRank >= 10 {
		sevenDayMaxMetric(m, "gem_rank_up", 2)
	}
	if len(highChipSlotSet) >= 4 {
		sevenDayMaxMetric(m, "chip_level_up", 20)
		sevenDayMaxMetric(m, "chip_xp", 4000)
		sevenDayMaxMetric(m, "chip_squad_20", 20)
	}
	if maxChipRank >= 10 {
		sevenDayMaxMetric(m, "chip_rank_up", 2)
	}
	if squadHighCurioCount >= 3 || highCurioGirls >= 3 {
		sevenDayMaxMetric(m, "curio_level_up", 20)
		sevenDayMaxMetric(m, "curio_xp", 4000)
		sevenDayMaxMetric(m, "curio_squad_20", 20)
	}
	if maxCurioRank >= 10 {
		sevenDayMaxMetric(m, "curio_rank_up", 2)
	}
	if len(s.Squad) > 0 && squadMaxCarry >= len(s.Squad) {
		sevenDayMaxMetric(m, "carry_enhance", 8)
		sevenDayMaxMetric(m, "day7_squad_progress", 10)
	}
	if maxRuneAny {
		sevenDayMaxMetric(m, "rune_up", 3)
	}
	if awakeOrVigilAny {
		sevenDayMaxMetric(m, "awake_or_vigil", 1)
	}

	// Personal bests survive squad changes and trial replays.
	sevenDayMaxMetric(m, "gear_girls", gearGirlCount)
	sevenDayMaxMetric(m, "skill_girls", skillGirlCount)
	sevenDayMaxMetric(m, "gem_slots", equippedGemSlots)
	sevenDayMaxMetric(m, "chip_slots", len(chipSlotSet))
	sevenDayMaxMetric(m, "curio_girls", curioEquippedGirls)
	sevenDayMaxMetric(m, "squad_relics", squadCarryOrSigil)
	clears := 0
	for _, day := range gachaSevenDayRules.Days {
		key := strconv.Itoa(day.Day)
		if day.Day > sd.CurrentDay {
			break
		}
		rec := sd.Trials[key]
		if rec == nil {
			sd.Trials[key] = &GachaSevenDayTrialRecord{TargetDamage: sevenDayTrialTargetDamage(sd, day)}
			continue
		}
		grade := 0
		if rec.TargetDamage > 0 {
			grade = int(min(1000.0, float64(rec.BestDamage)*100/float64(rec.TargetDamage)))
		}
		if rec.Cleared {
			clears++
			grade = max(100, grade)
		}
		sevenDayMaxMetric(m, "trial_pct_"+key, grade)
	}
	m["trial_clears"] = clears
	stepsDone := 0
	for _, day := range gachaSevenDayRules.Days {
		if day.Day > sd.CurrentDay {
			break
		}
		for _, step := range day.Steps {
			if step.Metric == "total_steps_done" {
				continue
			}
			if sd.Claimed[step.ID] || sevenDayStepDone(sd, step) {
				stepsDone++
			}
		}
	}
	m["total_steps_done"] = stepsDone

	seals := 0
	for _, day := range gachaSevenDayRules.Days {
		if day.Day > sd.CurrentDay {
			break
		}
		key := strconv.Itoa(day.Day)
		if sevenDayTrackDone(sd, day.FocusTrack) || sevenDayTrackDone(sd, day.SquadTrack) {
			sd.SealsByDay[key] = true
		}
		if sd.SealsByDay[key] {
			seals++
		}
	}
	sd.Seals = seals
	chainIdx := min(seals, len(gachaSevenDayRules.ChainBonuses)-1)
	sd.ChainPct = gachaSevenDayRules.ChainBonuses[chainIdx]
}

func sevenDayChainBonusApplies(id string) bool {
	if item, ok := gachaItems.Items[id]; ok {
		if item.ChoiceChest != nil || item.Category == "keepsake" {
			return false
		}
	}
	if strings.Contains(id, "choice_chest") || strings.Contains(id, "tri_choice") {
		return false
	}
	return true
}

func sevenDayApplyChainBonus(rewards map[string]int, chainPct int) map[string]int {
	out := maps.Clone(rewards)
	if chainPct <= 0 {
		return out
	}
	for id, qty := range out {
		if qty > 0 && sevenDayChainBonusApplies(id) {
			extra := int(math.Ceil(float64(qty) * float64(chainPct) / 100.0))
			out[id] = qty + extra
		}
	}
	return out
}

func settleSevenDay(s *GachaGameState, now time.Time) error {
	sd := s.SevenDay
	if sd == nil || sd.Settled {
		return nil
	}
	unlocked := min(gachaSevenDayRules.UnlockDays, sd.CurrentDay)
	loot := map[string]int{}
	toClaim := []string{}
	addSpark := 0
	addMedals := 0
	mergeLoot := func(src map[string]int) {
		for id, qty := range src {
			if qty > 0 {
				loot[id] += qty
			}
		}
	}
	for _, day := range gachaSevenDayRules.Days {
		if day.Day > unlocked {
			continue
		}
		focusDone := sevenDayTrackDone(sd, day.FocusTrack)
		squadDone := sevenDayTrackDone(sd, day.SquadTrack)
		if focusDone && !sd.Claimed[day.FocusTrack.ID] {
			mergeLoot(day.FocusTrack.Rewards)
			addSpark += day.FocusTrack.Spark
			addMedals += day.FocusTrack.Medals
			toClaim = append(toClaim, day.FocusTrack.ID)
		}
		if squadDone && !sd.Claimed[day.SquadTrack.ID] {
			mergeLoot(day.SquadTrack.Rewards)
			addSpark += day.SquadTrack.Spark
			addMedals += day.SquadTrack.Medals
			toClaim = append(toClaim, day.SquadTrack.ID)
		}
		if focusDone && squadDone && !sd.Claimed[day.Resonance.ID] {
			mergeLoot(day.Resonance.Rewards)
			addSpark += day.Resonance.Spark
			addMedals += day.Resonance.Medals
			toClaim = append(toClaim, day.Resonance.ID)
		}
		for _, step := range day.Steps {
			if sevenDayStepDone(sd, step) && !sd.Claimed[step.ID] {
				mergeLoot(sevenDayApplyChainBonus(step.Rewards, sd.ChainPct))
				addSpark += step.Spark
				addMedals += step.Medals
				toClaim = append(toClaim, step.ID)
			}
		}
	}
	totalSpark := sd.Spark + addSpark
	for _, ms := range gachaSevenDayRules.Milestones {
		if totalSpark >= ms.Spark && !sd.Claimed[ms.ID] {
			mergeLoot(ms.Rewards)
			toClaim = append(toClaim, ms.ID)
		}
	}
	totalMedals := sd.Medals + addMedals
	if totalMedals > 0 {
		loot["gold"] += totalMedals * 200 * gachaGoldUnit
	}
	if len(loot) > 0 {
		err := sendGachaMail(s, "seven_day:settle:v2:"+sd.StartDay, "七日挑战 · 启航整备结算", "七日挑战已到期，所有已达成未领取的奖励及剩余启航整备章折算金币已通过邮件送达。", loot, 0, now)
		if errors.Is(err, ErrGachaCapacity) || errors.Is(err, ErrGachaMailboxFull) {
			return nil
		}
		if err != nil && !errors.Is(err, ErrGachaMailUnavailable) {
			return err
		}
	}
	for _, id := range toClaim {
		sd.Claimed[id] = true
	}
	sd.Spark = totalSpark
	sd.Medals = 0
	sd.Settled = true
	return nil
}

func validateSevenDay(in GachaActionIntent) error {
	if in.Materials != nil || in.GirlID != nil || in.Squad != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil || in.Config != nil || in.Enabled != nil || in.WhaleOrder != nil || in.StopOnContract != nil {
		return ErrGachaIntent
	}
	switch in.Action {
	case "seven_day_track":
		if in.Count != nil && *in.Count >= 1 && *in.Count <= gachaSevenDayRules.UnlockDays && in.Choice != nil && (*in.Choice == "focus" || *in.Choice == "squad") && in.ItemID == nil {
			return nil
		}
	case "seven_day_claim":
		if in.ItemID != nil && *in.ItemID != "" && in.Count == nil && in.Choice == nil {
			return nil
		}
	case "seven_day_claim_all":
		if in.ItemID == nil && ((in.Choice != nil && *in.Choice == "milestones" && in.Count == nil) || (in.Choice == nil && (in.Count == nil || (*in.Count >= 0 && *in.Count <= gachaSevenDayRules.UnlockDays)))) {
			return nil
		}
	case "seven_day_trial":
		if in.Count != nil && *in.Count >= 1 && *in.Count <= gachaSevenDayRules.UnlockDays && in.ItemID == nil && in.Choice == nil {
			return nil
		}
	case "seven_day_supply_buy":
		if in.ItemID != nil && *in.ItemID != "" && in.Count == nil && in.Choice == nil {
			return nil
		}
	case "seven_day_wish_set":
		if in.Count != nil || (in.Choice == nil && in.ItemID == nil) {
			return ErrGachaIntent
		}
		if in.Choice != nil && !slices.Contains(gachaSevenDayRules.Wishes, *in.Choice) {
			return ErrGachaIntent
		}
		if in.ItemID != nil && !slices.Contains(gachaSevenDayRules.TriChoices, *in.ItemID) {
			return ErrGachaIntent
		}
		return nil
	}
	return ErrGachaIntent
}

func appendSevenDayLoot(out *GachaActionResult, loot map[string]int) {
	for _, key := range slices.Sorted(maps.Keys(loot)) {
		if loot[key] > 0 {
			out.ArtifactLoot = append(out.ArtifactLoot, GachaArtifactLoot{ItemID: key, Quantity: loot[key]})
		}
	}
}

func applySevenDay(s *GachaGameState, in GachaActionIntent, out *GachaActionResult, now time.Time) error {
	if err := syncSevenDay(s, now); err != nil {
		return err
	}
	sd := s.SevenDay
	if sd == nil || sd.Expired || sd.Settled {
		return ErrGachaCultivationLocked
	}
	unlocked := min(gachaSevenDayRules.UnlockDays, sd.CurrentDay)

	switch in.Action {
	case "seven_day_track":
		if *in.Count > unlocked {
			return ErrGachaCultivationLocked
		}
		sd.Tracks[strconv.Itoa(*in.Count)] = *in.Choice
		return nil

	case "seven_day_wish_set":
		if in.Choice != nil {
			sd.WishGirl = *in.Choice
		}
		if in.ItemID != nil {
			sd.WishTri = *in.ItemID
		}
		return nil

	case "seven_day_claim":
		id := *in.ItemID
		if sd.Claimed[id] {
			return ErrGachaCultivationLocked
		}
		var rewards map[string]int
		spark, medals := 0, 0
		found := false
		ready := false
		for _, day := range gachaSevenDayRules.Days {
			open := day.Day <= unlocked
			if day.FocusTrack.ID == id {
				found = true
				ready = open && sevenDayTrackDone(sd, day.FocusTrack)
				rewards = maps.Clone(day.FocusTrack.Rewards)
				spark, medals = day.FocusTrack.Spark, day.FocusTrack.Medals
				break
			}
			if day.SquadTrack.ID == id {
				found = true
				ready = open && sevenDayTrackDone(sd, day.SquadTrack)
				rewards = maps.Clone(day.SquadTrack.Rewards)
				spark, medals = day.SquadTrack.Spark, day.SquadTrack.Medals
				break
			}
			if day.Resonance.ID == id {
				found = true
				ready = open && sevenDayTrackDone(sd, day.FocusTrack) && sevenDayTrackDone(sd, day.SquadTrack)
				rewards = maps.Clone(day.Resonance.Rewards)
				spark, medals = day.Resonance.Spark, day.Resonance.Medals
				break
			}
			for _, step := range day.Steps {
				if step.ID == id {
					found = true
					ready = open && sevenDayStepDone(sd, step)
					rewards = sevenDayApplyChainBonus(step.Rewards, sd.ChainPct)
					spark, medals = step.Spark, step.Medals
					break
				}
			}
			if found {
				break
			}
		}
		if !found {
			for _, ms := range gachaSevenDayRules.Milestones {
				if ms.ID == id {
					found = true
					ready = sd.Spark >= ms.Spark
					rewards = maps.Clone(ms.Rewards)
					break
				}
			}
		}
		if !found {
			return ErrGachaIntent
		}
		if !ready {
			return ErrGachaCultivationLocked
		}
		if err := grantGachaDirectResources(s, rewards, out, now); err != nil {
			return err
		}
		sd.Claimed[id] = true
		sd.Spark += spark
		sd.Medals += medals
		appendSevenDayLoot(out, rewards)
		if spark > 0 {
			out.Drops = append(out.Drops, fmt.Sprintf("整备星火 +%d", spark))
		}
		if medals > 0 {
			out.Drops = append(out.Drops, fmt.Sprintf("启航整备章 +%d", medals))
		}
		refreshSevenDayMetrics(s)
		return nil

	case "seven_day_claim_all":
		milestonesOnly := in.Choice != nil && *in.Choice == "milestones"
		filterDay := 0
		if in.Count != nil {
			filterDay = *in.Count
		}
		if filterDay > unlocked {
			return ErrGachaCultivationLocked
		}
		loot := map[string]int{}
		toClaim := []string{}
		addSpark, addMedals := 0, 0
		mergeLoot := func(src map[string]int) {
			for k, v := range src {
				if v > 0 {
					loot[k] += v
				}
			}
		}
		refreshSevenDayMetrics(s)
		for _, day := range gachaSevenDayRules.Days {
			if milestonesOnly {
				break
			}
			if day.Day > unlocked || (filterDay > 0 && day.Day != filterDay) {
				continue
			}
			focusDone := sevenDayTrackDone(sd, day.FocusTrack)
			squadDone := sevenDayTrackDone(sd, day.SquadTrack)
			if focusDone && !sd.Claimed[day.FocusTrack.ID] {
				mergeLoot(day.FocusTrack.Rewards)
				addSpark += day.FocusTrack.Spark
				addMedals += day.FocusTrack.Medals
				toClaim = append(toClaim, day.FocusTrack.ID)
			}
			if squadDone && !sd.Claimed[day.SquadTrack.ID] {
				mergeLoot(day.SquadTrack.Rewards)
				addSpark += day.SquadTrack.Spark
				addMedals += day.SquadTrack.Medals
				toClaim = append(toClaim, day.SquadTrack.ID)
			}
			if focusDone && squadDone && !sd.Claimed[day.Resonance.ID] {
				mergeLoot(day.Resonance.Rewards)
				addSpark += day.Resonance.Spark
				addMedals += day.Resonance.Medals
				toClaim = append(toClaim, day.Resonance.ID)
			}
			for _, step := range day.Steps {
				if sevenDayStepDone(sd, step) && !sd.Claimed[step.ID] {
					mergeLoot(sevenDayApplyChainBonus(step.Rewards, sd.ChainPct))
					addSpark += step.Spark
					addMedals += step.Medals
					toClaim = append(toClaim, step.ID)
				}
			}
		}
		nextSpark := sd.Spark + addSpark
		for _, ms := range gachaSevenDayRules.Milestones {
			if nextSpark >= ms.Spark && !sd.Claimed[ms.ID] {
				mergeLoot(ms.Rewards)
				toClaim = append(toClaim, ms.ID)
			}
		}
		if len(toClaim) == 0 {
			return ErrGachaFunds
		}
		if err := grantGachaDirectResources(s, loot, out, now); err != nil {
			return err
		}
		for _, id := range toClaim {
			sd.Claimed[id] = true
		}
		sd.Spark = nextSpark
		sd.Medals += addMedals
		appendSevenDayLoot(out, loot)
		if addSpark > 0 {
			out.Drops = append(out.Drops, fmt.Sprintf("整备星火 +%d", addSpark))
		}
		if addMedals > 0 {
			out.Drops = append(out.Drops, fmt.Sprintf("启航整备章 +%d", addMedals))
		}
		refreshSevenDayMetrics(s)
		return nil

	case "seven_day_supply_buy":
		id := *in.ItemID
		var supply *GachaSevenDaySupply
		supplyDay := 0
		for dayIdx := range gachaSevenDayRules.Days {
			day := &gachaSevenDayRules.Days[dayIdx]
			for supIdx := range day.Supplies {
				if day.Supplies[supIdx].ID == id {
					supply = &day.Supplies[supIdx]
					supplyDay = day.Day
					break
				}
			}
			if supply != nil {
				break
			}
		}
		if supply == nil {
			return ErrGachaIntent
		}
		if supplyDay > unlocked {
			return ErrGachaCultivationLocked
		}
		if sd.Supplies[id] >= supply.Limit {
			return ErrGachaCultivationLocked
		}
		if sd.Medals < supply.Cost {
			return ErrGachaFunds
		}
		if err := grantGachaDirectResources(s, supply.Rewards, out, now); err != nil {
			return err
		}
		sd.Medals -= supply.Cost
		sd.Supplies[id]++
		appendSevenDayLoot(out, supply.Rewards)
		return nil

	case "seven_day_trial":
		dayNum := *in.Count
		if dayNum > unlocked {
			return ErrGachaCultivationLocked
		}
		if len(s.Squad) == 0 {
			return ErrGachaTeam
		}
		dayRule := gachaSevenDayRules.Days[dayNum-1]
		dayKey := strconv.Itoa(dayNum)
		rec := sd.Trials[dayKey]
		stepsDone := 0
		for _, step := range dayRule.Steps {
			if sd.Claimed[step.ID] || sevenDayStepDone(sd, step) {
				stepsDone++
			}
		}
		if stepsDone < 2 && (rec == nil || !rec.Cleared) {
			return ErrGachaCultivationLocked
		}
		return runSevenDayTrial(s, dayRule, out, now)
	}
	return ErrGachaIntent
}

func prepareSevenDayBattle(b *gachaCombat, stage GachaStage) {
	day := stage.drill
	if day == 6 {
		b.roundLimit = 4
	} else {
		b.roundLimit = 3
	}
	targetDamage := stage.shore
	if targetDamage <= 0 && day >= 1 && day <= len(gachaSevenDayRules.Days) {
		targetDamage = gachaSevenDayRules.Days[day-1].Trial.TargetDamage
	}
	if targetDamage <= 0 {
		targetDamage = 60000
	}
	for _, wave := range b.waves {
		for _, u := range wave {
			u.MaxHP = max(u.MaxHP, targetDamage*10)
			u.HP = u.MaxHP
			u.Def = max(30, 80+day*35)
			u.Atk = max(40, u.Atk/2)
		}
	}
	for _, wave := range b.report.Waves {
		for idx := range wave {
			wave[idx].MaxHP = b.waves[0][idx].MaxHP
			wave[idx].HP = b.waves[0][idx].HP
			wave[idx].Def = b.waves[0][idx].Def
			wave[idx].Atk = b.waves[0][idx].Atk
		}
	}
}

func sevenDayReportDamage(report *GachaBattleReport) int {
	if report == nil {
		return 0
	}
	allies := map[string]bool{}
	for _, u := range report.Allies {
		allies[u.UID] = true
	}
	enemies := map[string]bool{}
	for _, wave := range report.Waves {
		for _, u := range wave {
			enemies[u.UID] = true
		}
	}
	var sumTargets func(targets []GachaBattleTarget) int64
	sumTargets = func(targets []GachaBattleTarget) int64 {
		var total int64
		for _, target := range targets {
			if enemies[target.UID] {
				total += int64(target.Damage + target.Absorbed)
			} else if allies[target.UID] {
				total += int64(target.Reflected)
			}
			if target.Damage == 0 && target.Absorbed == 0 && len(target.Parts) > 0 {
				total += sumTargets(target.Parts)
			}
		}
		return total
	}
	var total int64
	for _, event := range report.Events {
		total += sumTargets(event.Targets)
	}
	if total > math.MaxInt {
		return math.MaxInt
	}
	return int(total)
}

func sevenDayGainTenths(base, now int) int {
	if base <= 0 {
		return 0
	}
	return int(math.Round(float64(now-base) * 1000.0 / float64(base)))
}

func sevenDayTrialTargetDamage(sd *GachaSevenDayState, dayRule GachaSevenDayDay) int {
	capTarget := dayRule.Trial.TargetDamage
	if capTarget <= 0 {
		capTarget = 60000
	}
	if sd == nil || sd.BaseAtk <= 0 {
		return capTarget
	}
	scaled := int(math.Round(float64(max(sd.BaseAtk, 200)) * (2.6 + 0.25*float64(dayRule.Day-1))))
	return min(capTarget, max(800, scaled))
}

func runSevenDayTrial(s *GachaGameState, dayRule GachaSevenDayDay, out *GachaActionResult, now time.Time) error {
	sd := s.SevenDay
	trial := dayRule.Trial
	targetDamage := sevenDayTrialTargetDamage(sd, dayRule)
	starRound := 3
	if dayRule.Day == 6 {
		starRound = 4
	}
	stage := GachaStage{
		ID:         "seven_day",
		Name:       trial.Name,
		BossName:   trial.EnemyName,
		Waves:      1,
		EnemyCount: 1,
		HasBoss:    true,
		EnemyLv:    15 + dayRule.Day*10,
		StarRound:  starRound,
		HPScale:    1,
		AtkScale:   1,
		DefScale:   1,
		drill:      dayRule.Day,
		shore:      targetDamage,
	}
	seedA, err := gachaRandom(1_000_000_000)
	if err != nil {
		return err
	}
	seedB, err := gachaRandom(1_000_000_000)
	if err != nil {
		return err
	}
	rng := rand.New(rand.NewPCG(uint64(seedA+1), uint64(seedB+1)))
	report, err := simulateGachaCombat(s, stage, rng)
	if err != nil {
		return err
	}
	damage := sevenDayReportDamage(report)
	passed := damage >= targetDamage || report.Win

	powerNow, atkNow, defNow := sevenDaySquadSnapshot(s)
	dayKey := strconv.Itoa(dayRule.Day)
	rec := sd.Trials[dayKey]
	if rec == nil {
		rec = &GachaSevenDayTrialRecord{}
		sd.Trials[dayKey] = rec
	}
	rec.Attempts = min(999, rec.Attempts+1)
	rec.LastDamage = damage
	rec.BestDamage = max(rec.BestDamage, damage)
	rec.TargetDamage = targetDamage
	rec.AtkGainPct = sevenDayGainTenths(sd.BaseAtk, atkNow)
	rec.DefGainPct = sevenDayGainTenths(sd.BaseFrontDef, defNow)
	rec.PowerBefore = sd.BasePower
	rec.PowerNow = powerNow

	trialDrops := []string{}
	firstClear := !rec.Cleared && passed
	if firstClear {
		if err := grantGachaDirectResources(s, trial.Rewards, out, now); err != nil {
			return err
		}
		rec.Cleared = true
		spark := trial.Spark
		medals := trial.Medals
		if dayRule.Day == 7 && sd.Seals >= 6 {
			medals *= 2
		}
		sd.Spark += spark
		sd.Medals += medals
		appendSevenDayLoot(out, trial.Rewards)
		for _, key := range slices.Sorted(maps.Keys(trial.Rewards)) {
			trialDrops = append(trialDrops, fmt.Sprintf("%s +%d", gachaMailResourceName(key), trial.Rewards[key]))
		}
		if spark > 0 {
			msg := fmt.Sprintf("整备星火 +%d", spark)
			out.Drops = append(out.Drops, msg)
			trialDrops = append(trialDrops, msg)
		}
		if medals > 0 {
			msg := fmt.Sprintf("启航整备章 +%d", medals)
			out.Drops = append(out.Drops, msg)
			trialDrops = append(trialDrops, msg)
		}
	}
	refreshSevenDayMetrics(s)

	resultLabel := fmt.Sprintf("试锋总伤 %d / %d", damage, targetDamage)
	if passed {
		resultLabel = "试锋达标 · " + resultLabel
	} else {
		resultLabel = "未达标 · " + resultLabel
	}
	out.Practice = append(out.Practice, report)
	out.ActivityBattle = &GachaActivityBattle{
		Mode:        "seven_day",
		Name:        trial.Name,
		ResultLabel: resultLabel,
		Report:      report,
		Drops:       trialDrops,
	}
	return nil
}

type sevenDayActionSnap struct {
	girlID         string
	cardLevel      int
	cardStar       int
	gearLevelSum   int
	gearStarSum    int
	effortMatID    string
	effortMatCount int
	effortStage    int
	skillSum       int
	potentialNodes int
	potentialXP    int
	potentialLvSum int
	gemItem        gachaArtifactKey
	hasGem         bool
	chipItem       gachaArtifactKey
	hasChip        bool
	curioItem      gachaCurio
	hasCurio       bool
	carryXP        int
	rebirthKind    string
	rebirthLv      int
	rebirthXP      int
}

func sevenDayGirlGearTotals(own *GachaOwnedGirl) (levels, stars int) {
	if own == nil {
		return 0, 0
	}
	for _, slot := range gachaEquipment.Slots {
		piece := gachaEquipmentPiece(own, slot.ID)
		levels += piece.Level
		stars += piece.Star
	}
	return levels, stars
}

func sevenDayGirlSkillSum(own *GachaOwnedGirl) int {
	if own == nil || own.Training == nil {
		return 0
	}
	total := 0
	for _, lv := range own.Training.Skills {
		total += lv
	}
	return total
}

func sevenDayGirlPotentialTotals(own *GachaOwnedGirl) (xpSum, lvSum int) {
	if own == nil {
		return 0, 0
	}
	for _, xp := range own.PotentialXP {
		xpSum += xp
		lv, _, _ := gachaPotentialLevel(xp)
		lvSum += lv
	}
	return xpSum, lvSum
}

func captureSevenDaySnap(s *GachaGameState, in GachaActionIntent) *sevenDayActionSnap {
	if s == nil || s.SevenDay == nil || s.SevenDay.Expired {
		return nil
	}
	if strings.HasPrefix(in.Action, "seven_day_") {
		return nil
	}
	snap := &sevenDayActionSnap{}
	if in.GirlID != nil {
		snap.girlID = *in.GirlID
		if own := s.Girls[snap.girlID]; own != nil {
			snap.cardLevel = own.Level
			snap.cardStar = own.Star
			snap.gearLevelSum, snap.gearStarSum = sevenDayGirlGearTotals(own)
			if own.Training != nil {
				snap.effortStage = own.Training.Stage
			}
			snap.skillSum = sevenDayGirlSkillSum(own)
			snap.potentialNodes = own.Potential
			snap.potentialXP, snap.potentialLvSum = sevenDayGirlPotentialTotals(own)
			snap.carryXP = own.CarryXP
			if in.Count != nil {
				slot := *in.Count - 1
				if slot >= 0 && slot < len(own.Gems) && own.Gems[slot] != "" {
					if item, ok := parseGachaGemKey(own.Gems[slot]); ok {
						snap.gemItem, snap.hasGem = item, true
					}
				}
				if slot >= 0 && slot < len(own.Chips) && own.Chips[slot] != "" {
					if item, ok := parseGachaChipV4(own.Chips[slot]); ok {
						snap.chipItem, snap.hasChip = item, true
					}
				}
			}
			if own.Curio != "" {
				if curio, ok := parseGachaCurio(own.Curio); ok {
					snap.curioItem, snap.hasCurio = curio, true
				}
			}
		}
	}
	switch in.Action {
	case "effort_train", "effort_train_max":
		if mat := gachaEffortMaterial(in.ItemID); mat != nil {
			snap.effortMatID = mat.ID
			snap.effortMatCount = s.Mats[mat.ID]
		}
	case "artifact_rebirth":
		if in.ItemID != nil && in.Count != nil && *in.Count > 0 {
			count := *in.Count
			if curio, ok := parseGachaCurio(*in.ItemID); ok {
				snap.rebirthKind = "curio"
				snap.rebirthLv = max(0, curio.Level-1) * count
				snap.rebirthXP = int(curio.investedXP()) * count
			} else if item, ok := parseGachaArtifactKey(*in.ItemID); ok {
				if item.Gem != nil {
					snap.rebirthKind = "gem"
					snap.rebirthLv = max(0, item.Level-1) * count
					snap.rebirthXP = sevenDayGemInvestedXP(item) * count
				} else if item.ChipV4 != nil {
					snap.rebirthKind = "chip"
					snap.rebirthLv = max(0, item.Level-1) * count
					snap.rebirthXP = chipInvestedXP(item) * count
				}
			}
		}
	}
	return snap
}

func sevenDayConsumeRebirthDebt(peaks map[string]int, debtKey string, gain int) int {
	if gain <= 0 {
		return 0
	}
	debt := peaks[debtKey]
	if debt <= 0 {
		return gain
	}
	if gain <= debt {
		peaks[debtKey] = debt - gain
		return 0
	}
	peaks[debtKey] = 0
	return gain - debt
}

func recordSevenDayAction(s *GachaGameState, in GachaActionIntent, before *sevenDayActionSnap, out *GachaActionResult) {
	if s == nil || s.SevenDay == nil || s.SevenDay.Expired || before == nil {
		return
	}
	sd := s.SevenDay
	ensureSevenDayMaps(sd)
	m := sd.Metrics

	switch in.Action {
	case "artifact_rebirth":
		if before.rebirthKind != "" {
			sd.ArtifactPeaks[before.rebirthKind+"_rebirth_lv"] += before.rebirthLv
			sd.ArtifactPeaks[before.rebirthKind+"_rebirth_xp"] += before.rebirthXP
		}
		refreshSevenDayMetrics(s)
		return
	case "card_rebirth":
		if before.girlID != "" {
			if before.cardLevel > 1 {
				sd.ArtifactPeaks["card_rebirth_lv:"+before.girlID] += before.cardLevel - 1
			}
			if before.gearLevelSum > 0 {
				sd.ArtifactPeaks["gear_rebirth_lv:"+before.girlID] += before.gearLevelSum
			}
		}
		refreshSevenDayMetrics(s)
		return
	case "gem_equip", "gem_remove", "chip_equip", "chip_remove", "curio_equip", "curio_remove", "sigil_equip", "sigil_remove", "carry_equip", "carry_remove":
		refreshSevenDayMetrics(s)
		return
	}

	own := (*GachaOwnedGirl)(nil)
	if before.girlID != "" {
		own = s.Girls[before.girlID]
	}

	switch in.Action {
	case "card_feed", "use_manual":
		lvDelta := 0
		xpDelta := 0
		if out != nil && out.Feed != nil {
			lvDelta = max(0, out.Feed.LevelAfter-out.Feed.LevelBefore)
			xpDelta = max(0, out.Feed.Experience)
		} else if own != nil {
			lvDelta = max(0, own.Level-before.cardLevel)
		}
		lvDelta = sevenDayConsumeRebirthDebt(sd.ArtifactPeaks, "card_rebirth_lv:"+before.girlID, lvDelta)
		if lvDelta > 0 {
			m["card_level_up"] += lvDelta
			sd.CardLevels[before.girlID] += lvDelta
		}
		if xpDelta > 0 && sd.ArtifactPeaks["card_rebirth_lv:"+before.girlID] == 0 {
			m["card_exp"] += xpDelta
		}
	case "card_breakthrough":
		m["card_break"]++
	case "star":
		if own != nil && own.Star > before.cardStar {
			m["card_star"] += own.Star - before.cardStar
		} else {
			m["card_star"]++
		}
	case "gear_upgrade", "gear_auto", "gear_auto_all", "weapon_upgrade":
		afterLv, _ := sevenDayGirlGearTotals(own)
		lvDelta := max(0, afterLv-before.gearLevelSum)
		lvDelta = sevenDayConsumeRebirthDebt(sd.ArtifactPeaks, "gear_rebirth_lv:"+before.girlID, lvDelta)
		if lvDelta > 0 {
			m["gear_level_up"] += lvDelta
			sd.GearGirls[before.girlID] += lvDelta
		}
	case "gear_star":
		_, afterStar := sevenDayGirlGearTotals(own)
		m["gear_star_up"] += max(1, afterStar-before.gearStarSum)
	case "weapon_awaken", "weapon_engrave":
		m["weapon_step"]++
	case "effort_train", "effort_train_max":
		sessions := 1
		if before.effortMatID != "" && before.effortStage >= 0 && before.effortStage < len(gachaTraining.EffortStages) {
			ink := gachaTraining.EffortStages[before.effortStage].Ink
			spent := before.effortMatCount - s.Mats[before.effortMatID]
			if ink > 0 && spent > 0 {
				sessions = max(1, spent/ink)
			}
		}
		m["effort_sessions"] += sessions
	case "effort_promote":
		m["effort_promote"]++
	case "skill_point", "skill_auto":
		delta := max(1, sevenDayGirlSkillSum(own)-before.skillSum)
		m["skill_up"] += delta
		sd.SkillGirls[before.girlID] += delta
	case "potential_unlock":
		m["potential_unlock"]++
	case "potential_upgrade":
		afterXP, afterLv := sevenDayGirlPotentialTotals(own)
		xpDelta := max(0, afterXP-before.potentialXP)
		lvDelta := max(1, afterLv-before.potentialLvSum)
		m["potential_up"] += lvDelta
		m["potential_xp"] += xpDelta
	case "gem2_feed":
		if own != nil && in.Count != nil {
			slot := *in.Count - 1
			if slot >= 0 && slot < len(own.Gems) {
				if after, ok := parseGachaGemKey(own.Gems[slot]); ok && before.hasGem {
					lvDelta := max(0, after.Level-before.gemItem.Level)
					xpDelta := max(0, sevenDayGemInvestedXP(after)-sevenDayGemInvestedXP(before.gemItem))
					m["gem_level_up"] += sevenDayConsumeRebirthDebt(sd.ArtifactPeaks, "gem_rebirth_lv", lvDelta)
					m["gem_xp"] += sevenDayConsumeRebirthDebt(sd.ArtifactPeaks, "gem_rebirth_xp", xpDelta)
				}
			}
		}
	case "gem_level":
		m["gem_level_up"] += sevenDayConsumeRebirthDebt(sd.ArtifactPeaks, "gem_rebirth_lv", 1)
	case "gem2_rank", "gem2_ascend", "gem_rank":
		m["gem_rank_up"]++
	case "gem2_tune", "gem2_reforge", "gem_refine":
		m["gem_tune_reforge"]++
	case "chip4_feed":
		if own != nil && in.Count != nil {
			slot := *in.Count - 1
			if slot >= 0 && slot < len(own.Chips) {
				if after, ok := parseGachaChipV4(own.Chips[slot]); ok && before.hasChip {
					lvDelta := max(0, after.Level-before.chipItem.Level)
					xpDelta := max(0, chipInvestedXP(after)-chipInvestedXP(before.chipItem))
					m["chip_level_up"] += sevenDayConsumeRebirthDebt(sd.ArtifactPeaks, "chip_rebirth_lv", lvDelta)
					m["chip_xp"] += sevenDayConsumeRebirthDebt(sd.ArtifactPeaks, "chip_rebirth_xp", xpDelta)
				}
			}
		}
	case "chip_level":
		m["chip_level_up"] += sevenDayConsumeRebirthDebt(sd.ArtifactPeaks, "chip_rebirth_lv", 1)
	case "chip4_rank", "chip4_ascend", "chip_rank":
		m["chip_rank_up"]++
	case "chip4_program", "chip4_frequency", "chip4_reforge", "chip_refine":
		m["chip_program_freq"]++
	case "curio_feed":
		if own != nil && own.Curio != "" {
			if after, ok := parseGachaCurio(own.Curio); ok && before.hasCurio {
				lvDelta := max(0, after.Level-before.curioItem.Level)
				xpDelta := int(max(int64(0), after.investedXP()-before.curioItem.investedXP()))
				m["curio_level_up"] += sevenDayConsumeRebirthDebt(sd.ArtifactPeaks, "curio_rebirth_lv", lvDelta)
				m["curio_xp"] += sevenDayConsumeRebirthDebt(sd.ArtifactPeaks, "curio_rebirth_xp", xpDelta)
			}
		}
	case "curio_rank", "curio_ascend":
		m["curio_rank_up"]++
	case "curio_reforge", "curio_unseal":
		m["curio_reforge_unseal"]++
	case "carry_enhance":
		m["carry_enhance"]++
	case "carry_craft", "carry_fuse", "sigil_refine":
		m["sigil_or_carry_craft"]++
	case "sigil_craft":
		m["sigil_or_carry_craft"]++
		if out != nil && out.Sigil != nil && out.Sigil.Quality >= 3 {
			m["epic_sigil_craft"]++
		}
	case "rune_craft", "rune_feed", "rune_rank":
		m["rune_up"]++
	case "awakening", "vigil_ascend", "secondary_train", "talent":
		m["awake_or_vigil"]++
	}

	refreshSevenDayMetrics(s)
}
