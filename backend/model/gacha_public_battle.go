package model

import "slices"

// Only transient presentation fields are carried across the HTTP boundary.
// A live animation has no equipment, native stats, branches or carry maps.
// Explicit replay reads use the same projection as live playback.
type publicBattle struct {
	Version    int                         `json:"version"`
	Win        bool                        `json:"win"`
	Stars      int                         `json:"stars"`
	Rounds     int                         `json:"rounds"`
	AliveN     int                         `json:"alive_n"`
	TotalN     int                         `json:"total_n"`
	DurationMS int                         `json:"duration_ms"`
	TimedOut   bool                        `json:"timed_out"`
	Stats      *GachaGuildWarReplayDetails `json:"stats"`
	Allies     []publicBattleUnit          `json:"allies,omitempty"`
	Waves      [][]publicBattleUnit        `json:"waves,omitempty"`
	Events     []publicEvent               `json:"events,omitempty"`
}

type publicBattleUnit struct {
	publicFrame
	Slot      int    `json:"slot"`
	Side      string `json:"side"`
	GirlID    string `json:"girlId"`
	Name      string `json:"name"`
	Img       string `json:"img"`
	Level     int    `json:"level"`
	Elem      string `json:"elem,omitempty"`
	MonsterID string `json:"monsterId,omitempty"`
	BossRole  string `json:"bossRole,omitempty"`
	Boss      bool   `json:"boss,omitempty"`
	AtkType   string `json:"atkType,omitempty"`
	MaxHP     int    `json:"maxHp"`
}
type publicEvent struct {
	FXContext          map[string]any      `json:"fxContext,omitempty"`
	FXFlags            map[string]any      `json:"fxFlags,omitempty"`
	FXRegistrations    []map[string]any    `json:"fxRegistrations,omitempty"`
	Seq                int                 `json:"seq"`
	Order              []string            `json:"order,omitempty"`
	Kind               string              `json:"kind"`
	Wave               int                 `json:"wave"`
	Round              int                 `json:"round"`
	Src                string              `json:"src"`
	Skill              bool                `json:"skill,omitempty"`
	SkillKey           string              `json:"skill_key,omitempty"`
	SkillName          string              `json:"skill_name,omitempty"`
	Skipped            bool                `json:"skipped,omitempty"`
	Variant            string              `json:"variant,omitempty"`
	Passive            bool                `json:"passive,omitempty"`
	Synergy            bool                `json:"synergy,omitempty"`
	Reason             string              `json:"reason,omitempty"`
	Waited             bool                `json:"waited,omitempty"`
	Targets            []GachaBattleTarget `json:"targets"`
	Units              []publicFrame       `json:"units"`
	DurationMS         int                 `json:"duration_ms"`
	Nightmare          map[string]any      `json:"nightmare,omitempty"`
	ConsumedNightmares []map[string]any    `json:"consumedNightmares,omitempty"`
	FXOutcomes         map[string]string   `json:"fxOutcomes,omitempty"`
	FXHeals            []string            `json:"fxHeals,omitempty"`
	FXMarked           []string            `json:"fxMarked,omitempty"`
}

// Timers, locations and labels drive effects. Never return the arbitrary
// source maps (they can also hold damage coefficients and stored unit stats).
func visualFields(v any, keys ...string) map[string]any {
	source, _ := v.(map[string]any)
	var out map[string]any
	for _, k := range keys {
		switch n := source[k].(type) {
		case int, float64, string, bool:
			if out == nil {
				out = make(map[string]any)
			}
			out[k] = n
		}
	}
	return out
}

func visualList(v any, keys ...string) []map[string]any {
	var out []map[string]any
	push := func(item any) {
		if m := visualFields(item, keys...); len(m) > 0 {
			out = append(out, m)
		}
	}
	switch list := v.(type) {
	case []any:
		for _, item := range list {
			push(item)
		}
	case []map[string]any:
		for _, item := range list {
			push(item)
		}
	}
	return out
}

func visualIDs(v any) []string {
	if ids, ok := v.([]string); ok {
		return slices.Clone(ids)
	}
	list, _ := v.([]any)
	var ids []string
	for _, value := range list {
		if id, ok := value.(string); ok {
			ids = append(ids, id)
		}
	}
	return ids
}

// Only expose the action director's selectors. In particular, summoned units,
// stored damage, skill coefficients and the unfiltered event stay server-side.
func visualAction(raw map[string]any) map[string]any {
	if len(raw) == 0 {
		return nil
	}
	out := visualFields(raw, "anchor", "banished", "beam04", "blade", "braced", "confused", "crane26",
		"delta", "echo", "encore", "grip", "intercept", "locked04", "lot04", "pierced", "recalled", "soulStrike",
		"swapped20", "whaleCount", "whaleBite", "whaleSummon", "taut", "dry", "shells", "alone", "asleep", "doorClosed")
	if out == nil {
		out = map[string]any{}
	}
	for key, fields := range map[string][]string{
		"rift23": {"form"}, "veil24": {"form"}, "summon26": {"type", "owner"},
		"river": {"drops", "weapon", "dragon", "souls", "center", "storm", "overflow"},
	} {
		if m := visualFields(raw[key], fields...); m != nil {
			out[key] = m
		}
	}
	if legion, ok := raw["legion27"].(map[string]any); ok {
		m := visualFields(legion, "carp", "drops")
		if m == nil {
			m = map[string]any{}
		}
		if ids := visualIDs(legion["locked"]); len(ids) > 0 {
			m["locked"] = ids
		}
		out["legion27"] = m
	}
	switch cracks := raw["cracks"].(type) {
	case []any:
		counts := make([]int, len(cracks))
		for i, value := range cracks {
			if n, ok := value.(float64); ok {
				counts[i] = int(n)
			}
		}
		out["cracks"] = counts
	case map[string]any:
		out["cracks"] = visualFields(cracks, "a0", "a1", "a2", "a3", "a4", "a5", "e0", "e1", "e2", "e3", "e4", "e5")
	}
	if ids := visualIDs(raw["monsterTargets"]); len(ids) > 0 {
		out["monsterTargets"] = ids
	}
	if rows := visualList(raw["swapped"], "uid", "from", "to"); len(rows) > 0 {
		out["swapped"] = rows
	}
	if cues := visualList(raw["monsterCues"], "kind", "src", "target", "skill", "uid", "status", "owner", "damage",
		"absorbed", "x", "y", "turns", "counter", "reflection", "object", "dodged", "forced", "swap", "field",
		"side", "reason", "indirect"); len(cues) > 0 {
		out["monsterCues"] = cues
	}
	return out
}

func visualState(raw map[string]any) map[string]any {
	if len(raw) == 0 {
		return nil
	}
	view := visualFields(raw, "sleepT", "drowsy", "controlProtection", "controlImmune", "dreamMarks", "dream")
	add := func(key string, value any) {
		if view == nil {
			view = make(map[string]any)
		}
		view[key] = value
	}
	if beasts := visualList(raw["nightmares"], "id", "flankSlot", "form", "target", "expiresRound"); len(beasts) > 0 {
		add("nightmares", beasts)
	}
	if spec, ok := raw["s"].(map[string]any); ok {
		out := map[string]any{}
		if orb := visualFields(spec["orb"], "flankSlot"); orb != nil {
			out["orb"] = orb
		}
		if link := visualFields(spec["link"], "target"); link != nil {
			out["link"] = link
		}
		if len(out) > 0 {
			add("s", out)
		}
	}
	if company, ok := raw["company"].(map[string]any); ok {
		var labels []string
		switch list := company["labels"].(type) {
		case []string:
			labels = list
		case []any:
			for _, v := range list {
				if label, ok := v.(string); ok {
					labels = append(labels, label)
				}
			}
		}
		if len(labels) > 0 {
			add("company", map[string]any{"labels": labels})
		}
	}
	if formation, ok := raw["formation"].(map[string]any); ok {
		out := visualFields(formation, "aim", "beat", "bet", "castRound", "exchange", "setupUntil", "banishUntil", "vigilSoul", "rotate")
		if out == nil {
			out = map[string]any{}
		}
		if marks := visualList(formation["marks"], "key", "owner", "born", "end"); len(marks) > 0 {
			out["marks"] = marks
		}
		if pet := visualFields(formation["riftCompanion"], "type", "end"); pet != nil {
			// The client needs an alive flag, never the companion's absolute HP.
			rawPet, _ := formation["riftCompanion"].(map[string]any)
			hp, _ := rawPet["hp"].(float64)
			pet["alive"] = hp > 0
			out["riftCompanion"] = pet
		}
		if vine, ok := formation["vine"].(map[string]any); ok {
			out["vine"] = map[string]any{"ids": visualIDs(vine["ids"])}
		}
		for _, key := range []string{"beat", "bet", "rotate"} {
			if m := visualFields(formation[key], "striker", "target", "round"); m != nil {
				out[key] = m
			}
		}
		if copy := visualFields(formation["copy"], "id", "name", "owner", "round"); copy != nil {
			out["copy"] = copy
		}
		if res := visualFields(formation["resources"], "丝响", "供养", "刺印", "夺息池", "怒库", "热量", "瞄准", "药剂", "药材", "蓄势", "血棘", "血誓", "过劳"); res != nil {
			out["resources"] = res
		}
		if len(out) > 0 {
			add("formation", out)
		}
	}
	return view
}

type publicFrame struct {
	UID           string               `json:"uid"`
	Position      *int                 `json:"position,omitempty"`
	Identity      map[string]any       `json:"identity,omitempty"`
	HP            int                  `json:"hp"`
	Rage          int                  `json:"rage"`
	Shield        int                  `json:"shield"`
	Alive         bool                 `json:"alive"`
	Slow          int                  `json:"slow,omitempty"`
	SlowT         int                  `json:"slowT,omitempty"`
	StunT         int                  `json:"stunT,omitempty"`
	SilenceT      int                  `json:"silenceT,omitempty"`
	Taunt         int                  `json:"taunt,omitempty"`
	DefBreak      int                  `json:"defBreak,omitempty"`
	DefBreakT     int                  `json:"defBreakT,omitempty"`
	AtkUp         int                  `json:"atkUp,omitempty"`
	AtkUpT        int                  `json:"atkUpT,omitempty"`
	DefUp         int                  `json:"defUp,omitempty"`
	DefUpT        int                  `json:"defUpT,omitempty"`
	Extra         bool                 `json:"extra,omitempty"`
	DotT          int                  `json:"dotT,omitempty"`
	PoisonLayers  int                  `json:"poison_layers,omitempty"`
	ReflectT      int                  `json:"reflectT,omitempty"`
	HealCutT      int                  `json:"healCutT,omitempty"`
	ShieldCutT    int                  `json:"shieldCutT,omitempty"`
	CounterCutT   int                  `json:"counterCutT,omitempty"`
	MonsterStates []GachaMonsterStatus `json:"monsterStates,omitempty"`
	Joinery       *GachaJoineryState   `json:"joinery,omitempty"`
	PulseCount    int                  `json:"pulse_count,omitempty"`
	Marked        bool                 `json:"marked,omitempty"`
	CombatState   map[string]any       `json:"combatState,omitempty"`
}

func displayFrame(u *GachaBattleSnapshot) publicFrame {
	f := publicFrame{
		UID: u.UID, Position: u.Position, HP: u.HP, Rage: u.Rage, Shield: u.Shield, Alive: u.Alive,
		Slow: u.Slow, SlowT: u.SlowT, StunT: u.StunT, SilenceT: u.SilenceT, Taunt: u.Taunt,
		DefBreak: u.DefBreak, DefBreakT: u.DefBreakT, AtkUp: u.AtkUp, AtkUpT: u.AtkUpT, DefUp: u.DefUp, DefUpT: u.DefUpT,
		Extra: u.Extra, DotT: u.DotT, PoisonLayers: u.PoisonLayers, ReflectT: u.ReflectT, HealCutT: u.HealCutT,
		ShieldCutT: u.ShieldCutT, CounterCutT: u.CounterCutT, MonsterStates: u.MonsterStates,
	}
	if j := u.Joinery; j != nil {
		f.PulseCount, f.Marked = len(j.Pulses), j.Mark != nil
		f.Joinery = &GachaJoineryState{Peg: j.Peg, Cooldown: j.Cooldown, Guard: j.Guard, FieldUntil: j.FieldUntil, Bound: j.Bound, Confused: j.Confused, Nullify: j.Nullify,
			Suppressed: j.Suppressed, Heavy: j.Heavy, HealBlock: j.HealBlock, Invulnerable: j.Invulnerable}
	}
	for k, v := range u.Identity {
		switch k {
		case "name", "girlId", "img", "elem", "bellPhase", "maxHp":
			switch v.(type) {
			case string, float64, int:
				if f.Identity == nil {
					f.Identity = make(map[string]any)
				}
				f.Identity[k] = v
			}
		}
	}
	f.CombatState = visualState(u.CombatState)
	return f
}

func displayUnits(team []GachaBattleUnit) []publicBattleUnit {
	out := make([]publicBattleUnit, len(team))
	for i := range team {
		u := &team[i]
		out[i] = publicBattleUnit{publicFrame: displayFrame(&u.GachaBattleSnapshot), Slot: u.Slot, Side: u.Side,
			GirlID: u.GirlID, Name: u.Name, Img: u.Img, Level: u.Level, Elem: u.Elem, MonsterID: u.MonsterID,
			BossRole: u.BossRole, Boss: u.Boss, AtkType: u.AtkType, MaxHP: u.MaxHP}
	}
	return out
}
func displayBattle(r *GachaBattleReport, live bool) *publicBattle {
	if r == nil {
		return nil
	}
	v := &publicBattle{Version: r.Version, Win: r.Win, Stars: r.Stars, Rounds: r.Rounds, AliveN: r.AliveN,
		TotalN: r.TotalN, DurationMS: r.DurationMS, TimedOut: r.TimedOut, Stats: guildWarCombatStats(r)}
	if !live {
		return v
	}
	v.Allies = displayUnits(r.Allies)
	v.Waves = make([][]publicBattleUnit, len(r.Waves))
	for i := range r.Waves {
		v.Waves[i] = displayUnits(r.Waves[i])
	}
	v.Events = make([]publicEvent, len(r.Events))
	for i := range r.Events {
		e := &r.Events[i]
		frames := make([]publicFrame, len(e.Units))
		for j := range e.Units {
			frames[j] = displayFrame(&e.Units[j])
		}
		v.Events[i] = publicEvent{Seq: e.Seq, Order: e.Order, Kind: e.Kind, Wave: e.Wave, Round: e.Round, Src: e.Src,
			FXContext:       visualAction(e.FXContext),
			FXRegistrations: visualList(e.FXRegistrations, "kind", "uid", "column"),
			FXFlags: visualFields(e.FXFlags, "bound", "breach", "charged", "collapse", "connected", "control", "core", "frostOutcome",
				"guard", "marked", "orb", "paired", "press", "release", "spools", "stamina", "suppressed", "wager", "weighted", "wet", "window"),
			Skill: e.Skill, SkillKey: e.SkillKey, SkillName: e.SkillName, Skipped: e.Skipped, Variant: e.Variant,
			Passive: e.Passive, Synergy: e.Synergy, Waited: e.Waited, Reason: e.Reason, Targets: e.Targets, Units: frames, DurationMS: e.DurationMS,
			Nightmare:          visualFields(e.Nightmare, "id", "flankSlot", "form", "target", "expiresRound"),
			ConsumedNightmares: visualList(e.ConsumedNightmares, "id", "flankSlot", "form", "target", "expiresRound"),
			FXOutcomes:         e.FXOutcomes, FXHeals: e.FXHeals, FXMarked: e.FXMarked}
	}
	return v
}

// A peer may appear on either side (including a borrowed ally). Preserve
// actual hit statistics, but express the bars only as percentages. Transform
// a fresh view, never the report or any shared target/part slices.
func displayPeerBattle(r *GachaBattleReport, live bool) *publicBattle {
	v := displayBattle(r, live)
	if v == nil || !live {
		return v
	}
	scale := func(f *publicFrame, maximum int) {
		if m := f.Identity; m != nil {
			switch n := m["maxHp"].(type) {
			case float64:
				maximum = int(n)
			case int:
				maximum = n
			}
			delete(m, "maxHp")
		}
		f.HP = healthPercent(f.HP, maximum)
		f.Shield = healthPercent(f.Shield, maximum)
	}
	maxima := map[string]int{}
	team := func(rows []publicBattleUnit) {
		for i := range rows {
			u := &rows[i]
			maxima[u.UID] = u.MaxHP
			scale(&u.publicFrame, u.MaxHP)
			u.MaxHP = 100
		}
	}
	team(v.Allies)
	for _, w := range v.Waves {
		team(w)
	}
	wave := -1
	for i := range v.Events {
		e := &v.Events[i]
		if wave != e.Wave && e.Wave >= 0 && e.Wave < len(r.Waves) {
			wave = e.Wave
			for _, u := range r.Waves[wave] {
				maxima[u.UID] = u.MaxHP
			}
		}
		for j := range e.Units {
			f := &e.Units[j]
			scale(f, maxima[f.UID])
		}
		e.Targets = peerTargets(e.Targets)
	}
	return v
}

func peerTargets(rows []GachaBattleTarget) []GachaBattleTarget {
	out := rows
	copied := false
	for i, h := range rows {
		if h.HPSet == 0 && len(h.Parts) == 0 {
			continue
		}
		if !copied {
			out = slices.Clone(rows)
			copied = true
		}
		out[i].HPSet = 0
		out[i].Parts = peerTargets(h.Parts)
	}
	return out
}
