package model_test

import (
	"encoding/json"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// Called from the existing real SQLite/MySQL/PostgreSQL matrix.
func runGachaExchangeDailyMatrix(t *testing.T) {
	t.Run("exchange_over100_keeps_wallet_capacity_and_concurrent_replay_guards", func(t *testing.T) {
		now := time.Date(2026, 11, 30, 23, 59, 59, 0, time.FixedZone("Beijing", 8*3600))
		user := gachaVeteran(t, now)
		quota := 350*model.GachaArenaQuotaPerE + 123
		require.NoError(t, model.DB.Model(&user).Update("quota", quota).Error)
		before := gachaState(t, user.Id, now)
		before.Daily.ShopBought = map[string]int{"gold": 20}
		seedGachaState(t, user.Id, before)
		profile, err := model.GetGachaProfile(user.Id, now)
		require.NoError(t, err)
		rules, err := json.Marshal(profile.TokenExchange)
		require.NoError(t, err)
		require.JSONEq(t, `{"enabled":true,"quota_per_token":500000,"max_count":1000000000}`, string(rules))
		command := func(count int) model.GachaActionIntent {
			return model.GachaActionIntent{Action: "token_exchange", Count: &count, RequestID: uuid.NewString()}
		}
		first, err := model.ApplyGachaAction(user.Id, command(99), now)
		require.NoError(t, err)
		require.Equal(t, before.Token+99, first.Save.Token)
		duplicate := command(151)
		replies := make([]*model.GachaActionResult, 2)
		errs := make([]error, 2)
		var wg sync.WaitGroup
		for i := range 2 {
			wg.Go(func() { replies[i], errs[i] = model.ApplyGachaAction(user.Id, duplicate, now) })
		}
		wg.Wait()
		for _, err := range errs {
			require.NoError(t, err, "single and cumulative exchanges may both exceed 100")
		}
		requireGachaWireEqual(t, replies[0], replies[1])
		full := replies[0]
		require.Equal(t, before.Token+250, full.Save.Token)
		require.Equal(t, before.Daily.ShopBought, full.Save.Daily.ShopBought)
		require.Equal(t, &model.GachaTokenExchangeReceipt{Count: 151, CostQuota: 151 * model.GachaArenaQuotaPerE, WalletQuota: quota - 250*model.GachaArenaQuotaPerE}, full.Exchange)
		var receipts int64
		require.NoError(t, model.DB.Model(&model.GachaAction{}).Where("user_id = ? AND request_id = ?", user.Id, duplicate.RequestID).Count(&receipts).Error)
		require.EqualValues(t, 1, receipts)
		intents := []model.GachaActionIntent{command(100), command(100)}
		for i := range 2 {
			wg.Go(func() { replies[i], errs[i] = model.ApplyGachaAction(user.Id, intents[i], now) })
		}
		wg.Wait()
		winner := 0
		if errs[0] != nil {
			winner = 1
		}
		require.NoError(t, errs[winner])
		require.ErrorIs(t, errs[1-winner], model.ErrGachaWalletFunds, "wallet sufficiency still serializes competing debits")
		require.Equal(t, before.Token+350, replies[winner].Save.Token)
		var wallet model.User
		require.NoError(t, model.DB.First(&wallet, user.Id).Error)
		require.Equal(t, 123, wallet.Quota)
		tomorrow := now.Add(time.Second)
		replay, err := model.ApplyGachaAction(user.Id, duplicate, tomorrow)
		require.NoError(t, err)
		requireGachaSlimReceiptReplayEqual(t, full, replay, "a replay remains the original receipt across midnight")
		require.Equal(t, before.Token+350, replay.Save.Token)
		profile, err = model.GetGachaProfile(user.Id, tomorrow)
		require.NoError(t, err)
		require.Equal(t, before.Token+350, profile.Save.Token)
		require.Empty(t, profile.Save.Daily.ShopBought)
		require.Equal(t, 123, profile.Quota)
		_, err = model.ApplyGachaAction(user.Id, command(1), tomorrow)
		require.ErrorIs(t, err, model.ErrGachaWalletFunds)
	})
}
