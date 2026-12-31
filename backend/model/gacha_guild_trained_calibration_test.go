package model

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"os"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

// Investment bands are explicit controls, not estimates of how many days an
// account needs. max_investment uses the chosen numeric cultivation caps within
// the current level's gates, without optimizing the roster, artifacts or branch.
func guildTrainedReviewPlayer(t *testing.T, team []string, level int, band string) *GachaGameState {
	t.Helper()
	require.GreaterOrEqual(t, level, 50)
	state := highSeasReviewPlayer(t, team, level, level)
	validate := func() {
		for _, id := range team {
			card := state.Girls[id]
			if card.Awakening > 0 {
				branches := GachaAwakeningBranches(id)
				require.NotEmpty(t, branches)
				card.Branch = branches[0].ID
			}
		}
		require.NoError(t, normalizeGachaArtifacts(state))
		require.NoError(t, migrateGachaEffort(state))
		require.NoError(t, syncGachaCaptain(state))
		state.ProgressionRules = DefaultGachaProgressionConfig()
		require.NoError(t, normalizeGachaProgression(state, difficultyTestDay, state.ProgressionRules))
		for _, id := range team {
			card := state.Girls[id]
			// The fixture includes the trial entitlement needed for its already
			// acquired awakening; it never invents a higher historical peak.
			if card.Awakening > 0 {
				state.Progression.TrialWins[id] = card.Awakening
			}
			require.LessOrEqual(t, gachaPeakLevel(card), state.Captain.Level)
			require.LessOrEqual(t, 30+card.Awakening*10, level)
		}
		require.NoError(t, normalizeGachaProgression(state, difficultyTestDay, state.ProgressionRules))
		require.NoError(t, validateGachaBuildState(state))
		require.NoError(t, initializeGachaInvestments(state))
	}
	if band == "baseline" {
		validate()
		return state
	}
	require.Contains(t, []string{"mature", "max_investment"}, band)
	maximum := band == "max_investment"
	stars, gearStar, weaponAwake, skill, artifactQuality, artifactLevel, artifactRank := 10, 8, 1, level-1, "gold", 60, 6
	effortStage := 4
	switch {
	case level >= 125:
		effortStage = 7
	case level >= 100:
		effortStage = 6
	case level >= 75:
		effortStage = 5
	}
	vigilRank, carryXP, individual, sigilQuality := 2, gachaCarry.LevelXP[4], 20, 2
	if maximum {
		stars, gearStar, weaponAwake, skill = gachaCatalog.Growth.StarMax, len(gachaEquipment.StarCosts), len(gachaCultivation.WeaponCores), level
		artifactQuality, artifactLevel, artifactRank = "red", gachaArtifactGrades.LevelMax, gachaArtifactGrades.RankMax
		effortStage = len(gachaTraining.EffortStages) - 1
		vigilRank, carryXP, individual, sigilQuality = len(gachaVigil.Ranks), gachaCarry.LevelXP[len(gachaCarry.LevelXP)-1], gachaCultivation.Individual.MaxValue, 3
	}
	// Advanced stars no longer require awakening. For this invested party
	// choose a legal paid branch using the same gates as the trial.
	awakening := min(3, (level-30)/10, stars-2)
	for gearStar > 0 && gachaEquipment.StarCardStars[gearStar-1] > stars {
		gearStar--
	}
	for weaponAwake > 0 && gachaCultivation.WeaponAwakeningGates[weaponAwake-1] > awakening {
		weaponAwake--
	}
	carryIDs := []string{"keepsake_lens", "keepsake_log", "keepsake_reed", "keepsake_banner", "keepsake_seal", "keepsake_dial"}
	for index, id := range team {
		card := state.Girls[id]
		card.Star, card.Awakening = stars, awakening
		card.Training.Skills = map[string]int{"normal": skill, "rage": skill, "passive": skill}
		for grade, rule := range gachaTraining.Grades {
			if rule.Level <= level {
				card.Training.Grade, card.Training.Plus = grade, 0
				for _, required := range rule.PlusLevels {
					if required <= level {
						card.Training.Plus++
					}
				}
			}
		}
		card.Training.Stage = effortStage
		for _, stat := range gachaTraining.EffortStats {
			card.Training.Effort[stat.ID] = gachaTraining.EffortStages[effortStage].Cap
		}
		card.WeaponLevel, card.WeaponAwake, card.WeaponRune = len(gachaEquipment.LevelCosts), weaponAwake, "edge"
		card.Equipment = map[string]GachaEquipmentPiece{"weapon": {Star: gearStar}}
		for _, slot := range []string{"head", "hands", "body", "feet"} {
			card.Equipment[slot] = GachaEquipmentPiece{Level: len(gachaEquipment.LevelCosts), Star: gearStar}
		}
		card.Potential = 0
		for _, required := range gachaCultivation.PotentialStars {
			if required <= stars {
				card.Potential++
			}
		}
		card.IVValues = make([]int, len(gachaCultivation.Individual.Stats))
		for i := range card.IVValues {
			card.IVValues[i] = individual
		}
		card.Carry, card.CarryXP = carryIDs[index%len(carryIDs)], carryXP
		card.Vigil = &GachaVigil{Path: "lantern", Rank: vigilRank, Marks: gachaVigil.Ranks[vigilRank-1].Marks, Aspect: "beacon"}
		if rules := gachaCultivation.RoleAwakening; stars >= rules.UnlockStar {
			card.Talent = rules.Cards[id][0].Path
			card.TalentNodes = slices.Repeat([]int{rules.NodeMax, rules.NodeMax, 1}, len(rules.Layers))
		}
		mainGem, extraGem, chip := "ruby", "amethyst", "edge"
		switch gachaGirl(id).Role {
		case "tank":
			mainGem, extraGem, chip, card.WeaponRune = "jade", "sapphire", "aegis", "ward"
		case "heal":
			mainGem, extraGem, chip, card.WeaponRune = "jade", "wind", "tempo", "ward"
		case "support":
			mainGem, extraGem, chip, card.WeaponRune = "wind", "jade", "tempo", "tempo"
		}
		card.Sockets = 0
		for _, rule := range gachaCultivation.Artifacts.GemSockets {
			if rule.Star <= stars {
				card.Sockets++
			}
		}
		card.Gems = newGachaGemSlots()
		for i := range card.Sockets {
			family := mainGem
			if i >= 6 {
				family = extraGem
			}
			artifact, valid := gachaArtifactTemplate(family)
			require.True(t, valid)
			artifact.Quality, artifact.Level, artifact.Rank = artifactQuality, artifactLevel, artifactRank
			card.Gems[i] = artifact.id()
		}
		card.Chips = make([]string, len(gachaCultivation.Artifacts.ChipStars))
		for i := range card.Chips {
			artifact, valid := gachaArtifactTemplate(fmt.Sprintf("%s_%d", chip, i+1))
			require.True(t, valid)
			artifact.Quality, artifact.Level, artifact.Rank = artifactQuality, artifactLevel, artifactRank
			card.Chips[i] = artifact.id()
		}
		sigilID := fmt.Sprintf("sigil_%032x", index+1)
		affixes := map[string]int{"atk": 6, "hp": 10}
		if maximum {
			affixes = map[string]int{"atk": 12, "hp": 18}
		}
		state.Sigils[sigilID] = &GachaSigil{ID: sigilID, Family: "astral", Quality: sigilQuality, Affixes: affixes}
		card.Sigil = sigilID
		require.True(t, validGachaArtifactCard(card), "real artifact slots, quality, level and rank are required")
	}
	validate()
	return state
}

func guildTrainedReviewHashes(t *testing.T) map[string]string {
	t.Helper()
	hashes := guildRaidReviewHashes(t)
	for _, name := range []string{
		"gacha_guild_trained_calibration_test.go", "gacha_high_seas_test.go", "gacha_difficulty_test.go",
		"gacha_guild_progression_test.go", "gacha_builds.go", "gacha_game.go", "gacha_card_exchange.go",
		"gacha_training.go", "gacha_cultivation.go", "gacha_progression.go", "gacha_captain.go", "gacha_captain.json",
		"gacha_artifacts.go", "gacha_artifact_grades.go", "gacha_artifact_grades.json",
		"gacha_equipment.go", "gacha_equipment.json", "gacha_carry.go", "gacha_carry.json", "gacha_vigil.go", "gacha_vigil.json",
	} {
		data, err := os.ReadFile(name)
		require.NoError(t, err)
		hashes[name] = fmt.Sprintf("%x", sha256.Sum256(bytes.ReplaceAll(data, []byte("\r\n"), []byte("\n"))))
	}
	return hashes
}

// Opt-in search only: mutate candidate combat rules locally, restore them even
// on failure, and never write runtime configuration. Do not run in parallel.
func TestGuildRaidV4TrainedCombatCalibration(t *testing.T) {
	if os.Getenv("GACHA_GUILD_TRAINED_CALIBRATE") != "1" {
		t.Skip("opt-in guild combat calibration")
	}
	seeds, seedStart := 4, 9000
	for name, target := range map[string]*int{"GACHA_GUILD_TRAINED_SEEDS": &seeds, "GACHA_GUILD_TRAINED_SEED_OFFSET": &seedStart} {
		if raw := os.Getenv(name); raw != "" {
			value, err := strconv.Atoi(raw)
			require.NoError(t, err)
			*target = value
		}
	}
	require.GreaterOrEqual(t, seeds, 1)
	require.LessOrEqual(t, seeds, 64)
	require.GreaterOrEqual(t, seedStart, 0)
	require.LessOrEqual(t, seedStart, 100000)
	originalRules := guildRaids
	defer func() { guildRaids = originalRules }()
	// Pre-multiplier baselines in stable ID order. Even levels interpolate
	// adjacent original tiers; level ten extrapolates half of the final slope.
	baseAttack := [10]int{550, 1800, 5000, 10000, 18000, 1175, 3400, 7500, 14000, 22000}
	baseDefense := [10]int{80, 160, 280, 450, 700, 120, 220, 365, 575, 825}
	levels := []int{50, 75, 100, 125, 150}
	bands := []string{"baseline", "mature", "max_investment"}
	fixtures := map[string]*GachaGameState{}
	fixtureUnits := map[string][]GachaBattleUnit{}
	for _, formation := range highSeasReviewFormations {
		for _, level := range levels {
			for _, band := range bands {
				key := fmt.Sprintf("%s/L%d/%s", formation.name, level, band)
				fixtures[key] = guildTrainedReviewPlayer(t, formation.team, level, band)
				units, err := gachaSquadUnits(fixtures[key], "ally", "a")
				require.NoError(t, err)
				for _, unit := range units {
					fixtureUnits[key] = append(fixtureUnits[key], unit.GachaBattleUnit)
				}
			}
		}
	}
	type fight struct {
		Seed        int            `json:"seed"`
		Damage      int            `json:"damage"`
		Rounds      int            `json:"rounds"`
		Survivors   int            `json:"survivors"`
		Win         bool           `json:"win"`
		TimedOut    bool           `json:"timed_out"`
		Afflictions map[string]int `json:"affliction_snapshot_counts"`
	}
	type row struct {
		Candidate         int     `json:"attack_defense_base_multiplier"`
		Stage             int     `json:"stage"`
		GuildLevel        int     `json:"required_guild_level"`
		Formation         string  `json:"formation"`
		CardLevel         int     `json:"card_and_captain_level"`
		Band              string  `json:"investment_band"`
		Power             int     `json:"power"`
		BossHP            int     `json:"boss_hp"`
		BossAttack        int     `json:"boss_attack"`
		BossDefense       int     `json:"boss_defense"`
		MeanDamage        float64 `json:"mean_damage"`
		UnlockWeeklyRatio float64 `json:"unlock_capacity_weekly_hp_ratio"`
		Unlock70Ratio     float64 `json:"unlock_capacity_70pct_attendance_hp_ratio"`
		Capacity55Ratio   float64 `json:"capacity55_weekly_hp_ratio"`
		Capacity55Best    float64 `json:"capacity55_best_sample_weekly_hp_ratio"`
		Fights            []fight `json:"fights"`
	}
	var rows []row
	now := time.Date(2026, 12, 3, 12, 0, 0, 0, gameZone)
	for _, multiplier := range []int{1, 2, 3} {
		for index := range guildRaids {
			guildRaids[index].Attack, guildRaids[index].Defense = baseAttack[index]*multiplier, baseDefense[index]*multiplier
			require.Equal(t, originalRules[index].HP, guildRaids[index].HP, "candidate search must preserve the released boss HP")
		}
		for _, formation := range highSeasReviewFormations {
			for _, level := range levels {
				for _, band := range bands {
					key := fmt.Sprintf("%s/L%d/%s", formation.name, level, band)
					state := fixtures[key]
					power, err := GachaSquadPower(state)
					require.NoError(t, err)
					for _, stage := range guildRaidOrder {
						t.Run(fmt.Sprintf("mult%d/%s/stage%d", multiplier, key, stage), func(t *testing.T) {
							_, owner := guildTestState(now)
							rule := guildRaids[stage-1]
							entry := row{Candidate: multiplier, Stage: stage, GuildLevel: rule.Level, Formation: formation.name,
								CardLevel: level, Band: band, Power: power, BossHP: rule.HP, BossAttack: rule.Attack, BossDefense: rule.Defense}
							total, best := 0, 0
							for seed := range seeds {
								report, err := simulateGuildRaid(state, owner, stage-1, difficultyRNG(seedStart+seed))
								require.NoError(t, err)
								require.Len(t, report.Allies, 6)
								require.Len(t, report.Waves, 1)
								require.Len(t, report.Waves[0], 1)
								require.Equal(t, rule.HP, report.Waves[0][0].HP)
								require.LessOrEqual(t, report.Rounds, 20)
								result := fight{Seed: seedStart + seed, Damage: guildRaidDamage(report), Rounds: report.Rounds,
									Survivors: report.AliveN, Win: report.Win, TimedOut: report.TimedOut, Afflictions: map[string]int{}}
								require.GreaterOrEqual(t, result.Damage, 0)
								require.LessOrEqual(t, result.Damage, rule.HP)
								require.Equal(t, result.Damage == rule.HP, result.Win)
								for _, event := range report.Events {
									for _, unit := range event.Units {
										require.GreaterOrEqual(t, unit.HP, 0)
										if unit.UID != "e0" {
											for effect, active := range map[string]bool{"silence": unit.SilenceT > 0, "armor_break": unit.DefBreakT > 0, "slow": unit.SlowT > 0, "venom": unit.DotT > 0} {
												if active {
													result.Afflictions[effect]++
												}
											}
										}
									}
								}
								total, best = total+result.Damage, max(best, result.Damage)
								entry.Fights = append(entry.Fights, result)
							}
							entry.MeanDamage = float64(total) / float64(seeds)
							attempts := (guildBaseCapacity + guildCapacityStep*(rule.Level-1)) * 14
							entry.UnlockWeeklyRatio = entry.MeanDamage * float64(attempts) / float64(rule.HP)
							entry.Unlock70Ratio = entry.MeanDamage * float64(attempts*7/10) / float64(rule.HP)
							entry.Capacity55Ratio = entry.MeanDamage * 770 / float64(rule.HP)
							entry.Capacity55Best = float64(best) * 770 / float64(rule.HP)
							rows = append(rows, entry)
						})
					}
				}
			}
		}
	}
	require.Len(t, rows, 3*2*len(levels)*len(bands)*len(guildRaids))
	hashes := guildTrainedReviewHashes(t)
	guildRaidReviewWrite(t, "guild-trained-calibration.json", map[string]any{
		"seeds": seeds, "seed_start": seedStart, "groups": len(rows), "fights": len(rows) * seeds, "rows": rows,
		"candidates": []int{1, 2, 3}, "base_attack_by_stable_id": baseAttack, "base_defense_by_stable_id": baseDefense,
		"levels": levels, "bands": bands, "formations": highSeasReviewTeams(), "stage_order": guildRaidOrder,
		"source_sha256": hashes, "runtime_rules_before_search": originalRules,
		"fixture_policy":        "All bands choose each card's first legal skill awakening branch and pass artifact, captain, progression, build and investment validation. Baseline retains the historical seven-star numeric controls with legal branches. Mature targets ten stars, best currently unlocked breakthrough, effort 2300/3600/5600/8500/8500, equipment level30 star8, weapon awakening1, gold artifact60/rank6, IV20, rank2 vigil, carry5, quality2 sigils. Max_investment targets twelve stars, the first role awakening route at full rank, unlocked breakthrough, effort258600, gear30/star15, weapon awakening2, red artifacts120/rank12, IV31, rank3 vigil, carry10, quality3 sigils. At level50 both mature and max are gated to seven stars, skill awakening2, gear star7, weapon awakening1, seven gem sockets and three potential nodes. Neither owns off-team cards or assumes an optimal roster, branch or artifact arrangement.",
		"projection_limit":      "Full-HP sample damage repeated arithmetically. Every attempt is allocated to ONE boss; not continuous guild-clear evidence. Weekly reset prevents accumulation across weeks.",
		"runtime_caps_expected": "Guild barrier total <= base ATK*8; regrowth <= base ATK*2 per action; reflected damage <= attacker maxHP*6% per impact. These are production engine behavior, not test overrides.",
	})
	guildRaidReviewWrite(t, "guild-trained-fixtures.json", fixtures)
	guildRaidReviewWrite(t, "guild-trained-fixture-units.json", fixtureUnits)
	// Ensure any accidentally rearranged candidate slice cannot affect later
	// tests; the deferred restoration also covers an early require failure.
	require.Equal(t, slices.Clone(guildRaidOrder[:]), []int{1, 6, 2, 7, 3, 8, 4, 9, 5, 10})
}
