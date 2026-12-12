package model

import (
	"fmt"
	"slices"
	"strconv"

	"github.com/QuantumNous/new-api/common"
)

type GachaAwakeningPreview struct {
	GirlID       string     `json:"girl_id"`
	Rank         int        `json:"rank"`
	TrialRank    int        `json:"trial_rank"`
	Before       GachaSkill `json:"before"`
	After        GachaSkill `json:"after"`
	PreviousRank int        `json:"previous_rank"`
}

func validateTrialDiagnosis(in GachaActionIntent) error {
	if in.GirlID == nil || gachaGirl(*in.GirlID) == nil || in.Count == nil || *in.Count < 1 || *in.Count > 3 || in.Choice != nil || in.ItemID != nil || in.Squad != nil || in.Enabled != nil || in.Materials != nil || in.Config != nil || in.OpponentID != nil || in.QueueID != nil || in.RoomID != nil || in.StakeE != nil {
		return ErrGachaIntent
	}
	return nil
}

func applyTrialDiagnosis(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	if err := validateTrialDiagnosis(in); err != nil {
		return err
	}
	id := *in.GirlID
	if !gachaCardOwned(s.Girls[id]) {
		return ErrGachaAwakening
	}
	ids := slices.Clone(s.Squad)
	if !slices.Contains(ids, id) {
		if len(ids) >= GachaSquadLimit {
			ids[GachaSquadLimit-1] = id
		} else {
			ids = append(ids, id)
		}
	}
	if err := validateGachaTeamMembers(s, ids); err != nil {
		return err
	}
	diagnosis := diagnoseContractSquad(s, ids, gachaPersonalTrialStage(gachaGirl(id), *in.Count))
	out.TrialDiagnosis = &diagnosis
	return nil
}

func validateAwakeningPreview(in GachaActionIntent) error {
	if in.GirlID == nil || in.Choice == nil || !validGachaBranch(*in.GirlID, *in.Choice) || in.Count == nil || *in.Count < 1 || *in.Count > 3 || in.ItemID == nil || !slices.Contains([]string{"1", "2", "3"}, *in.ItemID) || in.Squad != nil || in.Enabled != nil || in.Materials != nil || in.Config != nil || in.OpponentID != nil || in.QueueID != nil || in.RoomID != nil || in.StakeE != nil {
		return ErrGachaIntent
	}
	return nil
}

func gachaPersonalTrialStage(girl *GachaGirl, rank int) GachaStage {
	stage := GachaStage{ID: fmt.Sprintf("trial_%s_%d", girl.ID, rank), Img: "assets/d06-observatory.webp", Waves: 1, EnemyCount: 2, StarRound: 12, Name: fmt.Sprintf("%s专属试炼·%d阶", girl.Name, rank), EnemyLv: 20 + rank*10, HPScale: 1 + float64(rank)*0.25, EnemyElem: girl.Elem}
	if rank >= 2 {
		role := girl.CultivationRole
		if role == "" {
			role = girl.Role
		}
		stage.Mechanic = map[string]string{"tank": "reflection", "heal": "venom", "support": "silence", "sdps": "barrier", "adps": "regrowth"}[role]
		stage.EnemyCount, stage.AtkScale = 3, 1.1
	}
	if rank == 3 {
		stage.Waves, stage.StarRound, stage.EnemyRes = 2, 18, 15
	}
	return stage
}

func applyAwakeningPreview(s *GachaGameState, in GachaActionIntent, out *GachaActionResult) error {
	if err := validateAwakeningPreview(in); err != nil {
		return err
	}
	id := *in.GirlID
	own := s.Girls[id]
	trial, _ := strconv.Atoi(*in.ItemID)
	if !gachaCardOwned(own) || s.Progression == nil || s.Progression.TrialWins[id] < trial {
		return ErrGachaAwakening
	}
	// Serialize the combat-only snapshot: no inventory, trial eligibility or
	// currency is handed to the simulator, and no owned object is shared.
	copy := *s
	copy.Squad = slices.Clone(s.Squad)
	if !slices.Contains(copy.Squad, id) {
		if len(copy.Squad) >= GachaSquadLimit {
			copy.Squad[GachaSquadLimit-1] = id
		} else {
			copy.Squad = append(copy.Squad, id)
		}
	}
	if err := validateGachaTeamMembers(&copy, copy.Squad); err != nil {
		return err
	}
	raw, err := common.Marshal(adventureDefense(&copy))
	if err != nil {
		return err
	}
	var defense GachaAdventureDefense
	if err := common.Unmarshal(raw, &defense); err != nil {
		return err
	}
	girl := gachaGirl(id)
	before := gachaAwakeningSkill(girl, defense.Girls[id])
	previousRank, _ := selectedAwakening(defense.Girls[id])
	defense.Girls[id].UseSecondary = false
	defense.Girls[id].Awakening, defense.Girls[id].Branch = *in.Count, *in.Choice
	after := gachaAwakeningSkill(girl, defense.Girls[id])
	stage := gachaPersonalTrialStage(girl, trial)
	report, err := SimulateGachaCombat(defense.state(), stage)
	if err != nil {
		return err
	}
	out.ActivityBattle = &GachaActivityBattle{Name: fmt.Sprintf("试剑台 · %s · %d阶预演", after.Name, *in.Count), Mode: "awakening", Report: report, Drops: []string{"预演不消耗体力与契约印，不产出奖励、不登记活动；角色培养保持原样"}, Preview: &GachaAwakeningPreview{GirlID: id, Rank: *in.Count, TrialRank: trial, Before: before, After: after, PreviousRank: previousRank}}
	return nil
}
