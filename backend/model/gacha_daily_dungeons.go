package model

import (
	_ "embed"
	"fmt"
	"slices"

	"github.com/QuantumNous/new-api/common"
)

type GachaDailyDungeonGroup struct {
	ID     string   `json:"id"`
	Name   string   `json:"name"`
	Kind   string   `json:"kind"`
	Stages []string `json:"stages"`
}

type GachaDailyDungeonRules struct {
	MinLevel          int                `json:"min_level"`
	FirstTierMaxLevel int                `json:"first_tier_max_level"`
	MaxLevel          int                `json:"max_level"`
	LevelStep         int                `json:"level_step"`
	RewardStepPercent int                `json:"reward_step_percent"`
	Resources         []GachaVoyagePoint `json:"resources"`
}

//go:embed catalogs/gacha_daily_dungeons.json
var gachaDailyDungeonsJSON []byte

var gachaDailyDungeons = func() GachaDailyDungeonRules {
	var rules GachaDailyDungeonRules
	if err := common.Unmarshal(gachaDailyDungeonsJSON, &rules); err != nil {
		panic(err)
	}
	if rules.MinLevel != 0 || rules.FirstTierMaxLevel != 60 || rules.LevelStep != 10 || rules.MaxLevel > gachaCatalog.Growth.MaxLevel || rules.MaxLevel < rules.FirstTierMaxLevel || rules.RewardStepPercent < 1 || len(rules.Resources) != 6 {
		panic("invalid daily dungeon tiers")
	}
	return rules
}()

func gachaVoyageAttemptKey(point *GachaVoyagePoint) string {
	if point.AttemptKey != "" {
		return point.AttemptKey
	}
	return point.ID
}

func (rules GachaDailyDungeonRules) setTier(point *GachaVoyagePoint, name string, level int) {
	point.CaptainMin, point.EnemyLv, point.Exp = level, level, level*3
	point.Name = fmt.Sprintf("%s · Lv.%d", name, level)
	if level == rules.FirstTierMaxLevel {
		point.CaptainMin = rules.MinLevel
		point.ScaleToCaptain = true
		point.Name = fmt.Sprintf("%s · Lv.%d–%d", name, rules.MinLevel, level)
	}
}

func gachaDailyEncounterStage(stage *GachaStage, point *GachaVoyagePoint, state *GachaGameState) *GachaStage {
	if point == nil || !point.ScaleToCaptain {
		return stage
	}
	encounter := *stage
	encounter.EnemyLv = min(encounter.EnemyLv, max(1, gachaCaptainLevel(state)))
	return &encounter
}

func addGachaDailyDungeons(book *GachaVoyageCatalog) {
	rules := gachaDailyDungeons
	for index, base := range rules.Resources {
		base.Img = gachaCatalog.Stages[index].Img
		base.Cost = gachaMarket.DungeonStamina[index]
		base.Prize = slices.Clone(base.Prize)
		for i := range base.Prize {
			if base.Prize[i].Item == "gold" {
				base.Prize[i].Amount = gachaCatalog.ActivityPayouts.CaravanGold
			}
		}
		base.Prize = append(base.Prize, GachaVoyagePrize{"dungeon_coin", gachaMarket.DungeonCoins[index]})
		group := GachaDailyDungeonGroup{ID: base.ID, Name: base.Name, Kind: "resources"}
		for level := rules.FirstTierMaxLevel; level <= rules.MaxLevel; level += rules.LevelStep {
			point := base
			point.ID = base.ID
			if level != rules.FirstTierMaxLevel {
				point.ID = fmt.Sprintf("%s_lv%d", base.ID, level)
			}
			rules.setTier(&point, base.Name, level)
			point.Kind, point.GroupID, point.AttemptKey = "resources", base.ID, base.ID
			point.DailyLimit = 3
			point.Requires = nil
			if len(group.Stages) > 0 {
				point.Requires = []string{group.Stages[len(group.Stages)-1]}
			}
			percent := 100 + (level-rules.FirstTierMaxLevel)/rules.LevelStep*rules.RewardStepPercent
			point.Prize = slices.Clone(base.Prize)
			for i := range point.Prize {
				point.Prize[i].Amount = max(1, point.Prize[i].Amount*percent/100)
			}
			book.Stages[point.ID] = &point
			group.Stages = append(group.Stages, point.ID)
		}
		book.Resources = append(book.Resources, base.ID)
		book.DailyGroups = append(book.DailyGroups, group)
	}
	for _, base := range gachaCatalog.Stages {
		if base.RelicTier != 1 {
			continue
		}
		group := GachaDailyDungeonGroup{ID: base.ID, Name: base.Name, Kind: "rift"}
		for level := rules.FirstTierMaxLevel; level <= rules.MaxLevel; level += rules.LevelStep {
			stage, sourceLevel := base, rules.FirstTierMaxLevel
			if level >= 100 {
				for _, nightmare := range gachaCatalog.Stages {
					if nightmare.RelicTier == 2 && nightmare.LootFamily == base.LootFamily {
						stage, sourceLevel = nightmare, 100
						break
					}
				}
			}
			// Keep original normal/nightmare IDs and their existing clear records.
			if level != rules.FirstTierMaxLevel && level != 100 {
				stage.ID = fmt.Sprintf("%s_lv%d", base.ID, level)
			}
			stage.UnlockStage = ""
			percent := 100 + (level-sourceLevel)/rules.LevelStep*rules.RewardStepPercent
			for i := range 2 {
				stage.Gold[i] = stage.Gold[i] * percent / 100
				stage.Mat[i] = stage.Mat[i] * percent / 100
				stage.Essence[i] = stage.Essence[i] * percent / 100
			}
			point := &GachaVoyagePoint{GachaStage: stage, Kind: "rift", GroupID: base.ID, Description: "击败元素守门人，收集本系灵印与培养材料。"}
			rules.setTier(point, base.Name, level)
			if len(group.Stages) > 0 {
				point.Requires = []string{group.Stages[len(group.Stages)-1]}
			}
			book.Stages[point.ID] = point
			group.Stages = append(group.Stages, point.ID)
		}
		book.DailyGroups = append(book.DailyGroups, group)
	}
}
