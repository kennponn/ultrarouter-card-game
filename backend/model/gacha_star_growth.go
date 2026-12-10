package model

import (
	"math"
	"slices"
	"strings"
)

// Star growth is evaluated by the server. The same read-only configuration is
// exposed with cultivation rules for price and multiplier previews.
type GachaStarGrowthRules struct {
	Scale        float64            `json:"scale"`
	Quality      map[string]float64 `json:"quality"`
	OmegaBase    []float64          `json:"omega_base"`
	RadianceBase []float64          `json:"radiance_base"`
}

type gachaStarFactors struct {
	Effective, Omega, Radiance, Speed float64
	A, B, Effort, Experience, Cost    float64
	Tier                              int
}

func validGachaStarGrowthRules(r GachaStarGrowthRules) bool {
	if math.IsNaN(r.Scale) || math.IsInf(r.Scale, 0) || r.Scale < 0 || r.Scale > 1 || len(r.OmegaBase) != 12 || len(r.RadianceBase) != 12 || len(r.Quality) != 6 {
		return false
	}
	for _, rarity := range []string{"B", "R", "A", "S", "SR", "SSR"} {
		q := r.Quality[rarity]
		if math.IsNaN(q) || math.IsInf(q, 0) || q <= 0 || q > 2 {
			return false
		}
	}
	for _, values := range [][]float64{r.OmegaBase, r.RadianceBase} {
		for i, v := range values {
			if math.IsNaN(v) || math.IsInf(v, 0) || v < 0 || v > 10 || i > 0 && v < values[i-1] {
				return false
			}
		}
	}
	return true
}

func (s *GachaGameState) starGrowthEnabled() bool {
	return s.reformEnabled() && !s.previousStarGrowth
}

func gachaStarGrowth(rarity string, star, baseline int, enabled bool) gachaStarFactors {
	f := gachaStarFactors{Effective: float64(max(0, star-baseline)), Radiance: 1, Speed: 1, A: 1, B: 1, Effort: 1, Experience: 1, Cost: 1}
	if !enabled || star < 1 || star > 12 {
		return f
	}
	r := gachaCultivation.StarGrowth
	q := r.Quality[rarity]
	f.Effective = 0
	for step := max(1, baseline) + 1; step <= star; step++ {
		weight := 1.0
		switch {
		case step == 12:
			weight += 2 * q
		case step >= 9:
			weight += 1.5 * q
		case step >= 6:
			weight += q
		}
		f.Effective += weight
	}
	f.Omega = math.Round(r.OmegaBase[star-1]*q*r.Scale*1000) / 1000
	f.Radiance = math.Round((1+r.RadianceBase[star-1]*q*r.Scale)*1000) / 1000
	f.Speed = 1 + min(.5, .15*r.RadianceBase[star-1]*q*r.Scale)
	f.A, f.B = 1+f.Omega, 1+.8*f.Omega
	f.Effort, f.Experience, f.Cost = 1+1.5*f.Omega, 1+.8*f.Omega, 1-min(.6, .25*f.Omega)
	for _, threshold := range []int{6, 9, 12} {
		if star >= threshold {
			f.Tier++
		}
	}
	return f
}

func (s *GachaGameState) starFactors(id string, own *GachaOwnedGirl) gachaStarFactors {
	g := gachaGirl(id)
	if g == nil || own == nil {
		return gachaStarGrowth("", 0, 1, false)
	}
	return gachaStarGrowth(g.Rarity, own.Star, max(1, g.InitialStars), s.starGrowthEnabled())
}

func gachaStarEffortGain(raw int, f gachaStarFactors) int {
	// Omega has three decimal places. Its 1.5 multiplier gives an exact
	// fraction over 2000, so integer division floors the result once.
	multiplier := int64(math.Round(f.Effort * 2000))
	return max(1, int(int64(raw)*multiplier/2000))
}

func gachaStarBreakCost(raw int, f gachaStarFactors) int {
	// Prices round up so even a discounted operation retains a positive cost.
	return max(1, int(math.Ceil(float64(raw)*f.Cost-1e-9)))
}

func (f gachaStarFactors) cap(base float64) float64 {
	return base * (1 + .1*float64(f.Tier))
}

// Effect switches, trigger counts and durations retain their original meaning.
// Only positive strength values are amplified; costs and penalties are not.
func gachaStarBonus(values gachaGemBonus, factor float64) gachaGemBonus {
	out := gachaGemBonus{}
	for key, value := range values {
		structural := strings.HasSuffix(key, "_duration") || strings.HasSuffix(key, "_limit") || strings.HasSuffix(key, "_turns") || strings.HasSuffix(key, "_every") ||
			slices.Contains([]string{"cast_reset40", "cast_reset50", "first_cast_crit", "rescue_one", "double_crit_leech", "double_counter", "low_double_leech", "immortal", "heal_cleanse", "extra_action", "burn_layers"}, key)
		if value > 0 && !structural && !strings.Contains(key, "cost") {
			value *= factor
		}
		out[key] = value
	}
	return out
}

func gachaStarPercentBonuses(id string, own *GachaOwnedGirl, gems map[string]int, f gachaStarFactors) gachaGemBonus {
	withoutIV := *own
	withoutIV.IVValues = nil
	base := gachaArtifactBonusesFor(&withoutIV, gems, true)
	gear := GachaStats{}
	addGachaEquipmentBonusesFor(&gear, id, own, true, true)
	out := gachaGemBonus{"hp": float64(base.HP + gear.HP), "atk": float64(base.Atk + gear.Atk), "def": float64(base.Def + gear.Def), "spd_flat": float64(base.Spd), "spd": float64(gear.Spd), "cr": float64(base.CR + gear.CR), "cd": float64(base.CD + gear.CD)}
	// Base pieces grow with B. Their set tiers remain at their catalog values.
	addBase := func(b *GachaArtifactBonus, count int) {
		if b != nil {
			key := b.Stat
			if key == "spd" {
				key = "spd_flat"
			}
			out[key] += float64(b.Value*count) * (f.B - 1)
		}
	}
	for gem, count := range gems {
		addBase(gachaCultivation.Artifacts.GemSets[gem].Base, count)
	}
	for _, key := range own.Chips {
		if item, ok := parseGachaArtifactKey(key); ok && item.ChipV4 == nil && item.Chip {
			addBase(gachaCultivation.Artifacts.ChipSets[item.Family].Base, 1)
		}
	}
	for _, slot := range gachaEquipment.Slots {
		key := slot.Stat
		if key == "signature" {
			key = gachaCultivation.Weapons[id].Stat
		}
		out[key] += float64(slot.PerStar*gachaEquipmentPiece(own, slot.ID).Star) * (f.A - 1)
	}
	for i, value := range own.IVValues {
		out[gachaCultivation.Individual.Stats[i].Stat] += min(60+15*float64(f.Tier), float64(value)*f.A)
	}
	if item, ok := gachaCarry.Items[own.Carry]; ok {
		key := item.Stat
		if key == "spd" {
			key = "spd_flat"
		}
		out[key] += float64(item.Value+gachaCarryLevel(own.CarryXP)-1) * f.B
	}
	return out
}
