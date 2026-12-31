package model

import (
	cryptorand "crypto/rand"
	"encoding/binary"
	"math"
	"slices"

	"github.com/QuantumNous/new-api/common"
)

type GachaWorldBossReplayAlly struct {
	UID    string `json:"uid"`
	GirlID string `json:"girl_id"`
	Name   string `json:"name"`
	Rarity string `json:"rarity"`
	Elem   string `json:"elem"`
	Role   string `json:"role"`
	Img    string `json:"img"`
	Slot   int    `json:"slot"`
	Level  int    `json:"level"`
	Star   int    `json:"star"`
	MaxHP  int    `json:"max_hp"`
	Damage int64  `json:"damage"`
	Rage   int    `json:"rage"`
}

type GachaWorldBossReplayWing struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	MaxHP         int64  `json:"max_hp"`
	HP            int64  `json:"hp"`
	RespawnRounds int    `json:"respawn_rounds"`
}

type GachaWorldBossReplayBoss struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Phase         int    `json:"phase"`
	PhaseName     string `json:"phase_name"`
	Level         int    `json:"level"`
	ServerMaxHP   int64  `json:"server_max_hp"`
	ServerStartHP int64  `json:"server_start_hp"`
	ServerEndHP   int64  `json:"server_end_hp"`
	MaxToughness  int    `json:"max_toughness"`
	OverloadCap   int    `json:"overload_cap"`
	FrenzyActive  bool   `json:"frenzy_active"`
}

type GachaWorldBossEvent struct {
	TeamHP        map[string]int `json:"team_hp"`
	Type          string         `json:"type"`
	Round         int            `json:"round"`
	Actor         string         `json:"actor,omitempty"`
	ActorName     string         `json:"actor_name,omitempty"`
	Target        string         `json:"target,omitempty"`
	Targets       []string       `json:"targets,omitempty"`
	Skill         string         `json:"skill,omitempty"`
	Elem          string         `json:"elem,omitempty"`
	Ult           bool           `json:"ult,omitempty"`
	Crit          bool           `json:"crit,omitempty"`
	Damage        int64          `json:"damage,omitempty"`
	Heal          int            `json:"heal,omitempty"`
	Shield        int            `json:"shield,omitempty"`
	Hits          int            `json:"hits,omitempty"`
	TotalDamage   int64          `json:"total_damage,omitempty"`
	BossToughness int            `json:"boss_toughness"`
	BossMaxTough  int            `json:"boss_max_tough,omitempty"`
	BossRage      int            `json:"boss_rage,omitempty"`
	Overload      int            `json:"overload,omitempty"`
	Phase         int            `json:"phase,omitempty"`
	LeftWingHP    int64          `json:"left_wing_hp"`
	RightWingHP   int64          `json:"right_wing_hp"`
	BrokenRounds  int            `json:"broken_rounds,omitempty"`
	Enraged       bool           `json:"enraged,omitempty"`
	GazeTarget    string         `json:"gaze_target,omitempty"`
	AllyHP        int            `json:"ally_hp"`
	AllyMaxHP     int            `json:"ally_max_hp,omitempty"`
	AllyShield    int            `json:"ally_shield,omitempty"`
	AllyRage      int            `json:"ally_rage,omitempty"`
	Erosion       int            `json:"erosion,omitempty"`
	Note          string         `json:"note,omitempty"`
}

type GachaWorldBossReplay struct {
	Order        []string                    `json:"order,omitempty"`
	Stats        *GachaGuildWarReplayDetails `json:"stats,omitempty"`
	Practice     bool                        `json:"practice"`
	Phantom      bool                        `json:"phantom"`
	MaxRounds    int                         `json:"max_rounds"`
	RoundsPlayed int                         `json:"rounds_played"`
	TotalDamage  int64                       `json:"total_damage"`
	PeakHit      int64                       `json:"peak_hit"`
	BreakCount   int                         `json:"break_count"`
	WingBreaks   int                         `json:"wing_breaks"`
	Enraged      bool                        `json:"enraged"`
	KillingBlow  bool                        `json:"killing_blow"`
	FrenzyActive bool                        `json:"frenzy_active"`
	Boss         GachaWorldBossReplayBoss    `json:"boss"`
	Wings        []GachaWorldBossReplayWing  `json:"wings"`
	Allies       []GachaWorldBossReplayAlly  `json:"allies"`
	Events       []GachaWorldBossEvent       `json:"events"`
}

func wbPhaseForPercent(pct float64) GachaWorldBossPhaseCfg {
	phases := gachaWorldBossCfg.Boss.Phases
	for _, p := range phases {
		if pct <= p.HpThresholdMax && pct >= p.HpThresholdMin {
			return p
		}
	}
	if len(phases) > 0 {
		return phases[len(phases)-1]
	}
	return GachaWorldBossPhaseCfg{Phase: 1, Name: "镇海星骸 · 烬穹", AtkM: 2.85, DefM: 2.65, Spd: 188, CritRate: 0.28, CritDmg: 1.85, Toughness: 24}
}

// Both sides see the same phase stats regardless of squad size and investment.
// The private health pool is only a combat target. Shared HP is debited once,
// after validating the complete encounter, even on the killing blow.
func worldBossTarget(level int, phase GachaWorldBossPhaseCfg) (GachaBattleUnit, int64) {
	cfg := gachaWorldBossCfg.Boss
	scale := 1 + .11*float64(level-1)
	atk := int(math.Round(180 * phase.AtkM * scale))
	def := int(math.Round(120 * phase.DefM * scale))
	const health = 1_000_000_000
	return GachaBattleUnit{
		GachaBattleSnapshot: GachaBattleSnapshot{UID: "boss", HP: health, Alive: true, Rage: 25},
		Slot:                1, Side: "enemy", Name: cfg.Name, AtkType: cfg.AtkType, Elem: cfg.Elem, Boss: true,
		Level: 30 + 5*(level-1), MaxHP: health, Atk: atk, SpAtk: atk, Def: def, SpDef: def,
		Spd: phase.Spd, CR: int(math.Round(phase.CritRate * 100)), CD: int(math.Round((phase.CritDmg - 1) * 100)),
	}, int64(math.Round(67500 * scale))
}

func simulateGachaWorldBoss(state *GachaGameState, squad []string, level int, serverStartHP, serverMaxHP int64, practice, phantom bool) (*GachaWorldBossReplay, error) {
	cfg := gachaWorldBossCfg.Boss
	if state == nil || len(squad) == 0 || len(squad) > GachaSquadLimit {
		return nil, ErrGachaTeam
	}
	if serverMaxHP <= 0 || serverStartHP < 0 || serverStartHP > serverMaxHP || len(cfg.Parts) != 2 || level < 1 || level > cfg.DynamicTierScaling.MaxLevel {
		return nil, ErrGachaWorldBoss
	}
	clone := *state
	clone.Squad = slices.Clone(squad)
	units, err := gachaSquadUnits(&clone, "ally", "wb-a")
	if err != nil {
		return nil, err
	}
	// Preserve the raid opening bonus and respect the common rage cap.
	for _, u := range units {
		u.Rage = min(100, u.Rage+50)
	}
	rows, _, err := battleRosterRows(units)
	if err != nil {
		return nil, err
	}
	pct := float64(serverStartHP) * 100 / float64(serverMaxHP)
	if phantom {
		pct = 100
	}
	phase := wbPhaseForPercent(pct)
	frenzy := !phantom && pct <= float64(cfg.FrenzyHpPercent)
	boss, wingHP := worldBossTarget(level, phase)
	var seed [4]byte
	if _, err := cryptorand.Read(seed[:]); err != nil {
		return nil, err
	}
	request := map[string]any{
		"allies": rows, "waves": [][]map[string]any{{{"unit": boss}}},
		"roundLimit": cfg.MaxRounds, "seed": binary.LittleEndian.Uint32(seed[:]), "logOnly": true,
		"worldBoss": map[string]any{"config": cfg, "phase": phase, "wingHP": wingHP, "frenzy": frenzy},
	}
	var output struct {
		Report battleWorkerReport    `json:"report"`
		Events []GachaWorldBossEvent `json:"worldEvents"`
	}
	var stats *GachaGuildWarReplayDetails
	_, err = runGachaBattleWorker("native", request, 0, func(data []byte) bool {
		if common.Unmarshal(data, &output) != nil || !output.Report.valid(len(units), 1, 1, cfg.MaxRounds) {
			return false
		}
		report := &output.Report.GachaBattleReport
		if len(report.Waves[0]) != 1 || report.Waves[0][0].UID != boss.UID || len(output.Events) == 0 {
			return false
		}
		for i, u := range units {
			if report.Allies[i].UID != u.UID || report.Allies[i].GirlID != u.GirlID {
				return false
			}
		}
		stats = guildWarCombatStats(report)
		if len(stats.Cards[0]) != len(units) || len(stats.Cards[1]) != 1 {
			return false
		}
		// Score comes from the same hits as the bars, including unattributed
		// periodic effects. Never use the animation's running total as a score.
		total := stats.Unattributed[0]
		for _, card := range stats.Cards[0] {
			total += card.Damage
		}
		if total < 0 || total > int64(boss.MaxHP) || total != stats.Cards[1][0].Taken+stats.Cards[1][0].Absorbed {
			return false
		}
		var last int64
		for _, ev := range output.Events {
			if ev.Type == "" || ev.Round < 0 || ev.Round > report.Rounds || ev.TotalDamage < last || ev.TotalDamage > total || len(ev.TeamHP) != len(units) {
				return false
			}
			last = ev.TotalDamage
		}
		return last == total
	})
	if err != nil {
		return nil, err
	}
	replay := &GachaWorldBossReplay{
		Practice: practice, Phantom: phantom, MaxRounds: cfg.MaxRounds, RoundsPlayed: output.Report.Rounds,
		Stats: stats, TotalDamage: stats.Cards[1][0].Taken + stats.Cards[1][0].Absorbed,
		FrenzyActive: frenzy, Events: output.Events,
		Boss: GachaWorldBossReplayBoss{ID: cfg.ID, Name: cfg.Name, Phase: phase.Phase, PhaseName: phase.Name, Level: level,
			ServerMaxHP: serverMaxHP, ServerStartHP: serverStartHP, ServerEndHP: serverStartHP, MaxToughness: phase.Toughness,
			OverloadCap: cfg.SpecialMechanics.StarDevourOverload.HitThreshold, FrenzyActive: frenzy},
	}
	if !practice && !phantom {
		replay.Boss.ServerEndHP = max(int64(0), serverStartHP-replay.TotalDamage)
	}
	for _, part := range cfg.Parts {
		replay.Wings = append(replay.Wings, GachaWorldBossReplayWing{ID: part.ID, Name: part.Name, MaxHP: wingHP, HP: wingHP, RespawnRounds: part.RespawnRounds})
	}
	for i, u := range units {
		replay.Allies = append(replay.Allies, GachaWorldBossReplayAlly{
			UID: u.UID, GirlID: u.GirlID, Name: u.Name, Rarity: u.girl.Rarity, Elem: u.Elem, Role: u.girl.Role, Img: u.girl.Img,
			Slot: u.Slot, Rage: u.Rage, Level: u.Level, Star: max(1, u.runtimeOwn.Star), MaxHP: u.MaxHP, Damage: stats.Cards[0][i].Damage,
		})
	}
	for _, ev := range output.Events {
		switch ev.Type {
		case "boss_break":
			replay.BreakCount++
		case "wing_break":
			replay.WingBreaks++
		case "boss_enrage":
			replay.Enraged = true
		}
	}
	for _, ev := range output.Report.Events {
		if ev.Kind == "round" && len(replay.Order) == 0 {
			replay.Order = slices.Clone(ev.Order)
		}
		for _, t := range ev.Targets {
			if t.UID == boss.UID && !t.Cost {
				replay.PeakHit = max(replay.PeakHit, int64(t.Damage+t.Absorbed))
			}
			if ev.Src == boss.UID {
				replay.PeakHit = max(replay.PeakHit, int64(t.Reflected))
			}
		}
	}
	return replay, nil
}
