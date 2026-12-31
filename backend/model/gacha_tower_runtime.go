package model

// The tower uses the exact, versioned mixed-combat engine calibrated in the lab.
// Player stats and equipped identities are built here from the locked server
// snapshot. No client script, seed, stat block or battle result is accepted.
import (
	cryptorand "crypto/rand"
	_ "embed"
	"encoding/binary"
	"math"
	"slices"
	"strings"

	"github.com/QuantumNous/new-api/common"
)

//go:embed catalogs/gacha_tower_design.json
var gachaTowerDesignJSON []byte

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
	}
	if common.Unmarshal(gachaTowerDesignJSON, &raw) != nil || raw.Version != "tower-2" || len(raw.Floors) != 500 || len(raw.Routes) != 3 || len(raw.Blessings) != 4 {
		panic("invalid tower design")
	}
	return GachaTowerDesign{Version: raw.Version, Difficulty: raw.Difficulty, Blessings: raw.Blessings, Routes: raw.Routes, Floors: raw.Floors}
}()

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

func towerBattleRequest(t *GachaTowerState, seed uint32) (map[string]any, error) {
	if t.Locked == nil || len(t.Locked.Squad) != 6 {
		return nil, ErrGachaTeam
	}
	units, err := gachaSquadUnits(t.Locked.state(), "ally", "a")
	if err != nil {
		return nil, err
	}
	native, rows, err := battleRosterRows(units)
	if err != nil {
		return nil, err
	}
	request := map[string]any{"team": t.Locked.Squad, "floor": t.Cleared + 1, "blessing": t.Blessing, "path": t.Path, "seed": seed, "equipment": map[string]any{"ally": rows}, "nativeUnits": native}
	if t.Locked.StarGrowth {
		rules := gachaCultivation.StarGrowth
		if t.Locked.PowerVersion < gachaStarRoutesVersion {
			rules.Routes = nil
		}
		request["starGrowthRules"] = rules
	}
	return request, nil
}

func simulateTowerRuntime(t *GachaTowerState) (*GachaBattleReport, error) {
	var seed [4]byte
	if _, err := cryptorand.Read(seed[:]); err != nil {
		return nil, err
	}
	request, err := towerBattleRequest(t, binary.LittleEndian.Uint32(seed[:]))
	if err != nil {
		return nil, err
	}
	return runEncounterReport("tower", request, len(t.Locked.Squad))
}
