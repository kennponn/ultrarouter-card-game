package model

// Workbench rules are immutable server assets. Only native, locked account
// stats enter this worker; the browser cannot provide scripts, seeds or results.
import (
	"bytes"
	"context"
	"crypto/sha256"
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
		Version  string   `json:"sourceCombatVersion"`
		Contract int      `json:"battleContractVersion"`
		Scripts  []string `json:"scripts"`
		Hashes   []string `json:"scriptHashes"`
	}
	if common.Unmarshal(gachaBattleRuntimeJSON, &data) != nil || data.Version == "" || data.Contract != 2 || len(data.Scripts) < 28 || len(data.Scripts) != len(data.Hashes) {
		panic("invalid shared battle runtime")
	}
	for i, script := range data.Scripts {
		if fmt.Sprintf("%x", sha256.Sum256([]byte(script))) != data.Hashes[i] {
			panic(fmt.Sprintf("invalid battle script digest at index %d", i))
		}
	}
	return encodeGachaWorkerScripts(data.Scripts)
}()

// All modes share one worker limit and use a server-selected encounter adapter.
var battleWorkerSlots = make(chan struct{}, gachaBattleWorkerCount())

// Long reactive battles can exceed a worker frame just by repeating the
// unchanged units of both teams. Compare the actual wire representation,
// never a subset of combat fields. References last exactly one event.
const battleSnapshotEncoder = `
function packBattleSnapshots(result) {
  const report = result.report || result;
  if (!Array.isArray(report.events) || report.events.length < 256) return;
  let previous = [], wave;
  report.reusedSlots = report.events.map(event => {
    const units = event.units || [];
    if (event.wave !== wave || units.length !== previous.length) previous = [];
    wave = event.wave;
    let mask = 0;
    previous = units.map((unit, index) => {
      const wire = JSON.stringify(unit);
      if (wire === previous[index]) {
        mask |= 1 << index;
        units[index] = {uid: unit.uid};
      }
      return wire;
    });
    return mask;
  });
}
`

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
try {
  const result = vm.runInContext('encounter.simulate(request)', context, {timeout:20000});
  // The standalone JS contract checks run this bootstrap without the Go codec.
  if (typeof packBattleSnapshots === 'function') packBattleSnapshots(result);
  process.stdout.write(JSON.stringify(result));
} catch (err) {
  // Only the parent can see this diagnostic. Never forward an exception to logs.
  process.stdout.write(String(err?.message || '').slice(0, 160));
  process.exitCode = 65;
}`

var ErrGachaBattleBusy = errors.New("battle workers are busy")
var ErrGachaBattleUnavailable = errors.New("battle worker unavailable")

var ErrGachaBattleInput = errors.New("battle snapshot incompatible")

// Only classify explicit adapter validation failures as safe for worker reuse.
// Other exceptions may have interrupted a simulation and tainted the VM.
func battleScriptFailure(mode, message string) error {
	var reason string
	switch message {
	case "奇物模块选择无效", "奇物模块不可重复固有倾向":
		reason = "curio_slot"
	case "服务器阵位属性不匹配", "服务器原生属性须完整包含六人", "Campaign slot mismatch", "Invalid native formation":
		reason = "slot_mismatch"
	case "服务器属性越界", "服务器生命无效", "Invalid campaign stats", "Invalid server unit", "Invalid server encounter":
		reason = "invalid_stats"
	default:
		if strings.HasPrefix(message, "Script execution timed out") {
			return fmt.Errorf("%w: mode=%s reason=vm_timeout", ErrGachaBattleUnavailable, mode)
		}
		return fmt.Errorf("%w: mode=%s reason=script_error", ErrGachaBattleUnavailable, mode)
	}
	return fmt.Errorf("%w: mode=%s reason=%s", ErrGachaBattleInput, mode, reason)
}

func encodeGachaWorkerScripts(scripts []string) []byte {
	data, err := common.Marshal(scripts)
	if err != nil {
		panic(err)
	}
	return data
}

func invalidBattleReport(mode string) error {
	return fmt.Errorf("%w: mode=%s reason=report_invalid", ErrGachaBattleUnavailable, mode)
}

// At the worker boundary distinguish an explicit defeat from missing or null
// flags. Keep the stored receipt and client report format unchanged.
type battleWorkerReport struct {
	GachaBattleReport
	Won         *bool    `json:"win"`
	Timeout     *bool    `json:"timed_out"`
	ReusedSlots []uint16 `json:"reusedSlots"`
}

// Restore the full immutable replay before validation, storage or delivery.
// Never carry a snapshot between waves, formations or different unit IDs.
func (r *battleWorkerReport) restoreSnapshots() bool {
	if r.ReusedSlots == nil {
		return true
	}
	if len(r.ReusedSlots) != len(r.Events) {
		return false
	}
	for i, mask := range r.ReusedSlots {
		if mask == 0 {
			continue
		}
		event := &r.Events[i]
		if i == 0 || len(event.Units) > 2*GachaSquadLimit || mask>>len(event.Units) != 0 {
			return false
		}
		prev := &r.Events[i-1]
		if event.Wave != prev.Wave || len(event.Units) != len(prev.Units) {
			return false
		}
		for j, u := range event.Units {
			if mask&(1<<j) != 0 {
				if u.UID == "" || u.UID != prev.Units[j].UID {
					return false
				}
				event.Units[j] = prev.Units[j]
			}
		}
	}
	r.ReusedSlots = nil
	return true
}

func (r *battleWorkerReport) valid(allies, waves, minRounds, maxRounds int) bool {
	if r.Won == nil || r.Timeout == nil || !r.restoreSnapshots() {
		return false
	}
	r.Win, r.TimedOut = *r.Won, *r.Timeout
	return r.GachaBattleReport.validBattleResult(allies, waves, minRounds, maxRounds)
}

func (r *GachaBattleReport) validBattleResult(allies, waves, minRounds, maxRounds int) bool {
	return r != nil && r.Version == 2 && r.Rounds >= minRounds && r.Rounds <= maxRounds &&
		len(r.Allies) == allies && len(r.Waves) == waves && len(r.Events) > 0 && r.Events[0].Kind != "" &&
		r.TotalN == allies && r.AliveN >= 0 && r.AliveN <= allies && (!r.Win || (!r.TimedOut && r.AliveN > 0))
}

// Tower and migration share the single-wave, six-opponent adapter.
func runEncounterReport(mode string, request any, allies int) (*GachaBattleReport, error) {
	var report battleWorkerReport
	_, err := runGachaBattleWorker(mode, request, 25*time.Second, func(data []byte) bool {
		return common.Unmarshal(data, &report) == nil && report.valid(allies, 1, 1, 30) && len(report.Waves[0]) == 6
	})
	if err != nil {
		return nil, err
	}
	return &report.GachaBattleReport, nil
}

func runGachaBattleWorker(mode string, request any, timeout time.Duration, validate func([]byte) bool) ([]byte, error) {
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
		data, err := runGachaBattleWorkerOneshot(mode, body, timeout)
		if err == nil && !validate(data) {
			return nil, invalidBattleReport(mode)
		}
		return data, err
	}
	return getGachaBattlePool(cfg).run(mode, body, timeout, cfg, validate)
}

func runGachaBattleWorkerOneshot(mode string, body []byte, timeout time.Duration) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, "node", "--v8-pool-size=1", "--max-old-space-size=256", "-e", battleSnapshotEncoder+battleNodeBootstrap, mode)
	cmd.Stdin = io.MultiReader(strings.NewReader(`{"scripts":`), bytes.NewReader(gachaBattleScripts), strings.NewReader(`,"request":`), bytes.NewReader(body), strings.NewReader(`}`))
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("%w: mode=%s reason=worker_start", ErrGachaBattleUnavailable, mode)
	}
	const maxReport = gachaBattleMaxFrameBytes
	data, readErr := io.ReadAll(io.LimitReader(stdout, maxReport+1))
	if readErr != nil || len(data) > maxReport {
		cancel()
		_ = cmd.Wait()
		return nil, invalidBattleReport(mode)
	}
	if err := cmd.Wait(); err != nil {
		if ctx.Err() != nil {
			return nil, fmt.Errorf("%w: mode=%s reason=vm_timeout", ErrGachaBattleUnavailable, mode)
		}
		if cmd.ProcessState.ExitCode() == 65 {
			return nil, battleScriptFailure(mode, string(data))
		}
		return nil, fmt.Errorf("%w: mode=%s reason=worker_exit", ErrGachaBattleUnavailable, mode)
	}
	return data, nil
}

func battleEquipment(own *GachaOwnedGirl) (map[string]any, error) {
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
			if own.previousRankGrowth {
				x["previousRankGrowth"] = true
			}
			if own.previousEquipmentGrowth {
				x["previousGrowth"] = true
			}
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
		// A pending roll has no bonus. Preserve its index for level gates and
		// weights, and keep any existing bonus until a reroll is confirmed.
		modules := make([]any, len(i.Modules))
		for slot, key := range i.Modules {
			if key != "_" {
				modules[slot] = key
			}
		}
		row["curio"] = map[string]any{"template": i.Template, "quality": i.Quality, "level": i.Level, "rank": i.Rank, "modules": modules, "open": i.Open, "previousGrowth": own.previousEquipmentGrowth, "previousRankGrowth": own.previousRankGrowth}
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

// Both adapters need equipment by slot as well as in the native row.
// Project it once from the authoritative card, including legacy growth flags.
func battleRosterRows(units []*gachaCombatUnit) ([]any, map[string]any, error) {
	native := make([]any, len(units))
	equipment := make(map[string]any, len(units))
	for i, u := range units {
		if u == nil || u.runtimeOwn == nil || u.Slot != i {
			return nil, nil, ErrGachaTeam
		}
		row, err := u.runtimeRow()
		if err != nil {
			return nil, nil, err
		}
		native[i] = row
		equipment[fmt.Sprint(u.Slot)] = row["equipment"]
	}
	return native, equipment, nil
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
		equipment, err := battleEquipment(own)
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
	if b.logOnly {
		request["logOnly"] = true
	}
	_, err := runGachaBattleWorker("native", request, timeout, func(data []byte) bool {
		return b.acceptNativeReport(data, limit)
	})
	if err != nil {
		return nil, err
	}
	return b.report, nil
}

func (b *gachaCombat) acceptNativeReport(data []byte, limit int) bool {
	var result struct {
		Report battleWorkerReport `json:"report"`
		Final  []struct {
			UID   string              `json:"uid"`
			Wave  int                 `json:"wave"`
			MaxHP int                 `json:"maxHp"`
			State GachaBattleSnapshot `json:"state"`
			Carry map[string]any      `json:"carry"`
		} `json:"final"`
	}
	if common.Unmarshal(data, &result) != nil || !result.Report.valid(len(b.allies), len(b.waves), 0, limit) {
		return false
	}
	expected := len(b.allies)
	for i, team := range b.waves {
		if len(result.Report.Waves[i]) != len(team) {
			return false
		}
		expected += len(team)
	}
	if len(result.Final) != expected {
		return false
	}
	// Only apply carry state once every wave and combatant has been checked.
	targets := make([]*gachaCombatUnit, expected)
	seen := make(map[*gachaCombatUnit]bool, expected)
	var liveAllies, liveEnemies int
	for index, final := range result.Final {
		team := b.allies
		if final.Wave < -1 || final.Wave >= len(b.waves) {
			return false
		}
		if final.Wave >= 0 {
			team = b.waves[final.Wave]
		}
		i := slices.IndexFunc(team, func(u *gachaCombatUnit) bool { return u.UID == final.UID })
		// The source formation's temporary rage seal can hold up to 110 rage.
		if i < 0 || seen[team[i]] || final.State.UID != final.UID || final.MaxHP <= 0 || final.State.HP < 0 || final.State.HP > final.MaxHP || final.State.Alive != (final.State.HP > 0) || final.State.Rage < 0 || final.State.Rage > 110 {
			return false
		}
		if final.State.Alive {
			if final.Wave == -1 {
				liveAllies++
			} else {
				liveEnemies++
			}
		}
		seen[team[i]] = true
		targets[index] = team[i]
	}
	// A PvP limit must represent a completed last round with both sides
	// alive. Never turn a partial or inconsistent worker reply into a win.
	if b.pvp {
		r := result.Report
		stalemate := liveAllies > 0 && liveEnemies > 0
		if r.AliveN != liveAllies || r.Win != (liveAllies > 0 && liveEnemies == 0) ||
			r.TimedOut != stalemate || (stalemate && r.Rounds != limit) {
			return false
		}
	}
	for index, final := range result.Final {
		unit := targets[index]
		unit.GachaBattleSnapshot, unit.runtimeCarry = final.State, final.Carry
		// Temporary source statuses expire between bouts. Keep the report intact,
		// while carrying only rage within the account's persistent 100-point cap.
		unit.Rage = min(unit.Rage, gachaCatalog.Formula.RageMax)
		unit.MaxHP = final.MaxHP
	}
	*b.report = result.Report.GachaBattleReport
	b.rounds = result.Report.Rounds
	return true
}
