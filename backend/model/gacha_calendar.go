package model

import (
	"errors"
	"fmt"
	"time"
)

var ErrGachaCheckin = errors.New("daily check-in unavailable")

const (
	gachaCheckinGold            = 1000 * gachaGoldUnit
	gachaCheckinRewardRollRange = 10_000
	gachaCheckinCritRollRange   = 100
	gachaCheckinCritChance      = 10
)

const gachaCheckinCritMessage = "签到暴击！随机补给翻倍"

var gachaCheckinChests = [...]string{"gem_choice_chest_stellar", "chip_choice_chest_origin", "curio_choice_chest_apocalypse"}

type gachaCheckinReward struct {
	ID     string
	Weight int
	Amount int
}

var gachaCheckinRewards = [...]gachaCheckinReward{
	{ID: "chip_xp_1", Weight: 1208, Amount: 5},
	{ID: "gem_xp_1", Weight: 1207, Amount: 5},
	{ID: "curio_xp_1", Weight: 1207, Amount: 5},
	{ID: "training_ink", Weight: 1207, Amount: 5},
	{ID: "forge_ore", Weight: 1207, Amount: 5},
	{ID: "training_manual", Weight: 1207, Amount: 5},
	{ID: "gear_rivet", Weight: 1207, Amount: 5},
	{ID: "gear_material_box", Weight: 700, Amount: 1},
	{ID: "limited_ticket", Weight: 50, Amount: 1},
	{ID: "permits", Weight: 200, Amount: 1},
	{ID: "gem_ticket", Weight: 200, Amount: 1},
	{ID: "chip_ticket", Weight: 200, Amount: 1},
	{ID: "curio_ticket", Weight: 200, Amount: 1},
}

func gachaCheckinRewardAt(roll int) (gachaCheckinReward, bool) {
	if roll < 0 || roll >= gachaCheckinRewardRollRange {
		return gachaCheckinReward{}, false
	}
	for _, reward := range gachaCheckinRewards {
		if roll < reward.Weight {
			return reward, true
		}
		roll -= reward.Weight
	}
	return gachaCheckinReward{}, false
}

func validateGachaCheckin(in GachaActionIntent) error {
	if in.ItemID == nil || in.Count != nil || in.GirlID != nil || in.Squad != nil || in.Enabled != nil || in.Choice != nil || in.Config != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil || in.Materials != nil || in.StopOnContract != nil {
		return ErrGachaIntent
	}
	if _, err := gachaCalendarDay(*in.ItemID); err != nil {
		return ErrGachaIntent
	}
	return nil
}

func claimGachaCheckin(s *GachaGameState, day string, out *GachaActionResult, now time.Time) error {
	if _, claimed := s.Checkins[day]; claimed || day != s.Daily.Date || day != gachaDay(now) {
		return ErrGachaCheckin
	}
	rewardRoll, err := gachaRandom(gachaCheckinRewardRollRange)
	if err != nil {
		return err
	}
	critRoll, err := gachaRandom(gachaCheckinCritRollRange)
	if err != nil {
		return err
	}
	return claimGachaCheckinWithRolls(s, day, out, now, rewardRoll, critRoll)
}

func checkinGoldBonus(days int, pass bool) int {
	extraDays := max(0, days-1)
	bonus := min(extraDays, 20) * 25
	if pass && extraDays > 20 {
		bonus += (extraDays - 20) * 2
	}
	return bonus * gachaGoldUnit
}

func checkinPassBonusAmount(base, bonus int) int {
	return base + int(int64(base)*int64(bonus)/int64(gachaCheckinGold))
}

func syncGachaCheckin(s *GachaGameState, now time.Time) {
	last := now.In(gameZone)
	if s.Checkins[gachaDay(now)] == nil {
		last = last.AddDate(0, 0, -1)
	}
	if s.LastCheckin == "" {
		for date := last; s.Checkins[gachaDay(date)] != nil; date = date.AddDate(0, 0, -1) {
			s.CheckinStreak++
		}
		if s.CheckinStreak > 0 {
			s.LastCheckin = gachaDay(last)
		}
	}
	if s.LastCheckin != gachaDay(last) {
		s.LastCheckin = ""
		s.CheckinStreak = 0
	}
}

func claimGachaCheckinWithRolls(s *GachaGameState, day string, out *GachaActionResult, now time.Time, rewardRoll, critRoll int) error {
	if _, claimed := s.Checkins[day]; claimed || day != s.Daily.Date || day != gachaDay(now) {
		return ErrGachaCheckin
	}
	if critRoll < 0 || critRoll >= gachaCheckinCritRollRange {
		return ErrGachaIntent
	}
	reward, ok := gachaCheckinRewardAt(rewardRoll)
	if !ok {
		return ErrGachaIntent
	}
	pass := HasStarPass(s)
	streak := s.CheckinStreak + 1
	bonus := checkinGoldBonus(streak, pass)
	amount := reward.Amount
	if pass {
		amount += 2
	}
	crit := critRoll < gachaCheckinCritChance
	if crit {
		amount *= 2
	}
	rewards := map[string]int{"gold": gachaCheckinGold + bonus, reward.ID: amount}
	if pass {
		// Fixed daily grants are independent of streaks and random supply crits.
		rewards[gachaBreakthroughPack90]++
		rewards["forge_ore"] += 100
		for _, id := range gachaCheckinChests {
			// Round the small choice-chest bonus up so day two already earns a box.
			rewards[id] += 5 + (5*bonus+gachaCheckinGold-1)/gachaCheckinGold
		}
		for id, base := range map[string]int{
			"gear_material_box": 150,
			"stellar_core":      15,
			"gem_xp_3":          100,
			"chip_xp_3":         100,
			"curio_xp_3":        100,
			"season_ssr_choice": 10,
			"season_sr_choice":  20,
			"season_s_choice":   20,
			"astral_treatise":   50,
			"potential_xp_2":    30,
		} {
			rewards[id] += checkinPassBonusAmount(base, bonus)
		}
	}
	if err := grantGachaDirectResources(s, rewards, out, now); err != nil {
		return err
	}
	if s.Checkins == nil {
		s.Checkins = make(map[string]map[string]int)
	}
	s.Checkins[day] = rewards
	s.LastCheckin = day
	s.CheckinStreak = streak
	s.Daily.CheckinBonus = bonus
	if crit {
		out.Drops = append([]string{gachaCheckinCritMessage}, out.Drops...)
	}
	return nil
}

// Return only the newly earned share, carrying odd coins across purchases.
func applyGachaGoldRebate(s *GachaGameState, spent int, out *GachaActionResult) error {
	if spent <= 0 {
		return nil
	}
	day, err := gachaCalendarDay(s.Daily.Date)
	if err != nil {
		return err
	}
	if day.Weekday() != time.Wednesday {
		return nil
	}
	if s.Daily.GoldSpent < 0 || s.Daily.GoldSpent > 2*gachaMaxGold-spent {
		return ErrGachaCapacity
	}
	amount := (s.Daily.GoldSpent+spent)/2 - s.Daily.GoldSpent/2
	if s.Gold > gachaMaxGold-amount {
		return ErrGachaCapacity
	}
	s.Daily.GoldSpent += spent
	s.Gold += amount
	if amount > 0 {
		out.GoldRebate = amount
		out.Drops = append(out.Drops, fmt.Sprintf("消耗有礼 · 金币 +%d", amount))
	}
	return nil
}
