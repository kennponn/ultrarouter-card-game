package model

import (
	"maps"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func gachaDailyLocked(tx *gorm.DB, userID int, day string, now time.Time) (*GachaDaily, error) {
	created := GachaDaily{Day: day, UserID: userID, UpdatedAt: now.UnixMilli()}
	if err := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(&created).Error; err != nil {
		return nil, err
	}
	var daily GachaDaily
	if err := lockForUpdate(tx).Where("day = ? AND user_id = ?", day, userID).First(&daily).Error; err != nil {
		return nil, err
	}
	return &daily, nil
}
func gachaRunView(run *GachaRun, state *GachaGameState, revision int64) (*GachaRunResult, error) {
	if run.Snapshot == "" || run.BattleReport == "" || run.ReadyAt <= 0 {
		return nil, ErrGachaRunState
	}
	var report GachaBattleReport
	if err := common.Unmarshal([]byte(run.BattleReport), &report); err != nil {
		return nil, err
	}
	view := &GachaRunResult{ID: run.ID, Stage: run.Stage, ReadyAt: run.ReadyAt, ExpireAt: run.ExpireAt, Result: &report, Save: state, Revision: revision}
	var snapshot GachaRunSnapshot
	if err := common.Unmarshal([]byte(run.Snapshot), &snapshot); err != nil {
		return nil, err
	}
	view.Difficulty = snapshot.Difficulty
	if snapshot.Mode != "" {
		stage, err := specialGachaStageFromSnapshot(snapshot, run.Stage)
		if err != nil {
			return nil, err
		}
		view.Scene = &GachaRunScene{Name: stage.Name, Img: stage.Img, StarRound: stage.StarRound}
	}
	return view, nil
}
func StartGachaRun(userID int, stageID, requestID string, now time.Time) (*GachaRunResult, error) {
	if gachaStage(stageID) == nil && stageID != "expedition" && stageID != "weekly_boss" && !isGachaProgressionStage(stageID) {
		return nil, ErrGachaStage
	}
	if !validateGachaUUID(requestID) {
		return nil, ErrGachaIntent
	}
	requestID = strings.ToLower(requestID)
	intent := struct{ Action, Stage string }{"start", stageID}
	hash, err := gachaIntentHash(intent)
	if err != nil {
		return nil, err
	}
	result := &GachaRunResult{}
	err = gachaTransaction(func(tx *gorm.DB) error {
		if _, err := lockGachaCompetition(tx, "friends", now); err != nil {
			return err
		}
		player, state, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		if replay, err := gachaReplayResult(tx, userID, requestID, hash, result); replay || err != nil {
			return err
		}
		if err := checkGachaRunRest(state, now); err != nil {
			return err
		}
		stage := gachaStage(stageID)
		snapshot := GachaRunSnapshot{Version: 1, Squad: slices.Clone(state.Squad), MultiUsed: state.MultiOn && state.Multi > 0}
		if stage == nil {
			if isGachaProgressionStage(stageID) {
				stage, snapshot, err = specialGachaProgressionStage(stageID, state, now)
			} else {
				stage, snapshot, err = specialGachaStage(stageID, state, now)
				snapshot.Squad = slices.Clone(state.Squad)
			}
			if err != nil {
				return err
			}
			snapshot.MultiUsed = snapshot.Mode == "expedition" && state.MultiOn && state.Multi > 0
		}
		if len(snapshot.DualSquads) == 0 && (snapshot.Mode == "" || stageID == "expedition" || stageID == "weekly_boss" || gachaVoyage.Stages[stageID] != nil) {
			mode := "voyage"
			if stageID == "expedition" || stageID == "weekly_boss" {
				mode = stageID
			}
			snapshot.Squad, snapshot.SquadSource = gachaResolvedSquad(state, mode)
		}
		point := gachaVoyage.Stages[stageID]
		stage = gachaDailyEncounterStage(stage, point, state)
		if err := checkGachaVoyagePoint(state, point); err != nil {
			return err
		}
		if point != nil {
			snapshot.VoyageVersion = 1
			if len(point.Prize) != 0 {
				snapshot.MultiUsed = false
			}
		}
		if stage.UnlockStage != "" && !state.Cleared[stage.UnlockStage] {
			return ErrGachaLocked
		}
		snapshot.RulesVersion = gachaStaminaXPVersion
		borrowed, err := issueGachaBorrow(tx, userID, state, stage, &snapshot, now)
		if err != nil {
			return err
		}
		issueGachaVigil(state, &snapshot)
		issueGachaDispatch(state, stage, &snapshot)
		if borrowed != nil {
			signed, _ := activeGachaContract(state)
			if len(dispatchEntryIssues(signed, stage, &snapshot)) > 0 {
				return ErrGachaTeam
			}
		}
		if snapshot.ProgressionVersion == 0 {
			snapshot.ProgressionVersion = state.ProgressionRules.Version
		}
		if stage.RelicTier > 0 && state.Daily.RelicRuns < gachaRelicDailyLimit {
			snapshot.RelicEligible = true
		}
		if len(snapshot.Squad) < 1 || len(snapshot.Squad) > GachaSquadLimit {
			return ErrGachaTeam
		}
		for i, id := range snapshot.Squad {
			if i == 0 && borrowed != nil {
				continue
			}
			own := state.Girls[id]
			if !gachaCardOwned(own) || slices.Contains(snapshot.Squad[:i], id) {
				return ErrGachaTeam
			}
		}
		if state.Stamina < stage.Cost {
			return ErrGachaFunds
		}
		if err := requireGachaRunIdle(tx, userID, now); err != nil {
			return err
		}
		daily, err := gachaDailyLocked(tx, userID, gachaDay(now), now)
		if err != nil {
			return err
		}
		combatState := *state
		combatState.borrowUnit = borrowed
		if borrowed != nil {
			combatState.Girls = maps.Clone(state.Girls)
			combatState.Girls[borrowed.GirlID] = snapshot.Borrowed.Defense.Girls[borrowed.GirlID]
		}
		combatState.Squad = slices.Clone(snapshot.Squad)
		if snapshot.Mode == "expedition" {
			combatState.BattleBuff = snapshot.Route
			state.Expedition.Route = ""
		} else if snapshot.Mode == "weekly_boss" {
			state.WeeklyBoss.Attempts++
		}
		combatStage, err := issueGachaCombatStage(*stage, &snapshot, state.Cleared)
		if err != nil {
			return err
		}
		report, err := SimulateGachaCombat(&combatState, combatStage)
		if err != nil {
			return err
		}
		if report.DurationMS <= 0 || report.DurationMS >= int(GachaRunTTL/time.Millisecond) {
			return ErrGachaRunState
		}
		if snapshot.MultiUsed {
			state.Multi--
			if state.Multi == 0 {
				state.MultiOn = false
			}
		}
		if err := spendGachaStamina(state, stage.Cost, now, &snapshot.StaminaDrops); err != nil {
			return err
		}
		if err := spendGachaVoyageAttempts(state, point, 1); err != nil {
			return err
		}
		reportJSON, err := common.Marshal(report)
		if err != nil {
			return err
		}
		snapshotJSON, err := common.Marshal(snapshot)
		if err != nil {
			return err
		}
		id, err := uuid.NewRandom()
		if err != nil {
			return err
		}
		run := GachaRun{ID: "run_" + strings.ReplaceAll(id.String(), "-", ""), UserID: userID, Stage: stageID, Day: daily.Day, Status: "running", StartedAt: now.UnixMilli(), ReadyAt: now.UnixMilli() + int64(report.DurationMS), ExpireAt: now.Add(GachaRunTTL).UnixMilli(), Snapshot: GachaDocument(snapshotJSON), BattleReport: GachaDocument(reportJSON)}
		trackGachaRunStart(state, now, run.ReadyAt)
		if snapshot.RelicEligible {
			state.Daily.RelicRuns++
		}
		if err := tx.Create(&run).Error; err != nil {
			return err
		}
		if err := tx.Model(&GachaDaily{}).Where("day = ? AND user_id = ?", daily.Day, userID).Updates(map[string]any{"runs": gorm.Expr("runs + 1"), "updated_at": now.UnixMilli()}).Error; err != nil {
			return err
		}
		if err := storeGachaPlayer(tx, player, state, now); err != nil {
			return err
		}
		view, err := gachaRunView(&run, state, player.Revision)
		if err != nil {
			return err
		}
		*result = *view
		return recordGachaAction(tx, userID, requestID, hash, result, now)
	})
	if err != nil {
		return nil, err
	}
	return result, nil
}
