package model

import (
	"fmt"
	"maps"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

// GACHA_MONTH_SIMULATION=1 runs the full month against the real Node worker.
// Keep the account timeline separate from unrestricted combat coverage so a
// stage's unlock requirements, stamina or daily limits cannot mask a failure.
func TestGachaMonthEncounters(t *testing.T) {
	if os.Getenv("GACHA_MONTH_SIMULATION") != "1" {
		t.Skip("opt-in monthly battle simulation")
	}
	start := time.Date(2027, 1, 1, 9, 0, 0, 0, gameZone)
	stages := slices.Sorted(maps.Keys(gachaDifficulty.Stages))
	seen := map[string]bool{}
	played := 0
	for day := range 31 {
		now := start.AddDate(0, 0, day)
		t.Run(gachaDay(now), func(t *testing.T) {
			// Rotate through the whole card catalog, including newly added skills.
			squad := func(offset int) []string {
				var ids []string
				for slot := range GachaSquadLimit {
					id := gachaCatalog.Girls[(day*2*GachaSquadLimit+offset+slot)%len(gachaCatalog.Girls)].ID
					ids = append(ids, id)
					seen[id] = true
				}
				return ids
			}
			left, right := squad(0), squad(GachaSquadLimit)
			a := difficultyPlayer(left, 120, 12, 75, true)
			b := difficultyPlayer(right, 120, 12, 75, true)
			attack, defense := adventureDefense(a), adventureDefense(b)
			check := func(label string, report *GachaBattleReport, err error) {
				t.Helper()
				if err != nil || report == nil || len(report.Events) == 0 || report.Version != gachaBattleReportVersion {
					t.Errorf("%s: missing or invalid battle report, error=%v", label, err)
					return
				}
				played++
			}
			for i := day; i < len(stages); i += 31 {
				key := stages[i]
				state, stage, _ := difficultyScene(t, key, left, now)
				report, err := simulateGachaCombat(state, stage, difficultyRNG(i))
				check(key, report, err)
			}
			rng := difficultyRNG(day + 1000)
			for _, ladder := range []bool{false, true} {
				report, err := simulateGachaArenaRules(a, b, rng, ladder)
				check(fmt.Sprintf("arena ladder=%t", ladder), report, err)
			}
			island := &GachaAdventureDay{}
			report, err := fightAdventure(a, island, b, rng)
			check("adventure", report, err)
			if err == nil && report != nil && report.AliveN > 0 {
				if report.Win {
					island.Enemy = nil
				}
				report, err = fightAdventure(a, island, b, rng)
				check("adventure carry", report, err)
			}
			_, guild := guildTestState(now)
			report, err = simulateGuildRaid(a, guild, day%len(guildRaids), rng)
			check("guild raid", report, err)
			war, _, _, err := fightGachaCompetition(&attack, &defense, nil, nil, rng)
			if err != nil || war == nil {
				t.Errorf("guild war: %v", err)
			} else {
				check("guild war", war.Report, nil)
			}
			bout, err := fightGachaBountyBout(&attack, &defense, rng)
			if err != nil || bout == nil {
				t.Errorf("bounty: %v", err)
			} else {
				check("bounty", bout.Report, nil)
			}
			tower := &GachaTowerState{Locked: &attack, Blessing: "edge", Path: []string{"blade"}}
			req, err := towerBattleRequest(tower, rng.Uint32())
			require.NoError(t, err)
			report, err = runEncounterReport("tower", req, len(left))
			check("tower", report, err)
			hp := []int64{900000000, 400000000, 100000000, 0}[day%4]
			replay, err := simulateGachaWorldBoss(a, left, 1, hp, 1000000000, false, hp == 0)
			if err != nil || replay == nil || len(replay.Events) == 0 {
				t.Errorf("world boss: %v", err)
			} else {
				played++
			}
		})
	}
	require.Len(t, seen, len(gachaCatalog.Girls))
	t.Logf("%d completed battles across %d stages and %d cards", played, len(stages), len(seen))
}

func TestGachaMonthAccounts(t *testing.T) {
	if os.Getenv("GACHA_MONTH_SIMULATION") != "1" {
		t.Skip("opt-in monthly SQLite simulation")
	}
	spy := openGachaModelSQLite(t)
	start := time.Date(2027, 1, 1, 9, 0, 0, 0, gameZone)
	for _, pass := range []bool{false, true} {
		t.Run(fmt.Sprintf("star_pass=%t", pass), func(t *testing.T) {
			user := seedPerfVeteranPlayer(t, "month", start)
			require.NoError(t, gachaTransaction(func(tx *gorm.DB) error {
				player, s, err := loadGachaPlayer(tx, user.Id, start)
				if err != nil {
					return err
				}
				s.Progression.Permits = 31
				if pass {
					s.Mailbox.Redeemed[gachaStarPassMarker] = true
				}
				return storeGachaPlayer(tx, player, s, start)
			}))
			lanes := 1
			if pass {
				lanes = 3
			}
			claims, trials := 0, 0
			for day := range 31 {
				now := start.AddDate(0, 0, day)
				date, month := gachaDay(now), now.Format("2006-01")
				action := func(in GachaActionIntent) *GachaActionResult {
					t.Helper()
					in.RequestID = uuid.NewString()
					out, err := ApplyGachaAction(user.Id, in, now)
					require.NoError(t, err, "%s %s", date, in.Action)
					return out
				}
				one, zero := 1, 0
				action(GachaActionIntent{Action: "checkin_claim", ItemID: &date})
				action(GachaActionIntent{Action: "gacha", Count: &one})
				action(GachaActionIntent{Action: "gold_draw", Count: &one, Choice: &date, ItemID: &gachaGoldDrawRules.Version})
				wish := almanacWishes[day%len(almanacWishes)]
				out := action(GachaActionIntent{Action: "almanac_trial", ItemID: &month, Count: &zero, Choice: &wish})
				require.NotEmpty(t, out.Practice)
				trials += len(out.Practice)
				for _, stage := range []string{"s1", "res_manifest"} {
					now = now.Add(time.Hour)
					id := uuid.NewString()
					run, err := StartGachaRun(user.Id, stage, id, now)
					require.NoError(t, err, "%s start %s", date, stage)
					require.NotNil(t, run.Result)
					require.NotEmpty(t, run.Result.Events)
					retry, err := StartGachaRun(user.Id, stage, id, now)
					require.NoError(t, err)
					require.Equal(t, run.ID, retry.ID)
					now = time.UnixMilli(run.ReadyAt).In(gameZone)
					_, err = FinishGachaRun(user.Id, run.ID, false, now)
					require.NoError(t, err, "%s finish %s", date, stage)
					_, err = FinishGachaRun(user.Id, run.ID, false, now)
					require.NoError(t, err)
				}
				profile, err := GetGachaProfile(user.Id, now)
				require.NoError(t, err, date)
				s := profile.Save
				require.Equal(t, date, s.Daily.Date)
				require.Equal(t, day+1, s.CheckinStreak)
				require.Len(t, s.Almanac.Claimed, lanes)
				require.Len(t, s.Almanac.Pages, min(4, 1+day/7))
				if loot, _ := s.Almanac.pending(); len(loot) > 0 {
					action(GachaActionIntent{Action: "almanac_claim", ItemID: &month})
					claims++
				}
				spy.reset()
			}
			require.Positive(t, claims)
			t.Logf("31 check-ins, 62 settled runs with retries, %d trial reports, %d claims", trials, claims)
			next, err := GetGachaProfile(user.Id, start.AddDate(0, 1, 0))
			require.NoError(t, err)
			require.Equal(t, "2027-02", next.Save.Almanac.Month)
			require.Len(t, next.Save.Almanac.Claimed, lanes)
			require.Zero(t, next.Save.Almanac.XP)
			require.Empty(t, next.Save.Checkins)
		})
	}
}
