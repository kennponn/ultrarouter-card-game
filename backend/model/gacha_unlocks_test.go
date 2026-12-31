package model

import (
	"testing"
	"time"
)

func TestCaptainUnlockBoundaries(t *testing.T) {
	s := newGachaState(time.Now())
	for action, level := range map[string]int{"shard_decompose": 14, "guild_join": 20, "guildwar_signup": 24, "world_boss_squad": 30, "world_boss_challenge": 30, "teams_save": 44} {
		in := GachaActionIntent{Action: action}
		s.Captain.Level = level - 1
		if checkGachaAccess(s, in) == nil {
			t.Errorf("%s opened at %d", action, level-1)
		}
		s.Captain.Level = level
		if err := checkGachaAccess(s, in); err != nil {
			t.Errorf("%s still locked at %d", action, level)
		}
	}
}
func TestFirstVoyageAccess(t *testing.T) {
	s := newGachaState(time.Now())
	if firstVoyagePending(s) {
		t.Fatal("existing save must not enter onboarding")
	}
	s.FirstVoyage = true
	if !allowVoyageStart(s, "s1") || allowVoyageStart(s, "s2") || checkGachaAccess(s, GachaActionIntent{Action: "squad"}) == nil {
		t.Fatal("first sortie must be limited to first story stage")
	}
	s.FirstVoyage = false
	if !allowVoyageStart(s, "s2") || allowVoyageStart(s, "expedition") {
		t.Fatal("normal story access after first fight")
	}
	for name, p := range gachaVoyage.Stages {
		if p.Kind == "resources" && allowVoyageStart(s, name) {
			t.Fatal("resource access too early")
		}
	}
}

func TestClientOnlyCultivationSchedule(t *testing.T) {
	s := newGachaState(time.Now())
	s.Captain.Level = 1
	for _, action := range []string{"card_feed", "skill_point", "use_gear_material_box", "card_breakthrough", "star", "gem2_feed", "chip4_draw", "curio_draw", "iv_roll", "potential_upgrade", "artifact_rebirth", "sigil_craft", "sigil_refine", "gear_star", "weapon_awaken", "chip4_protocol", "curio_reforge", "talent", "weapon_engrave"} {
		if err := checkGachaAccess(s, GachaActionIntent{Action: action}); err != nil {
			t.Errorf("server applied presentation level to %s", action)
		}
	}
	s.Captain.Level = 150
	for _, action := range []string{"awakening", "awakening_branch", "awakening_preview", "trial_diagnosis", "secondary_train", "secondary_branch", "secondary_select"} {
		if checkGachaAccess(s, GachaActionIntent{Action: action}) == nil {
			t.Errorf("retired %s accepted", action)
		}
	}
	if allowVoyageStart(s, "trial_c01_1") || !allowVoyageStart(s, "dual_trial") {
		t.Error("retire only personal trials")
	}
}
