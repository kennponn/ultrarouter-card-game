package model

import (
	"testing"
	"time"
)

// Expose the live index version to the external database tests only.
const GachaPowerIndexVersionForTest = gachaPowerIndexVersion

func TestPowerAtLevel80AndHighDefense(t *testing.T) {
	for _, formation := range highSeasReviewFormations {
		state := highSeasReviewPlayer(t, formation.team, 80, 80)
		power, err := GachaSquadPower(state)
		if err != nil {
			t.Fatal(err)
		}
		if power < 100000 || power >= 1000000 {
			t.Fatalf("level 80 %s squad power: %d", formation.name, power)
		}
	}
	unit := gachaCombatUnit{girl: gachaGirl("c01"), GachaBattleUnit: GachaBattleUnit{Level: 80, MaxHP: 150000, Atk: 22000, SpAtk: 25000, Def: 15000, SpDef: 12000, Spd: 180, CR: 40, CD: 160, Res: 25}}
	base := gachaPowerRating(&unit)
	if base.Total < 100000 || base.Total >= 1000000 {
		t.Fatalf("level 80 reference power: %d", base.Total)
	}
	unit.Def, unit.SpDef, unit.MaxHP = 500000, 500000, 10000000
	boosted := gachaPowerRating(&unit)
	if boosted.Total <= base.Total || boosted.Total >= 1000000 {
		t.Fatalf("high defense reference power: %d", boosted.Total)
	}
}

func TestReformPowerSixDimensionsAreMonotone(t *testing.T) {
	unit := gachaCombatUnit{girl: &GachaGirl{Skills: GachaSkills{Normal: GachaSkill{Mult: 1}, Skill: GachaSkill{Mult: 2}}}, GachaBattleUnit: GachaBattleUnit{MaxHP: 2000, Atk: 200, Def: 100, SpAtk: 250, SpDef: 120, Spd: 100, CR: 20, CD: 50, Res: 10}}
	for _, channel := range []string{"physical", "magic"} {
		unit.AtkType = channel
		base := gachaPowerRating(&unit)
		for i := 0; i < 6; i++ {
			next := unit
			switch i {
			case 0:
				next.MaxHP += 100
			case 1:
				next.Atk += 100
			case 2:
				next.Def += 100
			case 3:
				next.SpAtk += 100
			case 4:
				next.SpDef += 100
			case 5:
				next.Spd += 100
			}
			rating := gachaPowerRating(&next)
			if rating.Total <= base.Total {
				t.Fatalf("%s stat %d did not increase power: %d -> %d", channel, i, base.Total, rating.Total)
			}
			if rating.Total != rating.Offense+rating.Survival+rating.Initiative+rating.Utility {
				t.Fatal("breakdown does not reconcile")
			}
		}
		// Equal final stats/skills must score equally regardless of provenance.
		next := unit
		next.Level = 150
		next.Awakening = 6
		next.Branch = "any"
		if gachaPowerRating(&next) != base {
			t.Fatal("raw progression was counted again")
		}
	}
}

func TestReformPhysicalAndSpecialIVStayIndependent(t *testing.T) {
	s := newGachaState(time.Unix(1, 0))
	s.Squad = []string{"c01"}
	own := s.Girls["c01"]
	own.IVValues = []int{0, 0, 0, 0, 0, 0}
	base, err := gachaSquadUnits(s, "ally", "a")
	if err != nil {
		t.Fatal(err)
	}
	own.IVValues[1] = 31
	physical, err := gachaSquadUnits(s, "ally", "a")
	if err != nil {
		t.Fatal(err)
	}
	if physical[0].Atk <= base[0].Atk || physical[0].SpAtk != base[0].SpAtk {
		t.Fatal("physical IV leaked into special attack")
	}
	own.IVValues[1] = 0
	own.IVValues[3] = 31
	special, err := gachaSquadUnits(s, "ally", "a")
	if err != nil {
		t.Fatal(err)
	}
	if special[0].SpAtk <= base[0].SpAtk || special[0].Atk != base[0].Atk {
		t.Fatal("special IV leaked into physical attack")
	}
	if err := refreshGachaPowerRatings(s); err != nil {
		t.Fatal(err)
	}
	power, err := GachaSquadPower(s)
	if err != nil {
		t.Fatal(err)
	}
	if power != s.SquadPower["c01"].Total || s.CardPower["c01"].Stats.SpAtk != special[0].SpAtk {
		t.Fatal("panel and combat differ")
	}
}

func TestReformPowerUsesTotalSkillMultiplierAndRealTargets(t *testing.T) {
	u := gachaCombatUnit{girl: &GachaGirl{Skills: GachaSkills{Normal: GachaSkill{Mult: 1}, Skill: GachaSkill{Target: "enemy", Mult: 4}}}, GachaBattleUnit: GachaBattleUnit{MaxHP: 2000, Atk: 200, Def: 100, SpAtk: 200, SpDef: 100, Spd: 100}}
	u.Rage = gachaCatalog.Formula.RageMax
	base := gachaPowerRating(&u)
	u.girl.Skills.Skill.Hits = 4
	if gachaPowerRating(&u) != base {
		t.Fatal("four segments multiplied total damage four times")
	}
	u.girl.Skills.Skill.Target = "allEnemies"
	if gachaPowerRating(&u).Offense <= base.Offense {
		t.Fatal("real area target key was not valued")
	}
	u.girl.Skills.Skill.Target = "team"
	u.girl.Skills.Skill.HealMult = 2
	healer := gachaPowerRating(&u)
	if healer.Offense >= base.Offense || healer.Utility <= base.Utility {
		t.Fatal("support counted as damage or lost healing")
	}
	u.girl.Skills.Skill = GachaSkill{Target: "enemy", Mult: 4}
	u.EHR = 100
	if gachaPowerRating(&u).Utility != base.Utility {
		t.Fatal("hit rating invented control without a control skill")
	}
}

func TestReformRotationDoesNotGenerateRageWhileCasting(t *testing.T) {
	u := gachaCombatUnit{girl: &GachaGirl{}}
	u.Rage = gachaCatalog.Formula.RageMax
	u.rageBonus = gachaCatalog.Formula.RageMax
	n, s, ultimate := gachaPowerRotation(&u)
	if n != .5 || s != .5 || ultimate != 0 {
		t.Fatalf("casting must spend an action: %v %v %v", n, s, ultimate)
	}
	u.girl = gachaGirl("xs039")
	n, s, ultimate = gachaPowerRotation(&u)
	if n+s+ultimate < .999999 || s <= 0 || ultimate <= 0 {
		t.Fatal("joinery lost its separate skill or ultimate")
	}
}

func TestReformCultivationReachesFinalStatsAndPower(t *testing.T) {
	for name, change := range map[string]func(*GachaOwnedGirl){
		"individual":   func(o *GachaOwnedGirl) { o.IVValues = []int{31, 31, 31, 31, 31, 31} },
		"breakthrough": func(o *GachaOwnedGirl) { o.Training = &GachaCardTraining{Grade: 6, Plus: 1} },
		"stars":        func(o *GachaOwnedGirl) { o.Star = 12 },
		"effort": func(o *GachaOwnedGirl) {
			o.Training = &GachaCardTraining{Effort: map[string]int{"hp": 100, "atk": 100, "def": 100}}
		},
		"equipment": func(o *GachaOwnedGirl) { o.WeaponLevel = 30 },
		"gem":       func(o *GachaOwnedGirl) { o.Sockets = 1; o.Gems[0] = "ruby~red!150.60" },
		"chip":      func(o *GachaOwnedGirl) { o.Chips = []string{"edge_1~red!150.60"} },
	} {
		t.Run(name, func(t *testing.T) {
			s := newGachaState(time.Unix(1, 0))
			s.Squad = []string{"c01"}
			o := s.Girls["c01"]
			o.Level = 70
			o.Star = 6
			o.Awakening, o.Branch = 3, GachaAwakeningBranches("c01")[0].ID
			before, err := gachaSquadUnits(s, "ally", "a")
			if err != nil {
				t.Fatal(err)
			}
			change(o)
			after, err := gachaSquadUnits(s, "ally", "a")
			if err != nil {
				t.Fatal(err)
			}
			b, a := gachaPowerRating(before[0]), gachaPowerRating(after[0])
			if a.Stats == b.Stats || a.Total <= b.Total {
				t.Fatalf("%s failed to reach final stats/power", name)
			}
		})
	}
}
