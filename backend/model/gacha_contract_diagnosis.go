package model

import "slices"

type GachaContractNeed struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Reason  string `json:"reason"`
	Covered bool   `json:"covered"`
}
type GachaContractSuggestion struct {
	GirlID string   `json:"girl_id"`
	Branch string   `json:"branch"`
	Name   string   `json:"name"`
	Rank   int      `json:"rank"`
	Needs  []string `json:"needs"`
}
type GachaContractDiagnosis struct {
	Needs       []GachaContractNeed       `json:"needs"`
	Suggestions []GachaContractSuggestion `json:"suggestions"`
}

func contractSkillFunctions(skill GachaSkill) []string {
	functions := []string{}
	if skill.Mult > 0 && skill.Target == "allEnemies" {
		functions = append(functions, "area")
	}
	if skill.Mult > 0 && skill.Target == "enemy" {
		functions = append(functions, "single")
	}
	if skill.Cleanse > 0 {
		functions = append(functions, "cleanse")
	}
	if skill.HealMult > 0 {
		functions = append(functions, "heal")
	}
	if skill.StunChance > 0 || skill.RageDrain > 0 || skill.Slow > 0 {
		functions = append(functions, "control")
	}
	if skill.ShieldMult > 0 || skill.LowHPShield > 0 {
		functions = append(functions, "shield")
	}
	return functions
}

// Recommendations name missing functions, never an opaque power score. Only
// existing owned squad members and the earliest useful branch rank are listed.
func diagnoseContractSquad(s *GachaGameState, ids []string, stage GachaStage) GachaContractDiagnosis {
	d := GachaContractDiagnosis{Needs: []GachaContractNeed{}, Suggestions: []GachaContractSuggestion{}}
	add := func(id, name, reason string) {
		if !slices.ContainsFunc(d.Needs, func(n GachaContractNeed) bool { return n.ID == id }) {
			d.Needs = append(d.Needs, GachaContractNeed{ID: id, Name: name, Reason: reason})
		}
	}
	if stage.EnemyCount > 1 {
		add("area", "群体清场", "关卡含多名敌人，群攻可同时压低敌方血线")
	}
	if stage.HasBoss || stage.EnemyCount == 1 {
		add("single", "单体击杀", "首领或单体目标需要集中伤害")
	}
	if stage.Waves > 1 {
		add("heal", "续航", "多波连续战斗，需要补回前波损失的生命")
	}
	switch stage.Mechanic {
	case "venom", "silence":
		add("cleanse", "净化", "本关有持续负面或沉默，净化可减少受限回合")
	case "reflection":
		add("heal", "续航", "反射会造成持续损血，需要恢复生命")
		add("shield", "护盾", "护盾可缓冲反射带来的伤害")
	case "regrowth":
		add("single", "单体击杀", "再生机制需要集中击杀，避免敌人反复恢复")
	case "fury":
		add("control", "控制", "狂怒威胁较高，可尝试控制或减怒压制")
	case "barrier":
		add("shield", "护盾", "破除敌方结界前，需要护盾保护队伍")
	}
	covered := map[string]bool{}
	for _, id := range ids {
		girl, own := gachaGirl(id), s.Girls[id]
		if girl == nil || !gachaCardOwned(own) {
			continue
		}
		for _, skill := range []GachaSkill{girl.Skills.Normal, girl.Skills.Skill, girl.Skills.Ultimate, gachaAwakeningSkill(girl, own)} {
			for _, f := range contractSkillFunctions(skill) {
				covered[f] = true
			}
		}
	}
	for n := range d.Needs {
		d.Needs[n].Covered = covered[d.Needs[n].ID]
	}
	for _, id := range ids {
		girl, own := gachaGirl(id), s.Girls[id]
		if girl == nil || !gachaCardOwned(own) {
			continue
		}
		for _, branch := range GachaAwakeningBranches(id) {
			shown := map[string]bool{}
			for rank := 1; rank <= 3; rank++ {
				copy := *own
				copy.UseSecondary = false
				copy.Branch, copy.Awakening = branch.ID, rank
				functions := contractSkillFunctions(gachaAwakeningSkill(girl, &copy))
				needs := []string{}
				for _, need := range d.Needs {
					if !need.Covered && !shown[need.ID] && slices.Contains(functions, need.ID) {
						needs = append(needs, need.Name)
						shown[need.ID] = true
					}
				}
				if len(needs) > 0 {
					d.Suggestions = append(d.Suggestions, GachaContractSuggestion{GirlID: id, Branch: branch.ID, Name: branch.Name, Rank: rank, Needs: needs})
				}
			}
		}
	}
	return d
}
