package model

import "slices"

// These projections are output-only. Never use them as the source of a lock,
// a battle, a receipt or a persisted save. Embedded fields are shadowed by
// the narrower JSON fields below, including when their value is nil.
type publicRosterCard struct {
	Level int `json:"level"`
	Star  int `json:"star"`
}

type publicDefense struct {
	Squad []string                    `json:"squad"`
	Girls map[string]publicRosterCard `json:"girls"`
}

func displayDefense(d *GachaAdventureDefense) *publicDefense {
	if d == nil {
		return nil
	}
	out := &publicDefense{Squad: d.Squad, Girls: make(map[string]publicRosterCard, len(d.Squad))}
	for _, id := range d.Squad {
		if g := d.Girls[id]; g != nil {
			out.Girls[id] = publicRosterCard{Level: g.Level, Star: g.Star}
		}
	}
	return out
}

type publicGuard struct {
	ID       int            `json:"id,omitempty"`
	Practice bool           `json:"practice,omitempty"`
	Rank     int            `json:"rank"`
	Name     string         `json:"name"`
	Power    int            `json:"power"`
	Defense  *publicDefense `json:"defense"`
}
type publicHealth struct {
	HP    int `json:"hp"`
	MaxHP int `json:"max_hp"`
	Rage  int `json:"rage"`
}

func displayHealth(h map[string]GachaAdventureHealth) map[string]publicHealth {
	out := make(map[string]publicHealth, len(h))
	for id, v := range h {
		out[id] = publicHealth{healthPercent(v.HP, v.MaxHP), 100, v.Rage}
	}
	return out
}
func healthPercent(hp, maximum int) int {
	if hp <= 0 || maximum <= 0 {
		return 0
	}
	return min(100, 1+int((100*int64(hp)-1)/int64(maximum)))
}

type publicAdventure struct {
	*GachaAdventureDay
	Opponents []publicGuard           `json:"opponents,omitempty"`
	Crew      map[string]publicHealth `json:"crew,omitempty"`
	Enemy     map[string]publicHealth `json:"enemy,omitempty"`
}
type publicDay struct {
	GachaGameDaily
	Adventure *publicAdventure `json:"adventure,omitempty"`
}
type publicLease struct {
	Day         string `json:"day"`
	ContractDay string `json:"contract_day"`
	Revision    int    `json:"revision"`
	FriendID    int    `json:"friend_id"`
	GirlID      string `json:"girl_id"`
	LevelCap    int    `json:"level_cap"`
}
type publicFriends struct {
	*GachaFriendState
	Lease *publicLease `json:"lease,omitempty"`
}
type publicTower struct {
	*GachaTowerState
	Locked *publicDefense `json:"locked,omitempty"`
}
type publicWings struct {
	*GachaDualWings
	Teams []*publicDefense `json:"teams,omitempty"`
}
type publicProgression struct {
	*GachaProgressionState
	DualWings *publicWings `json:"dual_wings,omitempty"`
}
type publicSave struct {
	*GachaGameState
	Daily       publicDay          `json:"daily"`
	Friends     *publicFriends     `json:"friends,omitempty"`
	Tower       *publicTower       `json:"tower,omitempty"`
	Progression *publicProgression `json:"progression,omitempty"`
}

func displaySave(s *GachaGameState) *publicSave {
	if s == nil {
		return nil
	}
	v := &publicSave{GachaGameState: s, Daily: publicDay{GachaGameDaily: s.Daily}}
	if day := s.Daily.Adventure; day != nil {
		d := &publicAdventure{GachaAdventureDay: day, Crew: displayHealth(day.Crew), Enemy: displayHealth(day.Enemy), Opponents: make([]publicGuard, 0, len(day.Opponents))}
		for i := range day.Opponents {
			g := &day.Opponents[i]
			d.Opponents = append(d.Opponents, publicGuard{g.ID, g.Practice, g.Rank, g.Name, g.Power, displayDefense(&g.Defense)})
		}
		v.Daily.Adventure = d
	}
	if f := s.Friends; f != nil {
		v.Friends = &publicFriends{GachaFriendState: f}
		if b := f.Lease; b != nil {
			v.Friends.Lease = &publicLease{b.Day, b.ContractDay, b.Revision, b.FriendID, b.GirlID, b.LevelCap}
		}
	}
	if t := s.Tower; t != nil {
		v.Tower = &publicTower{t, displayDefense(t.Locked)}
	}
	if p := s.Progression; p != nil {
		v.Progression = &publicProgression{GachaProgressionState: p}
		if w := p.DualWings; w != nil {
			teams := make([]*publicDefense, len(w.Teams))
			for i := range w.Teams {
				teams[i] = displayDefense(&w.Teams[i])
			}
			v.Progression.DualWings = &publicWings{w, teams}
		}
	}
	return v
}

type publicRun struct {
	*GachaRunResult
	OwnSquadOnly bool          `json:"own_squad_only,omitempty"`
	Save         *publicSave   `json:"save,omitempty"`
	Result       *publicBattle `json:"result"`
}

func displayRun(r *GachaRunResult, includeSave bool) *publicRun {
	if r == nil {
		return nil
	}
	// A patch or recovered receipt may have no lease in its current save.
	// Only the server's original run snapshot establishes an all-owned squad.
	project := displayPeerBattle
	if r.OwnSquadOnly {
		project = displayBattle
	}
	v := &publicRun{GachaRunResult: r, Result: project(r.Result, true)}
	if includeSave {
		v.Save = displaySave(r.Save)
	}
	return v
}

type publicArena struct {
	*GachaArenaResult
	Report *publicBattle `json:"report"`
}
type publicRoom struct {
	*GachaArenaRoomView
	Match *publicArena `json:"match,omitempty"`
}
type publicQueue struct {
	*GachaArenaQueueView
	Match *publicArena `json:"match,omitempty"`
}
type publicLadder struct {
	*GachaLadderResult
	Report *publicBattle `json:"report"`
}
type publicActivity struct {
	*GachaActivityBattle
	Report *publicBattle `json:"report"`
}
type publicGuildBattle struct {
	*GachaGuildBattleResult
	Report *publicBattle `json:"report"`
}
type publicWorldBossView struct {
	*GachaWorldBossView
	Save *publicSave `json:"save,omitempty"`
}
type publicWorldBossResult struct {
	*GachaWorldBossResult
	View *publicWorldBossView `json:"view,omitempty"`
}
type publicAdventureResult struct {
	*GachaAdventureReceipt
	Report *publicBattle `json:"report,omitempty"`
}
type publicAction struct {
	*GachaActionResult
	Save        *publicSave            `json:"save,omitempty"`
	Adventure   *publicAdventureResult `json:"adventure,omitempty"`
	Activity    *publicActivity        `json:"activity_battle,omitempty"`
	Practice    []*publicBattle        `json:"practice,omitempty"`
	GuildBattle *publicGuildBattle     `json:"guild_battle,omitempty"`
	WorldBoss   *publicWorldBossResult `json:"world_boss,omitempty"`
	Arena       *publicArena           `json:"arena,omitempty"`
	Queue       *publicQueue           `json:"queue,omitempty"`
	Room        *publicRoom            `json:"room,omitempty"`
	Ladder      *publicLadder          `json:"ladder,omitempty"`
}

func displayArena(m *GachaArenaResult, live bool) *publicArena {
	if m == nil {
		return nil
	}
	return &publicArena{m, displayPeerBattle(m.Report, live)}
}
func displayQueue(q *GachaArenaQueueView) *publicQueue {
	if q == nil {
		return nil
	}
	return &publicQueue{q, displayArena(q.Match, false)}
}
func displayRoom(r *GachaArenaRoomView) *publicRoom {
	if r == nil {
		return nil
	}
	return &publicRoom{r, displayArena(r.Match, false)}
}
func displayWorldBossView(v *GachaWorldBossView, includeSave bool) *publicWorldBossView {
	if v == nil {
		return nil
	}
	view := &publicWorldBossView{GachaWorldBossView: v}
	if includeSave {
		view.Save = displaySave(v.Save)
	}
	return view
}
func displayWorldBossResult(r *GachaWorldBossResult, includeSave bool) *publicWorldBossResult {
	if r == nil {
		return nil
	}
	return &publicWorldBossResult{GachaWorldBossResult: r, View: displayWorldBossView(r.View, includeSave)}
}

// GachaActionPlayerView omits live guild animation frames for batch settlement.
// This preference is only used after the authoritative action has completed.
func GachaActionPlayerView(r *GachaActionResult, guildStatsOnly bool) *publicAction {
	if r == nil {
		return nil
	}
	// The authoritative save or patch already travels in the outer envelope.
	v := &publicAction{GachaActionResult: r, Save: displaySave(r.Save), WorldBoss: displayWorldBossResult(r.WorldBoss, false), Arena: displayArena(r.Arena, true), Queue: displayQueue(r.Queue), Room: displayRoom(r.Room)}
	if a := r.Adventure; a != nil {
		v.Adventure = &publicAdventureResult{a, displayPeerBattle(a.Report, true)}
	}
	if a := r.ActivityBattle; a != nil {
		project := displayBattle
		if a.Mode == "dual" || a.Mode == "bounty" || a.Mode == "guildwar" {
			project = displayPeerBattle
		}
		v.Activity = &publicActivity{a, project(a.Report, true)}
	}
	if g := r.GuildBattle; g != nil {
		v.GuildBattle = &publicGuildBattle{g, displayBattle(g.Report, !guildStatsOnly)}
	}
	if l := r.Ladder; l != nil {
		v.Ladder = &publicLadder{l, displayPeerBattle(l.Report, true)}
	}
	// Seven-day receipts also carry
	// the same fight under activity_battle, including on a stored retry.
	if v.Activity == nil || v.Activity.Mode != "seven_day" || v.Activity.Report == nil {
		for _, p := range r.Practice {
			v.Practice = append(v.Practice, displayBattle(p, true))
		}
	}
	return v
}

// GachaPlayerView is the HTTP boundary for saves, confirmations and history.
// Explicit replay requests include visual frames. Lobby polls stay compact.
func GachaPlayerView(data any) any {
	switch d := data.(type) {
	case *GachaProfile:
		return struct {
			*GachaProfile
			Save      *publicSave `json:"save"`
			ActiveRun *publicRun  `json:"active_run"`
		}{d, displaySave(d.Save), displayRun(d.ActiveRun, d.Save == nil)}
	case *GachaRunResult:
		return displayRun(d, true)
	case *GachaActionResult:
		return GachaActionPlayerView(d, false)
	case *GachaArenaResult:
		return displayArena(d, true)
	case *GachaLadderResult:
		return &publicLadder{d, displayPeerBattle(d.Report, true)}
	case *GachaActivityBattle:
		return &publicActivity{d, displayPeerBattle(d.Report, true)}
	case *GachaArenaQueueView:
		return displayQueue(d)
	case *GachaArenaLobby:
		return struct {
			*GachaArenaLobby
			Room *publicRoom `json:"room,omitempty"`
		}{d, displayRoom(d.Room)}
	case *GachaFinishResult:
		return struct {
			*GachaFinishResult
			Save *publicSave `json:"save,omitempty"`
		}{d, displaySave(d.Save)}
	case *GachaTowerView:
		return struct {
			*GachaTowerView
			Save *publicSave `json:"save"`
		}{d, displaySave(d.Save)}
	case *GachaBountyView:
		return struct {
			*GachaBountyView
			Save *publicSave `json:"save,omitempty"`
		}{d, displaySave(d.Save)}
	case *GachaGuildWarReportView:
		return displayGuildWarReport(d)
	case *GachaGuildWarView:
		return struct {
			*GachaGuildWarView
			Save *publicSave `json:"save,omitempty"`
		}{d, displaySave(d.Save)}
	case *GachaWorldBossView:
		return displayWorldBossView(d, true)
	case *GachaWorldBossResult:
		return displayWorldBossResult(d, true)
	case *GachaDualFriendView:
		return struct {
			*GachaDualFriendView
			Save *publicSave `json:"save"`
		}{d, displaySave(d.Save)}
	case *GachaFriendView:
		return struct {
			*GachaFriendView
			Save *publicSave `json:"save,omitempty"`
		}{d, displaySave(d.Save)}
	default:
		return data
	}
}

// The checkpoint and the full per-bout health remain server-side.
func displayGuildWarReport(raw *GachaGuildWarReportView) *GachaGuildWarReportView {
	if raw == nil {
		return nil
	}
	view := *raw
	percent := func(rows []GachaGuildWarCardHealth) []GachaGuildWarCardHealth {
		out := slices.Clone(rows)
		for i, h := range rows {
			out[i].HP, out[i].MaxHP = healthPercent(h.HP, h.MaxHP), 100
		}
		return out
	}
	view.Stats = slices.Clone(raw.Stats)
	for i := range view.Stats {
		side := &view.Stats[i]
		side.HP, side.MaxHP = int64(healthPercent(int(side.HP), int(side.MaxHP))), 100
		side.Roster = slices.Clone(side.Roster)
		for j := range side.Roster {
			member := &side.Roster[j]
			member.Health = percent(member.Health)
		}
	}
	view.Bouts = slices.Clone(raw.Bouts)
	for i := range view.Bouts {
		bout := &view.Bouts[i]
		bout.EndHealth = slices.Clone(bout.EndHealth)
		for j, h := range bout.EndHealth {
			bout.EndHealth[j] = percent(h)
		}
	}
	return &view
}
