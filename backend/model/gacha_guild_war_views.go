package model

import (
	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"slices"
)

const guildWarPageSize = 25

type GachaGuildWarQuery struct {
	History, Board, Matches int
	Filter                  string
}

func (q GachaGuildWarQuery) valid() bool {
	for _, n := range []int{q.History, q.Board, q.Matches} {
		if n < 0 || n > 100000 {
			return false
		}
	}
	return slices.Contains([]string{"", "all", "guild", "mine"}, q.Filter)
}

type GachaGuildWarPage struct {
	Number int   `json:"number"`
	Size   int   `json:"size"`
	Total  int64 `json:"total"`
	More   bool  `json:"more"`
}

func guildWarReadPage[T any](query *gorm.DB, page int, out *[]T) (GachaGuildWarPage, error) {
	p := GachaGuildWarPage{Number: max(1, page), Size: guildWarPageSize}
	if err := query.Session(&gorm.Session{}).Model(new(T)).Count(&p.Total).Error; err != nil {
		return p, err
	}
	p.Number = min(p.Number, max(1, int((p.Total+int64(p.Size)-1)/int64(p.Size))))
	p.More = int64(p.Number)*int64(p.Size) < p.Total
	return p, query.Offset((p.Number - 1) * p.Size).Limit(p.Size).Find(out).Error
}

type GachaGuildWarCardHealth struct {
	GirlID string `json:"girl_id"`
	HP     int    `json:"hp"`
	MaxHP  int    `json:"max_hp"`
}
type GachaGuildWarMemberView struct {
	ID             int                       `json:"id"`
	Name           string                    `json:"name"`
	Out            string                    `json:"out"`
	Squad          []string                  `json:"squad"`
	Health         []GachaGuildWarCardHealth `json:"health"`
	Combat         []GachaGuildWarCardStats  `json:"combat,omitempty"`
	CombatComplete bool                      `json:"combat_complete"`
	LastWave       int                       `json:"last_wave"`
}
type GachaGuildWarSideStats struct {
	HealthComplete bool                      `json:"health_complete"`
	Members        int                       `json:"members"`
	Active         int                       `json:"active"`
	Fallen         int                       `json:"fallen"`
	Eliminated     int                       `json:"eliminated"`
	HP             int64                     `json:"hp"`
	MaxHP          int64                     `json:"max_hp"`
	Damage         int64                     `json:"damage"`
	Roster         []GachaGuildWarMemberView `json:"roster"`
}

// Statistics are read from stored events, never from a fresh simulation.
type GachaGuildWarCardStats struct {
	Wave      int    `json:"wave,omitempty"`
	UID       string `json:"uid"`
	GirlID    string `json:"girl_id"`
	Name      string `json:"name"`
	Damage    int64  `json:"damage"`
	Healing   int64  `json:"healing"`
	Shielding int64  `json:"shielding"`
	Taken     int64  `json:"taken"`
	Absorbed  int64  `json:"absorbed"`
	Casts     int    `json:"casts"`
}

type GachaGuildWarReplayCursor struct {
	Wave int `json:"wave"`
	Pair int `json:"pair"`
}

type GachaGuildWarReplayDetails struct {
	Cards        [2][]GachaGuildWarCardStats `json:"cards"`
	Unattributed [2]int64                    `json:"unattributed"`
	Next         *GachaGuildWarReplayCursor  `json:"next,omitempty"`
}

type GachaGuildWarWaiting struct {
	Wave  int   `json:"wave"`
	Left  []int `json:"left"`
	Right []int `json:"right"`
}

func guildWarCombatStats(report *GachaBattleReport) *GachaGuildWarReplayDetails {
	result := &GachaGuildWarReplayDetails{Cards: [2][]GachaGuildWarCardStats{{}, {}}}
	type location struct{ side, index int }
	type unitKey struct {
		wave int
		uid  string
	}
	units := map[unitKey]location{}
	add := func(u GachaBattleUnit, side, wave int) {
		key := unitKey{wave, u.UID}
		if _, ok := units[key]; ok {
			return
		}
		units[key] = location{side, len(result.Cards[side])}
		result.Cards[side] = append(result.Cards[side], GachaGuildWarCardStats{Wave: wave, UID: u.UID, GirlID: u.GirlID, Name: u.Name})
	}
	for _, u := range report.Allies {
		add(u, 0, 0)
	}
	for i, wave := range report.Waves {
		for _, u := range wave {
			add(u, 1, i+1)
		}
	}
	for _, event := range report.Events {
		locate := func(uid string) (location, bool) {
			if ally, ok := units[unitKey{0, uid}]; ok {
				return ally, true
			}
			enemy, ok := units[unitKey{event.Wave + 1, uid}]
			return enemy, ok
		}
		source, knownSource := locate(event.Src)
		if knownSource && event.Kind == "action" && event.Skill && !event.Skipped {
			result.Cards[source.side][source.index].Casts++
		}
		for _, target := range event.Targets {
			dest, knownDest := locate(target.UID)
			if !knownDest || target.Cost {
				continue
			}
			d := &result.Cards[dest.side][dest.index]
			d.Taken += int64(max(0, target.Damage))
			d.Absorbed += int64(max(0, target.Absorbed))
			damage := int64(max(0, target.Damage)) + int64(max(0, target.Absorbed))
			if knownSource && source.side != dest.side {
				s := &result.Cards[source.side][source.index]
				s.Damage += damage
				s.Healing += int64(max(0, target.SelfHeal))
				s.Taken += int64(max(0, target.Reflected))
				d.Damage += int64(max(0, target.Reflected))
			} else {
				// Legacy poison events name the victim as source; do not invent an attacker.
				result.Unattributed[1-dest.side] += damage
			}
			if knownSource && source.side == dest.side {
				s := &result.Cards[source.side][source.index]
				s.Healing += int64(max(0, target.Heal)) + int64(max(0, target.SelfHeal))
				s.Shielding += int64(max(0, target.Shield))
			}
		}
	}
	return result
}

func guildWarAccumulateStats(member *guildWarMember, rows []GachaGuildWarCardStats) {
	if member.Combat == nil {
		member.Combat = map[string]GachaGuildWarCardStats{}
	}
	for _, row := range rows {
		v := member.Combat[row.GirlID]
		v.GirlID, v.Name = row.GirlID, row.Name
		v.Damage += row.Damage
		v.Healing += row.Healing
		v.Shielding += row.Shielding
		v.Taken += row.Taken
		v.Absorbed += row.Absorbed
		v.Casts += row.Casts
		member.Combat[row.GirlID] = v
	}
}

func guildWarHealthView(health map[string]GachaAdventureHealth, squad []string) []GachaGuildWarCardHealth {
	result := []GachaGuildWarCardHealth{}
	if squad == nil {
		for id := range health {
			squad = append(squad, id)
		}
		slices.Sort(squad)
	}
	for _, id := range squad {
		if h, ok := health[id]; ok {
			result = append(result, GachaGuildWarCardHealth{GirlID: id, HP: h.HP, MaxHP: h.MaxHP})
		}
	}
	return result
}
func guildWarMatchStats(raw GachaDocument) ([]GachaGuildWarSideStats, error) {
	if len(raw) == 0 || string(raw) == "{}" {
		return nil, nil
	}
	var checkpoint guildWarCheckpoint
	if err := common.Unmarshal([]byte(raw), &checkpoint); err != nil {
		return nil, err
	}
	result := []GachaGuildWarSideStats{}
	for n, side := range [][]guildWarMember{checkpoint.Left, checkpoint.Right} {
		v := GachaGuildWarSideStats{HealthComplete: true, Members: len(side), Damage: checkpoint.Damage[n], MaxHP: checkpoint.MaxHP[n], Roster: []GachaGuildWarMemberView{}}
		for _, member := range side {
			switch member.Out {
			case "":
				v.Active++
			case "阵亡":
				v.Fallen++
			default:
				v.Eliminated++
			}
			health := guildWarHealthView(member.Health, member.Team.Squad)
			if len(health) != len(member.Team.Squad) {
				v.HealthComplete = false
			}
			for _, h := range health {
				v.HP += int64(h.HP)
			}
			view := GachaGuildWarMemberView{ID: member.ID, Name: member.Name, Out: member.Out, Squad: slices.Clone(member.Team.Squad), Health: health, CombatComplete: member.CombatVersion == 1, LastWave: member.LastWave}
			for _, id := range member.Team.Squad {
				if row, ok := member.Combat[id]; ok {
					view.Combat = append(view.Combat, row)
				}
			}
			v.Roster = append(v.Roster, view)
		}
		result = append(result, v)
	}
	return result, nil
}
