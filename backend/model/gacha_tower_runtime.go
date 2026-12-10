package model

// The tower uses the exact, versioned mixed-combat engine calibrated in the lab.
// Player stats and equipped identities are built here from the locked server
// snapshot. No client script, seed, stat block or battle result is accepted.
import (
	cryptorand "crypto/rand"
	_ "embed"
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
)

//go:embed catalogs/gacha_tower_runtime.json
var gachaTowerRuntimeJSON []byte

type GachaTowerOption struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Desc string `json:"desc"`
	Lane int    `json:"lane"`
}
type GachaTowerFloor struct {
	Number      int      `json:"number"`
	Name        string   `json:"name"`
	Level       int      `json:"level"`
	TargetLevel int      `json:"targetLevel"`
	Scale       float64  `json:"scale"`
	Boss        bool     `json:"boss"`
	Team        []string `json:"team"`
	Aura        []string `json:"aura"`
	Curse       []string `json:"curse"`
}
type GachaTowerDesign struct {
	Version    string               `json:"version"`
	Difficulty GachaTowerDifficulty `json:"difficulty"`
	Blessings  []GachaTowerOption   `json:"blessings"`
	Routes     []GachaTowerOption   `json:"routes"`
	Floors     []GachaTowerFloor    `json:"-"`
	Scripts    []string             `json:"-"`
}
type GachaTowerDifficulty struct {
	PressurePerLevel  float64 `json:"pressurePerLevel"`
	AdvantagePerLevel float64 `json:"advantagePerLevel"`
}

var gachaTowerDesign = func() GachaTowerDesign {
	var raw struct {
		Version    string               `json:"version"`
		Difficulty GachaTowerDifficulty `json:"difficulty"`
		Blessings  []GachaTowerOption   `json:"blessings"`
		Routes     []GachaTowerOption   `json:"routes"`
		Floors     []GachaTowerFloor    `json:"floors"`
		Scripts    []string             `json:"scripts"`
	}
	if common.Unmarshal(gachaTowerRuntimeJSON, &raw) != nil || raw.Version != "tower-2" || len(raw.Floors) != 500 || len(raw.Routes) != 3 || len(raw.Blessings) != 4 || len(raw.Scripts) < 20 {
		panic("invalid tower runtime")
	}
	return GachaTowerDesign{Version: raw.Version, Difficulty: raw.Difficulty, Blessings: raw.Blessings, Routes: raw.Routes, Floors: raw.Floors, Scripts: raw.Scripts}
}()

var gachaTowerWorkerScripts = encodeGachaWorkerScripts(gachaTowerDesign.Scripts)

func towerRouteChoice(t *GachaTowerState, item string) error {
	parts := strings.Split(item, ":")
	if len(parts) != 2 || !slices.ContainsFunc(gachaTowerDesign.Blessings, func(o GachaTowerOption) bool { return o.ID == parts[0] }) {
		return ErrGachaTower
	}
	i := slices.IndexFunc(gachaTowerDesign.Routes, func(o GachaTowerOption) bool { return o.ID == parts[1] })
	if i < 0 || t.DesignVersion != gachaTowerDesign.Version || t.Blessing != "" && t.Blessing != parts[0] {
		return ErrGachaTower
	}
	needed := (t.Cleared%50)/5 + 1
	if len(t.Path) == needed {
		if t.Path[needed-1] != parts[1] {
			return ErrGachaTower
		}
	} else if len(t.Path) == needed-1 {
		if len(t.Path) > 0 {
			previous := slices.IndexFunc(gachaTowerDesign.Routes, func(o GachaTowerOption) bool { return o.ID == t.Path[len(t.Path)-1] })
			if previous < 0 || math.Abs(float64(gachaTowerDesign.Routes[previous].Lane-gachaTowerDesign.Routes[i].Lane)) > 1 {
				return ErrGachaTower
			}
		}
		t.Path = append(t.Path, parts[1])
	} else {
		return ErrGachaTower
	}
	t.Blessing = parts[0]
	return nil
}

func towerEquipment(own *GachaOwnedGirl) (map[string]any, error) {
	row := map[string]any{}
	for _, kind := range []string{"chips", "gems"} {
		keys := own.Chips
		if kind == "gems" {
			keys = own.Gems
		}
		items := make([]any, len(keys))
		for i, key := range keys {
			if key == "" {
				continue
			}
			item, ok := parseGachaArtifactKey(key)
			if !ok {
				return nil, ErrGachaRunState
			}
			x := map[string]any{"family": item.Family, "quality": item.Quality, "level": item.Level, "rank": item.Rank}
			if item.ChipV4 != nil {
				x["program"] = item.ChipV4.Program
				x["frequencies"] = item.ChipV4.Frequencies
				x["modules"] = item.ChipV4.Modules
			}
			if item.Gem != nil {
				x["tendency"] = item.Gem.Tendency
				x["rolls"] = item.Gem.Rolls
			}
			// Native attributes already include legacy equipment. Only current
			// identities carry the newer triggered effects into the shared engine.
			if item.ChipV4 == nil && item.Gem == nil {
				continue
			}
			items[i] = x
		}
		row[kind] = items
	}
	if own.Curio != "" {
		i, ok := parseGachaCurio(own.Curio)
		if !ok {
			return nil, ErrGachaRunState
		}
		row["curio"] = map[string]any{"template": i.Template, "quality": i.Quality, "level": i.Level, "rank": i.Rank, "modules": i.Modules, "open": i.Open}
	}
	if own.ChipResonance != "" {
		row["chipResonance"] = own.ChipResonance
	}
	if own.GemResonance != "" {
		row["gemResonance"] = own.GemResonance
	}
	if len(own.ChipProtocols) > 0 {
		row["chipProtocols"] = own.ChipProtocols
	}
	return row, nil
}

// Bound concurrent child processes and total runtime. A worker error returns an
// error to the transaction, so it never consumes a run or grants a win.
var towerWorkerSlots = make(chan struct{}, 2)

const towerNodeBootstrap = `const fs=require('node:fs'),vm=require('node:vm');const p=JSON.parse(fs.readFileSync(0,'utf8'));const h={console:{log(){},warn(){},error(){}},addEventListener(){}};h.window=h;h.globalThis=h;const c=vm.createContext(h);for(const s of p.scripts)vm.runInContext(s,c,{timeout:5000});c.request=p.request;const result=vm.runInContext('FrostTowerServer.simulate(request)',c,{timeout:20000});process.stdout.write(JSON.stringify(result));`

func simulateTowerRuntime(t *GachaTowerState) (*GachaBattleReport, error) {
	if t.Locked == nil || len(t.Locked.Squad) != 6 {
		return nil, ErrGachaTeam
	}
	units, err := gachaSquadUnits(t.Locked.state(), "ally", "a")
	if err != nil {
		return nil, err
	}
	rows := map[string]any{}
	native := make([]any, 0, 6)
	for _, u := range units {
		row, err := towerEquipment(t.Locked.Girls[u.GirlID])
		if err != nil {
			return nil, err
		}
		nativeRow, err := u.runtimeRow()
		if err != nil {
			return nil, err
		}
		row["starGrowth"] = nativeRow["starGrowth"]
		rows[fmt.Sprint(u.Slot)] = row
		native = append(native, nativeRow)
	}
	var seed [4]byte
	if _, err := cryptorand.Read(seed[:]); err != nil {
		return nil, err
	}
	request := map[string]any{"team": t.Locked.Squad, "floor": t.Cleared + 1, "blessing": t.Blessing, "path": t.Path, "seed": binary.LittleEndian.Uint32(seed[:]), "equipment": map[string]any{"ally": rows}, "nativeUnits": native}
	if t.Locked.StarGrowth {
		request["starGrowthRules"] = gachaCultivation.StarGrowth
	}
	data, err := runGachaBattleWorker(towerNodeBootstrap, gachaTowerWorkerScripts, request)
	if err != nil {
		return nil, err
	}
	var report GachaBattleReport
	if common.Unmarshal(data, &report) != nil || report.Version != 2 || report.Rounds < 1 || report.Rounds > 30 || len(report.Allies) != 6 || len(report.Waves) != 1 || len(report.Waves[0]) != 6 || len(report.Events) == 0 || report.Win && report.TimedOut {
		return nil, errors.New("invalid tower combat report")
	}
	return &report, nil
}
