package model_test

import (
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func runGachaContractTermsMatrix(t *testing.T, now time.Time) {
	// Signing scenarios run outside the explicit 00:00?04:00 grace window.
	local := now.In(time.FixedZone("CST", 8*3600))
	now = time.Date(local.Year(), local.Month(), local.Day(), 12, 0, 0, 0, local.Location())
	t.Run("retired_secondary_training_and_contract_shop_replay", func(t *testing.T) {
		user := gachaVeteran(t, now)
		s := gachaState(t, user.Id, now)
		id, branch, rank := "c01", "sweep", 0
		s.Girls[id].Level, s.Girls[id].Star, s.Girls[id].Awakening, s.Girls[id].Branch = 60, 5, 3, "focus"
		s.Progression.Marks = 500
		seedGachaState(t, user.Id, s)
		in := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "secondary_train", GirlID: &id, Choice: &branch, Count: &rank}
		_, err := model.ApplyGachaAction(user.Id, in, now)
		require.ErrorIs(t, err, model.ErrGachaCultivationLocked)
		require.Equal(t, 500, gachaState(t, user.Id, now).Progression.Marks)
		choice := "title"
		buy := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "contract_shop", Choice: &choice}
		first, err := model.ApplyGachaAction(user.Id, buy, now)
		require.NoError(t, err)
		again, err := model.ApplyGachaAction(user.Id, buy, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, first, again)
		require.Equal(t, 350, gachaState(t, user.Id, now).Progression.Marks)
	})
	t.Run("contract_orders_free_reroll_serializes_and_replays", func(t *testing.T) {
		user := gachaVeteran(t, now)
		s := gachaState(t, user.Id, now)
		s.Dispatch.Credit, s.Gold = 700, 600*testGoldUnit
		seedGachaState(t, user.Id, s)
		s = gachaState(t, user.Id, now)
		require.NotNil(t, s.Daily.Dispatch.Order)
		old, day, choice, revision := s.Daily.Dispatch.Order.GirlID, s.Daily.Date, "free", 1
		requests := make(chan model.GachaActionIntent, 2)
		var group sync.WaitGroup
		for range 2 {
			group.Add(1)
			go func() {
				defer group.Done()
				in := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "contract_order_reroll", ItemID: &day, Choice: &choice, Count: &revision}
				if _, err := model.ApplyGachaAction(user.Id, in, now); err == nil {
					requests <- in
				}
			}()
		}
		group.Wait()
		close(requests)
		require.Len(t, requests, 1)
		in := <-requests
		first, err := model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		replayed, err := model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, first, replayed)
		require.NotEqual(t, old, first.Save.Daily.Dispatch.Order.GirlID)
		require.Equal(t, 2, first.Save.Daily.Dispatch.Order.Revision)
		require.Equal(t, 600*testGoldUnit, gachaState(t, user.Id, now).Gold)
	})
	t.Run("contract_letters_capacity_and_one_time_concurrent_claim", func(t *testing.T) {
		user := gachaVeteran(t, now)
		s := gachaState(t, user.Id, now)
		day, id := s.Daily.Date, "c01"
		s.Dispatch.Letters = map[string]int{id: 3}
		s.Girls[id].Shards = 1_000_000_000
		seedGachaState(t, user.Id, s)
		in := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "contract_letter_claim", ItemID: &day, Choice: &id}
		_, err := model.ApplyGachaAction(user.Id, in, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		s = gachaState(t, user.Id, now)
		require.False(t, s.Dispatch.LetterClaimed[id])
		s.Girls[id].Shards = 0
		seedGachaState(t, user.Id, s)
		results := make(chan bool, 2)
		var group sync.WaitGroup
		for range 2 {
			group.Add(1)
			go func() {
				defer group.Done()
				request := in
				request.RequestID = uuid.NewString()
				_, err := model.ApplyGachaAction(user.Id, request, now)
				if err == nil {
					results <- true
				}
			}()
		}
		group.Wait()
		close(results)
		require.Len(t, results, 1)
		s = gachaState(t, user.Id, now)
		require.True(t, s.Dispatch.LetterClaimed[id])
		require.Equal(t, 3, s.Girls[id].Shards)
	})
	t.Run("contract_preview_replays_without_progress_or_spending", func(t *testing.T) {
		user := gachaVeteran(t, now)
		s := gachaState(t, user.Id, now)
		s.ModeSquads = map[string][]string{"voyage": {"c01"}}
		seedGachaState(t, user.Id, s)
		day, leader, base := s.Daily.Date, "c01", "courier"
		sign, err := model.ApplyGachaAction(user.Id, model.GachaActionIntent{RequestID: uuid.NewString(), Action: "contract_sign", ItemID: &day, GirlID: &leader, Choice: &base}, now)
		require.NoError(t, err)
		stage, revision, sweep := "s1", 1, false
		in := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "contract_preview", ItemID: &stage, Choice: &day, Count: &revision, Enabled: &sweep}
		first, err := model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		replayed, err := model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, first, replayed)
		requireGachaWireEqual(t, sign.Save.Daily.Dispatch.Contract, first.Save.Daily.Dispatch.Contract)
		require.Equal(t, sign.Save.Stamina, first.Save.Stamina)
		require.Equal(t, sign.Save.Gold, first.Save.Gold)
		require.Equal(t, sign.Save.Mats, first.Save.Mats)
		require.Equal(t, 12, first.ContractPreview.Samples)
	})
	t.Run("contract_terms_concurrent_resign_and_receipt", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		day, leader, choice := state.Daily.Date, "c01", "courier+a4"
		in := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "contract_sign", ItemID: &day, GirlID: &leader, Choice: &choice}
		out, err := model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		replayed, err := model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		requireGachaWireEqual(t, out, replayed)
		choice = "breach"
		revision := 1
		results := make(chan model.GachaActionIntent, 2)
		var group sync.WaitGroup
		for range 2 {
			group.Add(1)
			go func() {
				defer group.Done()
				change := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "contract_resign", ItemID: &day, GirlID: &leader, Choice: &choice, Count: &revision}
				if _, err := model.ApplyGachaAction(user.Id, change, now); err == nil {
					results <- change
				}
			}()
		}
		group.Wait()
		close(results)
		require.Len(t, results, 1)
		change := <-results
		out, err = model.ApplyGachaAction(user.Id, change, now)
		require.NoError(t, err)
		require.Equal(t, 2, out.Save.Daily.Dispatch.Contract.Revision)
		require.Empty(t, out.Save.Daily.Dispatch.Contract.Terms)
		require.Equal(t, "breach", gachaState(t, user.Id, now).Daily.Dispatch.Contract.ID)
	})
	t.Run("contract_fragments_capacity_rollback_and_concurrent_last_exchange", func(t *testing.T) {
		user := gachaVeteran(t, now)
		state := gachaState(t, user.Id, now)
		state.Mats["gem_ticket_fragment"] = 5
		state.Mats["gem_ticket"] = 1_000_000_000
		seedGachaState(t, user.Id, state)
		day, ticket := state.Daily.Date, "gem_ticket"
		in := model.GachaActionIntent{RequestID: uuid.NewString(), Action: "contract_fragment_exchange", ItemID: &day, Choice: &ticket}
		_, err := model.ApplyGachaAction(user.Id, in, now)
		require.ErrorIs(t, err, model.ErrGachaCapacity)
		state = gachaState(t, user.Id, now)
		require.Equal(t, 5, state.Mats["gem_ticket_fragment"])
		state.Mats["gem_ticket"] = 0
		seedGachaState(t, user.Id, state)
		results := make(chan model.GachaActionIntent, 2)
		var group sync.WaitGroup
		for range 2 {
			group.Add(1)
			go func() {
				defer group.Done()
				request := in
				request.RequestID = uuid.NewString()
				if _, err := model.ApplyGachaAction(user.Id, request, now); err == nil {
					results <- request
				}
			}()
		}
		group.Wait()
		close(results)
		require.Len(t, results, 1)
		in = <-results
		out, err := model.ApplyGachaAction(user.Id, in, now)
		require.NoError(t, err)
		require.Zero(t, out.Save.Mats["gem_ticket_fragment"])
		require.Equal(t, 1, out.Save.Mats["gem_ticket"])
		require.Equal(t, 1, gachaState(t, user.Id, now).Mats["gem_ticket"])
	})
}
