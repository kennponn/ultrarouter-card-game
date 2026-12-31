package model

import (
	"math"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func sevenDayTestRunAction(t *testing.T, s *GachaGameState, in GachaActionIntent, now time.Time) *GachaActionResult {
	t.Helper()
	out := &GachaActionResult{}
	snap := captureSevenDaySnap(s, in)
	var err error
	switch in.Action {
	case "card_feed":
		err = applyGachaFeed(s, in, out)
	case "use_manual", "potential_unlock", "potential_upgrade", "weapon_upgrade", "weapon_awaken", "weapon_engrave":
		err = applyGachaCultivationAction(s, in, out)
	case "card_breakthrough", "effort_train", "effort_train_max", "effort_promote":
		err = applyGachaTrainingAction(s, in, out)
	case "skill_point", "skill_auto":
		err = applyGachaSkillAction(s, in, out, now)
	case "gear_upgrade", "gear_auto", "gear_star":
		err = applyGachaEquipmentAction(s, *in.GirlID, *in.ItemID, in.Action, out)
	case "gear_auto_all":
		err = applyGachaEquipmentAutoAll(s, *in.GirlID, out)
	case "gem2_feed", "gem2_rank", "gem2_tune", "gem2_reforge", "gem2_ascend":
		err = applyGachaGemAction(s, in, out)
	case "chip4_feed", "chip4_rank", "chip4_program", "chip4_frequency", "chip4_reforge", "chip4_ascend":
		err = applyGachaChipAction(s, in, out)
	case "curio_feed", "curio_rank", "curio_ascend", "curio_reforge", "curio_unseal":
		err = applyGachaCurioAction(s, in, out)
	case "artifact_rebirth":
		err = applyGachaArtifactAction(s, in, out)
	case "carry_enhance", "carry_craft", "carry_equip", "carry_remove":
		err = applyGachaCarryAction(s, in, out)
	case "sigil_craft", "sigil_equip":
		err = applyGachaSigilAction(s, in, out)
	case "star":
		own := s.Girls[*in.GirlID]
		own.Star++
	default:
		t.Fatalf("unsupported test helper action: %s", in.Action)
	}
	require.NoError(t, err, in.Action)
	recordSevenDayAction(s, in, snap, out)
	return out
}

func TestSevenDayCalendarAndSettlement(t *testing.T) {
	// 04:30 CST belongs to previous game day (2027-03-09).
	t0 := time.Date(2027, 3, 10, 4, 30, 0, 0, gameZone)
	s := newGachaState(t0)
	require.NoError(t, syncSevenDay(s, t0))
	sd := s.SevenDay
	require.NotNil(t, sd)
	require.Equal(t, "2027-03-09", sd.StartDay)
	require.Equal(t, 1, sd.CurrentDay)
	require.False(t, sd.Expired)
	require.Equal(t, "c07", sd.WishGirl)
	require.Equal(t, "gem_choice_chest_red", sd.WishTri)
	require.Positive(t, sd.BasePower)
	require.Positive(t, sd.BaseAtk)
	require.Positive(t, sd.BaseFrontDef)

	// 05:00 CST rolls over to Day 2.
	tDay2 := time.Date(2027, 3, 10, 5, 0, 0, 0, gameZone)
	require.NoError(t, syncSevenDay(s, tDay2))
	require.Equal(t, 2, sd.CurrentDay)
	require.False(t, sd.Expired)

	// The old cutoff no longer ends the activity.
	tDay10End := time.Date(2027, 3, 19, 4, 59, 59, 0, gameZone)
	require.NoError(t, syncSevenDay(s, tDay10End))
	require.Equal(t, 10, sd.CurrentDay)
	require.False(t, sd.Expired)
	require.False(t, sd.Settled)

	// Complete Day 1 step 1 (d1_s1: spark 15, medals 8) and leave unclaimed, plus add 10 medals & 90 spark so m100 triggers on settlement.
	sd.Metrics["card_level_up"] = 5
	sd.Spark = 90
	sd.Medals = 10
	require.NoError(t, syncSevenDay(s, tDay10End))

	// Crossing the last 05:00 reset must not cut the 336-hour window short.
	tExpired := t0.Add(14 * 24 * time.Hour)
	require.Equal(t, tExpired.UnixMilli(), sd.EndsAt)
	require.NoError(t, syncSevenDay(s, tExpired.Add(-time.Millisecond)))
	require.Equal(t, 14, sd.CurrentDay)
	require.False(t, sd.Expired)
	require.NoError(t, syncSevenDay(s, tExpired))
	require.True(t, sd.Expired)
	require.True(t, sd.Settled)
	require.Zero(t, sd.Medals)
	require.True(t, sd.Claimed["d1_s1"])
	require.True(t, sd.Claimed["m100"])
	require.Equal(t, 105, sd.Spark)
	require.NotNil(t, s.Mailbox)
	require.Len(t, s.Mailbox.Messages, 1)
	msg := s.Mailbox.Messages[0]
	require.Equal(t, "seven_day:settle:v2:2027-03-09", msg.ID)
	// 10 existing medals + 8 from d1_s1 = 18 medals -> 3600 gold.
	require.Equal(t, 18*200*gachaGoldUnit, msg.Resources["gold"])
	// d1_s1 gives training_manual:10, field_notes:5; m100 gives gear_material_box:30, training_manual:20.
	require.Equal(t, 30, msg.Resources["training_manual"])
	require.Equal(t, 5, msg.Resources["field_notes"])
	require.Equal(t, 30, msg.Resources["gear_material_box"])

	// Repeated sync is idempotent and sends no duplicate mail.
	require.NoError(t, syncSevenDay(s, tExpired.Add(time.Hour)))
	require.Len(t, s.Mailbox.Messages, 1)

	// Expired actions are rejected.
	claimID := "d1_s2"
	require.ErrorIs(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_claim", ItemID: &claimID}, &GachaActionResult{}, tExpired), ErrGachaCultivationLocked)
}

func TestSevenDayCultivationHooksAndAntiRebirth(t *testing.T) {
	now := time.Date(2027, 4, 1, 10, 0, 0, 0, gameZone)
	s := newGachaState(now)
	s.Captain.Level = 60
	s.Gold = 500_000 * gachaGoldUnit
	s.Mats["training_manual"] = 500
	s.Mats["field_notes"] = 500
	s.Mats["training_ink"] = 5000
	s.Mats["break_seal"] = 100
	s.Mats["effort_stone"] = 5000
	s.Mats["skill_credit"] = 500
	s.Mats["potential_xp_1"] = 500
	s.Mats["gem_xp_2"] = 500
	s.Mats["gem_dust"] = 5000
	s.Mats["chip_xp_2"] = 500
	s.Mats["chip_dust"] = 5000
	s.Mats["curio_xp_2"] = 500
	s.Mats["carry_stone_green"] = 50
	s.Mats["essence_ember"] = 200
	s.Mats["sigil_dust"] = 200
	for _, slot := range gachaEquipment.Slots {
		s.Mats[slot.LevelMat] = 5000
	}
	s.Mats[gachaEquipment.StarMat] = 500
	s.Mats[gachaEquipment.StarMarkMat] = 500
	for _, mat := range gachaCatalog.MatByRarity {
		s.Mats[mat] = 500
	}
	require.NoError(t, syncSevenDay(s, now))
	sd := s.SevenDay

	// Day 1: batch card_feed + use_manual + star.
	girlID := "c08"
	sevenDayTestRunAction(t, s, GachaActionIntent{
		Action:    "card_feed",
		GirlID:    &girlID,
		Materials: map[string]int{"field_notes": 20},
	}, now)
	require.Greater(t, sd.Metrics["card_level_up"], 5)
	require.Positive(t, sd.Metrics["card_exp"])
	require.Equal(t, sd.Metrics["card_level_up"], sd.CardLevels[girlID])
	sevenDayTestRunAction(t, s, GachaActionIntent{Action: "use_manual", GirlID: &girlID}, now)
	sevenDayTestRunAction(t, s, GachaActionIntent{Action: "star", GirlID: &girlID}, now)
	require.Equal(t, 1, sd.Metrics["card_star"])

	// Day 2: gear_auto_all across girl.
	sevenDayTestRunAction(t, s, GachaActionIntent{Action: "gear_auto_all", GirlID: &girlID}, now)
	require.GreaterOrEqual(t, sd.Metrics["gear_level_up"], 30)
	require.Equal(t, sd.Metrics["gear_level_up"], sd.GearGirls[girlID])

	// Day 3: effort_train_max, skill_auto, potential_unlock, potential_upgrade.
	effortMat := "effort_stone"
	sevenDayTestRunAction(t, s, GachaActionIntent{Action: "effort_train_max", GirlID: &girlID, ItemID: &effortMat}, now)
	require.GreaterOrEqual(t, sd.Metrics["effort_sessions"], 1)
	line := "normal"
	sevenDayTestRunAction(t, s, GachaActionIntent{Action: "skill_auto", GirlID: &girlID, Choice: &line}, now)
	require.Positive(t, sd.Metrics["skill_up"])
	s.Girls[girlID].Star = 5
	sevenDayTestRunAction(t, s, GachaActionIntent{Action: "potential_unlock", GirlID: &girlID}, now)
	require.Equal(t, 1, sd.Metrics["potential_unlock"])
	potSlot := "1"
	potItem := "potential_xp_1"
	potCount := 3
	sevenDayTestRunAction(t, s, GachaActionIntent{Action: "potential_upgrade", GirlID: &girlID, Choice: &potSlot, ItemID: &potItem, Count: &potCount}, now)
	require.Positive(t, sd.Metrics["potential_up"])
	require.Positive(t, sd.Metrics["potential_xp"])

	// Day 4: gem2_feed + anti-rebirth exploit check.
	gem, err := newGachaGem("cinder", "purple")
	require.NoError(t, err)
	s.Girls[girlID].Sockets = 1
	s.Girls[girlID].Gems[0] = gem.id()
	slot1 := 1
	gemKey := s.Girls[girlID].Gems[0]
	sevenDayTestRunAction(t, s, GachaActionIntent{
		Action:    "gem2_feed",
		GirlID:    &girlID,
		Count:     &slot1,
		ItemID:    &gemKey,
		Materials: map[string]int{"gem_xp_2": 5},
	}, now)
	lvAfterFirstFeed := sd.Metrics["gem_level_up"]
	xpAfterFirstFeed := sd.Metrics["gem_xp"]
	require.Positive(t, lvAfterFirstFeed)
	require.Positive(t, xpAfterFirstFeed)

	// Unequip -> artifact_rebirth -> re-equip -> re-feed same amount must yield 0 extra progress!
	fedGemKey := s.Girls[girlID].Gems[0]
	s.Girls[girlID].Gems[0] = ""
	s.GemInventory[fedGemKey] = 1
	rebirthCount := 1
	sevenDayTestRunAction(t, s, GachaActionIntent{
		Action: "artifact_rebirth",
		ItemID: &fedGemKey,
		Count:  &rebirthCount,
	}, now)
	require.Equal(t, lvAfterFirstFeed, sd.Metrics["gem_level_up"])
	require.Positive(t, sd.ArtifactPeaks["gem_rebirth_lv"])
	// Find reset Lv.1 gem in inventory and re-equip.
	resetGemKey := ""
	for k, n := range s.GemInventory {
		if n > 0 {
			resetGemKey = k
			break
		}
	}
	require.NotEmpty(t, resetGemKey)
	s.GemInventory[resetGemKey]--
	s.Girls[girlID].Gems[0] = resetGemKey
	// Re-feed exact same 5 stones -> should yield 0 net gain.
	sevenDayTestRunAction(t, s, GachaActionIntent{
		Action:    "gem2_feed",
		GirlID:    &girlID,
		Count:     &slot1,
		ItemID:    &resetGemKey,
		Materials: map[string]int{"gem_xp_2": 5},
	}, now)
	require.Equal(t, lvAfterFirstFeed, sd.Metrics["gem_level_up"], "re-feeding a rebirthed gem to its prior level must not farm points")
	require.Equal(t, xpAfterFirstFeed, sd.Metrics["gem_xp"], "re-feeding a rebirthed gem to its prior XP must not farm points")

	// Feeding FURTHER above peak must credit only the net excess!
	afterReFeedKey := s.Girls[girlID].Gems[0]
	sevenDayTestRunAction(t, s, GachaActionIntent{
		Action:    "gem2_feed",
		GirlID:    &girlID,
		Count:     &slot1,
		ItemID:    &afterReFeedKey,
		Materials: map[string]int{"gem_xp_2": 10},
	}, now)
	require.Greater(t, sd.Metrics["gem_level_up"], lvAfterFirstFeed)
	require.Greater(t, sd.Metrics["gem_xp"], xpAfterFirstFeed)

	// Day 5: chip4_feed.
	chip, err := newGachaChip("nova", "purple", 1)
	require.NoError(t, err)
	s.Girls[girlID].Chips = make([]string, 6)
	s.Girls[girlID].Chips[0] = chip.id()
	chipKey := chip.id()
	sevenDayTestRunAction(t, s, GachaActionIntent{
		Action:    "chip4_feed",
		GirlID:    &girlID,
		Count:     &slot1,
		ItemID:    &chipKey,
		Materials: map[string]int{"chip_xp_2": 5},
	}, now)
	require.Positive(t, sd.Metrics["chip_level_up"])
	require.Positive(t, sd.Metrics["chip_xp"])

	// Day 6: curio_feed.
	curioTemplates := gachaCurioDrawTemplates("purple")
	require.NotEmpty(t, curioTemplates)
	curio := gachaCurio{Template: curioTemplates[0], Quality: "purple", Level: 1, Rank: 1}
	require.NoError(t, curioFillModules(&curio))
	s.Girls[girlID].Curio = curio.id()
	curioKey := curio.id()
	sevenDayTestRunAction(t, s, GachaActionIntent{
		Action:    "curio_feed",
		GirlID:    &girlID,
		ItemID:    &curioKey,
		Materials: map[string]int{"curio_xp_2": 5},
	}, now)
	require.Positive(t, sd.Metrics["curio_level_up"])
	require.Positive(t, sd.Metrics["curio_xp"])

	// Day 7: carry_enhance + sigil_craft.
	for carryID := range gachaCarry.Items {
		s.Girls[girlID].Carry = carryID
		break
	}
	carryStone := "carry_stone_green"
	sevenDayTestRunAction(t, s, GachaActionIntent{Action: "carry_enhance", GirlID: &girlID, ItemID: &carryStone}, now)
	require.Equal(t, 1, sd.Metrics["carry_enhance"])
	sigilFamily := "ember"
	sevenDayTestRunAction(t, s, GachaActionIntent{Action: "sigil_craft", ItemID: &sigilFamily}, now)
	require.Equal(t, 1, sd.Metrics["sigil_or_carry_craft"])
	require.Equal(t, 1, sd.Metrics["epic_sigil_craft"])
}

func TestSevenDayTracksClaimsAndChainBonus(t *testing.T) {
	now := time.Date(2027, 5, 1, 10, 0, 0, 0, gameZone)
	s := newGachaState(now)
	s.Captain.Level = gachaFeatureLevels["gems"]
	require.NoError(t, syncSevenDay(s, now))
	sd := s.SevenDay

	// Switch Day 1 track to squad.
	day1 := 1
	squadTrack := "squad"
	trackIntent := GachaActionIntent{Action: "seven_day_track", Count: &day1, Choice: &squadTrack}
	require.NoError(t, validateSevenDay(trackIntent))
	require.NoError(t, applySevenDay(s, trackIntent, &GachaActionResult{}, now))
	require.Equal(t, "squad", sd.Tracks["1"])

	// Reject locked day claim (Day 2 on Day 1).
	sd.Metrics["gear_level_up"] = 10
	d2s1 := "d2_s1"
	require.ErrorIs(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_claim", ItemID: &d2s1}, &GachaActionResult{}, now), ErrGachaCultivationLocked)

	// Advance to Day 4 so Days 1..4 are unlocked.
	day4Time := now.AddDate(0, 0, 3)
	require.NoError(t, syncSevenDay(s, day4Time))
	require.Equal(t, 4, sd.CurrentDay)

	// Complete Day 1 focus + squad tracks -> grants 1 seal -> +5% chain bonus.
	sd.Metrics["card_single_level"] = 20
	sd.Metrics["card_squad_level3"] = 4
	sd.Metrics["card_level_up"] = 5
	// Complete Day 4 step 3 (has gem_xp_2:25, gem_shard:20, gem_choice_chest_purple:1).
	sd.Metrics["gem_rank_up"] = 1
	refreshSevenDayMetrics(s)
	require.Equal(t, 1, sd.Seals)
	require.Equal(t, 5, sd.ChainPct)

	// Single claim d4_s3: base materials scale by +5% ceil, choice chest stays 1!
	d4s3 := "d4_s3"
	beforeGemXP2 := s.Mats["gem_xp_2"]
	beforeGemShard := s.Mats["gem_shard"]
	beforeChest := s.Mats["gem_choice_chest_purple"]
	out := &GachaActionResult{}
	require.NoError(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_claim", ItemID: &d4s3}, out, day4Time))
	require.Equal(t, beforeGemXP2+25+int(math.Ceil(25*0.05)), s.Mats["gem_xp_2"])
	require.Equal(t, beforeGemShard+20+int(math.Ceil(20*0.05)), s.Mats["gem_shard"])
	require.Equal(t, beforeChest+1, s.Mats["gem_choice_chest_purple"], "choice chest must not be scaled by chain bonus")
	require.Equal(t, 25, sd.Spark)
	require.Equal(t, 15, sd.Medals)

	// Double-claim rejected.
	require.ErrorIs(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_claim", ItemID: &d4s3}, &GachaActionResult{}, day4Time), ErrGachaCultivationLocked)

	// Claim all: claims d1_focus (20), d1_squad (20), d1_res (15), d1_s1 (15), d2_s1 (15) and two advanced tasks -> spark 25+85+10 = 120 -> auto-claims m100!
	claimAllOut := &GachaActionResult{}
	require.NoError(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_claim_all"}, claimAllOut, day4Time))
	require.True(t, sd.Claimed["d1_focus"])
	require.True(t, sd.Claimed["d1_squad"])
	require.True(t, sd.Claimed["d1_res"])
	require.True(t, sd.Claimed["d1_s1"])
	require.True(t, sd.Claimed["d2_s1"])
	require.True(t, sd.Claimed["m100"])
	require.Equal(t, 120, sd.Spark)
	require.NotEmpty(t, claimAllOut.ArtifactLoot)

	// Nothing ready -> ErrGachaFunds.
	require.ErrorIs(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_claim_all"}, &GachaActionResult{}, day4Time), ErrGachaFunds)
}

func TestSevenDayTrialAndRetry(t *testing.T) {
	now := time.Date(2027, 6, 1, 10, 0, 0, 0, gameZone)
	s := newGachaState(now)
	require.NoError(t, syncSevenDay(s, now))
	sd := s.SevenDay

	// Gate: fewer than 2 steps done -> locked.
	s.Captain.Level = gachaFeatureLevels["upgrade"]
	day1 := 1
	sd.Metrics["card_level_up"] = 5 // only 1 step (d1_s1)
	require.ErrorIs(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_trial", Count: &day1}, &GachaActionResult{}, now), ErrGachaCultivationLocked)

	// Unlock 2 steps and boost squad power so it deals strong damage and has positive gains vs base.
	sd.Metrics["card_level_up"] = 15
	s.Captain.Level = 60
	for _, id := range s.Squad {
		s.Girls[id].Level = 55
		s.Girls[id].Star = 5
	}
	staminaBefore := s.Stamina
	out := &GachaActionResult{}
	require.NoError(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_trial", Count: &day1}, out, now))
	require.Equal(t, staminaBefore, s.Stamina, "trial must cost zero stamina")
	require.NotEmpty(t, out.Practice)
	require.NotNil(t, out.ActivityBattle)
	require.Equal(t, "seven_day", out.ActivityBattle.Mode)
	rec := sd.Trials["1"]
	require.NotNil(t, rec)
	require.Equal(t, 1, rec.Attempts)
	require.Positive(t, rec.LastDamage)
	require.Greater(t, rec.PowerNow, rec.PowerBefore)
	require.Positive(t, rec.AtkGainPct)
	require.Positive(t, rec.DefGainPct)
	require.True(t, rec.Cleared)
	require.Equal(t, 20, sd.Spark)
	require.Equal(t, 15, sd.Medals)
	atlasBefore := s.Mats["expedition_atlas"]

	// Unlimited retry: increments Attempts, no double reward!
	retryOut := &GachaActionResult{}
	require.NoError(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_trial", Count: &day1}, retryOut, now))
	require.Equal(t, 2, rec.Attempts)
	require.Equal(t, 20, sd.Spark)
	require.Equal(t, 15, sd.Medals)
	require.Equal(t, atlasBefore, s.Mats["expedition_atlas"])
	require.Empty(t, retryOut.ActivityBattle.Drops)

	// Day 7 trial with 6 seals doubles medals (15 * 2 = 30).
	day7Time := now.AddDate(0, 0, 6)
	require.NoError(t, syncSevenDay(s, day7Time))
	for d := 1; d <= 6; d++ {
		sd.SealsByDay[string(rune('0'+d))] = true
	}
	sd.Metrics["carry_enhance"] = 8 // completes d7_s1 and d7_s2
	refreshSevenDayMetrics(s)
	require.GreaterOrEqual(t, sd.Seals, 6)
	for _, id := range s.Squad {
		own := s.Girls[id]
		own.Level = 60
		own.Star = 6
		own.Awakening = gachaCultivation.AdvancedAwakening[own.Star-gachaFirstAdvancedStar]
		own.Equipment = map[string]GachaEquipmentPiece{}
		for _, slot := range gachaEquipment.Slots {
			setGachaEquipmentPiece(own, slot.ID, GachaEquipmentPiece{Level: 50, Star: 2})
		}
	}
	medalsBefore := sd.Medals
	day7 := 7
	require.NoError(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_trial", Count: &day7}, &GachaActionResult{}, day7Time))
	require.True(t, sd.Trials["7"].Cleared)
	require.Equal(t, medalsBefore+30, sd.Medals)
}

func TestSevenDaySupplyWishAndTriChoiceChests(t *testing.T) {
	now := time.Date(2027, 7, 1, 10, 0, 0, 0, gameZone)
	s := newGachaState(now)
	require.NoError(t, syncSevenDay(s, now))
	sd := s.SevenDay

	// Wish validation & update.
	require.ErrorIs(t, validateSevenDay(GachaActionIntent{Action: "seven_day_wish_set"}), ErrGachaIntent)
	badGirl := "c01"
	require.ErrorIs(t, validateSevenDay(GachaActionIntent{Action: "seven_day_wish_set", Choice: &badGirl}), ErrGachaIntent)
	wishGirl := "c16"
	wishTri := "curio_choice_chest_red"
	wishIntent := GachaActionIntent{Action: "seven_day_wish_set", Choice: &wishGirl, ItemID: &wishTri}
	require.NoError(t, validateSevenDay(wishIntent))
	require.NoError(t, applySevenDay(s, wishIntent, &GachaActionResult{}, now))
	require.Equal(t, "c16", sd.WishGirl)
	require.Equal(t, "curio_choice_chest_red", sd.WishTri)

	// Supply buy: locked day -> locked; insufficient medals -> ErrGachaFunds; limit enforced.
	d2Sup := "d2_sup1"
	require.ErrorIs(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_supply_buy", ItemID: &d2Sup}, &GachaActionResult{}, now), ErrGachaCultivationLocked)
	d1Sup := "d1_sup2" // cost 45, limit 2
	sd.Medals = 44
	// Only currency, calendar and stock apply on the server, even below the UI threshold.
	s.Captain.Level = gachaFeatureLevels["training"] - 1
	require.ErrorIs(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_supply_buy", ItemID: &d1Sup}, &GachaActionResult{}, now), ErrGachaFunds)
	sd.Medals = 100
	buyOut := &GachaActionResult{}
	require.NoError(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_supply_buy", ItemID: &d1Sup}, buyOut, now))
	require.Equal(t, 55, sd.Medals)
	require.Equal(t, 1, sd.Supplies[d1Sup])
	require.NotEmpty(t, buyOut.ArtifactLoot)
	require.NoError(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_supply_buy", ItemID: &d1Sup}, &GachaActionResult{}, now))
	require.Equal(t, 10, sd.Medals)
	require.Equal(t, 2, sd.Supplies[d1Sup])
	sd.Medals = 100
	require.ErrorIs(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_supply_buy", ItemID: &d1Sup}, &GachaActionResult{}, now), ErrGachaCultivationLocked)

	// Opening purple_tri_choice and red_tri_choice via choice_chest_open.
	for _, tc := range []struct {
		chest  string
		choice string
	}{
		{"purple_tri_choice", "gem_choice_chest_purple"},
		{"red_tri_choice", "chip_choice_chest_red"},
	} {
		s.Mats[tc.chest] = 1
		in := GachaActionIntent{Action: "choice_chest_open", ItemID: &tc.chest, Choice: &tc.choice}
		require.NoError(t, validateGachaChoiceChestIntent(in))
		out := &GachaActionResult{}
		require.NoError(t, applyGachaChoiceChest(s, in, out))
		require.Zero(t, s.Mats[tc.chest])
		require.Equal(t, 1, s.Mats[tc.choice])
		require.Len(t, out.ArtifactLoot, 1)
		require.Equal(t, tc.choice, out.ArtifactLoot[0].ItemID)
	}
}

func TestSevenDayVeteranFallback(t *testing.T) {
	now := time.Date(2027, 8, 1, 10, 0, 0, 0, gameZone)
	s := newGachaState(now)
	s.Captain.Level = 150
	gearCap := gachaEquipmentLevelLimit(s)
	for _, id := range s.Squad {
		own := s.Girls[id]
		own.Level = 150
		own.Star = 6
		own.Equipment = map[string]GachaEquipmentPiece{}
		for _, slot := range gachaEquipment.Slots {
			setGachaEquipmentPiece(own, slot.ID, GachaEquipmentPiece{Level: gearCap, Star: 2})
		}
	}
	require.NoError(t, syncSevenDay(s, now))
	sd := s.SevenDay
	require.GreaterOrEqual(t, sd.Metrics["card_at_cap"], 4)
	require.GreaterOrEqual(t, sd.Metrics["card_level_up"], 30)
	require.GreaterOrEqual(t, sd.Metrics["gear_level_up"], 30)
	require.GreaterOrEqual(t, sd.Metrics["gear_squad_30"], 30)
	require.True(t, sd.SealsByDay["1"])
	require.False(t, sd.SealsByDay["2"])
	require.NoError(t, syncSevenDay(s, now.Add(24*time.Hour)))
	require.True(t, sd.SealsByDay["2"])
}

func TestSevenDayEligibilityAndLateClaims(t *testing.T) {
	now := time.Date(2027, 6, 21, 19, 45, 0, 0, gameZone)
	for _, created := range []int64{0, now.Add(time.Hour).UnixMilli(), now.Add(-14 * 24 * time.Hour).UnixMilli(), now.Add(-40 * 24 * time.Hour).UnixMilli()} {
		s := newGachaState(now)
		s.accountCreatedAt = created
		require.NoError(t, syncSevenDay(s, now))
		require.Nil(t, s.SevenDay)
		require.ErrorIs(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_claim_all"}, &GachaActionResult{}, now), ErrGachaCultivationLocked)
		require.Nil(t, s.SevenDay)
	}
	s := newGachaState(now.Add(-12 * 24 * time.Hour))
	s.Captain.Level = gachaFeatureLevels["weapon"]
	require.NoError(t, syncSevenDay(s, now))
	sd := s.SevenDay
	require.Equal(t, 13, sd.CurrentDay)
	require.Equal(t, now.Add(48*time.Hour).UnixMilli(), sd.EndsAt)
	sd.Metrics["gear_level_up"] = 120
	sd.Trials["2"] = &GachaSevenDayTrialRecord{Cleared: true, BestDamage: 1600, TargetDamage: 1000}
	for _, id := range []string{"d2_s11", "d2_s12"} {
		in := GachaActionIntent{Action: "seven_day_claim", ItemID: &id}
		require.NoError(t, applySevenDay(s, in, &GachaActionResult{}, now))
		require.ErrorIs(t, applySevenDay(s, in, &GachaActionResult{}, now), ErrGachaCultivationLocked)
	}
	require.Equal(t, 20, sd.Spark)
	require.Equal(t, 160, sd.Metrics["trial_pct_2"])
	sd.Version, sd.Expired, sd.Settled = 1, true, true
	require.NoError(t, syncSevenDay(s, now))
	require.False(t, sd.Expired)
	require.True(t, sd.Claimed["d2_s11"])
	require.NoError(t, syncSevenDay(s, now.Add(48*time.Hour)))
	require.Nil(t, s.SevenDay)
	require.Len(t, s.Mailbox.Messages, 1)
}

func TestSevenDayAllTiersAndMilestones(t *testing.T) {
	now := time.Date(2027, 6, 21, 19, 45, 0, 0, gameZone)
	s := newGachaState(now.Add(-10 * 24 * time.Hour))
	s.Captain.Level = gachaFeatureLevels["potential"]
	require.NoError(t, syncSevenDay(s, now))
	sd := s.SevenDay
	for _, day := range gachaSevenDayRules.Days {
		require.Len(t, day.Steps, 12)
		for _, step := range day.Steps {
			sevenDayMaxMetric(sd.Metrics, step.Metric, step.Target)
		}
		for _, track := range []GachaSevenDayTrack{day.FocusTrack, day.SquadTrack} {
			sevenDayMaxMetric(sd.Metrics, track.Metric, track.Target)
		}
		sd.Trials[string(rune('0'+day.Day))] = &GachaSevenDayTrialRecord{Cleared: true, BestDamage: 2500, TargetDamage: 1000}
		sd.Spark += day.Trial.Spark
	}
	require.NoError(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_claim_all"}, &GachaActionResult{}, now))
	require.Equal(t, 1505, sd.Spark)
	require.Equal(t, gachaSevenDayRules.MaxSpark, sd.Spark)
	require.Len(t, sd.Claimed, 7*(12+3)+10)
	require.True(t, sd.Claimed["m1500"])
	require.ErrorIs(t, applySevenDay(s, GachaActionIntent{Action: "seven_day_claim_all"}, &GachaActionResult{}, now), ErrGachaFunds)
}

func TestSevenDayMilestonesOnlyAndOldPlayer(t *testing.T) {
	now := time.Date(2027, 9, 1, 8, 5, 0, 0, gameZone)
	s := newGachaState(now)
	require.NoError(t, syncSevenDay(s, now))
	sd := s.SevenDay
	sd.Spark = 100
	sd.Metrics["card_level_up"] = 30
	mode := "milestones"
	intent := GachaActionIntent{Action: "seven_day_claim_all", Choice: &mode}
	require.NoError(t, validateSevenDay(intent))
	require.NoError(t, applySevenDay(s, intent, &GachaActionResult{}, now))
	require.True(t, sd.Claimed["m100"])
	require.False(t, sd.Claimed["d1_s1"])
	require.Equal(t, 100, sd.Spark)
	s.accountCreatedAt = now.AddDate(0, 0, -300).UnixMilli()
	sd.Version = 1
	require.NoError(t, syncSevenDay(s, now))
	require.Nil(t, s.SevenDay)
	require.Nil(t, s.Mailbox)
}
