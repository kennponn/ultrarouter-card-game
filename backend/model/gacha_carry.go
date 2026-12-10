package model

import (
	_ "embed"
	"fmt"

	"github.com/QuantumNous/new-api/common"
)

const gachaMasteryLootVersion = 6

type GachaCarryItem struct {
	Set    string             `json:"set"`
	Stat   string             `json:"stat"`
	Value  int                `json:"value"`
	Effect GachaArtifactBonus `json:"effect"`
	Recipe map[string]int     `json:"recipe"`
}

type GachaCarrySet struct {
	Name  string               `json:"name"`
	Tiers []GachaArtifactBonus `json:"tiers"`
}

type GachaCarryRules struct {
	Fusion  GachaCarryFusionRules     `json:"fusion"`
	Items   map[string]GachaCarryItem `json:"items"`
	Sets    map[string]GachaCarrySet  `json:"sets"`
	Drops   map[string]int            `json:"drops"`
	LevelXP []int                     `json:"level_xp"`
	Stones  map[string]int            `json:"stones"`
}

type GachaCarryFusionTier struct {
	Gold    int      `json:"gold"`
	Outputs []string `json:"outputs"`
}

type GachaCarryFusionRules struct {
	Copies int                             `json:"copies"`
	Tiers  map[string]GachaCarryFusionTier `json:"tiers"`
}

//go:embed catalogs/gacha_carry.json
var gachaCarryJSON []byte

var gachaCarry = func() GachaCarryRules {
	var rules GachaCarryRules
	if err := common.Unmarshal(gachaCarryJSON, &rules); err != nil {
		panic(err)
	}
	if rules.Fusion.Copies < 2 || rules.Fusion.Copies > 100 {
		panic("invalid carry fusion copies")
	}
	for quality, tier := range rules.Fusion.Tiers {
		grade, ok := gachaItems.Qualities[quality]
		if !ok || tier.Gold < 1 || tier.Gold > gachaMaxResource || len(tier.Outputs) == 0 {
			panic("invalid carry fusion tier")
		}
		seen := map[string]bool{}
		for _, id := range tier.Outputs {
			_, exists := rules.Items[id]
			if !exists || seen[id] || gachaItems.Qualities[gachaItems.Items[id].Quality].Rank <= grade.Rank {
				panic("invalid carry fusion output")
			}
			seen[id] = true
		}
	}
	return rules
}()

func validGachaCarryState(state *GachaGameState) bool {
	worn := map[string]int{}
	maximum := gachaCarry.LevelXP[len(gachaCarry.LevelXP)-1]
	for _, own := range state.Girls {
		if own == nil || own.CarryXP < 0 || own.CarryXP > maximum || own.Carry == "" && own.CarryXP != 0 {
			return false
		}
		if own.Carry != "" {
			if _, ok := gachaCarry.Items[own.Carry]; !ok || own.Star == 0 {
				return false
			}
			worn[own.Carry]++
		}
	}
	for id, count := range state.CarryInventory {
		if _, ok := gachaCarry.Items[id]; !ok || count < 0 || count > gachaMaxResource-worn[id] {
			return false
		}
	}
	for id, copies := range state.CarryStoredXP {
		if _, known := gachaCarry.Items[id]; !known {
			return false
		}
		remaining := state.CarryInventory[id]
		for xp, count := range copies {
			if xp <= 0 || xp > maximum || count < 1 || count > remaining {
				return false
			}
			remaining -= count
		}
	}
	return true
}

func gachaCarryLevel(xp int) int {
	level := 1
	for index, threshold := range gachaCarry.LevelXP {
		if xp < threshold {
			break
		}
		level = index + 1
	}
	return level
}

func grantGachaCarry(state *GachaGameState, id string, amount int) error {
	owned := state.CarryInventory[id]
	for _, girl := range state.Girls {
		if girl != nil && girl.Carry == id {
			owned++
		}
	}
	if _, ok := gachaCarry.Items[id]; !ok || amount < 1 || owned > gachaMaxResource-amount {
		return ErrGachaCapacity
	}
	if state.CarryInventory == nil {
		state.CarryInventory = map[string]int{}
	}
	state.CarryInventory[id] += amount
	return nil
}

func validateGachaCarryIntent(intent GachaActionIntent) error {
	if intent.Action == "carry_fuse" {
		return validateGachaCarryFusionIntent(intent)
	}
	if intent.Count != nil || intent.Enabled != nil || intent.Choice != nil || intent.Squad != nil || intent.Config != nil || intent.QueueID != nil || intent.RoomID != nil || intent.OpponentID != nil || intent.StakeE != nil {
		return ErrGachaIntent
	}
	switch intent.Action {
	case "carry_enhance":
		if intent.GirlID == nil || gachaGirl(*intent.GirlID) == nil || intent.ItemID == nil || gachaCarry.Stones[*intent.ItemID] <= 0 {
			return ErrGachaIntent
		}
		return nil
	case "carry_craft":
		if intent.GirlID != nil || intent.ItemID == nil {
			return ErrGachaIntent
		}
	case "carry_equip", "carry_remove":
		if intent.GirlID == nil || gachaGirl(*intent.GirlID) == nil || (intent.Action == "carry_equip") != (intent.ItemID != nil) {
			return ErrGachaIntent
		}
	default:
		return ErrGachaIntent
	}
	if intent.ItemID != nil {
		if _, ok := gachaCarry.Items[*intent.ItemID]; !ok {
			return ErrGachaIntent
		}
	}
	return nil
}

func applyGachaCarryAction(state *GachaGameState, intent GachaActionIntent, result *GachaActionResult) error {
	if intent.Action == "carry_fuse" {
		return applyGachaCarryFusion(state, intent, result)
	}
	if state.CarryInventory == nil {
		state.CarryInventory = map[string]int{}
	}
	if intent.Action == "carry_craft" {
		id := *intent.ItemID
		item := gachaCarry.Items[id]
		for mat, cost := range item.Recipe {
			if state.Mats[mat] < cost {
				return ErrGachaFunds
			}
		}
		if err := grantGachaCarry(state, id, 1); err != nil {
			return err
		}
		for mat, cost := range item.Recipe {
			state.Mats[mat] -= cost
		}
		result.Drops = append(result.Drops, gachaItems.Items[id].Name+" x1")
		return nil
	}
	own := state.Girls[*intent.GirlID]
	if !gachaCardOwned(own) {
		return ErrGachaIntent
	}
	if intent.Action == "carry_enhance" {
		stone := *intent.ItemID
		maximum := gachaCarry.LevelXP[len(gachaCarry.LevelXP)-1]
		if own.Carry == "" || own.CarryXP >= maximum {
			return ErrGachaCultivationLocked
		}
		if state.Mats[stone] < 1 {
			return ErrGachaFunds
		}
		state.Mats[stone]--
		own.CarryXP = min(maximum, own.CarryXP+gachaCarry.Stones[stone])
		result.Drops = append(result.Drops, fmt.Sprintf("%s · 等级 %d / 经验 %d", gachaItems.Items[own.Carry].Name, gachaCarryLevel(own.CarryXP), own.CarryXP))
		return nil
	}
	next := ""
	if intent.ItemID != nil {
		next = *intent.ItemID
	}
	if own.Carry == next {
		return ErrGachaIntent
	}
	if next != "" && state.CarryInventory[next] < 1 {
		return ErrGachaFunds
	}
	if own.Carry != "" {
		if state.CarryInventory[own.Carry] >= gachaMaxResource {
			return ErrGachaCapacity
		}
		state.CarryInventory[own.Carry]++
		if own.CarryXP > 0 {
			if state.CarryStoredXP == nil {
				state.CarryStoredXP = map[string]map[int]int{}
			}
			if state.CarryStoredXP[own.Carry] == nil {
				state.CarryStoredXP[own.Carry] = map[int]int{}
			}
			state.CarryStoredXP[own.Carry][own.CarryXP]++
		}
		result.Drops = append(result.Drops, "已归还 · "+gachaItems.Items[own.Carry].Name)
	}
	own.CarryXP = 0
	if next != "" {
		copies := state.CarryStoredXP[next]
		for xp := range copies {
			own.CarryXP = max(own.CarryXP, xp)
		}
		if own.CarryXP > 0 {
			copies[own.CarryXP]--
			if copies[own.CarryXP] == 0 {
				delete(copies, own.CarryXP)
			}
		}
		state.CarryInventory[next]--
		result.Drops = append(result.Drops, "已携带 · "+gachaItems.Items[next].Name)
	}
	own.Carry = next
	return nil
}

func validateGachaCarryFusionIntent(intent GachaActionIntent) error {
	if intent.GirlID != nil || intent.ItemID != nil || intent.Count != nil || intent.Enabled != nil || intent.Squad != nil || intent.Config != nil || intent.QueueID != nil || intent.RoomID != nil || intent.OpponentID != nil || intent.StakeE != nil || intent.Choice == nil || len(intent.Materials) == 0 || len(intent.Materials) > len(gachaCarry.Items) {
		return ErrGachaIntent
	}
	if _, ok := gachaCarry.Fusion.Tiers[*intent.Choice]; !ok {
		return ErrGachaIntent
	}
	total := 0
	for id, count := range intent.Materials {
		if _, ok := gachaCarry.Items[id]; !ok || gachaItems.Items[id].Quality != *intent.Choice || count < 1 || count > gachaCarry.Fusion.Copies {
			return ErrGachaIntent
		}
		total += count
	}
	if total != gachaCarry.Fusion.Copies {
		return ErrGachaIntent
	}
	return nil
}

func applyGachaCarryFusion(state *GachaGameState, intent GachaActionIntent, result *GachaActionResult) error {
	if err := validateGachaCarryFusionIntent(intent); err != nil {
		return err
	}
	tier := gachaCarry.Fusion.Tiers[*intent.Choice]
	if state.Gold < tier.Gold {
		return ErrGachaFunds
	}
	for id, count := range intent.Materials {
		available := state.CarryInventory[id]
		for _, trained := range state.CarryStoredXP[id] {
			available -= trained
		}
		if available < count {
			return ErrGachaFunds
		}
	}
	// The server draws only after all inputs are validated. Equipped and trained
	// copies are excluded; the action transaction also persists the replay receipt.
	index, err := gachaRandom(len(tier.Outputs))
	if err != nil {
		return err
	}
	id := tier.Outputs[index]
	if err := grantGachaCarry(state, id, 1); err != nil {
		return err
	}
	for key, count := range intent.Materials {
		state.CarryInventory[key] -= count
	}
	state.Gold -= tier.Gold
	result.Drops = append(result.Drops, fmt.Sprintf("藏具合成 · %s x1 · 金币 −%d", gachaItems.Items[id].Name, tier.Gold))
	return nil
}

func applyGachaCarryEffects(unit *gachaCombatUnit, state *GachaGameState, item GachaCarryItem) {
	f := state.starFactors(unit.GirlID, state.Girls[unit.GirlID])
	applyGachaCultivationEffect(unit, item.Effect.Stat, gemBonusRound(float64(item.Effect.Value)*f.B))
	distinct := map[string]bool{}
	for _, id := range state.Squad {
		if own := state.Girls[id]; own != nil && own.Star > 0 && gachaCarry.Items[own.Carry].Set == item.Set {
			distinct[own.Carry] = true
		}
	}
	for _, tier := range gachaCarry.Sets[item.Set].Tiers {
		if len(distinct) >= tier.Count {
			applyGachaCultivationEffect(unit, tier.Stat, tier.Value)
		}
	}
}

func gachaMaterialStageKind(stage *GachaStage) string {
	switch {
	case stage.RelicTier >= 2:
		return "nightmare"
	case stage.RelicTier == 1:
		return "rift"
	case stage.HasBoss:
		return "campaign_boss"
	default:
		return "campaign"
	}
}

func awardGachaMasteryLoot(state *GachaGameState, stage *GachaStage, result *GachaFinishResult) error {
	amount := gachaCarry.Drops[gachaMaterialStageKind(stage)]
	if state.Mats["route_badge"] > gachaMaxResource-amount {
		return ErrGachaCapacity
	}
	if err := awardGachaTrainingLoot(state, stage, result); err != nil {
		return err
	}
	state.Mats["route_badge"] += amount
	result.Drops = append(result.Drops, fmt.Sprintf("%s x%d", gachaItems.Items["route_badge"].Name, amount))
	return nil
}
