package model

import (
	_ "embed"
	"encoding/binary"
	"errors"
	"fmt"
	"math"

	"github.com/QuantumNous/new-api/common"
)

//go:embed catalogs/gacha_migration.json
var gachaMigrationJSON []byte

//go:embed catalogs/gacha_migration_runtime.json
var gachaMigrationRuntimeJSON []byte

type GachaMonsterStatus struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Turns int    `json:"turns"`
}

type GachaMigrationNode struct {
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Team        []string `json:"team"`
	Boss        string   `json:"boss"`
	Deputy      string   `json:"deputy"`
	Level       int      `json:"level"`
}
type GachaMigrationChapter struct {
	Image       string                        `json:"image"`
	ID          string                        `json:"id"`
	Name        string                        `json:"name"`
	Landmark    string                        `json:"landmark"`
	Description string                        `json:"description"`
	Environment string                        `json:"environment"`
	Art         int                           `json:"art"`
	Nodes       map[string]GachaMigrationNode `json:"nodes"`
}
type GachaMigrationMonster struct {
	Name     string                                          `json:"name"`
	Portrait string                                          `json:"portrait"`
	Rank     int                                             `json:"rank"`
	Stats    struct{ HP, Atk, SpAtk, Def, SpDef, Speed int } `json:"stats"`
}

var gachaMigration = func() struct {
	Version  string                           `json:"version"`
	Atlas    string                           `json:"atlas"`
	Chapters []GachaMigrationChapter          `json:"chapters"`
	Monsters map[string]GachaMigrationMonster `json:"monsters"`
} {
	var data struct {
		Version  string                           `json:"version"`
		Atlas    string                           `json:"atlas"`
		Chapters []GachaMigrationChapter          `json:"chapters"`
		Monsters map[string]GachaMigrationMonster `json:"monsters"`
	}
	if common.Unmarshal(gachaMigrationJSON, &data) != nil || data.Version != "migration-1" || len(data.Chapters) != 19 || len(data.Monsters) != 60 {
		panic("invalid migration catalog")
	}
	for _, c := range data.Chapters {
		if len(c.Nodes) != 8 {
			panic("invalid migration chapter")
		}
		for _, n := range c.Nodes {
			seen := map[string]bool{}
			for _, id := range n.Team {
				if seen[id] || data.Monsters[id].Name == "" {
					panic("invalid migration monster")
				}
				seen[id] = true
			}
			if len(seen) != 6 || n.Level < 60 || n.Level > 150 || n.Boss != "" && (!seen[n.Boss] || !seen[n.Deputy] || n.Boss == n.Deputy) {
				panic("invalid migration formation")
			}
		}
	}
	return data
}()
var gachaMigrationScripts = func() []byte {
	var data struct {
		Version string   `json:"version"`
		Scripts []string `json:"scripts"`
	}
	if common.Unmarshal(gachaMigrationRuntimeJSON, &data) != nil || data.Version != "migration-1" || len(data.Scripts) < 20 {
		panic("invalid migration runtime")
	}
	return encodeGachaWorkerScripts(data.Scripts)
}()

func configureMigration(book *GachaVoyageCatalog) {
	for _, design := range gachaMigration.Chapters {
		for i := range book.Chapters {
			if book.Chapters[i].ID == design.ID {
				book.Chapters[i].Name = design.Name
				book.Chapters[i].Landmark = design.Landmark
			}
		}
		for id, node := range design.Nodes {
			p := book.Stages[id]
			if p == nil {
				panic("migration stage missing")
			}
			p.Name, p.Description, p.Img = node.Name, node.Description, design.Image
			p.EnemyLv, p.EnemyCount, p.Waves = node.Level, 6, 1
			p.HasBoss = node.Boss != ""
			p.Guard = ""
			p.Mechanic = ""
			p.EnemyElem = ""
			p.HPScale, p.AtkScale, p.DefScale = 0, 0, 0
			p.MonsterTeam = append([]string(nil), node.Team...)
			p.MainBoss, p.SubBoss = node.Boss, node.Deputy
			p.MapChapter = design.ID
			p.MapArt = design.Art
		}
	}
}

// The same level/star factors are used by ordinary cards and monsters, without
// encounter multipliers or rank-derived damage bonuses.
func gachaBaseGrowth(base GachaStats, level, star float64) (hp, atk, def, spd float64) {
	l, s := gachaCatalog.Growth.LevelStatGrow, gachaCatalog.Growth.StarStatGrow
	return float64(base.HP) * (1 + l.HP*level) * (1 + s.HP*star), float64(base.Atk) * (1 + l.Atk*level) * (1 + s.Atk*star), float64(base.Def) * (1 + l.Def*level) * (1 + s.Def*star), float64(base.Spd) * (1 + l.Spd*level) * (1 + s.Spd*star)
}

func migrationTraining(level int) *GachaCardTraining {
	t := &GachaCardTraining{Stage: min(level-1, len(gachaTraining.EffortStages)-1), Effort: map[string]int{}, Skills: map[string]int{}}
	for i, g := range gachaTraining.Grades {
		if level < g.Level {
			break
		}
		t.Grade = i
		t.Plus = 0
		for _, gate := range g.PlusLevels {
			if level < gate {
				break
			}
			t.Plus++
		}
		if t.Plus < g.MaxPlus {
			break
		}
	}
	for _, s := range gachaTraining.EffortStats {
		t.Effort[s.ID] = gachaTraining.EffortStages[t.Stage].Cap
	}
	return t
}

func migrationEnemy(id string, slot, level int, role string, starGrowth ...bool) (GachaBattleUnit, int) {
	m := gachaMigration.Monsters[id]
	star := min(12, 8+(level-60)*4/90)
	enabled := len(starGrowth) > 0 && starGrowth[0]
	// Monsters have no card rarity. Use the neutral SR quality (q=1),
	// retaining the existing level-to-star and equipment progression.
	f := gachaStarGrowth("SR", star, 1, enabled)
	base := GachaStats{HP: m.Stats.HP, Atk: m.Stats.Atk, SpAtk: m.Stats.SpAtk, Def: m.Stats.Def, SpDef: m.Stats.SpDef, Spd: m.Stats.Speed}
	hp, atk, def, spd := gachaBaseGrowth(base, float64(level-1), f.Effective)
	special := base
	special.Atk, special.Def = base.SpAtk, base.SpDef
	_, sa, sd, _ := gachaBaseGrowth(special, float64(level-1), f.Effective)
	// Level-matched enhancement, reachable gear stars and set bonuses call the
	// same helpers as cards. There are no obsolete per-level percent bonuses.
	gearLevel := min(level, len(gachaEquipment.LevelCosts))
	gearStar := 0
	for i, gate := range gachaEquipment.StarLevels {
		if gate > gearLevel || gachaEquipment.StarCardStars[i] > star {
			break
		}
		gearStar++
	}
	own := &GachaOwnedGirl{Level: level, Star: star, WeaponLevel: gearLevel, Equipment: map[string]GachaEquipmentPiece{}}
	for _, gear := range gachaEquipment.Slots {
		own.Equipment[gear.ID] = GachaEquipmentPiece{Level: gearLevel, Star: gearStar}
	}
	gearFlat := gachaEquipmentFlatForStat("atk", own)
	var gearBonus GachaStats
	addGachaEquipmentBonusesForStat(&gearBonus, "atk", own, true, true)
	percentBonus := gachaGemBonus{"hp": float64(gearBonus.HP), "atk": float64(gearBonus.Atk), "def": float64(gearBonus.Def), "spd": float64(gearBonus.Spd)}
	for _, gear := range gachaEquipment.Slots {
		stat := gear.Stat
		if stat == "signature" {
			stat = "atk"
		}
		percentBonus[stat] += float64(gear.PerStar*gearStar) * (f.A - 1)
	}
	hp = (hp + float64(gearFlat.HP)*f.A) * (1 + percentBonus["hp"]/100)
	atk = (atk + float64(gearFlat.Atk)*f.A) * (1 + percentBonus["atk"]/100)
	sa = (sa + float64(gearFlat.Atk)*f.A) * (1 + percentBonus["atk"]/100)
	def = (def + float64(gearFlat.Def)*f.A) * (1 + percentBonus["def"]/100)
	sd = (sd + float64(gearFlat.Def)*f.A) * (1 + percentBonus["def"]/100)
	spd = (spd + float64(gearFlat.Spd)*f.A) * (1 + percentBonus["spd"]/100)
	trained := migrationTraining(level)
	percent, flat := gachaTrainingBonusesFor(trained, true, true)
	factor := 1 + float64(percent)*f.A/100
	hp, atk, sa, def, sd = hp*factor+float64(flat.HP)*f.A, atk*factor+float64(flat.Atk)*f.A, sa*factor+float64(flat.Atk)*f.A, def*factor+float64(flat.Def)*f.A, sd*factor+float64(flat.Def)*f.A
	atk *= 1 + .04*float64(star-1)
	sa *= 1 + .04*float64(star-1)
	late := max(0, trained.Stage-11)
	extra := float64(gachaReformBreakSteps(trained)*3) * f.B / 100
	for _, v := range []*float64{&hp, &atk, &sa, &def, &sd} {
		*v *= (1 + float64(late)/100) * f.Radiance
	}
	spd = (spd + float64(flat.Spd)*f.A) * (1 + extra + float64(late)/500) * f.Speed
	atkType := "melee"
	if base.SpAtk > base.Atk {
		atkType = "magic"
	}
	u := GachaBattleUnit{GachaBattleSnapshot: GachaBattleSnapshot{UID: fmt.Sprintf("e%d", slot), Alive: true}, Slot: slot, Side: "enemy", GirlID: id, MonsterID: id, BossRole: role, Name: m.Name, Img: m.Portrait, AtkType: atkType, Boss: role != "", Level: level, MaxHP: int(math.Round(hp)), Atk: int(math.Round(atk)), SpAtk: int(math.Round(sa)), Def: int(math.Round(def)), SpDef: int(math.Round(sd)), Spd: int(math.Round(spd)), Res: int(math.Round(float64(flat.Res) * f.A * (1 + extra + float64(late)/500)))}
	u.HP = u.MaxHP
	return u, star
}

const migrationNodeBootstrap = `const fs=require('node:fs'),vm=require('node:vm');const p=JSON.parse(fs.readFileSync(0,'utf8'));const h={console:{log(){},warn(){},error(){}},addEventListener(){}};h.window=h;h.globalThis=h;const c=vm.createContext(h);for(const s of p.scripts)vm.runInContext(s,c,{timeout:5000});c.request=p.request;const result=vm.runInContext('FrostMigrationServer.simulate(request)',c,{timeout:20000});process.stdout.write(JSON.stringify(result));`

func simulateMigration(state *GachaGameState, stage GachaStage, seed [4]byte) (*GachaBattleReport, error) {
	units, err := gachaSquadUnits(state, "ally", "a")
	if err != nil {
		return nil, err
	}
	native := make([]any, 0, len(units))
	equipment := map[string]any{}
	for _, u := range units {
		own := state.Girls[u.GirlID]
		if own == nil {
			return nil, ErrGachaTeam
		}
		row, err := towerEquipment(own)
		if err != nil {
			return nil, err
		}
		nativeRow, err := u.runtimeRow()
		if err != nil {
			return nil, err
		}
		row["starGrowth"] = nativeRow["starGrowth"]
		equipment[fmt.Sprint(u.Slot)] = row
		native = append(native, nativeRow)
	}
	environment := "daylight"
	for _, c := range gachaMigration.Chapters {
		if c.ID == stage.MapChapter {
			environment = c.Environment
		}
	}
	enemies := make([]any, 0, 6)
	for slot, id := range stage.MonsterTeam {
		role := ""
		if id == stage.MainBoss {
			role = "main"
		} else if id == stage.SubBoss {
			role = "deputy"
		}
		u, star := migrationEnemy(id, slot, stage.EnemyLv, role, state.starGrowthEnabled())
		stage.difficulty.scaleEnemy(&u)
		f := gachaStarGrowth("SR", star, 1, state.starGrowthEnabled())
		enemies = append(enemies, map[string]any{"unit": u, "star": star, "normalTraining": float64(stage.EnemyLv*gachaTraining.SkillPool.NormalBPS) * f.A / 10000, "rageTraining": float64(stage.EnemyLv*gachaTraining.SkillPool.RageBPS) * f.A / 10000})
	}
	request := map[string]any{"team": state.Squad, "nativeUnits": native, "enemies": enemies, "equipment": map[string]any{"ally": equipment}, "environment": environment, "starRound": stage.StarRound, "seed": binary.LittleEndian.Uint32(seed[:])}
	data, err := runGachaBattleWorker(migrationNodeBootstrap, gachaMigrationScripts, request)
	if err != nil {
		return nil, err
	}
	var report GachaBattleReport
	if common.Unmarshal(data, &report) != nil || report.Version != 2 || report.Rounds < 1 || report.Rounds > 30 || len(report.Allies) != len(units) || len(report.Waves) != 1 || len(report.Waves[0]) != 6 || len(report.Events) == 0 || report.Win && report.TimedOut {
		return nil, errors.New("invalid campaign combat report")
	}
	// Reward passives retain their existing server-side settlement semantics.
	final := report.Events[len(report.Events)-1].Units
	for _, u := range units {
		for _, s := range final {
			if s.UID == u.UID && s.Alive {
				report.MaterialBonus += u.girl.MatBonus
			}
		}
		for _, e := range report.Events {
			if e.Src == u.UID && e.Skill && !e.Passive && !e.Skipped {
				report.GoldBonus = max(report.GoldBonus, u.girl.Skills.Skill.GoldBonus)
			}
		}
	}
	return &report, nil
}
