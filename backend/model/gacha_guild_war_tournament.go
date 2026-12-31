package model

import (
	"context"
	"errors"
	"fmt"
	"math/big"
	"math/rand/v2"
	"slices"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

var gachaGuildWarFightFn = fightGachaCompetition

type guildWarMember struct {
	CombatVersion int                               `json:"combat_version,omitempty"`
	Combat        map[string]GachaGuildWarCardStats `json:"combat,omitempty"`
	LastWave      int                               `json:"last_wave,omitempty"`
	ID            int                               `json:"id"`
	Name          string                            `json:"name"`
	Team          GachaAdventureDefense             `json:"team"`
	Health        map[string]GachaAdventureHealth   `json:"health"`
	Out           string                            `json:"out"`
}
type guildWarCheckpoint struct {
	Waiting []GachaGuildWarWaiting `json:"waiting,omitempty"`
	Left    []guildWarMember       `json:"left"`
	Right   []guildWarMember       `json:"right"`
	Damage  [2]int64               `json:"damage"`
	MaxHP   [2]int64               `json:"max_hp"`
}

func guildWarRNG(e *GachaGuildWarEdition, round, slot, wave int) *rand.Rand {
	return rand.New(rand.NewPCG(uint64(e.Seed)^uint64(round)<<32^uint64(slot), uint64(wave)^uint64(e.StartAt)))
}

// Standard seeded placement: 1/8, 4/5, 2/7, 3/6 for eight positions.
func guildWarSeedPositions(size int) []int {
	positions := []int{1}
	for n := 2; n <= size; n *= 2 {
		next := make([]int, 0, n)
		for _, seed := range positions {
			next = append(next, seed, n+1-seed)
		}
		positions = next
	}
	return positions
}

// This gate precedes player/guild locks in both registrations and membership
// changes. Freezing only snapshots membership; simulation is worker-only.
func lockDueGachaGuildWars(tx *gorm.DB, now time.Time) error {
	if _, err := lockGachaCompetition(tx, "guildwar", now); err != nil {
		return err
	}
	if err := upgradeActiveGuildWars(tx, now); err != nil {
		return err
	}
	var editions []GachaGuildWarEdition
	if err := tx.Where("status = ? AND start_at <= ?", "open", now.UnixMilli()).Order("start_at ASC").Find(&editions).Error; err != nil {
		return err
	}
	for i := range editions {
		if err := freezeGuildWar(tx, &editions[i]); err != nil {
			return err
		}
	}
	return nil
}

func upgradeActiveGuildWars(tx *gorm.DB, now time.Time) error {
	var editions []GachaGuildWarEdition
	if err := tx.Where("status IN ? AND end_at > ? AND guilds > 0 AND version <> ?", []string{"active", "settled"}, now.UnixMilli(), guildWarVersion).Order("start_at ASC").Find(&editions).Error; err != nil {
		return err
	}
	if len(editions) == 0 {
		return nil
	}
	rules := guildWarRankedProduction()
	rawRules, err := common.Marshal(rules)
	if err != nil {
		return err
	}
	for i := range editions {
		edition := &editions[i]
		edition.Hourly, edition.Version = GachaDocument(rawRules), guildWarVersion
		if err := tx.Model(&GachaGuildWarEdition{}).Where("id = ?", edition.ID).Updates(map[string]any{"hourly": edition.Hourly, "version": edition.Version}).Error; err != nil {
			return err
		}
		if edition.Status != "settled" {
			continue
		}
		var islands []GachaGuildWarIsland
		if err := tx.Where("edition = ?", edition.ID).Find(&islands).Error; err != nil {
			return err
		}
		for _, island := range islands {
			hourly, num, den, err := rules.island(island.Rank, edition.Guilds)
			if err != nil {
				return err
			}
			var oldClaimed map[string]int
			if err := common.Unmarshal([]byte(island.Claimed), &oldClaimed); err != nil {
				return err
			}
			probe := island
			probe.Hourly, probe.Numerator, probe.Denominator, probe.Claimed = hourly, num, den, GachaDocument("{}")
			_, _, totals, err := guildWarIslandAmounts(&probe, now)
			if err != nil {
				return err
			}
			newClaimed := map[string]int{}
			for id, total := range totals {
				if prev := oldClaimed[id]; prev > 0 {
					newClaimed[id] = min(prev, total)
				}
			}
			rawClaimed, err := common.Marshal(newClaimed)
			if err != nil {
				return err
			}
			if err := tx.Model(&GachaGuildWarIsland{}).Where("edition = ? AND user_id = ?", island.Edition, island.UserID).Updates(map[string]any{
				"hourly":      hourly,
				"numerator":   num,
				"denominator": den,
				"claimed":     GachaDocument(rawClaimed),
				"version":     island.Version + 1,
			}).Error; err != nil {
				return err
			}
		}
	}
	return nil
}

func freezeGuildWar(tx *gorm.DB, e *GachaGuildWarEdition) error {
	// Upgrade registrations that predate this release, never active or settled editions.
	if e.Version != guildWarVersion {
		raw, err := common.Marshal(guildWarRankedProduction())
		if err != nil {
			return err
		}
		e.Hourly, e.Version = GachaDocument(raw), guildWarVersion
	}
	var entries []GachaGuildWarEntry
	if err := tx.Where("edition = ? AND status = ?", e.ID, "open").Order("user_id ASC").Find(&entries).Error; err != nil {
		return err
	}
	ranks := map[string]*GachaGuildWarRank{}
	for _, entry := range entries {
		var p GachaPlayer
		err := tx.Where("user_id = ?", entry.UserID).First(&p).Error
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		valid := err == nil
		var s GachaGameState
		if valid {
			if err := common.Unmarshal([]byte(p.State), &s); err != nil {
				return err
			}
		}
		valid = valid && s.Guild != nil && s.Guild.Code == entry.GuildCode
		if valid {
			guild, err := getGachaGuildView(tx, entry.UserID, &s, time.UnixMilli(e.StartAt))
			if err != nil {
				return err
			}
			valid = guild != nil && guild.Code == entry.GuildCode
			if valid {
				entry.GuildName = guild.Name
			}
		}
		var user User
		if valid {
			err := tx.Select("status").First(&user, entry.UserID).Error
			if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
			valid = err == nil && user.Status == common.UserStatusEnabled
		}
		entry.Status = "invalid"
		if valid {
			entry.Status = "locked"
			if ranks[entry.GuildCode] == nil {
				ranks[entry.GuildCode] = &GachaGuildWarRank{Edition: e.ID, Code: entry.GuildCode, Name: entry.GuildName}
			}
			ranks[entry.GuildCode].Members++
		}
		if err := tx.Save(&entry).Error; err != nil {
			return err
		}
	}
	codes := make([]string, 0, len(ranks))
	for code := range ranks {
		codes = append(codes, code)
	}
	slices.Sort(codes)
	rng := guildWarRNG(e, 0, 0, 0)
	rng.Shuffle(len(codes), func(i, j int) { codes[i], codes[j] = codes[j], codes[i] })
	// Existing ranked guilds seed first; a fixed random draw breaks only new
	// entrants' ties. The resulting complete bracket is persisted once.
	var previous GachaGuildWarEdition
	prior := map[string]int{}
	err := tx.Where("id < ? AND status = ?", e.ID, "settled").Order("id DESC").First(&previous).Error
	if err == nil {
		var rows []GachaGuildWarRank
		if err := tx.Where("edition = ?", previous.ID).Find(&rows).Error; err != nil {
			return err
		}
		for _, r := range rows {
			prior[r.Code] = r.Rank
		}
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	slices.SortStableFunc(codes, func(a, b string) int {
		x, y := prior[a], prior[b]
		if x == 0 {
			x = len(prior) + 1
		}
		if y == 0 {
			y = len(prior) + 1
		}
		return x - y
	})
	e.Guilds = len(codes)
	e.Round = 0
	e.Status = "active"
	size := 1
	for size < len(codes) {
		size *= 2
	}
	positions := guildWarSeedPositions(size)
	group := make([]string, size)
	for i, seed := range positions {
		if seed <= len(codes) {
			group[i] = codes[seed-1]
		}
	}
	for _, code := range codes {
		r := ranks[code]
		r.Low, r.High = 1, len(codes)
		if err := tx.Create(r).Error; err != nil {
			return err
		}
	}
	groups := [][]string{group}
	if len(codes) <= 1 {
		return finishGuildWar(tx, e, groups, time.UnixMilli(e.StartAt))
	}
	return prepareGuildWarRound(tx, e, groups)
}

func prepareGuildWarRound(tx *gorm.DB, e *GachaGuildWarEdition, groups [][]string) error {
	e.Round++
	raw, err := common.Marshal(groups)
	if err != nil {
		return err
	}
	e.Groups = GachaDocument(raw)
	var ranks []GachaGuildWarRank
	if err := tx.Where("edition = ?", e.ID).Find(&ranks).Error; err != nil {
		return err
	}
	names := map[string]string{}
	for _, r := range ranks {
		names[r.Code] = r.Name
	}
	offset, slot := 0, 0
	for _, group := range groups {
		for i := 0; i < len(group); i += 2 {
			m := GachaGuildWarMatch{Edition: e.ID, Round: e.Round, Slot: slot, LeftCode: group[i], RightCode: group[i+1], LeftName: names[group[i]], RightName: names[group[i+1]], Low: offset + 1, High: offset + len(group), Status: "pending", Checkpoint: GachaDocument("{}")}
			if m.LeftCode == "" || m.RightCode == "" {
				m.Status = "bye"
				m.Decision = "轮空晋级"
				m.Winner = m.LeftCode
				if m.Winner == "" {
					m.Winner = m.RightCode
				}
				if m.Winner != "" {
					if err := tx.Model(&GachaGuildWarRank{}).Where("edition = ? AND code = ?", e.ID, m.Winner).Update("byes", gorm.Expr("byes + ?", 1)).Error; err != nil {
						return err
					}
				}
			}
			if err := tx.Create(&m).Error; err != nil {
				return err
			}
			slot++
		}
		offset += len(group)
	}
	// Ranges use counts of real guilds in preceding/current brackets, while
	// the stored slot tree retains the padded size for deterministic advancement.
	low := 1
	slot = 0
	for _, group := range groups {
		n := 0
		for _, code := range group {
			if code != "" {
				n++
			}
		}
		for i := 0; i < len(group)/2; i++ {
			if err := tx.Model(&GachaGuildWarMatch{}).Where("edition = ? AND round = ? AND slot = ?", e.ID, e.Round, slot).Updates(map[string]any{"low": low, "high": max(low, low+n-1)}).Error; err != nil {
				return err
			}
			slot++
		}
		for _, code := range group {
			if code != "" {
				if err := tx.Model(&GachaGuildWarRank{}).Where("edition = ? AND code = ?", e.ID, code).Updates(map[string]any{"low": low, "high": low + n - 1}).Error; err != nil {
					return err
				}
			}
		}
		low += n
	}
	return tx.Save(e).Error
}

func initialGuildWarMembers(tx *gorm.DB, edition, code string) ([]guildWarMember, int64, error) {
	var entries []GachaGuildWarEntry
	if err := tx.Where("edition = ? AND guild_code = ? AND status = ?", edition, code, "locked").Order("user_id ASC").Find(&entries).Error; err != nil {
		return nil, 0, err
	}
	members := []guildWarMember{}
	var total int64
	for _, e := range entries {
		var team GachaAdventureDefense
		if err := common.Unmarshal([]byte(e.Team), &team); err != nil {
			return nil, 0, err
		}
		units, err := gachaSquadUnits(team.state(), "ally", "a")
		if err != nil {
			return nil, 0, err
		}
		for _, u := range units {
			total += int64(u.MaxHP)
		}
		members = append(members, guildWarMember{ID: e.UserID, Name: e.Name, Team: team, Health: recordAdventureHealth(units, nil), CombatVersion: 1})
	}
	if len(members) == 0 {
		return nil, 0, ErrGachaRunState
	}
	return members, total, nil
}

func guildWarAlive(members []guildWarMember) []int {
	ids := []int{}
	for i, m := range members {
		if m.Out == "" {
			ids = append(ids, i)
		}
	}
	return ids
}
func guildWarHealthAlive(h map[string]GachaAdventureHealth) bool {
	for _, v := range h {
		if v.HP > 0 {
			return true
		}
	}
	return false
}
func guildWarOutcome(health map[string]GachaAdventureHealth, lost bool) string {
	if !guildWarHealthAlive(health) {
		return "阵亡"
	}
	if lost {
		return "超时淘汰"
	}
	return ""
}

// HP/death and per-battle rescue/curio charges carry over. Restore the opening rage generated by the
// locked character configuration, including legitimate opening-rage bonuses.
func guildWarCarry(team *GachaAdventureDefense, h map[string]GachaAdventureHealth) (map[string]GachaAdventureHealth, error) {
	if h == nil {
		return nil, nil
	}
	units, err := gachaSquadUnits(team.state(), "ally", "a")
	if err != nil {
		return nil, err
	}
	copy := map[string]GachaAdventureHealth{}
	for _, u := range units {
		v, ok := h[u.GirlID]
		if !ok {
			return nil, ErrGachaRunState
		}
		v.Rage = u.Rage
		copy[u.GirlID] = v
	}
	return copy, nil
}
func guildWarEffectiveDamage(report *GachaBattleReport) [2]int64 {
	sides := map[string]int{}
	for _, u := range report.Allies {
		sides[u.UID] = 0
	}
	for _, wave := range report.Waves {
		for _, u := range wave {
			sides[u.UID] = 1
		}
	}
	damage := [2]int64{}
	for _, e := range report.Events {
		for _, target := range e.Targets {
			if target.Cost {
				continue
			}
			if side, ok := sides[target.UID]; ok {
				damage[1-side] += int64(target.Damage + target.Absorbed)
				damage[side] += int64(target.Reflected)
			}
		}
	}
	return damage
}

type guildWarPairTask struct {
	pair     int
	leftIdx  int
	rightIdx int
	leftHP   map[string]GachaAdventureHealth
	rightHP  map[string]GachaAdventureHealth
	seed     [2]uint64
}

type guildWarWavePlan struct {
	edition        GachaGuildWarEdition
	match          GachaGuildWarMatch
	expectedStatus string
	expectedWave   int
	nextWave       int
	checkpoint     guildWarCheckpoint
	pairs          []guildWarPairTask
	tieBreakSeed   [2]uint64
}

type guildWarWaveComputed struct {
	bouts      []GachaGuildWarBout
	status     string
	winner     string
	loser      string
	decision   string
	checkpoint GachaDocument
}

func guildWarWaveConcurrency() int {
	workers := gachaBattleWorkerCount()
	if workers < 1 {
		return 1
	}
	if workers > 4 {
		return 4
	}
	return workers
}

func prepareGuildWarWavePlan(tx *gorm.DB, e *GachaGuildWarEdition, m *GachaGuildWarMatch) (*guildWarWavePlan, error) {
	var c guildWarCheckpoint
	if err := common.Unmarshal([]byte(m.Checkpoint), &c); err != nil {
		return nil, err
	}
	expectedStatus := m.Status
	expectedWave := m.Wave
	if m.Status == "pending" {
		var err error
		c.Left, c.MaxHP[0], err = initialGuildWarMembers(tx, e.ID, m.LeftCode)
		if err != nil {
			return nil, err
		}
		c.Right, c.MaxHP[1], err = initialGuildWarMembers(tx, e.ID, m.RightCode)
		if err != nil {
			return nil, err
		}
	}
	a, b := guildWarAlive(c.Left), guildWarAlive(c.Right)
	if len(a) == 0 || len(b) == 0 {
		return nil, ErrGachaRunState
	}
	nextWave := m.Wave + 1
	rng := guildWarRNG(e, m.Round, m.Slot, nextWave)
	rng.Shuffle(len(a), func(i, j int) { a[i], a[j] = a[j], a[i] })
	rng.Shuffle(len(b), func(i, j int) { b[i], b[j] = b[j], b[i] })
	waiting := GachaGuildWarWaiting{Wave: nextWave, Left: []int{}, Right: []int{}}
	for _, i := range a[min(len(a), len(b)):] {
		waiting.Left = append(waiting.Left, c.Left[i].ID)
	}
	for _, i := range b[min(len(a), len(b)):] {
		waiting.Right = append(waiting.Right, c.Right[i].ID)
	}
	c.Waiting = append(c.Waiting, waiting)
	pairCount := min(len(a), len(b))
	pairs := make([]guildWarPairTask, 0, pairCount)
	for pair := 0; pair < pairCount; pair++ {
		leftIdx, rightIdx := a[pair], b[pair]
		left, right := &c.Left[leftIdx], &c.Right[rightIdx]
		lh, err := guildWarCarry(&left.Team, left.Health)
		if err != nil {
			return nil, err
		}
		rh, err := guildWarCarry(&right.Team, right.Health)
		if err != nil {
			return nil, err
		}
		pairs = append(pairs, guildWarPairTask{
			pair:     pair,
			leftIdx:  leftIdx,
			rightIdx: rightIdx,
			leftHP:   lh,
			rightHP:  rh,
			seed:     [2]uint64{rng.Uint64(), rng.Uint64()},
		})
	}
	tieBreakSeed := [2]uint64{rng.Uint64(), rng.Uint64()}
	return &guildWarWavePlan{
		edition:        *e,
		match:          *m,
		expectedStatus: expectedStatus,
		expectedWave:   expectedWave,
		nextWave:       nextWave,
		checkpoint:     c,
		pairs:          pairs,
		tieBreakSeed:   tieBreakSeed,
	}, nil
}

func executeGuildWarWavePlan(ctx context.Context, plan *guildWarWavePlan) (*guildWarWaveComputed, error) {
	type pairOutcome struct {
		bout *GachaCompetitionBout
		lh   map[string]GachaAdventureHealth
		rh   map[string]GachaAdventureHealth
	}
	outcomes := make([]pairOutcome, len(plan.pairs))
	runCtx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	sem := make(chan struct{}, guildWarWaveConcurrency())
	var wg sync.WaitGroup
	for idx := range plan.pairs {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			select {
			case sem <- struct{}{}:
			case <-runCtx.Done():
				return
			}
			defer func() { <-sem }()
			task := plan.pairs[i]
			left := &plan.checkpoint.Left[task.leftIdx]
			right := &plan.checkpoint.Right[task.rightIdx]
			// Busy means the worker never accepted this fight. Allow just
			// this pair one more admission attempt with the exact same seed.
			for attempt := 0; runCtx.Err() == nil; attempt++ {
				pairRNG := rand.New(rand.NewPCG(task.seed[0], task.seed[1]))
				bout, lh, rh, err := gachaGuildWarFightFn(&left.Team, &right.Team, task.leftHP, task.rightHP, pairRNG)
				if attempt == 0 && errors.Is(err, ErrGachaBattleBusy) {
					continue
				}
				if err != nil {
					cancel(fmt.Errorf("edition=%s round=%d slot=%d wave=%d pair=%d: %w",
						plan.edition.ID, plan.match.Round, plan.match.Slot, plan.nextWave, task.pair, err))
					return
				}
				outcomes[i] = pairOutcome{bout: bout, lh: lh, rh: rh}
				return
			}
		}(idx)
	}
	wg.Wait()
	if err := context.Cause(runCtx); err != nil {
		return nil, err
	}
	c := &plan.checkpoint
	bouts := make([]GachaGuildWarBout, 0, len(plan.pairs))
	for idx, task := range plan.pairs {
		out := outcomes[idx]
		bout, lh, rh := out.bout, out.lh, out.rh
		left, right := &c.Left[task.leftIdx], &c.Right[task.rightIdx]
		left.Health, right.Health = lh, rh
		stats := guildWarCombatStats(bout.Report)
		guildWarAccumulateStats(left, stats.Cards[0])
		guildWarAccumulateStats(right, stats.Cards[1])
		left.LastWave, right.LastWave = plan.nextWave, plan.nextWave
		left.Out = guildWarOutcome(lh, !bout.LeftWin)
		right.Out = guildWarOutcome(rh, bout.LeftWin)
		if left.Out == "阵亡" && right.Out == "阵亡" {
			bout.Decision = "双方同时全灭，双方成员均阵亡"
		}
		damage := guildWarEffectiveDamage(bout.Report)
		for i := range damage {
			c.Damage[i] += damage[i]
		}
		report, err := common.Marshal(bout.Report)
		if err != nil {
			return nil, err
		}
		health, err := common.Marshal([]map[string]GachaAdventureHealth{lh, rh})
		if err != nil {
			return nil, err
		}
		bouts = append(bouts, GachaGuildWarBout{
			Edition:   plan.edition.ID,
			Round:     plan.match.Round,
			Slot:      plan.match.Slot,
			Wave:      plan.nextWave,
			Pair:      task.pair,
			LeftID:    left.ID,
			RightID:   right.ID,
			LeftName:  left.Name,
			RightName: right.Name,
			LeftOut:   left.Out,
			RightOut:  right.Out,
			Decision:  bout.Decision,
			Report:    GachaDocument(report),
			Health:    GachaDocument(health),
		})
	}
	status := "active"
	winner := plan.match.Winner
	loser := ""
	decision := plan.match.Decision
	a, b := guildWarAlive(c.Left), guildWarAlive(c.Right)
	if len(a) == 0 || len(b) == 0 {
		leftWin := len(a) > 0
		decision = "对方全部阵亡或超时淘汰"
		if len(a) == 0 && len(b) == 0 {
			x := new(big.Int).Mul(big.NewInt(c.Damage[0]), big.NewInt(c.MaxHP[0]))
			y := new(big.Int).Mul(big.NewInt(c.Damage[1]), big.NewInt(c.MaxHP[1]))
			leftWin = x.Cmp(y) > 0
			decision = "双方同时全灭，按累计有效伤害占对方初始生命比例裁定"
			if x.Cmp(y) == 0 {
				tieRNG := rand.New(rand.NewPCG(plan.tieBreakSeed[0], plan.tieBreakSeed[1]))
				leftWin = tieRNG.IntN(2) == 0
				decision = "双方同时全灭且伤害比例相同，按固定等概率抽签裁定"
			}
		}
		winner = plan.match.RightCode
		loser = plan.match.LeftCode
		if leftWin {
			winner = plan.match.LeftCode
			loser = plan.match.RightCode
		}
		status = "played"
	}
	raw, err := common.Marshal(c)
	if err != nil {
		return nil, err
	}
	return &guildWarWaveComputed{
		bouts:      bouts,
		status:     status,
		winner:     winner,
		loser:      loser,
		decision:   decision,
		checkpoint: GachaDocument(raw),
	}, nil
}

func commitGuildWarWaveResult(tx *gorm.DB, plan *guildWarWavePlan, computed *guildWarWaveComputed) error {
	var current GachaGuildWarMatch
	if err := tx.Where("edition = ? AND round = ? AND slot = ?", plan.match.Edition, plan.match.Round, plan.match.Slot).First(&current).Error; err != nil {
		return err
	}
	if current.Status != plan.expectedStatus || current.Wave != plan.expectedWave {
		return nil
	}
	if len(computed.bouts) > 0 {
		if err := tx.CreateInBatches(&computed.bouts, 50).Error; err != nil {
			return err
		}
	}
	if computed.status == "played" {
		if err := tx.Model(&GachaGuildWarRank{}).Where("edition = ? AND code = ?", plan.edition.ID, computed.winner).Update("wins", gorm.Expr("wins + ?", 1)).Error; err != nil {
			return err
		}
		if err := tx.Model(&GachaGuildWarRank{}).Where("edition = ? AND code = ?", plan.edition.ID, computed.loser).Update("losses", gorm.Expr("losses + ?", 1)).Error; err != nil {
			return err
		}
	}
	current.Wave = plan.nextWave
	current.Status = computed.status
	current.Winner = computed.winner
	current.Decision = computed.decision
	current.Checkpoint = computed.checkpoint
	// Slot zero is a valid composite key. GORM Save treats a zero primary-key
	// component as a new row, so the first match must be updated explicitly.
	updated := tx.Model(&GachaGuildWarMatch{}).
		Where("edition = ? AND round = ? AND slot = ? AND status = ? AND wave = ?", current.Edition, current.Round, current.Slot, plan.expectedStatus, plan.expectedWave).
		Select("wave", "status", "winner", "decision", "checkpoint").Updates(&current)
	if updated.Error != nil {
		return updated.Error
	}
	if updated.RowsAffected != 1 {
		return ErrGachaConcurrent
	}
	return nil
}

func finishGuildWar(tx *gorm.DB, e *GachaGuildWarEdition, groups [][]string, now time.Time) error {
	rules, err := guildWarProductionRules(e.Hourly)
	if err != nil {
		return err
	}
	rank := 0
	for _, group := range groups {
		for _, code := range group {
			if code == "" {
				continue
			}
			rank++
			if err := tx.Model(&GachaGuildWarRank{}).Where("edition = ? AND code = ?", e.ID, code).Updates(map[string]any{"rank_position": rank, "low": rank, "high": rank}).Error; err != nil {
				return err
			}
			hourly, num, den := e.Hourly, int64(1), int64(1)
			if e.Version == guildWarVersion {
				hourly, num, den, err = rules.island(rank, e.Guilds)
				if err != nil {
					return err
				}
			} else if e.Guilds > 1 {
				den = int64(e.Guilds - 1)
				num = den + 2*int64(e.Guilds-rank)
			} else if e.Version == "guild-war-2-daily" {
				num = 3
			}
			var entries []GachaGuildWarEntry
			if err := tx.Where("edition = ? AND guild_code = ? AND status = ?", e.ID, code, "locked").Find(&entries).Error; err != nil {
				return err
			}
			for _, entry := range entries {
				island := GachaGuildWarIsland{Edition: e.ID, UserID: entry.UserID, GuildName: entry.GuildName, Rank: rank, StartAt: e.StartAt, EndAt: e.EndAt, Numerator: num, Denominator: den, Version: 1, Hourly: hourly, Claimed: GachaDocument("{}")}
				if err := tx.Create(&island).Error; err != nil {
					return err
				}
			}
		}
	}
	if rank != e.Guilds {
		return ErrGachaRunState
	}
	e.Status = "settled"
	e.CompletedAt = now.UnixMilli()
	raw, err := common.Marshal(groups)
	if err != nil {
		return err
	}
	e.Groups = GachaDocument(raw)
	return tx.Save(e).Error
}

func advanceGuildWarOrPlanWave(tx *gorm.DB, e *GachaGuildWarEdition, now time.Time) (*guildWarWavePlan, error) {
	var matches []GachaGuildWarMatch
	if err := tx.Where("edition = ? AND round = ?", e.ID, e.Round).Order("slot ASC").Find(&matches).Error; err != nil {
		return nil, err
	}
	for i := range matches {
		if matches[i].Status == "pending" || matches[i].Status == "active" {
			return prepareGuildWarWavePlan(tx, e, &matches[i])
		}
	}
	var groups [][]string
	if err := common.Unmarshal([]byte(e.Groups), &groups); err != nil {
		return nil, err
	}
	next := [][]string{}
	slot := 0
	for _, group := range groups {
		winners, losers := []string{}, []string{}
		for i := 0; i < len(group); i += 2 {
			if slot >= len(matches) {
				return nil, ErrGachaRunState
			}
			m := matches[slot]
			slot++
			loser := m.RightCode
			if m.Winner == m.RightCode {
				loser = m.LeftCode
			}
			winners = append(winners, m.Winner)
			losers = append(losers, loser)
		}
		next = append(next, winners, losers)
	}
	if len(next) == 0 {
		return nil, ErrGachaRunState
	}
	if len(next[0]) == 1 {
		return nil, finishGuildWar(tx, e, next, now)
	}
	return nil, prepareGuildWarRound(tx, e, next)
}

func hasPendingGachaGuildWarWork(db *gorm.DB, now time.Time) (bool, error) {
	dueLock, err := hasDueGachaGuildWarLock(db, now)
	if err != nil || dueLock {
		return dueLock, err
	}
	var active struct{ ID string }
	err = db.Model(&GachaGuildWarEdition{}).Select("id").Where("status = ?", "active").Limit(1).Take(&active).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

// Each worker tick commits at most one wave, or one round transition. A crash
// cannot discard already committed waves or reroll their original reports.
func SettleGachaGuildWars(ctx context.Context, now time.Time) error {
	if ctx == nil {
		ctx = context.Background()
	}
	pending, err := hasPendingGachaGuildWarWork(DB.WithContext(ctx), now)
	if err != nil || !pending {
		return err
	}
	var plan *guildWarWavePlan
	err = gachaTransaction(func(tx *gorm.DB) error {
		plan = nil
		tx = tx.WithContext(ctx)
		if err := lockDueGachaGuildWars(tx, now); err != nil {
			return err
		}
		var e GachaGuildWarEdition
		err := tx.Where("status = ?", "active").Order("start_at ASC").First(&e).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		plan, err = advanceGuildWarOrPlanWave(tx, &e, now)
		return err
	})
	// The independent hourly purge owns retention. A maintenance failure
	// must never turn a committed settlement into a failed worker tick.
	if err != nil || plan == nil {
		return err
	}
	computed, err := executeGuildWarWavePlan(ctx, plan)
	if err != nil {
		return err
	}
	return gachaTransaction(func(tx *gorm.DB) error {
		tx = tx.WithContext(ctx)
		if _, err := lockGachaCompetition(tx, "guildwar", now); err != nil {
			return err
		}
		return commitGuildWarWaveResult(tx, plan, computed)
	})
}

// Called after a successful leave/kick, before committing membership changes.
// Retain a tombstone and advance its version, so a stale tab cannot re-enroll.
func invalidateGuildWarRegistration(tx *gorm.DB, userID int, now time.Time) error {
	return tx.Model(&GachaGuildWarEntry{}).Where("user_id = ? AND status = ? AND edition >= ?", userID, "open", gachaDay(now)).Updates(map[string]any{"status": "cancelled", "version": gorm.Expr("version + ?", 1)}).Error
}
