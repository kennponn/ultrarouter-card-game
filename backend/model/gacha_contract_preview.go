package model

import (
	"context"
	"fmt"
	"math"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

const gachaContractPreviewSamples = 12

var (
	gachaContractPreviewSimulateFn = SimulateGachaCombat
	gachaContractPreviewCooldown   = 1500 * time.Millisecond
	gachaContractPreviewGuardMu    sync.Mutex
	gachaContractPreviewGuard      = map[gachaContractPreviewGuardKey]*gachaContractPreviewSlot{}
)

type gachaContractPreviewGuardKey struct {
	db     *gorm.DB
	userID int
}

type gachaContractPreviewSlot struct {
	inFlight   bool
	lastDoneAt time.Time
}

func acquireContractPreviewGuard(userID int, now time.Time) (func(bool), error) {
	gachaContractPreviewGuardMu.Lock()
	defer gachaContractPreviewGuardMu.Unlock()
	key := gachaContractPreviewGuardKey{db: DB, userID: userID}
	slot := gachaContractPreviewGuard[key]
	if slot == nil {
		slot = &gachaContractPreviewSlot{}
		gachaContractPreviewGuard[key] = slot
	}
	if slot.inFlight {
		return nil, ErrGachaBattleBusy
	}
	if gachaContractPreviewCooldown > 0 && !slot.lastDoneAt.IsZero() && !now.Before(slot.lastDoneAt) && now.Sub(slot.lastDoneAt) < gachaContractPreviewCooldown {
		return nil, ErrGachaBattleBusy
	}
	slot.inFlight = true
	released := false
	return func(completed bool) {
		gachaContractPreviewGuardMu.Lock()
		defer gachaContractPreviewGuardMu.Unlock()
		if released {
			return
		}
		released = true
		slot.inFlight = false
		if completed {
			slot.lastDoneAt = now
		}
	}, nil
}

func resetContractPreviewGuard() {
	gachaContractPreviewGuardMu.Lock()
	gachaContractPreviewGuard = map[gachaContractPreviewGuardKey]*gachaContractPreviewSlot{}
	gachaContractPreviewGuardMu.Unlock()
}

func contractPreviewConcurrency() int {
	workers := gachaBattleWorkerCount()
	if workers < 1 {
		return 1
	}
	if workers > 3 {
		return 3
	}
	return workers
}

type GachaContractIssue struct {
	Code  string `json:"code"`
	Text  string `json:"text"`
	Term  string `json:"term,omitempty"`
	Count int    `json:"count,omitempty"`
}

type GachaContractEstimate struct {
	Passed int     `json:"passed"`
	Low    float64 `json:"low"`
	High   float64 `json:"high"`
}

type GachaContractPreview struct {
	Diagnosis   GachaContractDiagnosis           `json:"diagnosis"`
	Day         string                           `json:"day"`
	Revision    int                              `json:"revision"`
	Stage       string                           `json:"stage"`
	StageName   string                           `json:"stage_name"`
	Squad       []string                         `json:"squad"`
	SquadSource string                           `json:"squad_source"`
	Sweep       bool                             `json:"sweep"`
	Samples     int                              `json:"samples"`
	Base        GachaContractEstimate            `json:"base"`
	Terms       map[string]GachaContractEstimate `json:"terms"`
	Issues      []GachaContractIssue             `json:"issues"`
	Difficulty  *GachaIssuedDifficulty           `json:"difficulty,omitempty"`
}

// Preview, manual settlement and sweep verification use these same predicates.
// Add-on issues do not block base progress or base rewards.
func contractStageMatches(signed *GachaSignedClause, stage *GachaStage, snap *GachaRunSnapshot) bool {
	if signed == nil || stage == nil || snap.Mode != "" {
		return false
	}
	if signed.ID == "breach" {
		return stage.RelicTier > 0
	}
	point := gachaVoyage.Stages[stage.ID]
	return point != nil && slices.Contains([]string{"story", "hard", "nightmare"}, point.Kind) && stage.RelicTier == 0
}

func dispatchEntryIssues(signed *GachaSignedClause, stage *GachaStage, snap *GachaRunSnapshot) []GachaContractIssue {
	issues := []GachaContractIssue{}
	add := func(code, text string) { issues = append(issues, GachaContractIssue{Code: code, Text: text}) }
	if len(snap.Squad) == 0 || snap.Squad[0] != signed.Leader {
		add("LEADER_NOT_FIRST", "签约角色不在出战队伍第一位")
	}
	if signed.Order != nil && !slices.ContainsFunc(snap.ContractMembers, func(m GachaContractMember) bool { return m.Element == signed.Order.Element }) {
		add("CLAUSE_UNMET", "专属委托要求队伍包含委托人的元素")
	}
	if !contractStageMatches(signed, stage, snap) {
		text := "须挑战主线，资源本和裂隙不计"
		if signed.ID == "breach" {
			text = "须挑战元素裂隙；裂隙不支持扫荡"
		}
		add("STAGE_TYPE_MISMATCH", text)
	}
	switch signed.ID {
	case "courier":
		limit := 2
		if signed.Affinity {
			limit = 3
		}
		if len(snap.Squad) > limit {
			add("OVER_SIZE", fmt.Sprintf("静默护送最多%d人出战", limit))
		}
	case "choir":
		elements := map[string]bool{}
		for _, id := range snap.Squad {
			if girl := gachaGirl(id); girl != nil {
				elements[girl.Elem] = true
			}
		}
		if len(elements) < 3 {
			add("ELEMENT_LT_3", "出战队伍不足三种元素")
		}
		if slices.Contains(signed.Stages, stage.ID) {
			add("STAGE_ALREADY_COUNTED", "本主线关卡已计入，须换一个关卡")
		}
	}
	return issues
}

func dispatchBattleIssues(signed *GachaSignedClause, stage *GachaStage, snap *GachaRunSnapshot, report *GachaBattleReport, win bool) []GachaContractIssue {
	issues := dispatchEntryIssues(signed, stage, snap)
	if !win {
		issues = append(issues, GachaContractIssue{Code: "BATTLE_NOT_WON", Text: "本场未取胜或已退出"})
	}
	if signed.ID == "courier" && (report.TotalN != len(snap.Squad) || report.AliveN != report.TotalN) {
		issues = append(issues, GachaContractIssue{Code: "MEMBER_FALLEN", Text: "须让开局的全体队员存活至胜利"})
	}
	limit := stage.StarRound
	if signed.Affinity {
		limit++
	}
	if signed.ID == "breach" && (report.Rounds < 1 || report.Rounds > limit) {
		issues = append(issues, GachaContractIssue{Code: "ROUND_LIMIT", Text: "未在本关速通回合内取胜"})
	}
	return issues
}

func snapshotContractMembers(state *GachaGameState, stage *GachaStage, snap *GachaRunSnapshot) {
	snap.ContractMembers = nil
	for _, id := range snap.Squad {
		if snap.Borrowed != nil && id == snap.Borrowed.GirlID {
			g := gachaGirl(id)
			own := snap.Borrowed.Defense.Girls[id]
			snap.ContractMembers = append(snap.ContractMembers, GachaContractMember{ID: id, Role: g.Role, Element: g.Elem, Star: own.Star, Borrowed: true})
			continue
		}
		if own, girl := state.Girls[id], gachaGirl(id); own != nil && girl != nil {
			snap.ContractMembers = append(snap.ContractMembers, GachaContractMember{ID: id, Role: girl.Role, Element: girl.Elem, Star: own.Star})
		}
	}
	if point := gachaVoyage.Stages[stage.ID]; point != nil {
		snap.ContractStageKind = point.Kind
	}
}

// Wilson's 95% interval remains nonzero in width for 0/n and n/n samples.
// This is an estimate for one counted encounter, not a guarantee of completion.
func contractEstimate(passed, samples int) GachaContractEstimate {
	v := GachaContractEstimate{Passed: passed}
	if samples <= 0 {
		return v
	}
	n, p, z := float64(samples), float64(passed)/float64(samples), 1.959963984540054
	d := 1 + z*z/n
	center := (p + z*z/(2*n)) / d
	half := z * math.Sqrt(p*(1-p)/n+z*z/(4*n*n)) / d
	v.Low, v.High = max(0, center-half), min(1, center+half)
	return v
}

func validateContractPreview(in GachaActionIntent) error {
	if in.ItemID == nil || gachaVoyage.Stages[*in.ItemID] == nil || in.Choice == nil || in.Count == nil || *in.Count < 0 || *in.Count > 2 || in.Enabled == nil || in.GirlID != nil || in.Squad != nil || in.Materials != nil || in.Config != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil || in.StopOnContract != nil {
		return ErrGachaIntent
	}
	if _, err := gachaCalendarDay(*in.Choice); err != nil {
		return ErrGachaIntent
	}
	return nil
}

func applyContractPreview(state *GachaGameState, in GachaActionIntent, out *GachaActionResult, now time.Time) error {
	if err := validateContractPreview(in); err != nil {
		return err
	}
	signed := dispatchContractForDay(state, *in.Choice, now)
	if signed == nil || signed.Revision != *in.Count || signed.Claimed || signed.Progress >= signedDispatchRule(signed).Target {
		return ErrGachaCultivationLocked
	}
	point := *gachaVoyage.Stages[*in.ItemID]
	// Unlocks still apply. Daily attempts, stamina and rest are irrelevant to a
	// simulation that neither starts a run nor grants anything.
	point.DailyLimit = 0
	if err := checkGachaVoyagePoint(state, &point); err != nil {
		return err
	}
	ids, source := gachaResolvedSquad(state, "voyage")
	if err := validateGachaTeamMembers(state, ids); err != nil {
		return err
	}
	snap := GachaRunSnapshot{Squad: ids, SquadSource: source, ContractSweep: *in.Enabled}
	snapshotContractMembers(state, &point.GachaStage, &snap)
	v := &GachaContractPreview{Day: *in.Choice, Revision: signed.Revision, Stage: point.ID, StageName: point.Name, Squad: ids, SquadSource: source, Sweep: *in.Enabled, Terms: map[string]GachaContractEstimate{}, Issues: dispatchEntryIssues(signed, &point.GachaStage, &snap)}
	if v.Sweep && (!gachaDispatch.SweepReports || !point.SweepEnabled) {
		v.Issues = append(v.Issues, GachaContractIssue{Code: "SWEEP_UNSUPPORTED", Text: "本关不支持密约扫荡验算，请选择手动试算"})
	} else if v.Sweep && (!state.Cleared[point.ID] || state.Stars[point.ID] != gachaMaxStars) {
		v.Issues = append(v.Issues, GachaContractIssue{Code: "SWEEP_STARS", Text: "扫荡须先三星通关；可改为手动试算"})
	}
	out.ContractPreview = v
	v.Diagnosis = diagnoseContractSquad(state, ids, gachaCombatStage(point.GachaStage, gachaDifficulty.issue(point.ID)))
	if len(v.Issues) > 0 {
		return nil
	}
	copy := *state
	copy.Squad = ids
	raw, err := common.Marshal(adventureDefense(&copy))
	if err != nil {
		return err
	}
	stage := point.GachaStage
	v.Difficulty = gachaDifficulty.issue(stage.ID)
	stage = gachaCombatStage(stage, v.Difficulty)
	reports := make([]*GachaBattleReport, gachaContractPreviewSamples)
	errs := make([]error, gachaContractPreviewSamples)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	sem := make(chan struct{}, contractPreviewConcurrency())
	var wg sync.WaitGroup
	for idx := range gachaContractPreviewSamples {
		wg.Add(1)
		go func(sampleIndex int) {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
			case <-ctx.Done():
				return
			}
			defer func() { <-sem }()
			if ctx.Err() != nil {
				return
			}
			// Fresh combat-only objects for every independent sample, never live save pointers.
			var defense GachaAdventureDefense
			if err := common.Unmarshal(raw, &defense); err != nil {
				errs[sampleIndex] = err
				cancel()
				return
			}
			report, err := gachaContractPreviewSimulateFn(defense.state(), stage)
			if err != nil {
				errs[sampleIndex] = err
				cancel()
				return
			}
			reports[sampleIndex] = report
		}(idx)
	}
	wg.Wait()
	for _, simErr := range errs {
		if simErr != nil {
			return simErr
		}
	}
	base, terms := 0, map[string]int{}
	for _, report := range reports {
		issues := dispatchBattleIssues(signed, &stage, &snap, report, report.Win)
		if len(issues) == 0 {
			base++
			for _, term := range signed.Terms {
				if contractTermPassed(term.ID, &stage, &snap, report) {
					terms[term.ID]++
				} else {
					issues = append(issues, GachaContractIssue{Code: "CLAUSE_UNMET", Text: term.Name + "：" + term.Rule, Term: term.ID})
				}
			}
		}
		for _, issue := range issues {
			i := slices.IndexFunc(v.Issues, func(old GachaContractIssue) bool { return old.Code == issue.Code && old.Term == issue.Term })
			if i < 0 {
				issue.Count = 1
				v.Issues = append(v.Issues, issue)
			} else {
				v.Issues[i].Count++
			}
		}
	}
	v.Samples = gachaContractPreviewSamples
	v.Base = contractEstimate(base, v.Samples)
	for _, term := range signed.Terms {
		v.Terms[term.ID] = contractEstimate(terms[term.ID], v.Samples)
	}
	return nil
}

func applyGachaContractPreviewAction(userID int, intent GachaActionIntent, now time.Time) (*GachaActionResult, error) {
	if err := validateContractPreview(intent); err != nil {
		return nil, err
	}
	intent.RequestID = strings.ToLower(intent.RequestID)
	hash, err := gachaIntentHash(intent)
	if err != nil {
		return nil, err
	}
	result := &GachaActionResult{}
	if replay, err := gachaReplayResult(DB, userID, intent.RequestID, hash, result); err != nil {
		return nil, err
	} else if replay {
		return result, nil
	}
	release, err := acquireContractPreviewGuard(userID, now)
	if err != nil {
		return nil, err
	}
	completed := false
	defer func() { release(completed) }()

	_, state, _, needsInit, err := loadGachaPlayerReadOnly(DB, userID, now)
	if err != nil {
		return nil, err
	}
	if needsInit {
		var initState *GachaGameState
		if err := gachaTransaction(func(tx *gorm.DB) error {
			loaded, loadedState, err := loadGachaPlayer(tx, userID, now)
			if err != nil {
				return err
			}
			if err := storeGachaPlayer(tx, loaded, loadedState, now); err != nil {
				return err
			}
			initState = loadedState
			return nil
		}); err != nil {
			return nil, err
		}
		state = initState
	}
	if err := checkGachaAccess(state, intent); err != nil {
		return nil, err
	}
	if !allowContractAction(state, intent) {
		return nil, ErrGachaCultivationLocked
	}
	previewResult := &GachaActionResult{}
	if err := applyContractPreview(state, intent, previewResult, now); err != nil {
		return nil, err
	}
	err = gachaTransaction(func(tx *gorm.DB) error {
		lockedPlayer, lockedState, err := loadGachaPlayerForUpdate(tx, userID, now)
		if err != nil {
			return err
		}
		if replay, err := gachaReplayResult(tx, userID, intent.RequestID, hash, result); replay || err != nil {
			return err
		}
		if err := checkGachaAccess(lockedState, intent); err != nil {
			return err
		}
		if !allowContractAction(lockedState, intent) {
			return ErrGachaCultivationLocked
		}
		*result = GachaActionResult{
			Save:            lockedState,
			Revision:        lockedPlayer.Revision,
			ContractPreview: previewResult.ContractPreview,
		}
		return recordGachaAction(tx, userID, intent.RequestID, hash, result, now)
	})
	if err != nil {
		return nil, err
	}
	completed = true
	return result, nil
}
