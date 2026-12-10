package model

import (
	"math/rand/v2"
	"os/exec"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestGachaWorkbenchAllProfilesUseAuthoritativeRuntime(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("Node.js runtime unavailable")
	}
	require.Len(t, gachaCatalog.Girls, 271)
	for _, id := range []string{"xs039", "xs078", "xs080", "xs145", "xs192", "xs238", "xs271"} {
		t.Run(id, func(t *testing.T) {
			girl := gachaGirl(id)
			require.NotNil(t, girl)
			state := &GachaGameState{Squad: []string{id}, Girls: map[string]*GachaOwnedGirl{id: {Level: 30, Star: max(5, gachaInitialStars(girl)), Gems: newGachaGemSlots()}}}
			stage := GachaStage{EnemyLv: 20, EnemyCount: 3, Waves: 2, StarRound: 20}
			report, err := simulateGachaCombat(state, stage, rand.New(rand.NewPCG(19, 91)))
			require.NoError(t, err)
			require.Equal(t, 2, report.Version)
			require.Len(t, report.Waves, 2)
			require.NotEmpty(t, report.Events)
			require.Equal(t, id, report.Allies[0].GirlID)
			acted := false
			for _, e := range report.Events {
				acted = acted || e.Kind == "action" && e.Src == "a0"
			}
			require.True(t, acted)
		})
	}
}

func TestGachaWorkbenchRuntimeRejectsUnavailableWorker(t *testing.T) {
	t.Setenv("PATH", t.TempDir())
	state := &GachaGameState{Squad: []string{"xs271"}, Girls: map[string]*GachaOwnedGirl{"xs271": {Level: 10, Star: 5, Gems: newGachaGemSlots()}}}
	report, err := simulateGachaCombat(state, GachaStage{EnemyLv: 10, EnemyCount: 1, Waves: 1, StarRound: 10}, rand.New(rand.NewPCG(19, 91)))
	require.ErrorIs(t, err, ErrGachaBattleUnavailable)
	require.Nil(t, report)
}

func TestGachaWorkbenchWorkerSaturation(t *testing.T) {
	for range cap(towerWorkerSlots) {
		towerWorkerSlots <- struct{}{}
		defer func() { <-towerWorkerSlots }()
	}
	_, err := runGachaBattleWorker(battleNodeBootstrap, gachaMigrationScripts, nil)
	require.ErrorIs(t, err, ErrGachaBattleBusy)
}

func TestGachaEmptyEquipmentStillSupportsCultivationRage(t *testing.T) {
	state := battleTestState([]string{"c01", "c06", "c08", "c12"}, 30, 5)
	state.Girls["c01"].Talent = "swift"
	report, err := simulateGachaCombat(state, GachaStage{EnemyLv: 30, EnemyCount: 4, Waves: 1, StarRound: 20}, battleTestRNG())
	require.NoError(t, err)
	require.NotEmpty(t, report.Events)
	for _, event := range report.Events {
		for _, unit := range event.Units {
			require.GreaterOrEqual(t, unit.Rage, 0)
			require.LessOrEqual(t, unit.Rage, 110)
		}
	}
}
