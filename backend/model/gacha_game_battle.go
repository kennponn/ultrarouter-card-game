package model

import (
	cryptorand "crypto/rand"
	"encoding/binary"
	"errors"
	"math"
	"math/rand/v2"
	"slices"
	"strconv"
)

// Squad order is authoritative: slots 0..2 are the front row and 3..5 the back row.
const GachaSquadLimit = 6
const gachaFormationColumns = 3
const gachaBattleReportVersion = 2

type GachaBattleSnapshot struct {
	CombatState   map[string]any       `json:"combatState,omitempty"`
	Identity      map[string]any       `json:"identity,omitempty"`
	HealCut       int                  `json:"healCut,omitempty"`
	HealCutT      int                  `json:"healCutT,omitempty"`
	ShieldCut     int                  `json:"shieldCut,omitempty"`
	ShieldCutT    int                  `json:"shieldCutT,omitempty"`
	CounterCut    int                  `json:"counterCut,omitempty"`
	CounterCutT   int                  `json:"counterCutT,omitempty"`
	MonsterStates []GachaMonsterStatus `json:"monsterStates,omitempty"`
	PoisonLayers  int                  `json:"poison_layers,omitempty"`
	Position      *int                 `json:"position,omitempty"`
	Joinery       *GachaJoineryState   `json:"joinery,omitempty"`
	UID           string               `json:"uid"`
	HP            int                  `json:"hp"`
	Rage          int                  `json:"rage"`
	Shield        int                  `json:"shield"`
	Alive         bool                 `json:"alive"`
	Slow          int                  `json:"slow"`
	SlowT         int                  `json:"slowT"`
	StunT         int                  `json:"stunT"`
	SilenceT      int                  `json:"silenceT,omitempty"`
	Taunt         int                  `json:"taunt"`
	DefBreak      int                  `json:"defBreak"`
	DefBreakT     int                  `json:"defBreakT"`
	AtkUp         int                  `json:"atkUp"`
	AtkUpT        int                  `json:"atkUpT"`
	DefUp         int                  `json:"defUp"`
	DefUpT        int                  `json:"defUpT"`
	Extra         bool                 `json:"extra"`
	Dot           int                  `json:"dot"`
	DotT          int                  `json:"dotT"`
	ReflectPct    int                  `json:"reflectPct,omitempty"`
	ReflectT      int                  `json:"reflectT,omitempty"`
}

type GachaBattleUnit struct {
	MonsterID string `json:"monsterId,omitempty"`
	BossRole  string `json:"bossRole,omitempty"`
	GachaBattleSnapshot
	Slot      int    `json:"slot"`
	Side      string `json:"side"`
	GirlID    string `json:"girlId"`
	Elem      string `json:"elem,omitempty"`
	Name      string `json:"name"`
	Img       string `json:"img"`
	AtkType   string `json:"atkType"`
	Boss      bool   `json:"boss"`
	Level     int    `json:"level"`
	MaxHP     int    `json:"maxHp"`
	Atk       int    `json:"atk"`
	Def       int    `json:"def"`
	SpAtk     int    `json:"spAtk,omitempty"`
	SpDef     int    `json:"spDef,omitempty"`
	Spd       int    `json:"spd"`
	CR        int    `json:"cr"`
	CD        int    `json:"cd"`
	EHR       int    `json:"ehr"`
	Res       int    `json:"res"`
	Awakening int    `json:"awakening,omitempty"`
	Branch    string `json:"branch,omitempty"`
}

type GachaBattleTarget struct {
	RiverBeat     int                 `json:"riverBeat,omitempty"`
	Revived       bool                `json:"revived,omitempty"`
	FerryDebt     bool                `json:"ferryDebt,omitempty"`
	RavenBite     bool                `json:"ravenBite,omitempty"`
	Fox19         bool                `json:"fox19,omitempty"`
	Summon19      bool                `json:"summon19,omitempty"`
	Stored26      bool                `json:"stored26,omitempty"`
	Overheal      bool                `json:"overheal,omitempty"`
	DidCleanse    bool                `json:"didCleanse,omitempty"`
	Parts         []GachaBattleTarget `json:"parts,omitempty"`
	ShieldRemoved int                 `json:"shield_removed,omitempty"`
	Cost          bool                `json:"cost,omitempty"`
	Blocked       bool                `json:"blocked,omitempty"`
	Rescued       bool                `json:"rescued,omitempty"`
	HPSet         int                 `json:"hp_set,omitempty"`
	UID           string              `json:"uid"`
	Damage        int                 `json:"damage"`
	Heal          int                 `json:"heal"`
	Shield        int                 `json:"shield"`
	Absorbed      int                 `json:"absorbed"`
	Crit          bool                `json:"crit"`
	Elemental     string              `json:"elemental,omitempty"`
	SelfHeal      int                 `json:"self_heal,omitempty"`
	Reflected     int                 `json:"reflected,omitempty"`
	RageDelta     int                 `json:"rage_delta,omitempty"`
}

type GachaBattleEvent struct {
	FXContext          map[string]any        `json:"fxContext,omitempty"`
	Synergy            bool                  `json:"synergy,omitempty"`
	Waited             bool                  `json:"waited,omitempty"`
	Reason             string                `json:"reason,omitempty"`
	Nightmare          map[string]any        `json:"nightmare,omitempty"`
	ConsumedNightmares []map[string]any      `json:"consumedNightmares,omitempty"`
	FXRegistrations    []map[string]any      `json:"fxRegistrations,omitempty"`
	FXFlags            map[string]any        `json:"fxFlags,omitempty"`
	FXOutcomes         map[string]string     `json:"fxOutcomes,omitempty"`
	FXHeals            []string              `json:"fxHeals,omitempty"`
	FXMarked           []string              `json:"fxMarked,omitempty"`
	SkillKey           string                `json:"skill_key,omitempty"`
	Variant            string                `json:"variant,omitempty"`
	Passive            bool                  `json:"passive,omitempty"`
	Seq                int                   `json:"seq"`
	Order              []string              `json:"order,omitempty"`
	Kind               string                `json:"kind"`
	Wave               int                   `json:"wave"`
	Round              int                   `json:"round"`
	Src                string                `json:"src"`
	Skill              bool                  `json:"skill"`
	SkillName          string                `json:"skill_name"`
	Skipped            bool                  `json:"skipped"`
	Targets            []GachaBattleTarget   `json:"targets"`
	Units              []GachaBattleSnapshot `json:"units"`
	DurationMS         int                   `json:"duration_ms"`
}

type GachaBattleReport struct {
	Version       int                 `json:"version"`
	Allies        []GachaBattleUnit   `json:"allies"`
	Waves         [][]GachaBattleUnit `json:"waves"`
	Events        []GachaBattleEvent  `json:"events"`
	Win           bool                `json:"win"`
	Stars         int                 `json:"stars"`
	Rounds        int                 `json:"rounds"`
	AliveN        int                 `json:"alive_n"`
	TotalN        int                 `json:"total_n"`
	DurationMS    int                 `json:"duration_ms"`
	MaterialBonus float64             `json:"material_bonus"`
	GoldBonus     float64             `json:"gold_bonus"`
	TimedOut      bool                `json:"timed_out"`
}

type gachaCombatUnit struct {
	baseRageSkill         *GachaSkill
	starFactors           gachaStarFactors
	runtimeOwn            *GachaOwnedGirl
	runtimeModifiers      map[string]any
	runtimeEquipmentDelta map[string]float64
	runtimeCarry          map[string]any
	counterplayHits       map[string]int
	chip                  *gachaChipCombat
	curio                 *gachaCurioCombat
	curioAttackDown       float64
	curioNextNormal       float64
	gem                   *gachaGemCombat
	vigilAspect           string
	vigilValue            int
	GachaBattleUnit
	girl        *GachaGirl
	skillBoost  float64
	healBoost   float64
	lifeSteal   float64
	counter     float64
	dotChance   float64
	dotPct      float64
	dotCap      float64
	rageBonus   int
	castRefund  int
	activeSkill *GachaSkill
}

type gachaCombat struct {
	counterplayDerived bool
	dual               *gachaDualCombat
	curioDerived       bool
	gemImmortalUsed    map[string]bool
	chipTeamRescueUsed map[string]bool
	joiners            []*gachaCombatUnit
	pulseSequence      int
	joineryPending     []GachaBattleEvent
	joineryFlushing    bool
	allies             []*gachaCombatUnit
	waves              [][]*gachaCombatUnit
	wave               int
	rounds             int
	roundLimit         int
	rng                *rand.Rand
	formula            GachaFormula
	report             *GachaBattleReport
	logOnly            bool // Adventure displays the action log without an animated replay.
	pvp                bool
	mechanic           string
	guildAfflictions   []string
}

// The production entry point never accepts a client seed or combat result.
func SimulateGachaCombat(state *GachaGameState, stage GachaStage) (*GachaBattleReport, error) {
	if stage.difficulty == nil && stage.ID != "" && gachaStage(stage.ID) != nil {
		stage = gachaCombatStage(stage, gachaDifficulty.issue(stage.ID))
	}
	var seed [16]byte
	if _, err := cryptorand.Read(seed[:]); err != nil {
		return nil, err
	}
	rng := rand.New(rand.NewPCG(binary.LittleEndian.Uint64(seed[:8]), binary.LittleEndian.Uint64(seed[8:])))
	return simulateGachaCombat(state, stage, rng)
}

func simulateGachaCombat(state *GachaGameState, stage GachaStage, rng *rand.Rand) (*GachaBattleReport, error) {
	if gachaCatalog == nil || state == nil || rng == nil {
		return nil, errors.New("gacha combat is not initialized")
	}
	if len(state.Squad) == 0 || len(state.Squad) > GachaSquadLimit {
		return nil, errors.New("invalid gacha squad")
	}
	if stage.Waves < 1 || stage.Waves > 8 || stage.EnemyCount < 1 || stage.EnemyCount > GachaSquadLimit || stage.EnemyLv < 1 || stage.EnemyLv > 200 || len(gachaCatalog.Enemies) < 4 {
		return nil, errors.New("invalid gacha stage")
	}
	if len(stage.MonsterTeam) > 0 {
		var seed [4]byte
		binary.LittleEndian.PutUint32(seed[:], rng.Uint32())
		return simulateMigration(state, stage, seed)
	}
	formula := gachaCatalog.Formula
	if formula.DefK <= 0 || formula.DefLv < 0 || formula.RageMax <= 0 || formula.RagePerNormal <= 0 {
		return nil, errors.New("invalid gacha combat formula")
	}
	hpScale, atkScale, defScale := max(1, stage.HPScale), max(1, stage.AtkScale), max(1, stage.DefScale)
	if rating := stage.difficulty; rating != nil {
		hpScale *= float64(rating.HP) / 100
		atkScale *= float64(rating.Atk) / 100
		defScale *= float64(rating.Def) / 100
	}
	report := &GachaBattleReport{Allies: []GachaBattleUnit{}, Waves: [][]GachaBattleUnit{}, Events: []GachaBattleEvent{}}
	b := &gachaCombat{rng: rng, formula: formula, report: report, mechanic: stage.Mechanic, dual: state.dualCombat}
	var err error
	b.allies, err = gachaSquadUnits(state, "ally", "a")
	if err != nil {
		return nil, err
	}
	for _, u := range b.allies {
		if b.dual != nil {
			u.Atk = int(math.Round(float64(u.Atk) * (1 + .04*float64(b.dual.Will))))
			u.SpAtk = int(math.Round(float64(u.SpAtk) * (1 + .04*float64(b.dual.Will))))
			if b.dual.Intel >= 1 {
				u.Rage = min(100, u.Rage+20)
			}
		}
		report.Allies = append(report.Allies, u.GachaBattleUnit)
	}
	point := gachaVoyage.Stages[stage.ID]
	bellArmy := stage.BellBoss != "" || stage.ID == "weekly_boss" || stage.ID == "expedition" ||
		(point != nil && (point.Kind == "story" || point.Kind == "hard" || point.Kind == "nightmare"))
	byID := make(map[string]GachaEnemyTemplate, len(gachaCatalog.Enemies))
	var pool []string
	for _, enemy := range gachaCatalog.Enemies {
		byID[enemy.ID] = enemy
		if !enemy.Boss {
			pool = append(pool, enemy.ID)
		}
	}
	if !bellArmy {
		// Unrelated training and activity encounters keep their original lineup.
		pool = []string{"wolf", "golem", "mage"}
	} else if len(stage.BellPool) > 0 {
		pool = stage.BellPool
	}
	if len(pool) == 0 {
		return nil, ErrGachaStage
	}
	for wave := range stage.Waves {
		bossWave := stage.HasBoss && wave == stage.Waves-1
		var court []string
		count := stage.EnemyCount
		if bossWave {
			count = 1
			if stage.BellBoss != "" {
				leader := byID[stage.BellBoss]
				if !leader.Boss || len(leader.Escorts) != 2 {
					return nil, ErrGachaStage
				}
				court = []string{leader.Escorts[0], leader.Escorts[1], leader.ID}
				count = len(court)
			}
		}
		units := make([]*gachaCombatUnit, 0, count)
		initial := make([]GachaBattleUnit, 0, count)
		for i := range count {
			id := pool[(wave*stage.EnemyCount+i)%len(pool)]
			slot := i
			if len(court) > 0 {
				id = court[i]
				slot = []int{0, 2, 4}[i]
			} else if bossWave {
				id = "abyss-lord"
				if stage.ID == "weekly_boss" {
					id = "eclipse-colossus"
				}
			}
			template, ok := byID[id]
			if !ok || template.Boss != (bossWave && i == count-1) {
				return nil, ErrGachaStage
			}
			level := float64(stage.EnemyLv)
			u := &gachaCombatUnit{GachaBattleUnit: GachaBattleUnit{
				GachaBattleSnapshot: GachaBattleSnapshot{UID: "e" + strconv.Itoa(i), Alive: true},
				Slot:                slot,
				Side:                "enemy", Name: template.Name, Img: template.Img, AtkType: template.AtkType,
				Elem: template.Elem,
				Boss: template.Boss, Level: stage.EnemyLv,
				MaxHP: int(math.Round(260 * (1 + level*0.10) * template.HPM * max(1, stage.BossHPM) * hpScale)),
				Atk:   int(math.Round(55 * (1 + level*0.08) * template.AtkM * max(1, stage.BossAtkM) * atkScale)),
				Def:   int(math.Round(15 * (1 + level*0.06) * template.DefM * defScale)),
				Spd:   template.Spd, CR: 5, CD: 130,
			}}
			u.Res = stage.EnemyRes
			if bellArmy {
				u.healBoost = 1
				u.runtimeModifiers = map[string]any{"bellUnit": template.ID, "bellSkill": template.SkillName}
				if template.Phase != nil && stage.BellBoss == id {
					u.runtimeModifiers["bellNormal"] = template.NormalName
					u.runtimeModifiers["bellPhase"] = template.Phase
				}
				if u.Boss {
					u.Rage = 100
				} else {
					u.Rage = 30
				}
			}
			if state.starGrowthEnabled() {
				star := min(12, 1+max(0, stage.EnemyLv-1)*11/149)
				f := gachaStarGrowth("SR", star, 1, true)
				for _, value := range []*int{&u.MaxHP, &u.Atk, &u.Def} {
					*value = int(math.Round(float64(*value) * f.Radiance))
				}
				u.Spd = int(math.Round(float64(u.Spd) * f.Speed))
			}
			if stage.EnemyElem != "" {
				u.Elem = stage.EnemyElem
			}
			if strength := b.dualMechanicStrength("barrier"); strength > 0 {
				u.Shield = int(math.Round(float64(u.MaxHP) * 0.35 * strength))
			}
			if b.dual != nil {
				if bossWave && b.dual.Intel >= 2 {
					u.Def = u.Def * 90 / 100
				}
				if i == 0 {
					for _, m := range []string{"regrowth", "silence"} {
						if b.dualMechanicStrength(m) > 0 {
							u.Name = map[string]string{"regrowth": "再生核心", "silence": "沉默源"}[m]
							break
						}
					}
				}
			}
			if u.Boss && stage.BossElem != "" {
				u.Elem = stage.BossElem
			}
			if u.Boss && stage.BossName != "" && stage.ID != "weekly_boss" {
				u.Name = stage.BossName
			}
			u.HP = u.MaxHP
			stage.difficulty.scaleEnemy(&u.GachaBattleUnit)
			units = append(units, u)
			initial = append(initial, u.GachaBattleUnit)
		}
		if stage.Guard != "" && wave == stage.Waves-1 {
			guard := gachaGirl(stage.Guard)
			if guard == nil {
				return nil, ErrGachaStage
			}
			// A named defender takes a real formation slot and uses the card's
			// own rage and normal skills throughout the encounter.
			defender := &GachaGameState{Squad: []string{guard.ID}, Girls: map[string]*GachaOwnedGirl{
				guard.ID: {Level: stage.EnemyLv, Star: max(5, gachaInitialStars(guard)), Gems: newGachaGemSlots()},
			}}
			team, err := gachaSquadUnits(defender, "enemy", "guard")
			if err != nil {
				return nil, err
			}
			unit := team[0]
			slot := len(units) - 1
			if bossWave {
				slot = len(units)
			}
			unit.Slot = slot
			unit.HP = int(math.Round(float64(unit.HP) * hpScale))
			unit.MaxHP = unit.HP
			unit.Atk = int(math.Round(float64(unit.Atk) * atkScale))
			unit.Def = int(math.Round(float64(unit.Def) * defScale))
			stage.difficulty.scaleEnemy(&unit.GachaBattleUnit)
			if bossWave {
				units = append(units, unit)
				initial = append(initial, unit.GachaBattleUnit)
			} else {
				units[slot] = unit
				initial[slot] = unit.GachaBattleUnit
			}
		}
		b.waves = append(b.waves, units)
		report.Waves = append(report.Waves, initial)
	}

	if stage.ID == "almanac" {
		prepareAlmanacBattle(b, stage)
	}
	if stage.ID == "seven_day" {
		prepareSevenDayBattle(b, stage)
	}
	return b.run(stage.StarRound)
}

func gachaSquadUnits(state *GachaGameState, side, prefix string) ([]*gachaCombatUnit, error) {
	units, err := gachaSquadUnitsChannel(state, side, prefix, false)
	if err != nil || !state.reformEnabled() {
		return units, err
	}
	special, err := gachaSquadUnitsChannel(state, side, prefix, true)
	if err != nil {
		return nil, err
	}
	for i, u := range units {
		u.SpAtk = special[i].Atk
		u.SpDef = special[i].Def
	}
	return units, nil
}

// Both channels run the identical stat pipeline, including collection, gear,
// temporary team effects and training. IV slots and base channel are the only
// substitutions; a physical IV never leaks into special attack via a ratio.
func gachaSquadUnitsChannel(state *GachaGameState, side, prefix string, special bool) ([]*gachaCombatUnit, error) {
	if state == nil || len(state.Squad) == 0 || len(state.Squad) > GachaSquadLimit {
		return nil, ErrGachaTeam
	}
	units := make([]*gachaCombatUnit, 0, len(state.Squad))
	growth := gachaCatalog.Growth
	var collection gachaCollection
	if !state.legacyArenaStats {
		collection = state.collection()
	}
	elemCounts, roleCounts := map[string]int{}, map[string]int{}
	for _, id := range state.Squad {
		if girl := gachaGirl(id); girl != nil {
			elemCounts[girl.Elem]++
			roleCounts[girl.Role]++
		}
	}
	curioTeam := &gachaCurioTeam{Bonus: curioTeamBonus(state)}
	chipAura := chipTeamBonus(state)
	seen := make(map[string]bool, len(state.Squad))
	for i, id := range state.Squad {
		if i == 0 && state.borrowUnit != nil && state.borrowUnit.GirlID == id {
			u := *state.borrowUnit
			u.UID, u.Side, u.Slot = prefix+strconv.Itoa(i), side, i
			if special {
				u.Atk, u.Def = u.SpAtk, u.SpDef
			}
			units = append(units, &u)
			seen[id] = true
			continue
		}
		own := state.Girls[id]
		if special && own != nil && len(own.IVValues) == 6 {
			copied := *own
			copied.IVValues = slices.Clone(own.IVValues)
			copied.IVValues[1], copied.IVValues[3] = copied.IVValues[3], copied.IVValues[1]
			copied.IVValues[2], copied.IVValues[4] = copied.IVValues[4], copied.IVValues[2]
			own = &copied
		}
		if seen[id] || !gachaCardOwned(own) || own.Star > growth.StarMax {
			return nil, errors.New("invalid gacha squad ownership")
		}
		if !validGachaCultivationStateFor(own, state.advancedMasteryEnabled()) || len(own.TalentNodes) > 0 && gachaCultivation.RoleAwakening.branch(id, own.Talent).Name == "" {
			return nil, ErrGachaRunState
		}
		seen[id] = true
		girl := gachaGirl(id)
		if girl == nil {
			return nil, errors.New("unknown gacha girl")
		}
		if !validGachaArtifactCard(own) {
			return nil, ErrGachaRunState
		}
		gemCounts := make(map[string]int, 3)
		for _, gemID := range own.Gems {
			if gemID == "" {
				continue
			}
			if _, ok := gachaGem(gemID); !ok {
				return nil, errors.New("unknown gacha gem")
			}
			baseID, _, _ := splitGachaRefinement(gemID)
			if item, ok := parseGachaArtifactKey(gemID); ok && item.Gem == nil {
				gemCounts[baseID]++
			}
		}
		base := girl.Base
		if special {
			if base.SpAtk > 0 {
				base.Atk = base.SpAtk
			}
			if base.SpDef > 0 {
				base.Def = base.SpDef
			}
		}
		level, star := float64(max(0, own.Level-1)), float64(max(0, own.Star-max(1, girl.InitialStars)))
		factors := state.starFactors(id, own)
		if state.starGrowthEnabled() && !state.previousBalance {
			star = 0
		}
		hp, atk, def, spd := gachaBaseGrowth(base, level, factors.Effective)
		hp *= 1 + 0.05*float64(gemCounts["jade"])*factors.B
		atk *= 1 + 0.05*float64(gemCounts["ruby"])*factors.B
		def *= 1 + 0.05*float64(gemCounts["sapphire"])*factors.B
		spd += float64(3*gemCounts["wind"]) * factors.B
		cr := base.CR + gemBonusRound(float64(3*gemCounts["amethyst"])*factors.B)
		cd, ehr, res := base.CD, base.EHR, base.Res
		var refinementEffects []GachaRefinementEffect
		gemFlat, gemBonus, _ := gemEquippedBonus(own, factors.B)
		hasGemEffects := len(gemBonus) > 0
		chipLedger := chipEquippedBonus(own, factors.B)
		chipLedger.Bonus.add(chipAura, 1)
		gemFlat.add(chipLedger.Flat, 1)
		for _, key := range []string{"hp", "atk", "def", "spd", "cr", "cd"} {
			if value := chipLedger.Bonus[key]; value != 0 {
				gemBonus[key] += value
			}
		}
		res += gemBonusRound(chipLedger.Bonus["res"])
		curioFlat, curioBonus := curioEquippedBonus(own, curioTeam.Bonus, factors)
		if state.reformEnabled() {
			gear := gachaEquipmentFlat(id, own)
			var artifact GachaStats
			artifact, refinementEffects = gachaEquippedArtifactGradesFor(own, true)
			// Enhancement is a base amount; percentage growth (including rank)
			// applies to it once, just as it does to the card's own base stats.
			hp += float64(gear.HP)*factors.A + float64(artifact.HP)*factors.B + gemFlat["hp"]
			atk += float64(gear.Atk)*factors.A + float64(artifact.Atk)*factors.B + gemFlat["atk"]
			def += float64(gear.Def)*factors.A + float64(artifact.Def)*factors.B + gemFlat["def"]
			spd += float64(gear.Spd)*factors.A + float64(artifact.Spd)*factors.B + gemFlat["spd"]
			cr, cd = cr+gemBonusRound(float64(artifact.CR)*factors.B), cd+gemBonusRound(float64(artifact.CD)*factors.B)
			cd += gemBonusRound(gemFlat["cd"])
		}
		hp *= 1 + gemBonus["hp"]/100
		atk *= 1 + gemBonus["atk"]/100
		def *= 1 + gemBonus["def"]/100
		spd *= 1 + min(factors.cap(60), gemBonus["spd"])/100
		cr += gemBonusRound(gemBonus["cr"])
		cd += gemBonusRound(gemBonus["cd"])
		hp = (hp + curioFlat["hp"]) * (1 + curioBonus["hp"]/100)
		atk = (atk + curioFlat["atk"]) * (1 + curioBonus["atk"]/100)
		def = (def + curioFlat["def"]) * (1 + curioBonus["def"]/100)
		spd = (spd + curioFlat["spd"]) * (1 + curioBonus["spd"]/100)
		cr += gemBonusRound(curioBonus["cr"])
		cd += gemBonusRound(curioBonus["cd"])
		res += gemBonusRound(curioBonus["res"])
		if state.starGrowthEnabled() {
			bonus := gachaStarPercentBonuses(id, own, gemCounts, factors)
			hp *= 1 + bonus["hp"]/100
			atk *= 1 + bonus["atk"]/100
			def *= 1 + bonus["def"]/100
			spd = spd*(1+bonus["spd"]/100) + bonus["spd_flat"]
			cr += gemBonusRound(bonus["cr"])
			cd += gemBonusRound(bonus["cd"])
		} else if !state.legacyArenaStats {
			bonus := gachaArtifactBonusesFor(own, gemCounts, state.reformEnabled())
			speedPercent := 0
			if state.currentAtelierRules() {
				gear := GachaStats{}
				addGachaEquipmentBonusesFor(&gear, id, own, state.masteryEnabled(), state.reformEnabled())
				if state.reformEnabled() {
					speedPercent = gear.Spd
				}
				bonus.HP += gear.HP
				bonus.Atk += gear.Atk
				bonus.Def += gear.Def
				bonus.Spd += gear.Spd
				bonus.CR += gear.CR
				bonus.CD += gear.CD
			}
			if state.masteryEnabled() && own.Carry != "" {
				item, ok := gachaCarry.Items[own.Carry]
				if !ok {
					return nil, ErrGachaRunState
				}
				bonus.addCultivationStat(item.Stat, item.Value+gachaCarryLevel(own.CarryXP)-1)
			}
			hp *= 1 + float64(bonus.HP)/100
			atk *= 1 + float64(bonus.Atk)/100
			def *= 1 + float64(bonus.Def)/100
			if state.reformEnabled() && len(own.IVValues) == 6 {
				speedPercent += own.IVValues[5]
			}
			if state.reformEnabled() {
				bonus.Spd -= speedPercent
				spd *= 1 + float64(speedPercent)/100
			}
			spd += float64(bonus.Spd)
			cr += bonus.CR
			cd += bonus.CD
		}
		if state.masteryEnabled() && own.Training != nil {
			percent, flat := gachaTrainingBonusesFor(own.Training, state.advancedMasteryEnabled(), state.reformEnabled())
			factor := 1 + float64(percent)*factors.A/100
			hp, atk, def = hp*factor+float64(flat.HP)*factors.A, atk*factor+float64(flat.Atk)*factors.A, def*factor+float64(flat.Def)*factors.A
			spd += float64(flat.Spd) * factors.A
			res += gemBonusRound(float64(flat.Res) * factors.A)
		}
		if state.reformEnabled() {
			primary := gachaCultivation.Weapons[id].Stat
			gain := 1 + .04*star
			switch primary {
			case "hp":
				hp *= gain
			case "atk":
				atk *= gain
			case "def":
				def *= gain
			case "spd":
				spd *= gain
			}
			late := 0
			if own.Training != nil {
				late = max(0, own.Training.Stage-11)
			}
			hp *= 1 + float64(late)/100
			atk *= 1 + float64(late)/100
			def *= 1 + float64(late)/100
			extra := float64(gachaReformBreakSteps(own.Training)*3) * factors.B / 100
			spd *= 1 + extra + float64(late)/500
			cr = int(float64(cr) * (1 + extra))
			cd = int(float64(cd) * (1 + extra))
			ehr = int(float64(ehr) * (1 + extra))
			res = int(float64(res) * (1 + extra + float64(late)/500))
			// Radiance belongs after the unchanged weapon/late-stage factors,
			// before sigils, talents, bonds, potential, runes and collection.
			hp, atk, def, spd = hp*factors.Radiance, atk*factors.Radiance, def*factors.Radiance, spd*factors.Speed
			stars := factors.Bonuses
			if special {
				stars.Atk, stars.Def = stars.SpAtk, stars.SpDef
			}
			hp *= 1 + float64(stars.HP)/100
			atk *= 1 + float64(stars.Atk)/100
			def *= 1 + float64(stars.Def)/100
			spd *= 1 + float64(stars.Spd)/100
			cr, cd, ehr, res = cr+stars.CR, cd+stars.CD, ehr+stars.EHR, res+stars.Res
			hp, atk, def = state.primaryGrowth(girl, own, hp, atk, def)
			rankBonus := GachaStats{}
			for _, slots := range [][]string{own.Gems, own.Chips} {
				for _, key := range slots {
					item, ok := parseGachaArtifactKey(key)
					if !ok || item.Gem != nil {
						continue
					}
					n := item.Rank - 1
					switch item.Family {
					case "ruby", "edge":
						rankBonus.Atk += n
					case "jade", "tempo":
						rankBonus.HP += n
					case "sapphire", "aegis":
						rankBonus.Def += n
					case "wind":
						rankBonus.Spd += n
					case "amethyst":
						rankBonus.CR += n
					}
				}
			}
			hp *= 1 + float64(rankBonus.HP)*factors.B/100
			atk *= 1 + float64(rankBonus.Atk)*factors.B/100
			def *= 1 + float64(rankBonus.Def)*factors.B/100
			spd *= 1 + float64(rankBonus.Spd)*factors.B/400
			cr += gemBonusRound(float64(rankBonus.CR) * factors.B)
		}
		var sigil *GachaSigil
		if own.Sigil != "" {
			sigil = state.Sigils[own.Sigil]
			if !validGachaSigil(sigil) {
				return nil, ErrGachaSigil
			}
			hp *= 1 + float64(sigil.Affixes["hp"])*factors.B/100
			atk *= 1 + float64(sigil.Affixes["atk"])*factors.B/100
			def *= 1 + float64(sigil.Affixes["def"])*factors.B/100
			spd += float64(sigil.Affixes["spd"]) * factors.B
			cr += gemBonusRound(float64(sigil.Affixes["cr"]) * factors.B)
			cd += gemBonusRound(float64(sigil.Affixes["cd"]) * factors.B)
			ehr += gemBonusRound(float64(sigil.Affixes["ehr"]) * factors.B)
			res += gemBonusRound(float64(sigil.Affixes["res"]) * factors.B)
			if sigil.Family == "astral" {
				cd += gemBonusRound(20 * factors.B)
			}
		}
		awakening := state.roleAwakeningBonus(i)
		hp *= 1 + awakening.ratio("hp")
		atk *= 1 + awakening.ratio("atk")
		def *= 1 + awakening.ratio("def")
		spd *= 1 + awakening.ratio("spd")
		awakened := state.awakeningGrowth(own, awakening)
		hp, atk, def = hp*awakened, atk*awakened, def*awakened
		cr, cd = cr+awakening["cr"], cd+awakening["cd"]
		ehr, res = ehr+awakening["ehr"], res+awakening["res"]
		legacyTalent, talentRank := "", 0
		if state.usesPreviousTalent(id) {
			legacyTalent, talentRank = own.Talent, min(3, max(0, own.Star-2))
			if state.starGrowthEnabled() && !state.previousBalance {
				talentRank = 1
			}
		}
		switch legacyTalent {
		case "power":
			atk *= 1 + 0.08*float64(talentRank)*factors.B
			hp *= 1 - 0.04*float64(talentRank)
		case "guardian":
			hp *= 1 + 0.05*float64(talentRank)*factors.B
			def *= 1 + 0.10*float64(talentRank)*factors.B
			atk *= 1 - 0.04*float64(talentRank)
		case "swift":
			spd += float64(4*talentRank) * factors.B
			cr += gemBonusRound(float64(3*talentRank) * factors.B)
			res -= 2 * talentRank
		case "siphon":
			atk *= 1 + 0.04*float64(talentRank)*factors.B
			def *= 1 - 0.03*float64(talentRank)
		case "blight":
			atk *= 1 - 0.06*float64(talentRank)
			ehr += gemBonusRound(float64(4*talentRank) * factors.B)
		case "oracle":
			hp *= 1 + 0.04*float64(talentRank)*factors.B
			res += gemBonusRound(float64(4*talentRank) * factors.B)
			atk *= 1 - 0.02*float64(talentRank)
		}
		if state.BattleBuff == "assault" {
			atk *= 1.12
		} else if state.BattleBuff == "bastion" {
			hp *= 1.12
		}
		if elemCounts[girl.Elem] >= 2 {
			atk *= 1.06
		}
		if roleCounts[girl.Role] >= 3 {
			hp *= 1.07
		}
		if len(elemCounts) >= 4 {
			def *= 1.05
		}
		if !state.legacyArenaStats {
			hp, atk, def, spd = collection.stats(id, own, hp, atk, def, spd, factors)
		}
		if state.masteryEnabled() && !state.reformEnabled() {
			var flat GachaStats
			if state.advancedMasteryEnabled() {
				flat, refinementEffects = gachaEquippedArtifactGradesFor(own, !state.previousArtifactGrowth)
			} else {
				flat, refinementEffects = gachaEquippedRefinement(own)
			}
			hp, atk, def, spd = hp+float64(flat.HP), atk+float64(flat.Atk), def+float64(flat.Def), spd+float64(flat.Spd)
			cr, cd = cr+flat.CR, cd+flat.CD
		}
		combatGirl := *girl
		if state.GemProtectionActive && hasGemEffects {
			hp *= 1.1
			atk *= 1.1
			def *= 1.1
		}
		if state.Daily.GuildTreeBP > 0 {
			factor := 1 + float64(state.Daily.GuildTreeBP)/10000
			hp, atk, def = hp*factor, atk*factor, def*factor
		}
		if cr > 100 {
			cd += gemBonusRound(float64(cr-100) * (gemBonus["crit_overflow"] + chipLedger.Bonus["crit_overflow"]))
			if own.Talent == "nova" && gachaCultivation.RoleAwakening.tier(own) >= 4 {
				cd += gemBonusRound(float64(cr-100) * 1.5)
			}
		}
		combatGirl.Skills.Skill = gachaAwakeningSkill(girl, own)
		activeRank, activeBranch := selectedAwakening(own)
		u := &gachaCombatUnit{girl: &combatGirl, GachaBattleUnit: GachaBattleUnit{
			GachaBattleSnapshot: GachaBattleSnapshot{UID: prefix + strconv.Itoa(i), Alive: true},
			Slot:                i,
			Side:                side, GirlID: id, Elem: girl.Elem, Name: girl.Name, Img: girl.Img, AtkType: girl.AtkType, Level: own.Level,
			MaxHP: int(math.Round(hp)), Atk: int(math.Round(atk)), Def: int(math.Round(def)), Spd: int(math.Round(spd)),
			CR: min(cr, 100), CD: cd, EHR: min(100, ehr), Res: min(100, max(0, res)),
			Awakening: activeRank, Branch: activeBranch,
		}}
		u.starFactors = factors
		if activeRank > 0 && activeBranch != "" {
			base := girl.Skills.Skill
			u.baseRageSkill = &base
		}
		if base.SpAtk > 0 {
			u.SpAtk = int(math.Round(float64(base.SpAtk) * atk / float64(max(1, base.Atk))))
		}
		if base.SpDef > 0 {
			u.SpDef = int(math.Round(float64(base.SpDef) * def / float64(max(1, base.Def))))
		}
		u.healBoost = 1
		switch legacyTalent {
		case "power":
			u.skillBoost = 0.05 * float64(talentRank) * factors.B
		case "guardian":
			u.counter = 0.4 * float64(talentRank) * factors.B
		case "swift":
			u.rageBonus = gemBonusRound(float64(15*talentRank) * factors.B)
			u.Rage = gemBonusRound(float64(10*talentRank) * factors.B)
		case "siphon":
			u.lifeSteal = 0.05 * float64(talentRank) * factors.B
		case "blight":
			u.dotChance, u.dotPct, u.dotCap = (0.35+0.15*float64(talentRank))*factors.B, 0.01*float64(talentRank)*factors.B, 0.6*float64(talentRank)*factors.B
		case "oracle":
			u.healBoost += 0.15 * float64(talentRank) * factors.B
		}
		if sigil != nil {
			switch sigil.Family {
			case "ember":
				u.skillBoost += 0.12 * factors.B
			case "tide":
				u.healBoost += 0.15 * factors.B
			case "grove":
				u.dotChance, u.dotPct, u.dotCap = max(u.dotChance, 0.5*factors.B), max(u.dotPct, 0.01*factors.B), max(u.dotCap, 0.5*factors.B)
			case "umbra":
				u.lifeSteal += 0.08 * factors.B
			case "chrono":
				u.rageBonus += gemBonusRound(8 * factors.B)
				u.Rage += gemBonusRound(45 * factors.B)
			}
		}
		if state.currentAtelierRules() && (!state.starGrowthEnabled() || state.previousBalance) {
			role := girl.Role
			if girl.CultivationRole != "" {
				role = girl.CultivationRole
			}
			applyGachaMilestones(u, role, own.Star)
		}
		for _, effect := range refinementEffects {
			applyGachaCultivationEffect(u, effect.Effect, gemBonusRound(float64(effect.Value)*factors.B))
		}
		if state.masteryEnabled() && own.Carry != "" {
			applyGachaCarryEffects(u, state, gachaCarry.Items[own.Carry])
		}
		if state.masteryEnabled() {
			applyGachaSkillTraining(u, own.Training, state.advancedMasteryEnabled(), factors)
		}
		u.Rage = min(gachaCatalog.Formula.RageMax, u.Rage+own.WeaponAwake*gachaCultivation.WeaponRagePerAwake)
		u.runtimeOwn = own
		u.runtimeModifiers = map[string]any{"skillBoost": u.skillBoost, "healBoost": u.healBoost, "lifeSteal": u.lifeSteal, "counter": u.counter, "dotChance": u.dotChance, "dotPct": u.dotPct, "dotCap": u.dotCap, "rageBonus": u.rageBonus, "castRefund": u.castRefund}
		applyGachaGemCombat(u, gemBonus)
		applyChipCombat(u, chipLedger.Bonus)
		applyGachaCurioCombat(u, own, curioBonus, curioTeam)
		u.runtimeEquipmentDelta = map[string]float64{"skillBoost": u.skillBoost - u.runtimeModifiers["skillBoost"].(float64), "healBoost": u.healBoost - u.runtimeModifiers["healBoost"].(float64), "lifeSteal": u.lifeSteal - u.runtimeModifiers["lifeSteal"].(float64), "counter": u.counter - u.runtimeModifiers["counter"].(float64)}
		u.HP = u.MaxHP
		units = append(units, u)
	}
	if state.advancedMasteryEnabled() {
		applyGachaVigilTeam(state, units)
		applyGachaSealedRelic(state, units)
	}
	if state.mirrorTactic != "" {
		applyMirrorTactic(units, state.mirrorTactic)
	}
	return units, nil
}

func gachaLivingUnits(units []*gachaCombatUnit) []*gachaCombatUnit {
	living := make([]*gachaCombatUnit, 0, len(units))
	for _, u := range units {
		if u.Alive {
			living = append(living, u)
		}
	}
	return living
}

// Normal attacks meet the opposing front row first. A matching column wins
// ties; a defeated front row exposes its rear row without moving any slots.
// Taunt is selected by act before this fallback. Skills retain their own targets.
func gachaFormationTarget(actor *gachaCombatUnit, foes []*gachaCombatUnit) *gachaCombatUnit {
	var target *gachaCombatUnit
	priority := func(unit *gachaCombatUnit) int {
		rank := unit.Slot
		if unit.Slot%gachaFormationColumns == actor.Slot%gachaFormationColumns {
			rank -= gachaFormationColumns
		}
		if unit.Slot >= gachaFormationColumns {
			rank += GachaSquadLimit
		}
		return rank
	}
	for _, unit := range foes {
		if unit.Alive && (target == nil || priority(unit) < priority(target)) {
			target = unit
		}
	}
	return target
}

func (b *gachaCombat) record(event GachaBattleEvent) {
	// A number of combat subsystems emit auxiliary events (chip, gem, curio,
	// and joinery effects) without spelling out their playback length.  Keep
	// the report contract explicit at this boundary so every event has a
	// duration accepted by the browser replay validator.  Round markers are
	// intentionally zero length; all visible effects retain their minimum
	// animation duration.
	if event.DurationMS == 0 {
		switch event.Kind {
		case "wave":
			event.DurationMS = 600
		case "action":
			event.DurationMS = 450
		case "ailment", "status":
			event.DurationMS = 250
		case "aura":
			event.DurationMS = 350
		case "round":
			event.DurationMS = 0
		default:
			// Unknown auxiliary events are still visible playback events.  Use
			// the conservative action duration instead of serializing a zero.
			event.DurationMS = 450
		}
	}
	event.Seq = len(b.report.Events) + 1
	event.Units = make([]GachaBattleSnapshot, 0, len(b.allies)+len(b.waves[b.wave]))
	for _, u := range b.allies {
		snapshot := u.GachaBattleSnapshot
		if u.Joinery != nil {
			slot := u.Slot
			snapshot.Position = &slot
			snapshot.Joinery = cloneJoinery(u.Joinery)
		}
		event.Units = append(event.Units, snapshot)
	}
	for _, u := range b.waves[b.wave] {
		snapshot := u.GachaBattleSnapshot
		if u.Joinery != nil {
			slot := u.Slot
			snapshot.Position = &slot
			snapshot.Joinery = cloneJoinery(u.Joinery)
		}
		event.Units = append(event.Units, snapshot)
	}
	b.report.Events = append(b.report.Events, event)
	b.report.DurationMS += event.DurationMS
}

func (b *gachaCombat) materialBonus() float64 {
	bonus := 0.0
	for _, u := range b.allies {
		if u.Alive && u.girl != nil {
			bonus += u.girl.MatBonus
		}
	}
	return bonus
}

func (u *gachaCombatUnit) effectiveAttack() float64 {
	return float64(u.Atk) * (1 + float64(u.AtkUp)/100)
}

func (b *gachaCombat) damage(src, dst *gachaCombatUnit, mult float64, ignoreDef int) GachaBattleTarget {
	special := src.AtkType == "magic" && (src.SpAtk > 0 || dst.SpDef > 0)
	return b.damageOptions(src, dst, mult, ignoreDef, special, 0, false, src.activeSkill != nil)
}

func (b *gachaCombat) damageOptions(src, dst *gachaCombatUnit, mult float64, ignoreDef int, special bool, power float64, noCrit, skillHit bool) GachaBattleTarget {
	if dst.Joinery != nil {
		if dst.Joinery.Invulnerable > 0 {
			return GachaBattleTarget{UID: dst.UID, Blocked: true}
		}
		if skillHit && dst.Joinery.Nullify > 0 {
			dst.Joinery.Nullify--
			return GachaBattleTarget{UID: dst.UID, Blocked: true}
		}
	}
	if src.activeSkill != nil && src.activeSkill.LowHPBonus > 0 && dst.HP*2 < dst.MaxHP {
		mult *= 1 + src.activeSkill.LowHPBonus
	}
	if src.chip != nil && src.chip.RepeatScale > 0 {
		mult *= src.chip.RepeatScale
	}
	def := dst.Def
	if special && dst.SpDef > 0 {
		def = dst.SpDef
	}
	critical := !noCrit && b.rng.Float64()*100 < b.chipCrit(src, dst, skillHit, float64(src.CR))
	pierce := float64(ignoreDef) + src.gemValue("pierce") + src.curioValue("pierce")
	if critical {
		pierce += src.gemValue("crit_pierce")
	}
	if src.gem != nil {
		pierce = min(40, pierce)
	}
	if dst.gem != nil && len(dst.gem.Burns) > 0 {
		def = int(float64(def) * (1 - min(90, src.chipValue("burn_defense")+src.chipValue("burn_layer_defense")*float64(len(dst.gem.Burns)))/100))
	}
	defense := float64(def) * (1 + float64(dst.DefUp)/100) * gemArmorMultiplier(dst) * (1 - float64(dst.DefBreak)/100) * (1 - pierce/100)
	defMultiplier := 1 - defense/(defense+float64(b.formula.DefK+b.formula.DefLv*src.Level))
	mult *= b.gemDamageMultiplier(src, dst, skillHit) * b.chipDamage(src, dst, skillHit, critical)
	wasBelowHalf := dst.HP*2 < dst.MaxHP
	if wasBelowHalf {
		mult *= 1 + src.curioValue("half_damage")/100
	}
	if !skillHit && !b.curioDerived {
		mult *= 1 + src.curioNextNormal/100
	}
	if b.rounds <= 2 {
		mult *= 1 - src.curioAttackDown/100
	}
	critMultiplier := 1.0
	if critical {
		critMultiplier = gemCritMultiplier(src, dst, skillHit)
	}
	bonus := b.materialBonus()
	if b.pvp {
		bonus = 0
		team := b.allies
		if src.Side == "enemy" {
			team = b.waves[b.wave]
		}
		for _, u := range team {
			if u.Alive && u.girl != nil {
				bonus += u.girl.MatBonus
			}
		}
	}
	elementMultiplier, elemental := gachaElementMultiplier(src.Elem, dst.Elem)
	if power <= 0 {
		power = src.effectiveAttack()
		if special {
			power = src.effectiveSpecial()
		}
	}
	damage := max(0, int(math.Round(float64(max(1, int(math.Round(power*mult*defMultiplier*critMultiplier*(1+bonus)*elementMultiplier))))*b.joineryReduction(dst))))
	removed := 0
	if damage > 0 {
		removed = b.equipmentCounterplayHit(src, dst)
	}
	hadShield := dst.Shield > 0
	absorbed := min(dst.Shield, damage)
	dst.Shield -= absorbed
	healthDamage := min(dst.HP, damage-absorbed)
	dst.HP -= healthDamage
	rescued := b.joineryLethal(dst)
	dst.Alive = dst.HP > 0
	result := GachaBattleTarget{UID: dst.UID, Damage: healthDamage, Absorbed: absorbed, Crit: critical, Elemental: elemental, ShieldRemoved: removed}
	if rescued {
		result.Rescued = true
		result.HPSet = dst.HP
	}
	if src.Alive && healthDamage > 0 && b.gemLifeSteal(src, critical) > 0 {
		heal := equipmentHealingAmount(src, float64(healthDamage)*b.gemLifeSteal(src, critical))
		result.SelfHeal = min(src.MaxHP-src.HP, heal)
		src.HP += result.SelfHeal
		if overflow := heal - result.SelfHeal; overflow > 0 && src.chipValue("leech_overflow") > 0 {
			shield := min(equipmentShieldAmount(src, float64(overflow)*src.chipValue("leech_overflow")/100), max(0, gemBonusRound(float64(src.MaxHP)*min(40, src.chipValue("leech_overflow_cap"))/100)-src.Shield))
			src.Shield += shield
		}
	}
	if (healthDamage > 0 || absorbed > 0) && src.Alive {
		counter := 0
		if healthDamage > 0 && dst.Alive && dst.counter > 0 {
			counter += int(math.Round(float64(dst.Def) * dst.counter))
		}
		if dst.Alive {
			counter += gemBonusRound(float64(dst.MaxHP) * dst.gemValue("hp_counter") / 100)
			if dst.Shield > 0 {
				counter += gemBonusRound(float64(dst.Def) * max(0, min(150-dst.counter*100, dst.gemValue("shield_counter"))) / 100)
			}
		}
		if !b.pvp && dst.Side == "enemy" && b.dualMechanicStrength("reflection") > 0 {
			reflected := int(math.Round(float64(healthDamage) * 0.12 * b.dualMechanicStrength("reflection")))
			if len(b.guildAfflictions) > 0 {
				reflected = min(reflected, max(1, src.MaxHP*6/100))
			}
			counter += reflected
		}
		if dst.Alive && dst.ReflectT > 0 && dst.ReflectPct > 0 {
			counter += absorbed * dst.ReflectPct / 100
		}
		if dst.Shield > 0 && dst.chipValue("double_counter") > 0 {
			counter = min(counter*2, dst.Def*150/100)
		}
		result.Reflected = min(src.HP, int(math.Round(float64(counter)*b.joineryReduction(src)*equipmentCounterMultiplier(dst))))
		src.HP -= result.Reflected
		b.joineryLethal(src)
		src.Alive = src.HP > 0
	}
	if src.Alive && dst.Alive && src.dotChance > 0 && b.rng.Float64() < min(1, max(0, src.dotChance+float64(src.EHR-dst.Res)/200)) {
		dot := min(int(math.Round(float64(dst.MaxHP)*src.dotPct)), int(math.Round(src.effectiveAttack()*src.dotCap)))
		if b.chipDebuffAllowed(dst) {
			wasActive := dst.DotT > 0
			dst.Dot, dst.DotT = max(dst.Dot, max(1, dot)), 2
			b.joineryNewDebuff(dst, wasActive)
		}
	}
	if src.activeSkill != nil {
		skill := src.activeSkill
		if src.Alive && dst.Alive && skill.DotPct > 0 && b.rng.Float64() < min(1, max(0, 1+float64(src.EHR-dst.Res)/200)) {
			dot := min(int(math.Round(float64(dst.MaxHP)*skill.DotPct)), int(math.Round(src.effectiveAttack()*skill.DotCap)))
			if b.chipDebuffAllowed(dst) {
				wasActive := dst.DotT > 0
				dst.Dot, dst.DotT = max(dst.Dot, max(1, dot)), 2
				b.joineryNewDebuff(dst, wasActive)
			}
		}
		if dst.Alive && skill.RageDrain > 0 {
			result.RageDelta = -min(dst.Rage, skill.RageDrain)
			dst.Rage += result.RageDelta
		}
	}
	if !b.curioDerived && !(src.gem != nil && src.gem.Followup) {
		b.gemAfterHit(src, dst, &result, skillHit, hadShield)
		b.chipAfterHit(src, dst, &result, skillHit, hadShield)
		if healthDamage+absorbed > 0 && dst.Alive {
			b.curioTrigger(dst, "hit")
		}
		if !dst.Alive {
			b.curioTrigger(src, "kill")
			if wasBelowHalf && src.curioValue("sea_kill_rage") > 0 {
				for _, friend := range b.gemTeam(src) {
					b.gemGainRage(friend, gemBonusRound(src.curioValue("sea_kill_rage")))
				}
			}
		}
	}
	b.chipCheckTeamRescue(dst)
	if !dst.Alive {
		b.chipBurnExplosion(dst)
	}
	return result
}

func (b *gachaCombat) support(src, target *gachaCombatUnit, skill GachaSkill) GachaBattleTarget {
	result := GachaBattleTarget{UID: target.UID}
	wasLowHP := target.HP*2 < target.MaxHP
	wasWeakest := target == joineryWeakest(gachaLivingUnits(b.gemTeam(src)))
	if skill.HealMult > 0 {
		heal := int(math.Round(src.effectiveAttack() * skill.HealMult * max(1, src.healBoost)))
		b.gemSupport(src, target, heal, &result)
	}
	shieldMultiplier := skill.ShieldMult
	if wasLowHP {
		shieldMultiplier += skill.LowHPShield
	}
	shieldMultiplier *= 1 + src.chipValue("shield_power")/100
	if wasWeakest {
		shieldMultiplier *= 1 + src.chipValue("weak_support")/100
	}
	if shieldMultiplier > 0 {
		shield := int(math.Round(src.effectiveAttack() * shieldMultiplier * max(1, src.healBoost)))
		if src.chip != nil && src.chip.RepeatScale > 0 {
			shield = gemBonusRound(float64(shield) * src.chip.RepeatScale)
		}
		shield = equipmentShieldAmount(target, float64(shield))
		result.Shield += shield
		target.Shield += shield
		if skill.ShieldReflect > 0 {
			target.ReflectPct, target.ReflectT = int(math.Round(skill.ShieldReflect*100)), 2
		}
		if skill.HealMult <= 0 {
			b.chipSupport(src, target, 0, &result)
		}
	}
	if skill.TeamAtkUp > 0 {
		target.AtkUp, target.AtkUpT = skill.TeamAtkUp, max(1, skill.BuffTurns)
	}
	if skill.RageGain > 0 {
		result.RageDelta += b.gemGainRage(target, skill.RageGain)
	}
	cleanse := skill.Cleanse
	if src.GirlID == "c13" && src.Awakening == 0 {
		cleanse = max(cleanse, 1)
	}
	for range cleanse {
		b.chipCleanse(target)
	}
	return result
}

// The two three-element cycles are shared by PvE and PvP; unrelated elements are neutral.
func gachaElementMultiplier(attacker, defender string) (float64, string) {
	switch attacker {
	case "fire":
		if defender == "plant" {
			return 1.2, "advantage"
		}
		if defender == "water" {
			return 0.8, "disadvantage"
		}
	case "plant":
		if defender == "water" {
			return 1.2, "advantage"
		}
		if defender == "fire" {
			return 0.8, "disadvantage"
		}
	case "water":
		if defender == "fire" {
			return 1.2, "advantage"
		}
		if defender == "plant" {
			return 0.8, "disadvantage"
		}
	case "star":
		if defender == "dark" {
			return 1.2, "advantage"
		}
		if defender == "time" {
			return 0.8, "disadvantage"
		}
	case "dark":
		if defender == "time" {
			return 1.2, "advantage"
		}
		if defender == "star" {
			return 0.8, "disadvantage"
		}
	case "time":
		if defender == "star" {
			return 1.2, "advantage"
		}
		if defender == "dark" {
			return 0.8, "disadvantage"
		}
	}
	return 1, ""
}

func (b *gachaCombat) act(u *gachaCombatUnit) {
	acted := false
	defer func() { b.joineryAfterAction(u, acted) }()
	cooldownBlocked := u.Joinery != nil && u.Joinery.Cooldown > 0
	if cooldownBlocked {
		u.Joinery.Cooldown--
	}
	if u.Alive && u.DotT > 0 {
		damage := min(u.HP, int(math.Round(float64(u.Dot)*b.joineryReduction(u))))
		u.HP -= damage
		b.joineryLethal(u)
		u.Alive = u.HP > 0
		u.DotT = max(0, u.DotT-1)
		if u.DotT == 0 {
			u.Dot = 0
			u.PoisonLayers = 0
		}
		b.record(GachaBattleEvent{Kind: "ailment", Wave: b.wave, Round: b.rounds, Src: u.UID, SkillName: "侵蚀", DurationMS: 250, Targets: []GachaBattleTarget{{UID: u.UID, Damage: damage}}})
	}
	if !b.joineryBeforeAction(u) {
		return
	}
	foes, team := gachaLivingUnits(b.waves[b.wave]), gachaLivingUnits(b.allies)
	if u.Side == "enemy" {
		foes, team = team, foes
	}
	if !u.Alive || len(foes) == 0 {
		return
	}
	if !b.pvp && u.Side == "enemy" && u.girl == nil {
		if strength := b.dualMechanicStrength("fury"); strength > 0 && (b.dual == nil || b.rounds >= 3) {
			u.AtkUp, u.AtkUpT = int(math.Round(float64(min(150, b.rounds*12))*strength)), 2
		}
		if strength := b.dualMechanicStrength("regrowth"); strength > 0 && b.dualSourceAlive() {
			heal := int(math.Round(float64(u.MaxHP) * 0.08 * strength))
			if len(b.guildAfflictions) > 0 {
				heal = min(heal, u.Atk*2)
			}
			if u.DotT > 0 {
				heal /= 4
			}
			heal = min(u.MaxHP-u.HP, gemBonusRound(float64(heal)*chipBurnHealMultiplier(u)))
			if heal > 0 {
				u.HP += heal
				b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: u.UID, Skill: true, SkillName: "复苏", DurationMS: 350, Targets: []GachaBattleTarget{{UID: u.UID, Heal: heal}}})
			}
		}
		if strength := b.dualMechanicStrength("barrier"); strength > 0 {
			if b.rounds%3 == 0 {
				shield := min(u.MaxHP-u.Shield, equipmentShieldAmount(u, float64(u.MaxHP)*0.12*strength))
				if len(b.guildAfflictions) > 0 {
					shield = max(0, min(shield, u.Atk*8-u.Shield))
				}
				u.Shield += shield
				b.record(GachaBattleEvent{Kind: "aura", Wave: b.wave, Round: b.rounds, Src: u.UID, Skill: true, SkillName: "结界", DurationMS: 350, Targets: []GachaBattleTarget{{UID: u.UID, Shield: shield}}})
			}
		}
	}
	event := GachaBattleEvent{Kind: "action", Wave: b.wave, Round: b.rounds, Src: u.UID, DurationMS: 450, Targets: []GachaBattleTarget{}}
	if u.StunT > 0 || u.Joinery != nil && u.Joinery.Confused > 0 {
		if u.StunT > 0 {
			u.StunT--
		}
		if u.SilenceT > 0 {
			u.SilenceT--
		}
		event.Skipped = true
		b.record(event)
		return
	}
	acted = true
	b.gemBeforeAction(u)
	b.chipBeforeAction(u)
	var taunter *gachaCombatUnit
	b.invokeVigil(u, team, foes, "ready")
	for _, f := range foes {
		if f.Taunt > 0 {
			taunter = f
			break
		}
	}
	if u.girl != nil && u.girl.CombatProfile == "joinery" {
		event = b.actJoinery(u, team, foes)
	} else if u.girl != nil && u.Rage >= b.formula.RageMax && u.SilenceT == 0 && !cooldownBlocked && (u.Joinery == nil || u.Joinery.Suppressed == 0) {
		u.Rage = min(b.formula.RageMax, u.castRefund)
		event = b.castStandardSkill(u, team, foes, u.girl.Skills.Skill)
	} else {
		if u.chip != nil {
			u.chip.NormalCrit = false
		}
		b.gemGainRage(u, b.formula.RagePerNormal+u.rageBonus)
		target := taunter
		if target == nil {
			target = gachaFormationTarget(u, foes)
		}
		mult := 1.0
		if u.girl != nil {
			mult = u.girl.Skills.Normal.Mult
		}
		impact := b.damage(u, target, mult, 0)
		if !impact.Blocked {
			b.applyGuildAfflictions(u, target)
		}
		if !b.pvp && len(b.guildAfflictions) == 0 && u.Side == "enemy" && u.girl == nil && target.Alive {
			if strength := b.dualMechanicStrength("venom"); strength > 0 {
				if b.rng.Float64() < max(0.1, 0.8-float64(target.Res)/150) {
					dot := int(math.Round(float64(min(int(math.Round(float64(target.MaxHP)*0.02)), int(math.Round(u.effectiveAttack()*0.75)))) * strength))
					if b.chipDebuffAllowed(target) {
						wasActive := target.DotT > 0
						if b.dual != nil {
							target.PoisonLayers = min(10, target.PoisonLayers+1)
							dot *= target.PoisonLayers
						}
						target.Dot, target.DotT = max(target.Dot, max(1, dot)), 2
						b.joineryNewDebuff(target, wasActive)
					}
				}
			}
			if strength := b.dualMechanicStrength("silence"); strength > 0 && b.dualSourceAlive() {
				if b.rounds%2 == 0 {
					impact.RageDelta = -min(target.Rage, int(math.Round(15*strength)))
					target.Rage += impact.RageDelta
				}
			}
		}
		event.Targets = append(event.Targets, impact)
		if u.Side == "enemy" && u.girl == nil {
			u.Rage = min(b.formula.RageMax, u.Rage+30)
		}
	}
	u.activeSkill = nil
	if u.SilenceT > 0 {
		u.SilenceT--
	}
	if u.ReflectT > 0 {
		u.ReflectT--
		if u.ReflectT == 0 {
			u.ReflectPct = 0
		}
	}
	if u.SlowT > 0 {
		u.SlowT--
		if u.SlowT == 0 {
			u.Slow = 0
		}
	}
	if u.DefBreakT > 0 {
		u.DefBreakT--
		if u.DefBreakT == 0 {
			u.DefBreak = 0
		}
	}
	if u.Taunt > 0 {
		u.Taunt--
	}
	if u.AtkUpT > 0 {
		u.AtkUpT--
		if u.AtkUpT == 0 {
			u.AtkUp = 0
		}
	}
	if u.DefUpT > 0 {
		u.DefUpT--
		if u.DefUpT == 0 {
			u.DefUp = 0
		}
	}
	b.record(event)
	b.gemAfterAction(u, event)
	b.chipAfterAction(u, event)
	b.curioAfterAction(u, event)
	if event.Skill {
		b.invokeVigil(u, team, foes, "cast")
	} else {
		b.invokeVigil(u, team, foes, "strike")
	}
}

// Both an original cast and a chip repeat use the same targeting and effects.
// The caller owns rage/cooldown costs and post-action triggers.
func (b *gachaCombat) castStandardSkill(u *gachaCombatUnit, team, foes []*gachaCombatUnit, skill GachaSkill) GachaBattleEvent {
	event := GachaBattleEvent{Kind: "action", Wave: b.wave, Round: b.rounds, Src: u.UID, Targets: []GachaBattleTarget{}}
	var taunter *gachaCombatUnit
	for _, f := range foes {
		if f.Taunt > 0 {
			taunter = f
			break
		}
	}
	previous := u.activeSkill
	defer func() { u.activeSkill = previous }()
	u.activeSkill = &skill
	skill.Mult *= 1 + u.skillBoost
	event.Skill, event.SkillName, event.DurationMS = true, skill.Name, 750
	switch skill.Target {
	case "allEnemies":
		for _, f := range foes {
			if !u.Alive {
				break
			}
			event.Targets = append(event.Targets, b.damage(u, f, skill.Mult, skill.IgnoreDefPct))
			if f.Alive && skill.Slow > 0 {
				if b.chipDebuffAllowed(f) {
					wasActive := f.SlowT > 0
					f.Slow, f.SlowT = skill.Slow, max(1, skill.SlowTurns)
					b.joineryNewDebuff(f, wasActive)
				}
			}
			if f.Alive && skill.StunChance > 0 && b.rng.Float64() < min(1, max(0, skill.StunChance+float64(u.EHR-f.Res)/200)) {
				if b.chipDebuffAllowed(f) {
					wasActive := f.StunT > 0
					f.StunT = max(1, skill.StunTurns)
					b.joineryNewDebuff(f, wasActive)
				}
			}
		}
	case "team", "self":
		targets := team
		if skill.Target == "self" {
			targets = []*gachaCombatUnit{u}
		}
		for _, target := range targets {
			event.Targets = append(event.Targets, b.support(u, target, skill))
		}
		// Two ticks retain newly cast one-turn defenses through enemy actions.
		if skill.Taunt {
			u.Taunt = 2
		}
		if skill.SelfDefUp > 0 {
			u.DefUp, u.DefUpT = skill.SelfDefUp, 2
		}
		b.report.GoldBonus = max(b.report.GoldBonus, skill.GoldBonus)
	case "ally":
		var target *gachaCombatUnit
		for _, candidate := range team {
			if skill.ExtraTurn {
				if candidate != u && (target == nil || candidate.effectiveAttack() > target.effectiveAttack()) {
					target = candidate
				}
			} else if target == nil || float64(candidate.HP)/float64(candidate.MaxHP) < float64(target.HP)/float64(target.MaxHP) {
				target = candidate
			}
		}
		if target != nil {
			result := b.support(u, target, skill)
			if skill.ExtraTurn {
				target.Extra = true
			}
			event.Targets = append(event.Targets, result)
		}
	default:
		target := taunter
		if target == nil {
			target = foes[0]
			for _, f := range foes[1:] {
				if f.HP < target.HP {
					target = f
				}
			}
		}
		hits := max(1, skill.Hits)
		for range hits {
			if !target.Alive || !u.Alive {
				break
			}
			event.Targets = append(event.Targets, b.damage(u, target, skill.Mult/float64(hits), skill.IgnoreDefPct))
		}
		event.DurationMS += 150 * (len(event.Targets) - 1)
		if target.Alive {
			if skill.DefBreak > 0 {
				if b.chipDebuffAllowed(target) {
					wasActive := target.DefBreakT > 0
					target.DefBreak, target.DefBreakT = skill.DefBreak, max(1, skill.DefBreakTurns)
					b.joineryNewDebuff(target, wasActive)
				}
			}
			if skill.StunChance > 0 && b.rng.Float64() < min(1, max(0, skill.StunChance+float64(u.EHR-target.Res)/200)) {
				if b.chipDebuffAllowed(target) {
					wasActive := target.StunT > 0
					target.StunT = max(1, skill.StunTurns)
					b.joineryNewDebuff(target, wasActive)
				}
			}
		}
	}
	return event
}
