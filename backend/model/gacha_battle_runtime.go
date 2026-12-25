package model

// Workbench rules are immutable server assets. Only native, locked account
// stats enter this worker; the browser cannot provide scripts, seeds or results.
import (
	"bytes"
	"context"
	_ "embed"
	"errors"
	"fmt"
	"io"
	"maps"
	"os/exec"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

//go:embed catalogs/gacha_battle_runtime.json
var gachaBattleRuntimeJSON []byte

// Every encounter adapter reads the same immutable workbench scripts.
var gachaBattleScripts = func() []byte {
	var data struct {
		Version string   `json:"sourceCombatVersion"`
		Scripts []string `json:"scripts"`
		Hashes  []string `json:"scriptHashes"`
	}
	if common.Unmarshal(gachaBattleRuntimeJSON, &data) != nil || data.Version == "" || len(data.Scripts) < 28 || len(data.Scripts) != len(data.Hashes) {
		panic("invalid shared battle runtime")
	}
	return encodeGachaWorkerScripts(data.Scripts)
}()

// All modes share one worker limit and use a server-selected encounter adapter.
var battleWorkerSlots = make(chan struct{}, gachaBattleWorkerCount())

const battleNodeBootstrap = `
const fs = require('node:fs'), vm = require('node:vm');
const adapters = new Map([
  ['native', 'FrostNativeBattle'],
  ['migration', 'FrostMigrationServer'],
  ['tower', 'FrostTowerServer'],
]);
const adapter = adapters.get(process.argv[1]);
if (!adapter) throw Error('Invalid battle mode');
const {scripts, request} = JSON.parse(fs.readFileSync(0, 'utf8'));
const host = {console: {log(){}, warn(){}, error(){}}, addEventListener(){}};
host.window = host.globalThis = host;
const context = vm.createContext(host);
for (const script of scripts) vm.runInContext(script, context, {timeout:5000});
context.encounter = context[adapter];
context.request = request;
const result = vm.runInContext('encounter.simulate(request)', context, {timeout:20000});
process.stdout.write(JSON.stringify(result));`

var ErrGachaBattleBusy = errors.New("battle workers are busy")
var ErrGachaBattleUnavailable = errors.New("battle worker unavailable")

func encodeGachaWorkerScripts(scripts []string) []byte {
	data, err := common.Marshal(scripts)
	if err != nil {
		panic(err)
	}
	return data
}

func runGachaBattleWorker(mode string, request any) ([]byte, error) {
	return runGachaBattleWorkerWithTimeout(mode, request, 25*time.Second)
}

func runGachaBattleWorkerWithTimeout(mode string, request any, timeout time.Duration) ([]byte, error) {
	cfg := loadGachaBattlePoolConfig()
	if timeout <= 0 {
		timeout = cfg.Timeout
	}
	wait := time.NewTimer(time.Second)
	defer wait.Stop()
	select {
	case battleWorkerSlots <- struct{}{}:
		defer func() { <-battleWorkerSlots }()
	case <-wait.C:
		return nil, ErrGachaBattleBusy
	}
	body, err := common.Marshal(request)
	if err != nil {
		return nil, err
	}
	if cfg.Mode == "oneshot" {
		return runGachaBattleWorkerOneshot(mode, body, timeout)
	}
	return getGachaBattlePool(cfg).run(mode, body, timeout, cfg)
}

func runGachaBattleWorkerOneshot(mode string, body []byte, timeout time.Duration) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, "node", "--v8-pool-size=1", "--max-old-space-size=256", "-e", battleNodeBootstrap, mode)
	cmd.Stdin = io.MultiReader(strings.NewReader(`{"scripts":`), bytes.NewReader(gachaBattleScripts), strings.NewReader(`,"request":`), bytes.NewReader(body), strings.NewReader(`}`))
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrGachaBattleUnavailable, err)
	}
	const maxReport = 32 << 20
	data, readErr := io.ReadAll(io.LimitReader(stdout, maxReport+1))
	if readErr != nil || len(data) > maxReport {
		cancel()
		_ = cmd.Wait()
		return nil, fmt.Errorf("%w: unreadable or oversized battle report", ErrGachaBattleUnavailable)
	}
	if err := cmd.Wait(); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrGachaBattleUnavailable, err)
	}
	return data, nil
}

func (u *gachaCombatUnit) runtimeRow() (map[string]any, error) {
	row := maps.Clone(u.runtimeModifiers)
	if row == nil {
		row = map[string]any{}
	}
	// Team vigil/relic effects are applied after equipment in the stat builder.
	// Remove only the recorded equipment contribution; retain those later buffs.
	if u.runtimeModifiers != nil {
		row["skillBoost"], row["healBoost"] = u.skillBoost-u.runtimeEquipmentDelta["skillBoost"], u.healBoost-u.runtimeEquipmentDelta["healBoost"]
		row["lifeSteal"], row["counter"] = u.lifeSteal-u.runtimeEquipmentDelta["lifeSteal"], u.counter-u.runtimeEquipmentDelta["counter"]
		row["rageBonus"], row["castRefund"] = u.rageBonus, u.castRefund
	}
	row["unit"], row["carry"] = u.GachaBattleUnit, u.runtimeCarry
	if u.starFactors.B > 0 {
		row["starGrowth"] = map[string]float64{"b": u.starFactors.B, "cap": u.starFactors.cap(1)}
	}
	if u.runtimeCarry == nil {
		carry := map[string]any{}
		if u.curio != nil {
			carry["uses"], carry["curioFirst"], carry["curioStarted"] = u.curio.Uses, u.curio.First, u.curio.Started
		}
		if u.gem != nil {
			carry["rescued"], carry["casts"], carry["hits"] = u.gem.Rescued, u.gem.Casts, 0
			if u.gem.Hit {
				carry["hits"] = 1
			}
		}
		if u.chip != nil {
			c := u.chip
			carry["hits"], carry["actions"], carry["casts"], carry["crits"] = c.Hits, c.Actions, c.Casts, c.Crits
			carry["shieldUses"], carry["brokenUses"], carry["reset40"], carry["reset50"], carry["extraNormals"], carry["extraAction"] = c.ShieldUses, c.BrokenUses, c.Reset40, c.Reset50, c.ExtraNormals, c.ExtraAction
		}
		row["carry"] = map[string]any{"equipment": carry, "rescueUsed": u.gem != nil && u.gem.Rescued}
	}
	row["vigilAspect"], row["vigilValue"] = u.vigilAspect, u.vigilValue
	if u.girl != nil {
		skills := u.girl.Skills
		if u.baseRageSkill != nil {
			row["awakeningSkill"] = skills.Skill
			skills.Skill = *u.baseRageSkill
		}
		row["skills"], row["matBonus"] = skills, u.girl.MatBonus
	}
	if own := u.runtimeOwn; own != nil {
		equipment, err := towerEquipment(own)
		if err != nil {
			return nil, err
		}
		row["equipment"], row["star"] = equipment, own.Star
		if role := gachaCultivation.RoleAwakening.battle(u.GirlID, own); role != nil {
			row["roleAwakening"] = role
		}
		if u.starFactors.B > 0 {
			equipment["starGrowth"] = row["starGrowth"]
		}
		if trained := own.Training; trained != nil {
			factor := max(1, u.starFactors.A)
			row["normalTraining"] = float64(min(trained.Skills["normal"], u.Level)*gachaTraining.SkillPool.NormalBPS) * factor / 10000
			row["rageTraining"] = float64(min(trained.Skills["rage"], u.Level)*gachaTraining.SkillPool.RageBPS) * factor / 10000
		}
	}
	return row, nil
}

func (b *gachaCombat) run(starRound int) (*GachaBattleReport, error) {
	return b.runWithTimeout(starRound, 25*time.Second)
}

func (b *gachaCombat) runWithTimeout(starRound int, timeout time.Duration) (*GachaBattleReport, error) {
	// Every production mode uses the source rules, including original cards.
	rows := make([][]map[string]any, len(b.waves)+1)
	for i, team := range append([][]*gachaCombatUnit{b.allies}, b.waves...) {
		for _, u := range team {
			row, err := u.runtimeRow()
			if err != nil {
				return nil, err
			}
			carry := row["carry"].(map[string]any)
			carry = maps.Clone(carry)
			carry["teamImmortalUsed"] = carry["teamImmortalUsed"] == true || b.gemImmortalUsed[u.Side]
			carry["teamRescueUsed"] = carry["teamRescueUsed"] == true || b.chipTeamRescueUsed[u.Side]
			row["carry"] = carry
			rows[i] = append(rows[i], row)
		}
	}
	limit := b.roundLimit
	if limit <= 0 || limit > 60 {
		limit = 60
	}
	mechanics := map[string]float64{}
	for _, key := range []string{"barrier", "fury", "regrowth", "reflection", "venom", "silence"} {
		mechanics[key] = b.dualMechanicStrength(key)
	}
	request := map[string]any{"allies": rows[0], "waves": rows[1:], "seed": b.rng.Uint32(), "roundLimit": limit, "starRound": starRound, "pvp": b.pvp, "mechanics": mechanics, "dual": b.dual != nil, "guildAfflictions": b.guildAfflictions}
	data, err := runGachaBattleWorkerWithTimeout("native", request, timeout)
	if err != nil {
		return nil, err
	}
	var result struct {
		Report GachaBattleReport `json:"report"`
		Final  []struct {
			UID   string              `json:"uid"`
			Wave  int                 `json:"wave"`
			MaxHP int                 `json:"maxHp"`
			State GachaBattleSnapshot `json:"state"`
			Carry map[string]any      `json:"carry"`
		} `json:"final"`
	}
	if common.Unmarshal(data, &result) != nil || result.Report.Version != 2 || result.Report.Rounds < 0 || result.Report.Rounds > limit || len(result.Report.Allies) != len(b.allies) || len(result.Report.Waves) != len(b.waves) || len(result.Report.Events) == 0 || result.Report.Win && result.Report.TimedOut {
		return nil, errors.New("invalid native combat report")
	}
	seen := map[string]bool{}
	for _, final := range result.Final {
		team := b.allies
		if final.Wave >= 0 {
			if final.Wave >= len(b.waves) {
				return nil, errors.New("invalid combat wave")
			}
			team = b.waves[final.Wave]
		}
		i := slices.IndexFunc(team, func(u *gachaCombatUnit) bool { return u.UID == final.UID })
		key := fmt.Sprintf("%d:%s", final.Wave, final.UID)
		// The source formation's temporary rage seal can hold up to 110 rage.
		if i < 0 || seen[key] || final.State.UID != final.UID || final.MaxHP <= 0 || final.State.HP < 0 || final.State.HP > final.MaxHP || final.State.Alive != (final.State.HP > 0) || final.State.Rage < 0 || final.State.Rage > 110 {
			return nil, errors.New("invalid combat final state")
		}
		seen[key] = true
		team[i].GachaBattleSnapshot, team[i].runtimeCarry = final.State, final.Carry
		// Temporary source statuses expire between bouts. Keep the report intact,
		// while carrying only rage within the account's persistent 100-point cap.
		team[i].Rage = min(team[i].Rage, gachaCatalog.Formula.RageMax)
		team[i].MaxHP = final.MaxHP
	}
	expected := len(b.allies)
	for _, team := range b.waves {
		expected += len(team)
	}
	if len(seen) != expected {
		return nil, errors.New("incomplete combat final state")
	}
	*b.report = result.Report
	b.rounds = result.Report.Rounds
	return b.report, nil
}
