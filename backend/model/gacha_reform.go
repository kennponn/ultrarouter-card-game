package model

import (
	_ "embed"
	"fmt"
	"maps"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
)

// These prices are immutable. Never value pre-ledger assets at today's prices.
//
//go:embed catalogs/gacha_reform_legacy.json
var gachaReformLegacyJSON []byte

var gachaReformLegacy = func() struct {
	Equipment   GachaEquipmentRules   `json:"equipment"`
	Training    GachaTrainingRules    `json:"training"`
	Cultivation GachaCultivationRules `json:"cultivation"`
} {
	var rules struct {
		Equipment   GachaEquipmentRules   `json:"equipment"`
		Training    GachaTrainingRules    `json:"training"`
		Cultivation GachaCultivationRules `json:"cultivation"`
	}
	if err := common.Unmarshal(gachaReformLegacyJSON, &rules); err != nil {
		panic(err)
	}
	return rules
}()

func (s *GachaGameState) reformEnabled() bool {
	return s.advancedMasteryEnabled() && !s.previousArtifactGrowth && !s.previousReform
}

// Run after the historical investment ledger has been initialized. Migration
// changes progression labels only; it never creates materials or refund credit.
func migrateGachaReform(s *GachaGameState) error {
	if s.ReformEdition == 1 {
		return nil
	}
	if s.ReformEdition != 0 || s.CardInvestmentEdition != gachaInvestmentEdition {
		return ErrGachaRunState
	}
	for _, own := range s.Girls {
		// Old slots were HP/ATK/DEF/SPD/crit/crit-damage. Preserve six rolled
		// values and their locks, mapping the two old offensive rolls to the
		// new special channels. No reroll, payment or refund is generated.
		if len(own.IVValues) == 6 {
			old := slices.Clone(own.IVValues)
			locks := own.IVLocks
			own.IVLocks = 0
			for i, j := range []int{0, 1, 2, 4, 5, 3} {
				own.IVValues[i] = old[j]
				if locks&(1<<j) != 0 {
					own.IVLocks |= 1 << i
				}
			}
		}
		if t := own.Training; t != nil && t.Grade == 6 && t.Plus > 0 {
			if t.Plus > 5 {
				return ErrGachaRunState
			}
			mapping := [][2]int{{6, 1}, {6, 5}, {7, 3}, {8, 3}, {9, 3}}
			next := mapping[t.Plus-1]
			t.Grade, t.Plus = next[0], next[1]
		}
	}
	s.ReformEdition = 1
	return nil
}

func gachaReformBreakSteps(t *GachaCardTraining) int {
	if t == nil || t.Grade < 6 {
		return 0
	}
	steps := t.Plus
	for _, grade := range gachaTraining.Grades[6:t.Grade] {
		steps += grade.MaxPlus + 1
	}
	return steps
}

func gachaArtifactXPNeeded(level int) int {
	if level >= 150 {
		return 0
	}
	return 40 + 12*(level-1) + 2*(level-1)*(level-1)
}

func gachaArtifactFeedAction(action string) bool {
	return slices.Contains([]string{"gem_level", "chip_level", "gem_refine", "chip_refine"}, action)
}

func gachaArtifactRankAction(action string) bool {
	return action == "gem_rank" || action == "chip_rank"
}

func validateGachaArtifactFeed(in GachaActionIntent) error {
	if gachaArtifactRankAction(in.Action) {
		if in.Materials == nil { // Compatibility: old clients request only blank copies.
			return nil
		}
		if in.ItemID == nil || len(in.Materials) == 0 || len(in.Materials) > 100 {
			return ErrGachaIntent
		}
		target, ok := parseGachaArtifactKey(*in.ItemID)
		if !ok || target.Gem != nil || target.Chip != strings.HasPrefix(in.Action, "chip_") || target.Rank >= 60 {
			return ErrGachaIntent
		}
		total, cost := 0, gachaArtifactGrades.RankRivets[target.Rank-1]
		for key, n := range in.Materials {
			copy, valid := parseGachaArtifactKey(key)
			if !valid || copy.Gem != nil || copy.Base != target.Base || copy.Quality != target.Quality || n < 1 || n > cost {
				return ErrGachaIntent
			}
			total += n
		}
		if total != cost {
			return ErrGachaIntent
		}
		return nil
	}
	if !gachaArtifactFeedAction(in.Action) {
		if in.Materials != nil {
			return ErrGachaIntent
		}
		return nil
	}
	if len(in.Materials) == 0 || len(in.Materials) > 100 {
		return ErrGachaIntent
	}
	prefix := "gem_xp_"
	if strings.HasPrefix(in.Action, "chip_") {
		prefix = "chip_xp_"
	}
	for id, n := range in.Materials {
		copy, valid := parseGachaArtifactKey(id)
		stone := strings.HasPrefix(id, prefix) && gachaArtifactGrades.Experience.Stones[id] > 0
		if !stone && (!valid || copy.Gem != nil || copy.Chip != (prefix == "chip_xp_")) || n < 1 || n > 10000 {
			return ErrGachaIntent
		}
	}
	return nil
}

func gachaArtifactInvestedXP(item gachaArtifactKey) int64 {
	if item.ChipV4 != nil {
		return int64(chipInvestedXP(item))
	}
	xp := int64(item.XP)
	for level := 1; level < item.Level; level++ {
		if item.Gem != nil {
			step := item
			step.Level = level
			xp += int64(gemXPNeed(step))
		} else {
			xp += int64(gachaArtifactXPNeeded(level))
		}
	}
	return xp
}

func gachaArtifactFodderXP(item gachaArtifactKey) int64 {
	base := gachaArtifactGrades.Experience.Fodder[item.Quality]
	if item.ChipV4 != nil {
		base = 10 << chipQualityIndex(item.Quality)
	}
	return int64(base) + gachaArtifactInvestedXP(item)*7/100
}

func feedGachaArtifact(s *GachaGameState, item *gachaArtifactKey, in GachaActionIntent, out *GachaActionResult) error {
	validate := validateGachaArtifactFeed
	if item.ChipV4 != nil {
		validate = validateGachaChipIntent
	}
	if item.Gem != nil {
		validate = validateGachaGemIntent
	}
	if err := validate(in); err != nil {
		return err
	}
	if item.Level >= 150 {
		return ErrGachaCultivationLocked
	}
	stones, stock, bank := gachaArtifactGrades.Experience.Stones, s.GemInventory, "gem_xp_bank"
	if item.Chip {
		stock, bank = s.ChipInventory, "chip_xp_bank"
	}
	if item.ChipV4 != nil {
		stones = gachaChips.Stones
	}
	need := func(i gachaArtifactKey) int {
		if i.ChipV4 != nil {
			return chipXPNeed(i)
		}
		if i.Gem != nil {
			return gemXPNeed(i)
		}
		return gachaArtifactXPNeeded(i.Level)
	}
	if item.Gem != nil {
		stones = gachaGems.Stones
	}
	// Plan the entire operation before spending any physical copy or stone.
	values := map[string]int64{}
	for key, n := range in.Materials {
		available := s.Mats[key]
		values[key] = int64(stones[key])
		if values[key] == 0 {
			copy, valid := parseGachaArtifactKey(key)
			if !valid || copy.Chip != item.Chip || (copy.Gem != nil) != (item.Gem != nil) {
				return ErrGachaIntent
			}
			values[key], available = gachaArtifactFodderXP(copy), stock[key]
		}
		if values[key] <= 0 {
			return ErrGachaIntent
		}
		if available < n {
			return ErrGachaFunds
		}
	}
	remaining := -int64(item.XP)
	for level := item.Level; level < 150; level++ {
		step := *item
		step.Level = level
		remaining += int64(need(step))
	}
	keys := slices.Sorted(maps.Keys(in.Materials))
	slices.SortStableFunc(keys, func(a, b string) int {
		if (stones[a] > 0) == (stones[b] > 0) {
			return 0
		}
		if stones[a] > 0 {
			return -1
		}
		return 1
	})
	spent, gain := map[string]int{}, int64(0)
	for _, key := range keys {
		if remaining <= 0 {
			break
		}
		n := min(int64(in.Materials[key]), (remaining+values[key]-1)/values[key])
		spent[key] = int(n)
		gain += n * values[key]
		remaining -= n * values[key]
	}
	next, xp := *item, int64(item.XP)+gain
	for next.Level < 150 && xp >= int64(need(next)) {
		xp -= int64(need(next))
		next.Level++
	}
	refund := int64(0)
	if next.Level == 150 {
		refund, xp = xp, 0
	}
	if refund > int64(gachaMaxResource)-int64(s.Mats[bank])+int64(spent[bank]) {
		return ErrGachaCapacity
	}
	for _, key := range keys {
		n := spent[key]
		if n == 0 {
			continue
		}
		name := gachaItems.Items[key].Name
		if stones[key] > 0 {
			s.Mats[key] -= n
		} else {
			stock[key] -= n
			copy, _ := parseGachaArtifactKey(key)
			name = copy.name()
		}
		out.Drops = append(out.Drops, fmt.Sprintf("%s −%d", name, n))
	}
	s.Mats[bank] += int(refund)
	next.XP = int(xp)
	*item = next
	if refund > 0 {
		out.Drops = append(out.Drops, fmt.Sprintf("满级剩余经验存入储备 +%d", refund))
	}
	return nil
}

func gachaEquipmentFlat(id string, own *GachaOwnedGirl) GachaStats {
	return gachaEquipmentFlatForStat(gachaCultivation.Weapons[id].Stat, own)
}

func gachaEquipmentFlatForStat(primary string, own *GachaOwnedGirl) GachaStats {
	var out GachaStats
	for _, slot := range gachaEquipment.Slots {
		piece := gachaEquipmentPiece(own, slot.ID)
		stat, base, step := slot.Stat, slot.FlatBase, slot.FlatStep
		if stat == "signature" {
			stat = primary
			switch stat {
			case "hp":
				base, step = 160, 32
			case "def":
				base, step = 16, 3
			case "spd":
				base, step = 2, 1
			}
		}
		value := base + step*piece.Level + step*piece.Level*piece.Level/100
		if stat == "spd" {
			value = base + piece.Level/5
		}
		out.addCultivationStat(stat, value)
	}
	return out
}

func gachaWeaponExtraCost(own *GachaOwnedGirl, in GachaActionIntent) map[string]int {
	switch in.Action {
	case "weapon_awaken":
		return map[string]int{"awakening_alloy": 20 * (own.WeaponAwake + 1), "awakening_prism": 10 * (own.WeaponAwake + 1)}
	case "weapon_engrave":
		return map[string]int{"rune_matrix": 5}
	}
	return nil
}

func gachaModeSquad(s *GachaGameState, mode string) []string {
	if ids, ok := s.ModeSquads[mode]; ok {
		return ids
	}
	return s.Squad
}

// Use a separate combat view for matchmaking and snapshots. Never change
// the active home preset on the state that will be persisted.
func arenaRoster(s *GachaGameState) *GachaGameState {
	if len(s.ModeSquads["arena"]) == 0 {
		return s
	}
	combat := *s
	combat.Squad = slices.Clone(s.ModeSquads["arena"])
	return &combat
}

func validateGachaModeSquad(in GachaActionIntent) error {
	if in.Choice == nil || !slices.Contains([]string{"adventure", "voyage", "expedition", "weekly_boss", "world_boss", "tower", "arena"}, *in.Choice) || in.Squad == nil || len(*in.Squad) < 1 || len(*in.Squad) > GachaSquadLimit || in.GirlID != nil || in.ItemID != nil || in.Count != nil || in.Enabled != nil || in.Materials != nil || in.Config != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil {
		return ErrGachaIntent
	}
	for i, id := range *in.Squad {
		if gachaGirl(id) == nil || slices.Contains((*in.Squad)[:i], id) {
			return ErrGachaIntent
		}
	}
	return nil
}

func applyGachaModeSquad(s *GachaGameState, in GachaActionIntent) error {
	if err := validateGachaModeSquad(in); err != nil {
		return err
	}
	for _, id := range *in.Squad {
		if !gachaCardOwned(s.Girls[id]) {
			return ErrGachaTeam
		}
	}
	if *in.Choice == "tower" && s.Tower != nil && s.Tower.Locked != nil {
		return ErrGachaTower
	}
	if s.ModeSquads == nil {
		s.ModeSquads = map[string][]string{}
	}
	s.ModeSquads[*in.Choice] = slices.Clone(*in.Squad)
	return nil
}

func validateGachaRuneIntent(in GachaActionIntent) error {
	if in.GirlID == nil || gachaGirl(*in.GirlID) == nil || in.ItemID != nil || in.Squad != nil || in.Enabled != nil || in.Materials != nil || in.Config != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil {
		return ErrGachaIntent
	}
	if in.Action == "rune_craft" {
		if in.Count == nil && in.Choice != nil {
			if _, ok := gachaCultivation.Engravings[*in.Choice]; ok {
				return nil
			}
		}
		return ErrGachaIntent
	}
	if in.Choice != nil {
		return ErrGachaIntent
	}
	if in.Action == "rune_rank" && in.Count == nil {
		return nil
	}
	if in.Action == "rune_feed" && in.Count != nil && *in.Count >= 1 && *in.Count <= 100 {
		return nil
	}
	return ErrGachaIntent
}

func applyGachaRune(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	if err := validateGachaRuneIntent(in); err != nil {
		return err
	}
	own := s.Girls[*in.GirlID]
	if !gachaCardOwned(own) {
		return ErrGachaIntent
	}
	if in.Action == "rune_craft" {
		id := "rune_" + *in.Choice
		if s.Mats["rune_matrix"] < 5 || s.Mats["gear_rivet"] < 40 || s.Gold < 1000*gachaGoldUnit {
			return ErrGachaFunds
		}
		if s.Mats[id] >= gachaMaxResource {
			return ErrGachaCapacity
		}
		s.Mats["rune_matrix"] -= 5
		s.Mats["gear_rivet"] -= 40
		s.Gold -= 1000 * gachaGoldUnit
		s.Mats[id]++
		out.Drops = append(out.Drops, gachaItems.Items[id].Name+" +1")
		return nil
	}
	if own.WeaponRune == "" {
		return ErrGachaCultivationLocked
	}
	level, rank := max(1, own.RuneLevel), max(1, own.RuneRank)
	if in.Action == "rune_rank" {
		if rank >= 60 {
			return ErrGachaCultivationLocked
		}
		id, cost := "rune_"+own.WeaponRune, gachaArtifactGrades.RankRivets[rank-1]
		if s.Mats[id] < cost {
			return ErrGachaFunds
		}
		s.Mats[id] -= cost
		own.RuneRank = rank + 1
	} else {
		if level >= 150 {
			return ErrGachaCultivationLocked
		}
		if s.Mats["rune_ink"] < *in.Count {
			return ErrGachaFunds
		}
		spent, xp := 0, own.RuneXP
		for spent < *in.Count && level < 150 {
			spent++
			xp += 100
			for level < 150 && xp >= gachaArtifactXPNeeded(level) {
				xp -= gachaArtifactXPNeeded(level)
				level++
			}
		}
		if level == 150 {
			xp = 0
		}
		s.Mats["rune_ink"] -= spent
		own.RuneLevel, own.RuneXP = level, xp
	}
	out.Drops = append(out.Drops, fmt.Sprintf("铭纹 Lv.%d / %d阶", max(1, own.RuneLevel), max(1, own.RuneRank)))
	return nil
}
