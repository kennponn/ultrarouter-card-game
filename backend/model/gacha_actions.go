package model

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

func validateGachaUUID(id string) bool {
	parsed, err := uuid.Parse(id)
	return err == nil && len(id) == 36 && parsed != uuid.Nil && parsed.String() == strings.ToLower(id)
}
func ValidateGachaAction(intent GachaActionIntent) error {
	if !validateGachaUUID(intent.RequestID) || intent.Action != "voyage_sweep" && intent.StopOnContract != nil || intent.Action != "carry_fuse" && intent.Action != "card_feed" && !gachaArtifactFeedAction(intent.Action) && !gachaArtifactRankAction(intent.Action) && !isGachaGemAction(intent.Action) && !isGachaCurioAction(intent.Action) && !isGachaChipAction(intent.Action) && intent.Materials != nil {
		return ErrGachaIntent
	}
	if strings.HasPrefix(intent.Action, "whale_") {
		return validateWhale(intent)
	}
	if intent.WhaleOrder != nil {
		return ErrGachaIntent
	}
	if strings.HasPrefix(intent.Action, "almanac_") {
		return validateAlmanac(intent)
	}
	if strings.HasPrefix(intent.Action, "seven_day_") {
		return validateSevenDay(intent)
	}
	if isGachaWorldBossAction(intent.Action) {
		return validateGachaWorldBossIntent(intent)
	}
	if intent.Action == "online_claim" {
		return validateOnlineClaim(intent)
	}
	if intent.Action == "checkin_claim" {
		return validateGachaCheckin(intent)
	}
	if intent.Action == "choice_chest_open" {
		return validateGachaChoiceChestIntent(intent)
	}
	if isGachaChipAction(intent.Action) {
		return validateGachaChipIntent(intent)
	}
	if strings.HasPrefix(intent.Action, "friend_") {
		return validateGachaFriendIntent(intent)
	}
	if isGachaGemAction(intent.Action) {
		return validateGachaGemIntent(intent)
	}
	if strings.HasPrefix(intent.Action, "dual_") {
		return validateDualWingsIntent(intent)
	}
	if intent.Action == "contract_shop" || intent.Action == "contract_style" {
		return validateContractShopIntent(intent)
	}
	if isGachaCurioAction(intent.Action) {
		return validateGachaCurioIntent(intent)
	}
	if intent.Action == "awakening_preview" {
		return validateAwakeningPreview(intent)
	}
	if intent.Action == "trial_diagnosis" {
		return validateTrialDiagnosis(intent)
	}
	if isSecondaryAction(intent.Action) {
		return validateSecondaryIntent(intent)
	}
	if intent.Action == "contract_preview" {
		return validateContractPreview(intent)
	}
	if slices.Contains([]string{"contract_exclusive_sign", "contract_order_reroll", "contract_letter_claim"}, intent.Action) {
		return validateContractOrderIntent(intent)
	}
	if strings.HasPrefix(intent.Action, "rune_") {
		return validateGachaRuneIntent(intent)
	}
	if intent.Action == "mode_squad" {
		return validateGachaModeSquad(intent)
	}
	if intent.Action == "gold_draw" {
		return validateGachaGoldDraw(intent)
	}
	if strings.HasPrefix(intent.Action, "guildwar_") {
		return validateGachaGuildWarIntent(intent)
	}
	if strings.HasPrefix(intent.Action, "bounty_") {
		return validateGachaBountyIntent(intent)
	}
	if strings.HasPrefix(intent.Action, "tower_") {
		return validateGachaTowerIntent(intent)
	}
	if strings.HasPrefix(intent.Action, "adventure_") {
		return validateGachaAdventureIntent(intent)
	}
	if isGachaCardExchangeAction(intent.Action) {
		return validateGachaCardExchangeIntent(intent)
	}
	if strings.HasPrefix(intent.Action, "ladder_") {
		return validateGachaLadderIntent(intent)
	}
	if strings.HasPrefix(intent.Action, "world_") || intent.Action == "card_recycle_copy" {
		return validateGachaWorldIntent(intent)
	}
	if strings.HasPrefix(intent.Action, "guild_") {
		return validateGachaGuildIntent(intent)
	}
	if strings.HasPrefix(intent.Action, "skill_") {
		return validateGachaSkillIntent(intent)
	}
	if intent.Action == "festival_play" || intent.Action == "festival_album" {
		return validateGachaFestivalIntent(intent)
	}
	if strings.HasPrefix(intent.Action, "cipher_") {
		return validateGachaCipherIntent(intent)
	}
	if slices.Contains(dispatchActions, intent.Action) {
		return validateGachaDispatchIntent(intent)
	}
	switch intent.Action {
	case "mail_read", "mail_claim", "mail_all", "mail_delete_read", "redeem_code":
		return validateGachaMailIntent(intent)
	case "daily_contract_claim":
		intent.Action = "contract_claim"
		return validateGachaProgressionIntent(intent)
	case "voyage_chest":
		return validateGachaVoyageIntent(intent)
	case "voyage_sweep", "voyage_attempt_buy":
		return validateGachaSweepIntent(intent)
	case "shop", "shop_refresh", "use_stamina_pack", "use_gold_pouch", "use_gear_material_box", "use_breakthrough_pack":
		return validateGachaMarketIntent(intent)
	case "captain_task", "captain_supply", "captain_chest":
		return validateGachaCaptainIntent(intent)
	case "card_feed":
		return validateGachaFeedIntent(intent)
	case "vigil_bind", "vigil_ascend", "vigil_refocus", "vigil_ground", "vigil_stance":
		return validateGachaVigilIntent(intent)
	case "case_open", "case_step", "case_close":
		return validateGachaCaseIntent(intent)
	case "card_breakthrough", "effort_train", "effort_train_max", "effort_promote":
		return validateGachaTrainingIntent(intent)
	case "talent":
		return gachaCultivation.RoleAwakening.validateIntent(intent)
	}
	if slices.Contains(gachaProgressionActions, intent.Action) {
		return validateGachaProgressionIntent(intent)
	}
	if slices.Contains(gachaArtifactActions, intent.Action) {
		return validateGachaArtifactIntent(intent)
	}
	if strings.HasPrefix(intent.Action, "gear_") {
		return validateGachaEquipmentIntent(intent)
	}
	if strings.HasPrefix(intent.Action, "carry_") {
		return validateGachaCarryIntent(intent)
	}
	if intent.Choice != nil && !(intent.Action == "gacha" && *intent.Choice == "gold" && intent.Count != nil && *intent.Count == 10) || intent.Config != nil {
		return ErrGachaIntent
	}
	roomAction := slices.Contains([]string{"room_create", "room_join", "room_ready", "room_leave"}, intent.Action)
	itemAction := slices.Contains([]string{"shop", "gem_equip", "expedition_route", "sigil_equip", "sigil_salvage", "sigil_craft"}, intent.Action)
	if intent.OpponentID != nil || !itemAction && intent.ItemID != nil || intent.Action != "arena_join" && intent.Action != "room_create" && intent.StakeE != nil || intent.Action != "arena_cancel" && intent.QueueID != nil || !roomAction && intent.RoomID != nil {
		return ErrGachaIntent
	}
	switch intent.Action {
	case "token_exchange":
		if intent.Count == nil || *intent.Count < 1 || *intent.Count > gachaMaxResource || intent.GirlID != nil || intent.Squad != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
	case "room_create", "room_join", "room_ready", "room_leave":
		if intent.Count != nil || intent.GirlID != nil || intent.Squad != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
		if intent.Action == "room_create" {
			if intent.RoomID != nil || intent.StakeE == nil || *intent.StakeE < 1 || *intent.StakeE > 5 {
				return ErrGachaIntent
			}
		} else if intent.RoomID == nil || !validateGachaUUID(*intent.RoomID) {
			return ErrGachaIntent
		}
	case "shop":
		if intent.ItemID == nil || gachaShopItem(*intent.ItemID) == nil || intent.Count != nil || intent.GirlID != nil || intent.Squad != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
	case "arena_join", "arena_cancel":
		if intent.Count != nil || intent.GirlID != nil || intent.Squad != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
		if intent.Action == "arena_join" && (intent.StakeE == nil || *intent.StakeE < 1 || *intent.StakeE > 5) {
			return ErrGachaIntent
		}
		if intent.Action == "arena_cancel" && (intent.QueueID == nil || !validateGachaUUID(*intent.QueueID)) {
			return ErrGachaIntent
		}
	case "gacha":
		if intent.Count == nil || (*intent.Count != 1 && *intent.Count != 10) || intent.GirlID != nil || intent.Squad != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
	case "level", "star":
		if intent.GirlID == nil || gachaGirl(*intent.GirlID) == nil || intent.Count != nil || intent.Squad != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
	case "shard_decompose":
		if intent.GirlID == nil || gachaGirl(*intent.GirlID) == nil || intent.Count == nil || *intent.Count < 1 || *intent.Count > gachaMaxResource || intent.Squad != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
	case "gem_socket", "gem_remove":
		if intent.GirlID == nil || gachaGirl(*intent.GirlID) == nil || intent.Count == nil || *intent.Count < 1 || *intent.Count > len(gachaCultivation.Artifacts.GemSockets) || intent.ItemID != nil || intent.Squad != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
	case "gem_equip":
		if intent.GirlID == nil || gachaGirl(*intent.GirlID) == nil || intent.Count == nil || *intent.Count < 1 || *intent.Count > len(gachaCultivation.Artifacts.GemSockets) || intent.ItemID == nil || intent.Squad != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
		if _, ok := gachaGem(*intent.ItemID); !ok {
			return ErrGachaIntent
		}
	case "sigil_equip", "sigil_remove":
		if intent.GirlID == nil || gachaGirl(*intent.GirlID) == nil || intent.Count != nil || intent.Squad != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
		if intent.Action == "sigil_equip" && (intent.ItemID == nil || !validGachaSigilID(*intent.ItemID)) || intent.Action == "sigil_remove" && intent.ItemID != nil {
			return ErrGachaIntent
		}
	case "sigil_salvage", "sigil_craft":
		if intent.ItemID == nil || intent.GirlID != nil || intent.Count != nil || intent.Squad != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
		if intent.Action == "sigil_salvage" && !validGachaSigilID(*intent.ItemID) {
			return ErrGachaIntent
		}
		if intent.Action == "sigil_craft" {
			if _, ok := gachaSigilFamilies[*intent.ItemID]; !ok {
				return ErrGachaIntent
			}
		}
	case "sigil_salvage_low":
		if intent.ItemID != nil || intent.GirlID != nil || intent.Count != nil || intent.Squad != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
	case "expedition_route":
		if intent.ItemID == nil || !slices.Contains([]string{"assault", "bastion", "fortune"}, *intent.ItemID) || intent.Count != nil || intent.GirlID != nil || intent.Squad != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
	case "squad":
		if intent.Squad == nil || len(*intent.Squad) > GachaSquadLimit || intent.Count != nil || intent.GirlID != nil || intent.Enabled != nil {
			return ErrGachaIntent
		}
	case "multi":
		if intent.Enabled == nil || intent.Count != nil || intent.GirlID != nil || intent.Squad != nil {
			return ErrGachaIntent
		}
	case "team_select":
		if intent.Count == nil || *intent.Count < 1 || *intent.Count > 4 || intent.Squad != nil || intent.GirlID != nil || intent.Enabled != nil || intent.ItemID != nil {
			return ErrGachaIntent
		}
	default:
		return ErrGachaIntent
	}
	return nil
}

func ApplyGachaAction(userID int, intent GachaActionIntent, now time.Time) (*GachaActionResult, error) {
	if err := ValidateGachaAction(intent); err != nil {
		return nil, err
	}
	if strings.HasPrefix(intent.Action, "friend_") {
		return applyGachaFriendAction(userID, intent, now)
	}
	if strings.HasPrefix(intent.Action, "guildwar_") {
		return applyGachaGuildWarAction(userID, intent, now)
	}
	if strings.HasPrefix(intent.Action, "bounty_") {
		return applyGachaBountyAction(userID, intent, now)
	}
	if strings.HasPrefix(intent.Action, "tower_") {
		return applyGachaTowerAction(userID, intent, now)
	}
	if strings.HasPrefix(intent.Action, "ladder_") {
		return applyGachaLadderAction(userID, intent, now)
	}
	if intent.Action == "arena_join" || intent.Action == "arena_cancel" {
		return applyGachaQueueAction(userID, intent, now)
	}
	if strings.HasPrefix(intent.Action, "guild_") {
		res, err := applyGachaGuildAction(userID, intent, now)
		if err == nil {
			InvalidateGachaFleetCache()
		}
		return res, err
	}
	if strings.HasPrefix(intent.Action, "room_") {
		return applyGachaRoomAction(userID, intent, now)
	}
	if intent.Action == "contract_preview" {
		return applyGachaContractPreviewAction(userID, intent, now)
	}
	intent.RequestID = strings.ToLower(intent.RequestID)
	hash, err := gachaIntentHash(intent)
	if err != nil {
		return nil, err
	}
	result := &GachaActionResult{}
	worldStarted := time.Now()
	walletDelta := 0
	powerChanged := false
	err = gachaTransaction(func(tx *gorm.DB) error {
		walletDelta = 0
		powerChanged = false
		if intent.Action == "dual_fight" {
			// Freeze the ranking circle under the same gate as friend changes.
			// Acquire it before the player row, matching all friend readers.
			if _, err := lockGachaCompetition(tx, "friends", now); err != nil {
				return err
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
		if !allowContractAction(state, intent) {
			return ErrGachaCultivationLocked
		}
		goldBefore := state.Gold
		powerBefore := player.Power
		refundableBefore := whaleRefundable(state, intent)
		investment := beginGachaCardSpend(state, intent)
		sevenDaySnap := captureSevenDaySnap(state, intent)
		markGachaPowerDirtyBeforeAction(state, intent)
		switch intent.Action {
		case "whale_start", "whale_sail", "whale_sell", "whale_abandon":
			if err := applyWhale(state, intent, now); err != nil {
				return err
			}
		case "almanac_claim", "almanac_focus", "almanac_wish", "almanac_trial", "almanac_style":
			if err := applyAlmanac(state, intent, result, now); err != nil {
				return err
			}
		case "seven_day_track", "seven_day_claim", "seven_day_claim_all", "seven_day_trial", "seven_day_supply_buy", "seven_day_wish_set":
			if err := applySevenDay(state, intent, result, now); err != nil {
				return err
			}
		case "checkin_claim":
			if err := claimGachaCheckin(state, *intent.ItemID, result, now); err != nil {
				return err
			}
		case "online_claim":
			if err := flushGachaPresenceForClaim(tx, player, now); err != nil {
				return err
			}
			if err := claimOnlineReward(player, state, intent, result, now); err != nil {
				return err
			}
		case "choice_chest_open":
			if err := applyGachaChoiceChest(state, intent, result); err != nil {
				return err
			}
		case "dual_prepare", "dual_replace", "dual_fight":
			if err := requireGachaRunIdle(tx, userID, now); err != nil {
				return err
			}
			if err := applyDualWings(state, intent, result, now); err != nil {
				return err
			}
			if intent.Action == "dual_fight" && result.ActivityBattle != nil && result.ActivityBattle.Report.Win {
				if err := recordGachaDualScore(tx, userID, state); err != nil {
					return err
				}
			}
		case "contract_shop", "contract_style":
			if err := applyContractShop(state, intent, result, now); err != nil {
				return err
			}
		case "curio_draw", "curio_equip", "curio_remove", "curio_feed", "curio_rank", "curio_ascend", "curio_reforge", "curio_choose", "curio_salvage", "curio_transcode", "curio_unseal", "curio_reseal", "curio_resonate", "curio_handover":
			if !gachaCurios.Enabled {
				return ErrGachaCultivationLocked
			}
			if err := applyGachaCurioAction(state, intent, result); err != nil {
				return err
			}
		case "chip4_feed", "chip4_rank", "chip4_program", "chip4_frequency", "chip4_reforge", "chip4_choose", "chip4_ascend", "chip4_protocol", "chip4_resonate", "chip4_salvage", "chip4_aggregate", "chip4_transcode", "chip4_convert", "chip4_cancel", "chip4_exchange", "chip4_draw":
			if err := applyGachaChipAction(state, intent, result); err != nil {
				return err
			}
		case "gem2_feed", "gem2_rank", "gem2_tune", "gem2_reforge", "gem2_salvage", "gem2_smelt", "gem2_ascend", "gem2_resonate", "gem2_exchange":
			if err := applyGachaGemAction(state, intent, result); err != nil {
				return err
			}
		case "awakening_preview":
			if err := applyAwakeningPreview(state, intent, result); err != nil {
				return err
			}
		case "trial_diagnosis":
			if err := applyTrialDiagnosis(state, intent, result); err != nil {
				return err
			}
		case "secondary_train", "secondary_branch", "secondary_select":
			if err := applySecondaryAction(state, intent, result); err != nil {
				return err
			}
		case "contract_preview":
			if err := applyContractPreview(state, intent, result, now); err != nil {
				return err
			}
		case "contract_exclusive_sign", "contract_order_reroll", "contract_letter_claim":
			if err := applyContractOrder(state, userID, intent, result, now); err != nil {
				return err
			}
		case "rune_craft", "rune_feed", "rune_rank":
			if err := applyGachaRune(state, intent, result); err != nil {
				return err
			}
		case "mode_squad":
			if err := applyGachaModeSquad(state, intent); err != nil {
				return err
			}
		case "gold_draw":
			if err := applyGachaGoldDraw(state, intent, result); err != nil {
				return err
			}
		case "card_rebirth", "card_dismantle", "summon_chest", "summon_choice":
			if err := applyGachaCardExchange(tx, userID, state, intent, result, now); err != nil {
				return err
			}
		case "token_exchange":
			result.Exchange, err = exchangeGachaTokens(tx, userID, state, *intent.Count)
			if err != nil {
				return err
			}
			walletDelta = -result.Exchange.CostQuota
		case "adventure_start", "adventure_reset", "adventure_fight", "adventure_sweep", "adventure_buy":
			if err := applyGachaAdventure(tx, userID, state, intent, result, now); err != nil {
				return err
			}
		case "world_pull", "world_chest", "world_rank":
			if err := applyGachaWorld(tx, userID, state, intent, result, now, worldStarted); err != nil {
				return err
			}
		case "card_recycle_copy":
			if err := recycleGachaWholeCopy(state, *intent.GirlID, result); err != nil {
				return err
			}
		case "mail_read", "mail_claim", "mail_all", "mail_delete_read", "redeem_code":
			if intent.Action == "redeem_code" && (strings.HasPrefix(strings.TrimSpace(*intent.ItemID), gachaSealedGiftPrefix) || strings.HasPrefix(strings.TrimSpace(*intent.ItemID), gachaLegacyGiftPrefix)) {
				if err := applyGachaSealedGift(userID, state, strings.TrimSpace(*intent.ItemID), result, now); err != nil {
					return err
				}
			} else if err := redeemGachaMail(tx, state, userID, intent, result, now); err != nil {
				return err
			}
		case "contract_claim", "daily_contract_claim":
			growthIntent := intent
			growthIntent.Action = "contract_claim"
			if err := applyGachaProgressionAction(tx, userID, state, growthIntent, result, now); err != nil {
				return err
			}
		case "captain_task", "captain_supply", "captain_chest":
			if err := applyGachaCaptainClaim(state, intent, result, now); err != nil {
				return err
			}
		case "voyage_chest":
			if err := claimGachaVoyageChest(state, *intent.ItemID, result); err != nil {
				return err
			}
		case "voyage_sweep":
			if err := sweepGachaVoyage(tx, userID, state, intent, result, now); err != nil {
				return err
			}
			walletDelta = result.Sweep.Quota
		case "voyage_attempt_buy":
			if err := buyGachaVoyageAttempts(state, intent, result, now); err != nil {
				return err
			}
		case "cipher_guess", "cipher_practice":
			if err := applyGachaCipher(state, intent, result, now); err != nil {
				return err
			}
		case "festival_play", "festival_album":
			if err := applyGachaFestival(state, intent, result, now); err != nil {
				return err
			}
		case "relic_bind", "relic_wear", "relic_store", "clock_align", "contract_sign", "contract_resign", "contract_fragment_exchange", "contract_triple_claim", "dispatch_contract_claim", "route_step", "route_bank", "mosaic_place", "mirror_trial":
			if err := applyGachaDispatch(state, intent, result, now); err != nil {
				return err
			}
		case "vigil_bind", "vigil_ascend", "vigil_refocus", "vigil_ground", "vigil_stance":
			if err := applyGachaVigil(state, intent, result); err != nil {
				return err
			}
		case "case_open", "case_step", "case_close":
			if err := applyGachaCaseAction(state, intent, result); err != nil {
				return err
			}
		case "skill_point", "skill_auto", "skill_buy":
			if err := applyGachaSkillAction(state, intent, result, now); err != nil {
				return err
			}
		case "shop", "shop_refresh", "use_stamina_pack", "use_gold_pouch", "use_gear_material_box", "use_breakthrough_pack":
			if err := applyGachaMarketIntent(state, intent, result, now); err != nil {
				return err
			}
		case "gacha":
			count := *intent.Count
			goldOnly := intent.Choice != nil
			if !goldOnly && state.Progression.Permits < count {
				return ErrGachaPermits
			}
			cost := gachaCatalog.Gacha.Cost1
			if count == 10 {
				cost = gachaCatalog.Gacha.Cost10
			}
			if state.Gold < cost || !goldOnly && state.TotalPull > gachaMaxResource-count {
				return ErrGachaFunds
			}
			state.Gold -= cost
			if !goldOnly {
				state.Progression.Permits -= count
			}
			tenGotSR := false
			for i := range count {
				if goldOnly {
					girl, err := pickGoldSummonGirl(gachaRandom)
					if err != nil {
						return err
					}
					pull, err := grantGachaWholeCard(state, girl, "summon")
					if err != nil {
						return err
					}
					result.Results = append(result.Results, pull)
					continue
				}
				rarity := "R"
				if state.Pity >= gachaCatalog.Gacha.PitySSR-1 {
					rarity = "SSR"
				} else {
					roll, err := gachaRandom(1_000_000)
					if err != nil {
						return err
					}
					if count == 10 && i == 9 && !tenGotSR {
						rarity = "SR"
						if float64(roll) < gachaCatalog.Gacha.WeightSSR/(1-gachaCatalog.Gacha.WeightR)*1_000_000 {
							rarity = "SSR"
						}
					} else if float64(roll) < gachaCatalog.Gacha.WeightSSR*1_000_000 {
						rarity = "SSR"
					} else if float64(roll) < (gachaCatalog.Gacha.WeightSSR+gachaCatalog.Gacha.WeightSR)*1_000_000 {
						rarity = "SR"
					}
				}
				state.Pity++
				state.TotalPull++
				if rarity == "SSR" {
					state.Pity = 0
				}
				if rarity != "R" {
					tenGotSR = true
				}
				girl, err := pickGachaSourceGirl(rarity, "summon", "", gachaRandom)
				if err != nil {
					return err
				}
				pull, err := grantGachaWholeCard(state, girl, "summon")
				if err != nil {
					return err
				}
				result.Results = append(result.Results, pull)
			}
			history := make([]GachaPullHistory, 0, 12)
			for _, pull := range result.Results {
				girl := gachaGirl(pull.GirlID)
				history = append(history, GachaPullHistory{Name: girl.Name, Rarity: girl.Rarity})
			}
			state.History = append(history, state.History...)
			if len(state.History) > 12 {
				state.History = state.History[:12]
			}
		case "level", "star":
			girl := gachaGirl(*intent.GirlID)
			own := state.Girls[girl.ID]
			if !gachaCardOwned(own) {
				return ErrGachaIntent
			}
			if intent.Action == "level" {
				return ErrGachaExperience
			} else {
				if own.Star >= gachaCatalog.Growth.StarMax {
					return ErrGachaCultivationLocked
				}
				nextStar := own.Star + 1
				need := gachaStarShardCost(girl, nextStar)
				matKey := gachaCatalog.MatByRarity[girl.Rarity]
				needMat := gachaCatalog.MatStarCost[girl.Rarity]
				if nextStar >= gachaFirstAdvancedStar {
					tier := nextStar - gachaFirstAdvancedStar
					needMat *= gachaCultivation.AdvancedMatMultiplier[tier]
				}
				if need <= 0 || needMat <= 0 {
					return ErrGachaIntent
				}
				if own.Shards < need || state.Mats[matKey] < needMat {
					return ErrGachaFunds
				}
				own.Shards -= need
				state.Mats[matKey] -= needMat
				own.Star++
			}
		case "shard_decompose":
			girl := gachaGirl(*intent.GirlID)
			own := state.Girls[girl.ID]
			if own == nil {
				own = &GachaOwnedGirl{Gems: newGachaGemSlots()}
				state.Girls[girl.ID] = own
			}
			reserve := gachaCatalog.Rarity[girl.Rarity].ShardToUnlock
			if own.Star > 0 {
				reserve = gachaCultivation.RoleAwakening.nextCost(own)
				if own.Star < gachaCatalog.Growth.StarMax {
					reserve = gachaStarShardCost(girl, own.Star+1)
				}
			}
			rate := gachaCultivation.Shards.PerOre[girl.Rarity]
			if rate < 1 || *intent.Count%rate != 0 {
				return ErrGachaIntent
			}
			if own.Shards < reserve || *intent.Count > own.Shards-reserve {
				return ErrGachaFunds
			}
			amount := *intent.Count / rate
			if state.Mats["forge_ore"] > gachaMaxResource-amount {
				return ErrGachaCapacity
			}
			own.Shards -= *intent.Count
			state.Mats["forge_ore"] += amount
			result.Decomposition = &GachaShardDecomposition{GirlID: girl.ID, Shards: *intent.Count, ItemID: "forge_ore", Amount: amount, Rarity: girl.Rarity}
		case "gem_socket", "gem_equip", "gem_remove":
			girl := gachaGirl(*intent.GirlID)
			own := state.Girls[girl.ID]
			if !gachaCardOwned(own) || len(own.Gems) != len(gachaCultivation.Artifacts.GemSockets) {
				return ErrGachaIntent
			}
			slot := *intent.Count - 1
			switch intent.Action {
			case "gem_socket":
				if slot != own.Sockets || own.Sockets >= len(own.Gems) {
					return ErrGachaIntent
				}
				rule := gachaCultivation.Artifacts.GemSockets[slot]
				if own.Star < rule.Star {
					return ErrGachaCultivationLocked
				}
				matKey := gachaCatalog.MatByRarity[girl.Rarity]
				if state.Gold < rule.Gold || state.Mats[matKey] < rule.Mat {
					return ErrGachaFunds
				}
				state.Gold -= rule.Gold
				state.Mats[matKey] -= rule.Mat
				own.Sockets++
			case "gem_equip":
				if slot >= own.Sockets {
					return ErrGachaIntent
				}
				oldGem := own.Gems[slot]
				newGem := *intent.ItemID
				if oldGem == newGem {
					break
				}
				if state.GemInventory[newGem] < 1 {
					return ErrGachaFunds
				}
				if oldGem != "" && state.GemInventory[oldGem] >= gachaMaxResource {
					return ErrGachaFunds
				}
				state.GemInventory[newGem]--
				if oldGem != "" {
					state.GemInventory[oldGem]++
				}
				own.Gems[slot] = newGem
			case "gem_remove":
				if slot >= own.Sockets || own.Gems[slot] == "" || state.GemInventory[own.Gems[slot]] >= gachaMaxResource {
					return ErrGachaIntent
				}
				state.GemInventory[own.Gems[slot]]++
				own.Gems[slot] = ""
			}
		case "sigil_equip", "sigil_remove", "sigil_salvage", "sigil_salvage_low", "sigil_craft":
			if err := applyGachaSigilAction(state, intent, result); err != nil {
				return err
			}
		case "chip_equip", "chip_remove", "chip_lock", "gem_refine", "chip_refine", "gem_level", "chip_level", "gem_rank", "chip_rank", "draw_gems", "draw_chips", "convert_tickets", "salvage_dust", "artifact_rebirth":
			if err := applyGachaArtifactAction(state, intent, result); err != nil {
				return err
			}
		case "gear_upgrade", "gear_auto", "gear_star":
			if err := applyGachaEquipmentAction(state, *intent.GirlID, *intent.ItemID, intent.Action, result); err != nil {
				return err
			}
		case "gear_auto_all":
			if err := applyGachaEquipmentAutoAll(state, *intent.GirlID, result); err != nil {
				return err
			}
		case "carry_craft", "carry_equip", "carry_remove", "carry_enhance", "carry_fuse":
			if err := applyGachaCarryAction(state, intent, result); err != nil {
				return err
			}
		case "card_feed":
			if err := applyGachaFeed(state, intent, result); err != nil {
				return err
			}
		case "card_breakthrough", "effort_train", "effort_train_max", "effort_promote":
			if err := applyGachaTrainingAction(state, intent, result); err != nil {
				return err
			}
		case "talent":
			if err := applyGachaRoleAwakening(state, intent, result); err != nil {
				return err
			}
		case "expedition_route":
			resetGachaWeeklyModes(state, now)
			if state.Expedition.Floor > 10 {
				return ErrGachaMode
			}
			var pending int64
			if err := tx.Model(&GachaRun{}).Where("user_id = ? AND status = ? AND expire_at > ?", userID, "running", now.UnixMilli()).Count(&pending).Error; err != nil {
				return err
			}
			if pending > 0 {
				return ErrGachaRunState
			}
			state.Expedition.Route = *intent.ItemID
		case "squad":
			team := slices.Clone(*intent.Squad)
			if team == nil {
				team = []string{}
			}
			if err := setGachaActiveSquad(state, team); err != nil {
				return err
			}
		case "team_select":
			if len(state.Teams) < 4 || *intent.Count < 1 || *intent.Count > 4 {
				return ErrGachaIntent
			}
			next := state.Teams[*intent.Count-1]
			for i, id := range next {
				own := state.Girls[id]
				if !gachaCardOwned(own) || gachaGirl(id) == nil || slices.Contains(next[:i], id) {
					return ErrGachaTeam
				}
			}
			state.TeamOn = *intent.Count
			state.Squad = slices.Clone(next)
			restoreSecondaryPreset(state)
		case "multi":
			if *intent.Enabled && state.Multi <= 0 {
				return ErrGachaFunds
			}
			state.MultiOn = *intent.Enabled
		default:
			if isGachaWorldBossAction(intent.Action) {
				if err := applyGachaWorldBossAction(tx, userID, state, intent, result, now); err != nil {
					return err
				}
			} else {
				if err := applyGachaProgressionAction(tx, userID, state, intent, result, now); err != nil {
					return err
				}
			}
		}
		if result.GoldDraw == nil && intent.Action != "whale_sail" {
			if err := applyGachaGoldRebate(state, goldBefore-state.Gold, result); err != nil {
				return err
			}
		}
		if err := investment.record(state, intent); err != nil {
			return err
		}
		whaleTraining(state, intent, goldBefore-state.Gold, refundableBefore, now)
		recordSevenDayAction(state, intent, sevenDaySnap, result)
		recordGachaCaptainAction(state, intent.Action)
		if result.Feed != nil {
			for _, n := range result.Feed.Spent {
				recordAlmanac(state, "books", n)
			}
		}
		switch intent.Action {
		case "gear_upgrade", "gear_auto", "gear_auto_all", "weapon_upgrade":
			recordAlmanac(state, "gear", 1)
		}
		if err := recordGuildTrainingAction(state, intent.Action, now); err != nil {
			return err
		}
		markGachaPowerDirtyForAction(state, intent)
		if err := storeGachaPlayer(tx, player, state, now); err != nil {
			return err
		}
		powerChanged = player.Power != powerBefore || state.LastPowerRecomputedCount() > 0
		result.Save = state
		result.Revision = player.Revision
		return recordGachaAction(tx, userID, intent.RequestID, hash, result, now)
	})
	if err != nil {
		return nil, err
	}
	if intent.Action == "progression_config" {
		InvalidateGachaOptionsCache()
	}
	if isGachaWorldBossAction(intent.Action) {
		InvalidateGachaWorldBossBoardCache()
	}
	if powerChanged || strings.HasPrefix(intent.Action, "arena_") {
		InvalidateGachaSocialCache()
	}
	if walletDelta > 0 {
		syncCreditUserQuotaCache(userID, walletDelta, "gacha voyage sweep")
		RecordLog(userID, LogTypeSystem, "扫荡产出站点额度 +"+formatGachaQuota(walletDelta))
	} else if walletDelta < 0 && common.RedisEnabled {
		if cacheErr := cacheIncrUserQuota(userID, int64(walletDelta)); cacheErr != nil {
			common.SysError(fmt.Sprintf("gacha token exchange cache sync failed for user %d: %v", userID, cacheErr))
		}
	}
	return result, nil
}
