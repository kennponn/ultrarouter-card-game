package model

import (
	"slices"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestGachaRoleAwakeningKeepsFrozenTalentVersions(t *testing.T) {
	state := battleTestState([]string{"c01"}, 60, 5)
	baseline, err := GachaSquadPower(state)
	require.NoError(t, err)
	state.Girls["c01"].Talent = "power"
	current, err := GachaSquadPower(state)
	require.NoError(t, err)
	require.Equal(t, baseline, current)
	currentUnits, err := gachaSquadUnits(state, "enemy", "e")
	require.NoError(t, err)
	for _, version := range []int{11, 12, 13, 14, 15, 16, 17, 18} {
		raw, err := common.Marshal(gachaFrozenRoster{state, version})
		require.NoError(t, err)
		frozen, err := thawGachaRoster(GachaDocument(raw))
		if version > gachaPowerVersion {
			require.ErrorIs(t, err, ErrGachaRunState)
			continue
		}
		require.NoError(t, err)
		require.Equal(t, version < 12, frozen.previousBalance)
		require.Equal(t, version < 13, frozen.previousTalent)
		require.Equal(t, version < 16, frozen.previousPrimaryGrowth)
		require.Equal(t, version < 17, frozen.previousEquipmentGrowth)
		units, err := gachaSquadUnits(frozen, "enemy", "e")
		require.NoError(t, err)
		boost := currentUnits[0].skillBoost
		switch version {
		case 11:
			boost += .15 * frozen.starFactors("c01", frozen.Girls["c01"]).B
		case 12:
			boost += .05 * frozen.starFactors("c01", frozen.Girls["c01"]).B
		}
		require.InDelta(t, boost, units[0].skillBoost, 1e-9)
		quoted, err := GachaSquadPower(frozen)
		require.NoError(t, err)
		defense := adventureDefense(frozen)
		if version < gachaRoleAwakeningVersion {
			require.Equal(t, version, defense.PowerVersion)
		} else if version < gachaPrimaryGrowthVersion {
			require.Equal(t, gachaPrePrimaryVersion, defense.PowerVersion)
		} else if version < gachaEquipmentGrowthVersion {
			require.Equal(t, gachaPrimaryGrowthVersion, defense.PowerVersion)
		} else if version < gachaPowerVersion {
			require.True(t, frozen.previousRankGrowth)
			require.Equal(t, gachaEquipmentGrowthVersion, defense.PowerVersion)
		} else {
			require.False(t, frozen.previousRankGrowth)
			require.Equal(t, gachaPowerVersion, defense.PowerVersion)
		}
		posted, err := GachaSquadPower(defense.state())
		require.NoError(t, err)
		require.Equal(t, quoted, posted)
	}
	legacy, err := common.Marshal(state)
	require.NoError(t, err)
	ladder, err := thawGachaLadderDefense(GachaDocument(legacy))
	require.NoError(t, err)
	require.True(t, ladder.previousTalent)
	require.False(t, ladder.previousBalance)
	require.False(t, ladder.legacyArenaStats)
	entry := &GachaLadderEntry{}
	require.NoError(t, gachaLadderDefense(entry, state))
	ladder, err = thawGachaLadderDefense(entry.Defense)
	require.NoError(t, err)
	require.False(t, ladder.previousTalent)
	require.Equal(t, baseline, entry.Power)
}

func TestRestoreGachaEquipmentPreservesRollsAndCombinesStacks(t *testing.T) {
	state := battleTestState([]string{"c01"}, 80, 6)
	gem := gemTestItem(t, "amber", "stellar")
	gem.Level, gem.Rank, gem.XP = 80, 12, 5
	curio := curioTestItem(t, "01", "apocalypse")
	chip, err := newGachaChip("quantum", "origin", 1)
	require.NoError(t, err)
	chip.ChipV4.Program = "quantum_1"
	otherGem := strings.Replace(gem.id(), ":stellar:", ":radiant:", 1)
	otherChip := strings.Replace(chip.id(), ":origin:", ":genesis:", 1)
	otherCurio := strings.Replace(curio.id(), ":apocalypse:", ":oracle:", 1)
	own := state.Girls["c01"]
	own.Gems, own.Chips, own.Curio = []string{otherGem}, []string{otherChip}, otherCurio
	own.GemResonance, own.ChipResonance, state.CurioResonance = "radiant", "genesis", "oracle"
	state.ChipForge = &GachaChipForge{Item: otherChip}
	state.GemInventory = map[string]int{otherGem: 1, gem.id(): 2}
	state.ChipInventory = map[string]int{otherChip: 2}
	state.CurioInventory = map[string]int{otherCurio: 3}
	letter := &GachaMailMessage{Resources: map[string]int{"gem_choice_chest_radiant": 3, "gem_choice_chest_stellar": 1}}
	state.Mailbox = &GachaMailbox{Messages: []*GachaMailMessage{letter}}
	for key, next := range restoredChestIDs {
		state.Mats[key], state.Mats[next] = 3, 2
	}
	defense := adventureDefense(state)
	defense.PowerVersion = 13
	require.Equal(t, gem.id(), defense.state().Girls["c01"].Gems[0])
	require.Equal(t, otherGem, defense.Girls["c01"].Gems[0])
	for range 2 {
		require.NoError(t, restoreGachaEquipment(state))
		require.Equal(t, gem.id(), own.Gems[0])
		require.Equal(t, chip.id(), own.Chips[0])
		require.Equal(t, chip.id(), state.ChipForge.Item)
		require.Equal(t, curio.id(), own.Curio)
		require.Equal(t, "stellar", own.GemResonance)
		require.Equal(t, "origin", own.ChipResonance)
		require.Equal(t, "apocalypse", state.CurioResonance)
		require.Equal(t, map[string]int{gem.id(): 3}, state.GemInventory)
		require.Equal(t, map[string]int{chip.id(): 2}, state.ChipInventory)
		require.Equal(t, map[string]int{curio.id(): 3}, state.CurioInventory)
		require.Equal(t, map[string]int{"gem_choice_chest_stellar": 4}, letter.Resources)
		for key, next := range restoredChestIDs {
			require.NotContains(t, state.Mats, key)
			require.Equal(t, 5, state.Mats[next])
		}
	}
	state.GemInventory[otherGem] = gachaMaxResource
	require.ErrorIs(t, restoreGachaEquipment(state), ErrGachaCapacity)
	require.Equal(t, gachaMaxResource, state.GemInventory[otherGem])
}

func TestRestoreGachaEquipmentRepairsEmptyAttributes(t *testing.T) {
	key := restoredEquipmentKey("g2:amber:stellar:solar:80:12:5::0")
	gem, ok := parseGachaGemKey(key)
	require.True(t, ok)
	require.Len(t, gem.Gem.Rolls, 3)
	require.Equal(t, 80, gem.Level)
	require.Equal(t, 12, gem.Rank)
	require.Equal(t, 5, gem.XP)
	require.Equal(t, key, restoredEquipmentKey(key))
	for quality, count := range map[string]int{"stellar": 1, "apocalypse": 2} {
		key := restoredEquipmentKey("c2:01:" + quality + ":80:12:5::0:::0")
		curio, ok := parseGachaCurio(key)
		require.True(t, ok)
		require.Len(t, curio.Modules, count)
		require.Equal(t, key, restoredEquipmentKey(key))
	}
}

func TestGachaRoleAwakeningDefenseCopiesNodes(t *testing.T) {
	state := battleTestState([]string{"c01"}, 60, 12)
	card := state.Girls["c01"]
	card.Awakening, card.Branch = 3, GachaAwakeningBranches("c01")[0].ID
	card.Talent, card.TalentNodes = "nova", make([]int, 15)
	card.TalentNodes[0] = 1
	defense := adventureDefense(state)
	entry := &GachaLadderEntry{}
	require.NoError(t, gachaLadderDefense(entry, state))
	card.TalentNodes[0]++
	require.Equal(t, 1, defense.Girls["c01"].TalentNodes[0])
	posted, err := GachaSquadPower(defense.state())
	require.NoError(t, err)
	require.Equal(t, entry.Power, posted)
	ladder, err := thawGachaLadderDefense(entry.Defense)
	require.NoError(t, err)
	require.Equal(t, defense.Girls["c01"].TalentNodes, ladder.Girls["c01"].TalentNodes)
}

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

func TestTopQualityGrowthAndFrozenBonuses(t *testing.T) {
	gem := gemTestItem(t, "ruby", "stellar")
	chip, err := newGachaChip("edge", "origin", 1)
	require.NoError(t, err)
	curio := gachaCurio{Template: "10", Quality: "apocalypse", Modules: []string{"_", "_"}}
	for _, test := range []struct {
		level, rank       int
		previous, current [3]float64
	}{
		{1, 1, [3]float64{1250, 6600, 249}, [3]float64{1250, 6600, 249}},
		{150, 1, [3]float64{8463, 79796, 20120}, [3]float64{9906, 94435, 24093}},
		{150, 60, [3]float64{12526, 175551, 44264}, [3]float64{17039, 264418, 67462}},
	} {
		gem.Level, gem.Rank = test.level, test.rank
		chip.Level, chip.Rank = test.level, test.rank
		curio.Level, curio.Rank = test.level, test.rank
		for _, previous := range []bool{false, true} {
			a, _ := gemItemBonusFor(gem, previous)
			b, _ := chipItemBonusFor(chip, previous)
			c, _ := curioBonusesFor(curio, previous)
			want := test.current
			if previous {
				want = test.previous
			}
			require.Equal(t, want, [3]float64{a["atk"], b["atk"], c["atk"]})
		}
	}
	for _, q := range gachaGems.Qualities {
		require.Equal(t, q.ID == "stellar", q.Previous != nil)
	}
	for _, q := range gachaChips.Qualities {
		require.Equal(t, q.ID == "origin", q.Previous != nil)
	}
	for _, q := range gachaCurios.Qualities {
		require.Equal(t, q.ID == "apocalypse", q.Previous != nil)
	}
}
