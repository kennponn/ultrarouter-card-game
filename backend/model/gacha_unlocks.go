package model

import (
	"slices"
	"strings"
)

// The static profile publishes the presentation schedule. Cultivation visibility
// is client-side only. Materials, prerequisites and rewards remain authoritative.
var gachaFeatureLevels = map[string]int{
	"upgrade": 2, "skills": 7, "weapon": 12, "training": 17, "overview": 22, "gearStar": 27,
	"bonds": 32, "effort": 37, "carry": 42, "weaponAwake": 60, "talent": 52, "sigil": 57,
	"sigilRefine": 62, "rune": 70, "curios": 75, "curioReforge": 80, "chips": 85,
	"chipProtocol": 90, "gems": 95, "individual": 100, "potential": 105,

	"archive": 2, "bag": 2, "seven-day": 2, "gacha": 3, "codex": 3, "shop": 4, "resources": 4,
	"multi": 6, "growth": 7, "hard": 8, "friends": 9, "ranking": 9, "tower": 11,
	"adventure": 13, "recovery": 14, "nightmare": 15, "arena": 16, "festival": 17, "gold": 18,
	"fleet": 20, "modes": 22, "cases": 23, "guildwar": 24, "almanac": 25, "bounty": 26,
	"worldboss": 30, "vigil": 32, "dispatch": 36, "world": 42, "dual": 44, "whale": 90,
}

func captainCanUse(s *GachaGameState, feature string) bool {
	return feature == "" || (s.Captain != nil && s.Captain.Level >= gachaFeatureLevels[feature])
}

func voyageFeature(stage string) string {
	if p := gachaVoyage.Stages[stage]; p != nil {
		switch p.Kind {
		case "resources", "hard", "nightmare":
			return p.Kind
		}
	}
	switch stage {
	case "expedition", "weekly_boss":
		return "modes"
	case "training":
		return "growth"
	case "dual_trial":
		return "dual"
	}
	return ""
}

func firstVoyagePending(s *GachaGameState) bool {
	return s.FirstVoyage && s.Captain != nil && s.Captain.Level == 1
}
func allowVoyageStart(s *GachaGameState, id string) bool {
	if firstVoyagePending(s) {
		return id == gachaVoyage.Chapters[0].Routes["story"][0]
	}
	// Retire new personal trials without invalidating issued runs or dual trials.
	return !strings.HasPrefix(id, "trial_") && captainCanUse(s, voyageFeature(id))
}

func gachaActionFeature(in GachaActionIntent) string {
	action := in.Action
	if strings.HasPrefix(action, "seven_day_") {
		return "seven-day"
	}
	if slices.Contains(dispatchActions, action) {
		return "dispatch"
	}
	switch action {
	case "shard_decompose", "salvage_dust", "card_rebirth", "card_dismantle", "card_recycle_copy":
		return "recovery"
	case "shop", "shop_refresh":
		if in.ItemID != nil {
			name := *in.ItemID
			if item := gachaShopItem(name); action == "shop" && item != nil {
				name = item.Shop
			}
			switch name {
			case "arena":
				return "arena"
			case "expedition":
				return "modes"
			case "card":
				return "recovery"
			case "dungeon":
				return "resources"
			}
		}
		return "shop"
	case "token_exchange":
		return "shop"
	case "gacha", "summon_chest", "summon_choice", "shard_unlock":
		return "gacha"
	case "choice_chest_open", "use_stamina_pack", "use_gold_pouch", "use_breakthrough_pack":
		return "bag"
	case "teams_save":
		return "dual"
	case "multi":
		return action
	case "gold_draw":
		return "gold"
	case "expedition_route":
		return "modes"
	case "contract_claim", "daily_contract_claim", "contract_shop", "contract_style", "wish", "weekly_claim", "mainline_claim", "starter_select", "seven_claim", "daily_permits":
		return "growth"
	case "mode_squad":
		if in.Choice != nil {
			switch *in.Choice {
			case "arena", "tower":
				return *in.Choice
			case "world_boss":
				return "worldboss"
			case "adventure":
				return "adventure"
			case "weekly_boss", "expedition":
				return "modes"
			}
		}
	case "voyage_sweep", "voyage_attempt_buy":
		if in.ItemID != nil {
			return voyageFeature(*in.ItemID)
		}
	}
	if strings.HasPrefix(action, "world_boss_") {
		return "worldboss"
	}
	prefix, _, _ := strings.Cut(action, "_")
	switch prefix {
	case "almanac", "whale", "festival", "ladder", "room", "arena", "guildwar", "tower", "adventure", "bounty", "vigil", "world":
		if prefix == "ladder" || prefix == "room" {
			return "arena"
		}
		return prefix
	case "contract":
		return "dispatch"
	case "guild":
		return "fleet"
	case "friend":
		return "friends"
	case "dual":
		return "dual"
	case "case":
		return "cases"
	case "cipher":
		return "dispatch"
	}
	return ""
}

func checkGachaAccess(s *GachaGameState, in GachaActionIntent) error {
	switch in.Action {
	// Old receipts replay before this check. Keep trained branches in saves and combat.
	case "awakening", "awakening_branch", "awakening_preview", "trial_diagnosis", "secondary_train", "secondary_branch", "secondary_select":
		return ErrGachaCultivationLocked
	// Existing matches and escrow must always remain recoverable.
	case "room_leave", "arena_cancel", "guild_leave", "whale_abandon":
		return nil
	}
	if firstVoyagePending(s) || !captainCanUse(s, gachaActionFeature(in)) {
		return ErrGachaCultivationLocked
	}
	return nil
}
