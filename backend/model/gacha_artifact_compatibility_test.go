package model

import (
	"slices"
	"testing"

	"github.com/stretchr/testify/require"
)

func requireBasicArtifactBonus(t *testing.T, values gachaGemBonus) {
	t.Helper()
	for key, value := range values {
		if value == 0 {
			continue
		}
		require.Contains(t, []string{"atk", "hp", "def", "defense", "spd", "cr", "cd"}, key)
	}
}

func TestLegacyGemFamiliesOnlyGrantBasicStats(t *testing.T) {
	for _, family := range []string{"ruby", "jade", "sapphire", "wind", "amethyst"} {
		for _, quality := range gachaGems.Qualities {
			item := gemTestItem(t, family, quality.ID)
			item.Level, item.Rank = 150, 60
			require.Empty(t, item.Gem.Rolls)
			flat, bonus := gemItemBonus(item)
			require.NotEmpty(t, flat)
			requireBasicArtifactBonus(t, bonus)
			own := &GachaOwnedGirl{Gems: []string{item.id(), item.id(), item.id()}, GemResonance: quality.ID}
			_, bonus, resonance := gemEquippedBonus(own)
			require.Empty(t, resonance)
			requireBasicArtifactBonus(t, bonus)
		}
	}
	key := "g2:ruby:red:thirst:150:60:0:leech,rage:80"
	item, ok := parseGachaGemKey(key)
	require.True(t, ok)
	require.Equal(t, key, item.id(), "stored draft keys remain valid without rewriting stock")
	_, bonus := gemItemBonus(item)
	requireBasicArtifactBonus(t, bonus)
}

func TestLegacyChipFamiliesIgnoreStoredSpecialConfiguration(t *testing.T) {
	for _, family := range []string{"edge", "aegis", "tempo"} {
		own := &GachaOwnedGirl{ChipResonance: "origin"}
		for slot := 1; slot <= 6; slot++ {
			item, err := newGachaChip(family, "origin", slot)
			require.NoError(t, err)
			item.Level, item.Rank = 150, 60
			item.ChipV4.Program = gachaChips.Families[family].Programs[0]
			item.ChipV4.Modules = []string{"attack", "health"}
			_, ok := parseGachaChipV4(item.id())
			require.True(t, ok)
			flat, bonus := chipItemBonus(item)
			require.NotEmpty(t, flat)
			requireBasicArtifactBonus(t, bonus)
			own.Chips = append(own.Chips, item.id())
		}
		ledger := chipEquippedBonus(own)
		requireBasicArtifactBonus(t, ledger.Bonus)
		require.Len(t, ledger.Sets, 3)
		require.Empty(t, ledger.Pairs)
		require.Empty(t, ledger.Triple)
		require.Empty(t, ledger.Resonance)
	}
}

func TestNewArtifactFamiliesRetainSpecialEffectsAndExcludeLegacyThresholds(t *testing.T) {
	for family, effect := range map[string]string{"cinder": "cast_refund", "verdant": "overflow", "tideglass": "crit_reduce", "stormglass": "rage_store", "nightprism": "crit_next_skill"} {
		item := gemTestItem(t, family, "stellar")
		item.Level, item.Rank = 150, 60
		_, bonus := gemItemBonus(item)
		require.Positive(t, bonus[effect], family)
	}
	old := gemTestItem(t, "ruby", "red").id()
	fresh := gemTestItem(t, "cinder", "red").id()
	_, _, resonance := gemEquippedBonus(&GachaOwnedGirl{Gems: []string{old, old, old, old, old, old, old, fresh, fresh}})
	require.Empty(t, resonance)
	for family, effect := range map[string]string{"nova": "pulse", "bastion": "hit_shield", "flux": "rage_store"} {
		item, err := newGachaChip(family, "red", 1)
		require.NoError(t, err)
		item.Level, item.Rank = 150, 60
		ledger := chipEquippedBonus(&GachaOwnedGirl{Chips: []string{item.id()}})
		require.Positive(t, ledger.Bonus[effect], family)
	}
}

func TestBasicArtifactSpecialActionsFailWithoutSpending(t *testing.T) {
	s, _ := dispatchTestState(t)
	id, slot, choice := "c01", 1, "keen"
	gem := gemTestItem(t, "ruby", "red")
	key := gem.id()
	s.Girls[id].Sockets = 1
	s.Girls[id].Gems[0] = key
	s.Mats["gem_dust"] = 10000
	before := gemTestJSON(t, s)
	for _, action := range []string{"gem2_tune", "gem2_reforge"} {
		in := GachaActionIntent{Action: action, GirlID: &id, Count: &slot, ItemID: &key}
		if action == "gem2_tune" {
			in.Choice = &choice
		}
		require.Error(t, applyGachaGemAction(s, in, &GachaActionResult{}))
		require.Equal(t, before, gemTestJSON(t, s))
	}
	chip, err := newGachaChip("edge", "red", 1)
	require.NoError(t, err)
	key, choice = chip.id(), "edge_1"
	s.Girls[id].Chips = make([]string, 6)
	s.Girls[id].Chips[0] = key
	s.Mats["chip_dust"] = 10000
	before = gemTestJSON(t, s)
	require.Error(t, applyGachaChipAction(s, GachaActionIntent{Action: "chip4_program", GirlID: &id, Count: &slot, ItemID: &key, Choice: &choice}, &GachaActionResult{}))
	require.Equal(t, before, gemTestJSON(t, s))
}

func TestLegacyBasicSpeedAndMixedChipSetThresholds(t *testing.T) {
	gem := gemTestItem(t, "wind", "red")
	single, _ := gemItemBonus(gem)
	flat, _, resonance := gemEquippedBonus(&GachaOwnedGirl{Gems: []string{gem.id(), gem.id(), gem.id()}})
	require.Equal(t, single["spd"]*3+2, flat["spd"], "old wind set speed is flat, not a percent")
	require.Empty(t, resonance)
	chip, err := newGachaChip("edge", "red", 2)
	require.NoError(t, err)
	ledger := chipEquippedBonus(&GachaOwnedGirl{Chips: []string{"edge_1", chip.id()}})
	require.Equal(t, 3.0, ledger.Bonus["cr"], "raw and converted copies share their original basic set")
	require.Empty(t, ledger.Resonance)
	chip, err = newGachaChip("tempo", "red", 1)
	require.NoError(t, err)
	flat, bonus := chipItemBonus(chip)
	require.Equal(t, 7.0, flat["spd"])
	require.Zero(t, bonus["spd"])
}

func TestFixedStatQualityFloorsAcrossFamiliesAndSlots(t *testing.T) {
	for _, point := range [][2]int{{1, 1}, {2, 1}, {20, 10}, {75, 35}, {150, 60}} {
		for _, chip := range []bool{false, true} {
			qualities := make([]string, 0)
			if chip {
				for _, q := range gachaChips.Qualities {
					qualities = append(qualities, q.ID)
				}
			} else {
				for _, q := range gachaGems.Qualities {
					qualities = append(qualities, q.ID)
				}
			}
			previous := gachaGemBonus{}
			for grade, quality := range qualities {
				minimum, maximum := gachaGemBonus{}, gachaGemBonus{}
				keep := func(flat gachaGemBonus) {
					for stat, value := range flat {
						if _, ok := minimum[stat]; !ok || value < minimum[stat] {
							minimum[stat] = value
						}
						maximum[stat] = max(maximum[stat], value)
					}
				}
				if chip {
					for family, f := range gachaChips.Families {
						if f.Core && grade < 3 {
							continue
						}
						for slot := 1; slot <= 6; slot++ {
							item, err := newGachaChip(family, quality, slot)
							require.NoError(t, err)
							item.Level, item.Rank = point[0], point[1]
							flat, _ := chipItemBonus(item)
							keep(flat)
						}
					}
				} else {
					for family, f := range gachaGems.Families {
						if f.Core && grade < 3 {
							continue
						}
						item := gemTestItem(t, family, quality)
						item.Level, item.Rank = point[0], point[1]
						flat, _ := gemItemBonus(item)
						keep(flat)
					}
				}
				for stat, value := range minimum {
					if prior, ok := previous[stat]; ok {
						require.Greater(t, value, prior, "chip=%v quality=%s level=%d rank=%d stat=%s", chip, quality, point[0], point[1], stat)
					}
				}
				previous = maximum
			}
		}
	}
	low, err := newGachaChip("regen", "white", 1)
	require.NoError(t, err)
	high, err := newGachaChip("aegis", "orange", 1)
	require.NoError(t, err)
	a, _ := chipItemBonus(low)
	b, _ := chipItemBonus(high)
	require.Equal(t, 120.0, a["atk"])
	require.Equal(t, 720.0, b["atk"])
	gem := gemTestItem(t, "cinder", "red")
	gem.Gem.Legacy = 80
	flat, _ := gemItemBonus(gem)
	require.Equal(t, 880.0, flat["atk"])
}

func TestArtifactDrawFamiliesRespectThePurpleBoundary(t *testing.T) {
	for grade, quality := range gachaArtifactGrades.Qualities {
		gems := gachaGemDrawFamilies(quality.ID)
		wantGems, wantChips := 10, 4
		if grade > 3 {
			wantGems, wantChips = 5, 1
		}
		require.Len(t, gems, wantGems)
		for family, f := range gachaGems.Families {
			require.Equal(t, !f.Core && (f.BasicOnly || grade <= 3), slices.Contains(gems, family))
		}
		for _, band := range []string{"offense", "guard", "rhythm"} {
			chips := gachaChipDrawFamilies(band, quality.ID)
			require.Len(t, chips, wantChips)
			for family, f := range gachaChips.Families {
				require.Equal(t, f.Band == band && !f.Core && (f.BasicOnly || grade <= 3), slices.Contains(chips, family))
			}
		}
	}
	for _, quality := range []string{"", "unknown", "stellar", "origin"} {
		require.Empty(t, gachaGemDrawFamilies(quality))
		require.Empty(t, gachaChipDrawFamilies("offense", quality))
	}
}

func TestArtifactDrawTokenPriceAndFreeTicketPayments(t *testing.T) {
	require.Equal(t, 80, gachaCultivation.Artifacts.DrawToken)
	require.Equal(t, 8, gachaReformLegacy.Cultivation.Artifacts.DrawToken, "historical prices must remain immutable")
	for _, action := range []string{"draw_gems", "draw_chips", "chip4_draw"} {
		for _, method := range []string{"free", "auto", "ticket", "token"} {
			for _, count := range []int{1, 10, 100} {
				if method == "free" && count != 1 || action != "chip4_draw" && count == 100 {
					continue
				}
				s, _ := dispatchTestState(t)
				ticket := "chip_ticket"
				if action == "draw_gems" {
					ticket = "gem_ticket"
				}
				s.Daily.ArtifactFree = map[string]bool{}
				s.Mats[ticket], s.Token = count, 80*count
				choice := method
				in := GachaActionIntent{Action: action, Count: &count, Choice: &choice}
				draw := drawGachaArtifacts
				if method == "free" || action == "chip4_draw" {
					in.ItemID = &s.Daily.Date
				}
				if action == "chip4_draw" {
					choice = "offense:" + method
					draw = drawGachaChipV4
				}
				if method == "token" {
					s.Mats[ticket] = count - 1
					s.Token--
					before := gemTestJSON(t, s)
					require.ErrorIs(t, draw(s, in, &GachaActionResult{}), ErrGachaFunds)
					require.Equal(t, before, gemTestJSON(t, s))
					s.Token++
				}
				out := &GachaActionResult{}
				require.NoError(t, draw(s, in, out))
				switch method {
				case "free":
					require.Equal(t, &GachaArtifactPayment{Resource: "free", Amount: 0}, out.ArtifactPayment)
					require.True(t, s.Daily.ArtifactFree[ticket])
					require.Equal(t, count, s.Mats[ticket])
					require.Equal(t, 80*count, s.Token)
				case "auto", "ticket":
					require.Equal(t, &GachaArtifactPayment{Resource: ticket, Amount: count}, out.ArtifactPayment)
					require.Zero(t, s.Mats[ticket])
					require.Equal(t, 80*count, s.Token)
				case "token":
					require.Equal(t, &GachaArtifactPayment{Resource: "token", Amount: 80 * count}, out.ArtifactPayment)
					require.Zero(t, s.Token)
					require.Equal(t, count-1, s.Mats[ticket])
				}
				if method != "free" {
					require.False(t, s.Daily.ArtifactFree[ticket], "paid draws must preserve the daily free single")
				}
				total := 0
				for _, loot := range out.ArtifactLoot {
					total += loot.Quantity
					if item, ok := parseGachaArtifactKey(loot.ItemID); ok {
						if item.Gem != nil {
							require.Contains(t, gachaGemDrawFamilies(item.Quality), item.Family)
						} else if item.ChipV4 != nil {
							require.Contains(t, gachaChipDrawFamilies("all", item.Quality), item.Family)
						}
					}
				}
				require.Equal(t, count, total)
			}
		}
	}
}
