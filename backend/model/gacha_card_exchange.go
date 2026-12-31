package model

import (
	_ "embed"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

type GachaSummonMilestone struct {
	Points int            `json:"points"`
	Items  map[string]int `json:"items"`
}

type GachaCardExchangeRules struct {
	Choice        []string               `json:"choice"`
	StoneYield    map[string]int         `json:"stone_yield"`
	ShopPrice     map[string]int         `json:"shop_price"`
	SummonRewards []GachaSummonMilestone `json:"summon_rewards"`
}

const (
	gachaCardShelfSize   = 14
	gachaCardOfferShards = 5
)

var gachaCardShopRarities = []string{"B", "A", "R", "S", "SR"}

//go:embed catalogs/gacha_card_exchange.json
var gachaCardExchangeJSON []byte
var gachaCardExchange = func() GachaCardExchangeRules {
	var rules GachaCardExchangeRules
	if err := common.Unmarshal(gachaCardExchangeJSON, &rules); err != nil {
		panic(err)
	}
	for i, id := range rules.Choice {
		if g := gachaGirl(id); g == nil || g.Rarity != "SR" || gachaCardHasSource(g, "world") || slices.Contains(rules.Choice[:i], id) {
			panic("invalid SR choice roster")
		}
	}
	if len(rules.SummonRewards) == 0 || len(rules.Choice) == 0 {
		panic("invalid summon milestones")
	}
	for i, chest := range rules.SummonRewards {
		if chest.Points < 1 || chest.Points > gachaMaxResource || i > 0 && rules.SummonRewards[i-1].Points >= chest.Points || len(chest.Items) == 0 {
			panic("invalid summon milestone")
		}
		for id, n := range chest.Items {
			if gachaItems.Items[id].Name == "" || n < 1 || n > gachaMaxResource {
				panic("invalid summon reward")
			}
		}
	}
	for _, rarity := range []string{"B", "A", "R", "S", "SR", "SSR"} {
		if rules.StoneYield[rarity] < 1 || rules.StoneYield[rarity] > gachaMaxResource {
			panic("invalid card stone yield")
		}
	}
	for _, rarity := range gachaCardShopRarities {
		if rules.ShopPrice[rarity] < 1 || rules.ShopPrice[rarity] > gachaMaxResource {
			panic("invalid card stone price")
		}
	}
	// Even at the lowest quote, unlocking and dismantling a card must
	// return fewer stones than the cost of its fragments.
	for _, source := range gachaCatalog.Girls {
		price := rules.ShopPrice[source.Rarity]
		if price > 0 && int64(rules.StoneYield[source.Rarity])*gachaCardOfferShards >= int64(price)*int64(gachaCatalog.Rarity[source.Rarity].ShardToUnlock) {
			panic("card stone exchange must lose fragment value")
		}
	}
	return rules
}()

func cardStone(rarity string) string { return "card_stone_" + strings.ToLower(rarity) }

func gachaCardShopEligible(girl *GachaGirl) bool {
	return girl != nil && !gachaCardHasSource(girl, "world") && slices.Contains(gachaCardShopRarities, girl.Rarity)
}

func gachaCardOffers() []GachaShopItem {
	var items []GachaShopItem
	for _, girl := range gachaCatalog.Girls {
		if gachaCardShopEligible(&girl) {
			items = append(items, GachaShopItem{ID: "card_offer_" + girl.ID, Shop: "card", Resource: girl.ID, Amount: gachaCardOfferShards, Limit: 1, Price: gachaCardExchange.ShopPrice[girl.Rarity], Currency: cardStone(girl.Rarity)})
		}
	}
	return items
}

func drawGachaCardShelf(random func(int) (int, error)) ([]string, error) {
	pool := gachaCardOffers()
	if len(pool) < gachaCardShelfSize {
		return nil, ErrGachaRunState
	}
	// Give even small rarity pools a slot, then fill the shelf without replacement.
	for i := 0; i < gachaCardShelfSize; i++ {
		candidates := make([]int, 0, len(pool)-i)
		for j := i; j < len(pool); j++ {
			if i >= len(gachaCardShopRarities) || pool[j].Currency == cardStone(gachaCardShopRarities[i]) {
				candidates = append(candidates, j)
			}
		}
		if len(candidates) == 0 {
			return nil, ErrGachaRunState
		}
		pick, err := random(len(candidates))
		if err != nil {
			return nil, err
		}
		if pick < 0 || pick >= len(candidates) {
			return nil, ErrGachaRunState
		}
		j := candidates[pick]
		pool[i], pool[j] = pool[j], pool[i]
	}
	ids := make([]string, 0, gachaCardShelfSize)
	for _, rarity := range gachaCardShopRarities {
		for _, offer := range pool[:gachaCardShelfSize] {
			if offer.Currency == cardStone(rarity) {
				ids = append(ids, offer.ID)
			}
		}
	}
	return ids, nil
}

// Callers authorize the offered ID before granting an intact card.
func grantGachaExchangeCard(state *GachaGameState, girl *GachaGirl) (GachaPullResult, error) {
	own := state.Girls[girl.ID]
	pull := GachaPullResult{GirlID: girl.ID, IsNew: !gachaCardOwned(own)}
	if own == nil {
		own = &GachaOwnedGirl{Gems: newGachaGemSlots()}
		state.Girls[girl.ID] = own
	}
	if pull.IsNew {
		own.Level, own.Star = 1, gachaInitialStars(girl)
		return pull, nil
	}
	shards := gachaCatalog.Rarity[girl.Rarity].ShardToUnlock
	if shards < 1 || own.Shards < 0 || own.Shards > gachaMaxResource-shards {
		return pull, ErrGachaCapacity
	}
	own.Shards += shards
	pull.Dup, pull.Shards = true, shards
	return pull, nil
}

func isGachaCardExchangeAction(action string) bool {
	return slices.Contains([]string{"card_rebirth", "card_dismantle", "summon_chest", "summon_choice"}, action)
}

func validateGachaCardExchangeIntent(i GachaActionIntent) error {
	if i.ItemID != nil || i.OpponentID != nil || i.Squad != nil || i.StakeE != nil || i.QueueID != nil || i.RoomID != nil || i.Config != nil || i.Enabled != nil || i.Materials != nil {
		return ErrGachaIntent
	}
	if i.Action == "summon_chest" {
		if i.Count == nil || *i.Count < 1 || *i.Count > gachaMaxResource || i.GirlID != nil || i.Choice != nil {
			return ErrGachaIntent
		}
		return nil
	}
	if i.GirlID == nil || gachaGirl(*i.GirlID) == nil || i.Count != nil {
		return ErrGachaIntent
	}
	switch i.Action {
	case "summon_choice":
		if i.Choice == nil && slices.Contains(gachaCardExchange.Choice, *i.GirlID) {
			return nil
		}
	case "card_rebirth":
		if i.Choice == nil {
			return nil
		}
	case "card_dismantle":
		if i.Choice != nil && (*i.Choice == "copy" || *i.Choice == "owned") {
			return nil
		}
	}
	return ErrGachaIntent
}

func applyGachaCardExchange(tx *gorm.DB, userID int, state *GachaGameState, i GachaActionIntent, out *GachaActionResult, now time.Time) error {
	if i.Action == "summon_chest" {
		n := state.SummonChests
		tiers := gachaCardExchange.SummonRewards
		if n < 0 || n >= gachaMaxResource {
			return ErrGachaRunState
		}
		tier := tiers[n%len(tiers)]
		required := int64(n/len(tiers))*int64(tiers[len(tiers)-1].Points) + int64(tier.Points)
		if *i.Count != n+1 || int64(state.TotalPull) < required {
			return ErrGachaProgressionLimit
		}
		items := maps.Clone(tier.Items)
		if (n/len(tiers)+1)%5 != 0 {
			delete(items, "summon_sr_choice")
			if len(items) == 0 {
				items["mat_sr"] = 3
			}
		}
		if err := grantGachaDirectResources(state, items, out, now); err != nil {
			return err
		}
		state.SummonChests++
		return nil
	}
	id := *i.GirlID
	girl, own := gachaGirl(id), state.Girls[id]
	if i.Action == "summon_choice" {
		if state.Mats["summon_sr_choice"] < 1 || !slices.Contains(gachaCardExchange.Choice, id) {
			return ErrGachaFunds
		}
		pull, err := grantGachaExchangeCard(state, girl)
		if err != nil {
			return err
		}
		state.Mats["summon_sr_choice"]--
		out.Results = []GachaPullResult{pull}
		out.Drops = append(out.Drops, "自选获得 · "+girl.Name)
		return nil
	}
	if !gachaCardOwned(own) {
		return ErrGachaIntent
	}
	dismantle := i.Action == "card_dismantle"
	if dismantle && *i.Choice == "copy" {
		if own.Copies < 1 {
			return ErrGachaFunds
		}
		own.Copies--
	} else {
		if dismantle && (own.Copies > 0 || gachaCardInSavedTeam(state, id)) {
			return ErrGachaTeam
		}
		// A pending fight can still award character XP or vigil marks to its frozen participants.
		var active int64
		if err := tx.Model(&GachaRun{}).Where("user_id = ? AND status = ? AND expire_at > ?", userID, "running", now.UnixMilli()).Count(&active).Error; err != nil {
			return err
		}
		if active > 0 {
			return ErrGachaRunState
		}
		if err := resetGachaCard(state, girl, own, out, dismantle); err != nil {
			return err
		}
	}
	if dismantle {
		return grantGachaDirectResources(state, map[string]int{cardStone(girl.Rarity): gachaCardExchange.StoneYield[girl.Rarity]}, out, now)
	}
	return nil
}

const gachaInvestmentEdition = 3

type GachaCardInvestment struct {
	Paid map[string]int `json:"paid,omitempty"`
}

func gachaCardInSavedTeam(state *GachaGameState, id string) bool {
	if slices.Contains(state.Squad, id) {
		return true
	}
	for _, team := range state.ModeSquads {
		if slices.Contains(team, id) {
			return true
		}
	}
	for _, team := range state.Teams {
		if slices.Contains(team, id) {
			return true
		}
	}
	p := state.Progression
	return p != nil && (slices.Contains(p.TrialSquad, id) || slices.Contains(p.ReserveSquad, id))
}

// Refunds may only contain resources consumed by character development. Account
// rewards, another character's shards and items which remain in inventory are
// not refundable investments even when they are otherwise valid mail resources.
func validGachaInvestmentResource(girl *GachaGirl, resource string) bool {
	if girl == nil {
		return false
	}
	if resource == "shard:"+girl.ID || resource == gachaCatalog.MatByRarity[girl.Rarity] || resource == gachaEquipment.StarMat || resource == gachaEquipment.StarMarkMat {
		return true
	}
	if evidence, ok := strings.CutPrefix(resource, "evidence:"); ok {
		return gachaCases.Evidence[evidence] != ""
	}
	switch resource {
	case "potential_xp_1", "potential_xp_2", "rune_edge", "rune_ward", "rune_tempo", "gear_rivet", "awakening_alloy", "awakening_prism", "rune_ink", "rune_matrix", "gold", "token", "marks", "skill_credit", "training_ink", "break_seal", "weapon_core", "forge_ore", "iv_solvent":
		return true
	}
	for _, material := range gachaTraining.Experience.Materials {
		if resource == material.ID {
			return true
		}
	}
	for _, material := range gachaTraining.EffortMaterials {
		if resource == material.ID {
			return true
		}
	}
	for _, tier := range gachaTraining.BreakMaterials {
		if tier.Materials[resource] > 0 {
			return true
		}
	}
	for _, slot := range gachaEquipment.Slots {
		if resource == slot.LevelMat {
			return true
		}
	}
	return false
}

func validateGachaInvestments(state *GachaGameState) error {
	if state.TotalPull < 0 || state.TotalPull > gachaMaxResource || state.SummonChests < 0 || state.SummonChests > gachaMaxResource {
		return ErrGachaRunState
	}
	if state.SummonChests > 0 {
		n, tiers := state.SummonChests-1, gachaCardExchange.SummonRewards
		required := int64(n/len(tiers))*int64(tiers[len(tiers)-1].Points) + int64(tiers[n%len(tiers)].Points)
		if int64(state.TotalPull) < required {
			return ErrGachaRunState
		}
	}
	for id, own := range state.Girls {
		girl := gachaGirl(id)
		if girl == nil || own == nil {
			return ErrGachaRunState
		}
		if own.Investment == nil {
			continue
		}
		for resource, amount := range own.Investment.Paid {
			if !gachaCardOwned(own) || amount < 1 || amount > gachaResourceLimit(resource) || !validGachaInvestmentResource(girl, resource) {
				return ErrGachaRunState
			}
		}
	}
	return nil
}

func trackedGachaSpend(action string) bool {
	if action == "secondary_train" || action == "secondary_branch" {
		return true
	}
	switch action {
	case "rune_feed", "rune_rank", "card_feed", "use_manual", "star", "talent", "card_breakthrough", "effort_train", "effort_train_max", "effort_promote", "skill_point", "skill_auto", "gear_star", "gear_upgrade", "gear_auto", "awakening", "awakening_branch", "gem_socket", "potential_unlock", "potential_upgrade", "weapon_engrave", "weapon_upgrade", "weapon_awaken", "iv_roll", "vigil_ascend", "vigil_refocus", "vigil_ground":
		return true
	}
	return false
}

func gachaCardBalances(state *GachaGameState, id string) map[string]int {
	balances := maps.Clone(state.Mats)
	if balances == nil {
		balances = map[string]int{}
	}
	balances["gold"], balances["token"] = state.Gold, state.Token
	if state.Progression != nil {
		balances["marks"] = state.Progression.Marks
	}
	if state.SkillPool != nil {
		balances["skill_credit"] += state.SkillPool.Points
	}
	if state.Casebook != nil {
		for k, n := range state.Casebook.Evidence {
			balances["evidence:"+k] = n
		}
	}
	if own := state.Girls[id]; own != nil {
		balances["shard:"+id] = own.Shards
	}
	return balances
}

func initializeGachaInvestments(state *GachaGameState) error {
	switch state.CardInvestmentEdition {
	case gachaInvestmentEdition:
		return validateGachaInvestments(state)
	case 1, 2:
		if err := validateGachaInvestments(state); err != nil {
			return err
		}
		if state.CardInvestmentEdition == 2 {
			for _, own := range state.Girls {
				if own.Investment == nil {
					continue
				}
				if err := convertGachaResourceGold(own.Investment.Paid, gachaLegacyGoldUnit); err != nil {
					return err
				}
			}
		}
		state.CardInvestmentEdition = gachaInvestmentEdition
		return nil
	case 0:
		return reconstructGachaInvestments(state)
	default:
		return ErrGachaRunState
	}
}

// Saves from before the ledger recorded ranks and equipment, but not book types,
// discarded IV rolls or the mix of effort materials. Credit their retained
// development once, using basic manuals and the immutable historical schedules.
func reconstructGachaInvestments(state *GachaGameState) error {
	for id, own := range state.Girls {
		if own == nil || !validGachaCultivationState(own) || own.Investment != nil && len(own.Investment.Paid) != 0 {
			return ErrGachaRunState
		}
		if !gachaCardOwned(own) {
			continue
		}
		girl := gachaGirl(id)
		if girl == nil {
			return ErrGachaRunState
		}
		if own.RuneLevel != 0 || own.RuneRank != 0 || own.RuneXP != 0 {
			return ErrGachaRunState
		}
		if own.Training != nil && (own.Training.Grade > 6 || own.Training.Stage >= 12) {
			return ErrGachaRunState
		}
		for _, slot := range gachaReformLegacy.Equipment.Slots {
			piece := gachaEquipmentPiece(own, slot.ID)
			if piece.Level > 30 || piece.Star > 15 {
				return ErrGachaRunState
			}
		}
		paid := map[string]int{}
		add := func(key string, amount int) {
			if amount > 0 {
				paid[key] += amount
			}
		}
		mat := gachaCatalog.MatByRarity[girl.Rarity]
		for star := gachaInitialStars(girl) + 1; star <= own.Star; star++ {
			add("shard:"+id, legacyGachaStarShardCost(girl, star))
			cost := gachaCatalog.MatStarCost[girl.Rarity]
			if star >= gachaFirstAdvancedStar {
				cost *= gachaReformLegacy.Cultivation.AdvancedMatMultiplier[star-gachaFirstAdvancedStar]
			}
			add(mat, cost)
		}
		xp := own.Exp
		for lv := 1; lv < own.Level; lv++ {
			xp += gachaLevelCost(lv)
		}
		add("training_manual", xp/gachaReformLegacy.Training.Experience.Materials[0].XP)
		for _, slot := range gachaReformLegacy.Equipment.Slots {
			piece := gachaEquipmentPiece(own, slot.ID)
			for _, cost := range gachaReformLegacy.Equipment.LevelCosts[:piece.Level] {
				add(slot.LevelMat, cost)
			}
			for k, cost := range gachaReformLegacy.Equipment.StarCosts[:piece.Star] {
				add(gachaReformLegacy.Equipment.StarMat, cost)
				add(gachaReformLegacy.Equipment.StarMarkMat, gachaReformLegacy.Equipment.StarMarkCosts[k])
			}
		}
		for _, cost := range gachaReformLegacy.Cultivation.WeaponCores[:own.WeaponAwake] {
			add("weapon_core", cost)
		}
		if own.WeaponRune != "" {
			add("forge_ore", gachaReformLegacy.Cultivation.WeaponRuneOre)
		}
		for _, cost := range gachaReformLegacy.Cultivation.PotentialMats[:own.Potential] {
			add(mat, cost)
		}
		if own.Awakening < 0 || own.Awakening > len(state.ProgressionRules.AwakeningCosts) {
			return ErrGachaRunState
		}
		for _, cost := range state.ProgressionRules.AwakeningCosts[:own.Awakening] {
			add("marks", cost)
		}
		for _, socket := range gachaReformLegacy.Cultivation.Artifacts.GemSockets[:own.Sockets] {
			add("gold", socket.Gold)
			add(mat, socket.Mat)
		}
		if len(own.TalentNodes) != 0 {
			return ErrGachaRunState
		}
		if own.Talent != "" {
			add("gold", 500)
			add(mat, 5)
		}
		if len(own.IVValues) > 0 {
			add("gold", gachaReformLegacy.Cultivation.Individual.Gold)
			add("iv_solvent", gachaReformLegacy.Cultivation.Individual.Solvent)
		}
		if vigil := own.Vigil; vigil != nil {
			for k, rank := range gachaVigil.Ranks[:vigil.Rank] {
				add("break_seal", rank.Seals)
				ev := rank.Evidence
				if k == 1 {
					ev = vigilPath(vigil.Path).aspect(vigil.Aspect).Evidence
				}
				for key, n := range ev {
					add("evidence:"+key, n)
				}
			}
		}
		if train := own.Training; train != nil {
			steps := train.Plus
			for _, grade := range gachaReformLegacy.Training.Grades[:train.Grade] {
				steps += grade.MaxPlus + 1
			}
			prices := gachaReformLegacy.Training.BreakCost
			for k := 0; k < steps; k++ {
				add("gold", prices.GoldBase+prices.GoldStep*k)
				add("training_ink", prices.InkBase+prices.InkStep*k+k*(k+1)/2)
				add("break_seal", (k+1)/prices.SealInterval)
			}
			// Colored breakthrough materials were introduced with this ledger.
			// A retained legacy rank never proves payment of these new costs.
			floor := 0
			for k, stage := range gachaReformLegacy.Training.EffortStages[:train.Stage+1] {
				if k > 0 {
					add("break_seal", stage.Seals)
				}
				for _, stat := range gachaReformLegacy.Training.EffortStats {
					progressed := max(0, min(stage.Cap, train.Effort[stat.ID])-floor)
					sessions := (progressed + stage.Gain - 1) / stage.Gain
					add("effort_stone", sessions*stage.Ink)
					add("gold", sessions*(gachaReformLegacy.Training.EffortGoldBase+k*gachaReformLegacy.Training.EffortGoldStep))
				}
				floor = stage.Cap
			}
			for _, rank := range train.Skills {
				add("skill_credit", rank)
				add("gold", rank*gachaReformLegacy.Training.SkillPool.UpgradeGoldBase+rank*(rank-1)/2*gachaReformLegacy.Training.SkillPool.UpgradeGoldStep)
			}
		}
		if paid["gold"] > gachaMaxGold/gachaGoldUnit {
			return ErrGachaRunState
		}
		if paid["gold"] > 0 {
			paid["gold"] *= gachaGoldUnit
		}
		own.Investment = &GachaCardInvestment{Paid: paid}
	}
	state.CardInvestmentEdition = gachaInvestmentEdition
	return validateGachaInvestments(state)
}

type gachaCardSpend map[string]int

func beginGachaCardSpend(state *GachaGameState, i GachaActionIntent) gachaCardSpend {
	if i.GirlID == nil || !trackedGachaSpend(i.Action) {
		return nil
	}
	return gachaCardBalances(state, *i.GirlID)
}

func (before gachaCardSpend) record(state *GachaGameState, i GachaActionIntent) error {
	if before == nil {
		return nil
	}
	own := state.Girls[*i.GirlID]
	if !gachaCardOwned(own) {
		return ErrGachaRunState
	}
	if own.Investment == nil {
		own.Investment = &GachaCardInvestment{}
	}
	after := gachaCardBalances(state, *i.GirlID)
	for k, b := range before {
		n := b - after[k]
		if n <= 0 {
			continue
		}
		if !validGachaInvestmentResource(gachaGirl(*i.GirlID), k) {
			return ErrGachaRunState
		}
		if own.Investment.Paid == nil {
			own.Investment.Paid = map[string]int{}
		}
		if own.Investment.Paid[k] > gachaResourceLimit(k)-n {
			return ErrGachaCapacity
		}
		own.Investment.Paid[k] += n
	}
	return nil
}

func resetGachaCard(state *GachaGameState, girl *GachaGirl, own *GachaOwnedGirl, out *GachaActionResult, dismantle bool) error {
	if state.ChipForge != nil && state.ChipForge.GirlID == girl.ID {
		return ErrGachaCultivationLocked
	}
	trained := own.Investment != nil && len(own.Investment.Paid) > 0 || own.Level != 1 || own.Exp != 0 || own.Star != gachaInitialStars(girl) || own.Vigil != nil || own.Training != nil || own.Sockets > 0 || own.Potential > 0 || own.WeaponLevel > 0 || len(own.Equipment) > 0 || own.Awakening > 0 || own.Talent != "" || len(own.IVValues) > 0
	if !trained && !dismantle {
		return ErrGachaCultivationLocked
	}
	// Check the complete refund before changing balances or unequipping items.
	// The action transaction also rolls back subsequent failure (e.g. full stones).
	if own.Investment != nil {
		for id, n := range own.Investment.Paid {
			if n < 1 || n > gachaResourceLimit(id) || !validGachaInvestmentResource(girl, id) {
				return ErrGachaRunState
			}
			held, ok := gachaIssuedResource(state, id)
			if key, evidence := strings.CutPrefix(id, "evidence:"); evidence {
				held, ok = 0, true
				if state.Casebook != nil {
					held = state.Casebook.Evidence[key]
				}
			}
			if !ok || held < 0 || held > gachaResourceLimit(id)-n {
				return ErrGachaCapacity
			}
		}
	}
	for _, bag := range []struct {
		slots []string
		stock map[string]int
	}{{own.Gems, state.GemInventory}, {own.Chips, state.ChipInventory}} {
		counts := map[string]int{}
		for _, item := range bag.slots {
			if item != "" {
				counts[item]++
			}
		}
		for item, n := range counts {
			if bag.stock == nil || bag.stock[item] < 0 || bag.stock[item] > gachaMaxResource-n {
				return ErrGachaCapacity
			}
		}
	}
	if own.Carry != "" && (state.CarryInventory == nil || state.CarryInventory[own.Carry] >= gachaMaxResource) {
		return ErrGachaCapacity
	}
	if own.Curio != "" {
		item, ok := parseGachaCurio(own.Curio)
		if !ok {
			return ErrGachaRunState
		}
		if item.Open {
			return ErrGachaCultivationLocked
		}
		if state.CurioInventory == nil || state.CurioInventory[own.Curio] >= gachaMaxResource {
			return ErrGachaCapacity
		}
	}
	if own.Investment != nil {
		for _, id := range slices.Sorted(maps.Keys(own.Investment.Paid)) {
			n := own.Investment.Paid[id]
			if n <= 0 {
				return ErrGachaRunState
			}
			name := id
			if key, ok := strings.CutPrefix(id, "evidence:"); ok {
				stock := gachaEvidence(state)
				if gachaCases.Evidence[key] == "" || stock[key] > gachaMaxResource-n {
					return ErrGachaCapacity
				}
				stock[key] += n
				name = gachaCases.Evidence[key]
			} else {
				held, ok := gachaIssuedResource(state, id)
				if !ok || held > gachaResourceLimit(id)-n {
					return ErrGachaCapacity
				}
				setGachaMailResource(state, id, held+n)
				name = gachaMailResourceName(id)
			}
			out.Drops = append(out.Drops, fmt.Sprintf("%s +%d", name, n))
		}
	}
	for _, bag := range []struct {
		slots []string
		stock map[string]int
	}{{own.Gems, state.GemInventory}, {own.Chips, state.ChipInventory}} {
		for _, item := range bag.slots {
			if item != "" {
				if bag.stock[item] >= gachaMaxResource {
					return ErrGachaCapacity
				}
				bag.stock[item]++
			}
		}
	}
	if own.Carry != "" {
		if err := applyGachaCarryAction(state, GachaActionIntent{Action: "carry_remove", GirlID: &girl.ID}, out); err != nil {
			return err
		}
	}
	// Sigils live in the account inventory already. Resetting its reference unequips it.
	if own.Curio != "" {
		state.CurioInventory[own.Curio]++
	}
	next := GachaOwnedGirl{Gems: newGachaGemSlots(), Shards: own.Shards, Copies: own.Copies}
	if !dismantle {
		next.Star, next.Level = gachaInitialStars(girl), 1
		next.Investment = &GachaCardInvestment{}
	}
	*own = next
	// Daily quotas belong to the account/card identity and survive rebirth,
	// dismantling and reacquisition. Only the normal day rollover clears them.
	return nil
}
