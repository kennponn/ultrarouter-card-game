package model

import (
	_ "embed"
	"fmt"
	"strings"

	"github.com/QuantumNous/new-api/common"
)

//go:embed catalogs/gacha_high_seas.json
var highSeasData []byte

type highSeasRegion struct {
	Level                                          int
	Name, Landmark, Element, Mechanic, Card, Guard string
	Story, Hard, Nightmare                         []string
	Scales                                         map[string]highSeasScale
	ApproachScales                                 map[string]highSeasScale `json:"approach_scales"`
}

// These multipliers apply to each difficulty tier's enemy stat profile.
type highSeasScale struct{ HP, Atk, Def float64 }

//go:embed catalogs/gacha_high_seas_scale.json
var highSeasScaleData []byte

func addHighSeasChapters(book *GachaVoyageCatalog) {
	var regions []highSeasRegion
	if err := common.Unmarshal(highSeasData, &regions); err != nil {
		panic(err)
	}
	var scales []highSeasScale
	if err := common.Unmarshal(highSeasScaleData, &scales); err != nil || len(scales) != 3 {
		panic("invalid high seas stat scale")
	}
	for index, region := range regions {
		number := len(book.Chapters) + 1
		previous := book.Chapters[number-2]
		chapter := GachaVoyageChapter{ID: fmt.Sprintf("c%d", number), Name: region.Name, Landmark: region.Landmark, Routes: map[string][]string{}, Chests: map[string][]GachaVoyageChest{}}
		for tier, mode := range []string{"story", "hard", "nightmare"} {
			names := [][]string{region.Story, region.Hard, region.Nightmare}[tier]
			scale := scales[tier]
			if local, ok := region.Scales[mode]; ok {
				if local.HP <= 0 || local.Atk <= 0 || local.Def <= 0 {
					panic("invalid regional high seas stat scale")
				}
				scale.HP *= local.HP
				scale.Atk *= local.Atk
				scale.Def *= local.Def
			}
			for node, name := range names {
				id := fmt.Sprintf("v%d%s%d", number, []string{"s", "h", "n"}[tier], node+1)
				last := node == len(names)-1
				pointScale := scale
				if local, ok := region.ApproachScales[mode]; ok && !last {
					if local.HP <= 0 || local.Atk <= 0 || local.Def <= 0 {
						panic("invalid approach high seas stat scale")
					}
					pointScale.HP *= local.HP
					pointScale.Atk *= local.Atk
					pointScale.Def *= local.Def
				}
				point := &GachaVoyagePoint{Kind: mode, CaptainMin: region.Level, GachaStage: GachaStage{
					ID: id, Name: name, Img: gachaCatalog.Stages[7+index%5].Img, EnemyLv: min(gachaCatalog.Growth.MaxLevel, region.Level+node+3*tier),
					Waves: 2 + tier, EnemyCount: 4 + tier, HasBoss: last, EnemyElem: region.Element, Mechanic: region.Mechanic,
					StarRound: 12 + tier*4, Exp: 280 + index*40 + node*10 + 60*tier,
					HPScale: pointScale.HP, AtkScale: pointScale.Atk, DefScale: pointScale.Def,
				}, Description: []string{"突破守军，夺回航标。", "连续突破三波守军，留意属性克制。", "守关伙伴随末波登场，开战前可查看其身份。"}[tier]}
				if tier == 2 {
					point.Guard = region.Guard
				}
				if node > 0 {
					point.Requires = []string{chapter.Routes[mode][node-1]}
				} else {
					prior := previous.Routes[mode]
					point.Requires = []string{prior[len(prior)-1]}
					if tier > 0 {
						earlier := chapter.Routes[[]string{"story", "hard"}[tier-1]]
						point.Requires = append(point.Requires, earlier[len(earlier)-1])
					}
				}
				point.Prize = []GachaVoyagePrize{{"gold", 110 + index*12 + tier*90}, {"training_ink", 3 + index + tier}}
				switch tier {
				case 0:
					point.Prize = append(point.Prize, GachaVoyagePrize{[]string{"gear_plate", "gear_thread", "effort_stone"}[node], 3 + index})
					point.Prize = append(point.Prize, voyageBreakMaterialDrops(region.Level, node)...)
				case 1:
					point.Prize = append(point.Prize, GachaVoyagePrize{"gear_rivet", 3 + index}, GachaVoyagePrize{"break_seal", 1 + index/2})
				case 2:
					point.Prize = append(point.Prize, GachaVoyagePrize{"forge_ore", 4 + index}, GachaVoyagePrize{"effort_advanced", 2 + index/2})
				}
				if last && tier > 0 {
					point.Prize = append(point.Prize, GachaVoyagePrize{"shard:" + region.Card, tier})
				}
				book.Stages[id] = point
				chapter.Routes[mode] = append(chapter.Routes[mode], id)
			}
			for step := 1; step <= 3; step++ {
				chapter.Chests[mode] = append(chapter.Chests[mode], GachaVoyageChest{ID: fmt.Sprintf("%s-%s-%d", chapter.ID, mode, step), Stars: len(names) * step,
					Prize: []GachaVoyagePrize{{"gold", 150 * number * step}, {[]string{"training_manual", "forge_ore", "route_badge"}[step-1], (tier + 1) * step}}})
			}
		}
		book.Chapters = append(book.Chapters, chapter)
	}
}

// The advanced materials become farmable in the chapter that unlocks their
// breakthrough. A color band remains available after later colors open.
func voyageBreakMaterialTier(level int) *GachaBreakMaterialTier {
	for index := len(gachaTraining.BreakMaterials) - 1; index >= 0; index-- {
		if tier := &gachaTraining.BreakMaterials[index]; level >= tier.Level {
			return tier
		}
	}
	return nil
}

func voyageBreakMaterialDrops(level, node int) []GachaVoyagePrize {
	tier := voyageBreakMaterialTier(level)
	if tier == nil {
		return nil
	}
	amount := 1 + (level-tier.Level)/10
	prefix := "break_" + tier.Color + "_"
	switch node {
	case 0:
		return []GachaVoyagePrize{{prefix + "crystal", amount + 1}}
	case 1:
		return []GachaVoyagePrize{{prefix + "leaf", amount + 1}}
	case 2:
		return []GachaVoyagePrize{{prefix + "core", amount}, {prefix + "sigil", amount}}
	}
	return nil
}

func voyageChapterLevel(book *GachaVoyageCatalog, index int) int {
	if index < 4 {
		return []int{10, 25, 40, 55}[index]
	}
	return book.Stages[book.Chapters[index].Routes["story"][0]].CaptainMin
}

// Chest cards follow each chapter's permanent shard source, independently of
// weekly pools. Early chapters keep their existing dedicated whole-card prizes.
func voyageChestCard(book *GachaVoyageCatalog, index int) string {
	if index < 4 {
		return []string{"c02", "xs031", "xs035", "c13"}[index]
	}
	route := book.Chapters[index].Routes["hard"]
	for _, prize := range book.Stages[route[len(route)-1]].Prize {
		if card, ok := strings.CutPrefix(prize.Item, "shard:"); ok {
			return card
		}
	}
	panic("high seas chapter has no permanent chest card")
}

// A full ordinary chapter supplies roughly two cards' next five levels and
// two individual breakthroughs, leaving a six-card team to farm the remainder.
// Books advance with the chapter; ink/seals follow the actual reachable grade.
func voyageTrainingChest(level, step int) []GachaVoyagePrize {
	bookTier := 0
	if level >= 20 {
		bookTier = 1
	}
	if level >= 40 {
		bookTier = 2
	}
	if level >= 70 {
		bookTier = 3
	}
	material := gachaTraining.Experience.Materials[bookTier]
	xp := 0
	// The final chapter supports the last five levels of the remaining roster.
	start := min(level, gachaCatalog.Growth.MaxLevel-5)
	for next := start; next < start+5; next++ {
		xp += gachaLevelCost(next)
	}
	books := max(1, (xp*step+3*material.XP-1)/(3*material.XP))
	completed := 0
grades:
	for index, grade := range gachaTraining.Grades {
		for _, gate := range grade.PlusLevels {
			if gate > level {
				break grades
			}
			completed++
		}
		if index+1 == len(gachaTraining.Grades) || gachaTraining.Grades[index+1].Level > level {
			break
		}
		completed++
	}
	cost := gachaTraining.BreakCost
	ink := cost.InkBase + cost.InkStep*completed + completed*(completed+1)/2
	seals := (completed + 1) / cost.SealInterval
	prizes := []GachaVoyagePrize{
		{material.ID, books},
		{"training_ink", (ink*step + 2) / 3},
		{"break_seal", max(1, (seals*step+2)/3)},
	}
	if tier := voyageBreakMaterialTier(level); tier != nil {
		for _, suffix := range []string{"crystal", "leaf", "core", "sigil"} {
			id := "break_" + tier.Color + "_" + suffix
			prizes = append(prizes, GachaVoyagePrize{id, (tier.Materials[id]*step + 11) / 12})
		}
	}
	return prizes
}

func appendVoyagePrize(chest *GachaVoyageChest, prize GachaVoyagePrize) {
	for index := range chest.Prize {
		if chest.Prize[index].Item == prize.Item {
			chest.Prize[index].Amount += prize.Amount
			return
		}
	}
	chest.Prize = append(chest.Prize, prize)
}

func configureVoyageRewards(book *GachaVoyageCatalog) {
	for index, chapter := range book.Chapters {
		for tier, mode := range []string{"story", "hard", "nightmare"} {
			for _, id := range chapter.Routes[mode] {
				point := book.Stages[id]
				point.Cost = []int{5, 10, 12}[tier]
				point.WinQuota = GachaArenaQuotaPerE
				if tier > 0 {
					point.WinQuota = 2 * GachaArenaQuotaPerE
					point.DailyLimit = 3
					point.ExtraSweepPrice = []int{0, 25, 40}[tier]
				}
				if tier == 0 {
					point.ShardSR, point.ShardSSR = 0, 0
				}
			}
			for i := range chapter.Chests[mode] {
				chest := &chapter.Chests[mode][i]
				token := []int{40, 95, 240}[i] + index*[]int{8, 15, 30}[i] + tier*[]int{20, 35, 70}[i]
				chest.Prize = append(chest.Prize, GachaVoyagePrize{"token", token})
				if tier == 0 {
					for _, prize := range voyageTrainingChest(voyageChapterLevel(book, index), i+1) {
						appendVoyagePrize(chest, prize)
					}
				}
				if tier == 1 {
					card := voyageChestCard(book, index)
					if index >= 7 && i == 2 && gachaGirl(card).Rarity != "SSR" {
						card = "c04"
					}
					chest.Prize = append(chest.Prize, GachaVoyagePrize{"card:" + card, 1})
				}
				if tier == 2 {
					chest.Prize = append(chest.Prize, GachaVoyagePrize{"weapon_core", 1 + index/3 + i}, GachaVoyagePrize{"effort_advanced", 2 + index + i})
					if i == 2 {
						chest.Prize = append(chest.Prize, GachaVoyagePrize{"chip_ticket", 2 + index/3})
					}
				}
			}
		}
	}
}

func voyageCardPrize(id string) (*GachaGirl, bool) {
	card, whole := strings.CutPrefix(id, "card:")
	if !whole {
		var shard bool
		card, shard = strings.CutPrefix(id, "shard:")
		if !shard {
			return nil, false
		}
	}
	return gachaGirl(card), whole
}

func grantVoyageCard(state *GachaGameState, girl *GachaGirl) {
	own := state.Girls[girl.ID]
	if gachaCardOwned(own) {
		own.Copies++
		return
	}
	if own == nil {
		own = &GachaOwnedGirl{Gems: newGachaGemSlots()}
		state.Girls[girl.ID] = own
	}
	own.Level, own.Star = 1, gachaInitialStars(girl)
}
