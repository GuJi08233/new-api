package service

import (
	"context"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/binance"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSprintValuationParity(t *testing.T) {
	setupTradeMarketTest(t, nil)
	for _, table := range []any{&model.TradeSprint{}, &model.TradeSprintEntry{}, &model.TradePredictionSeriesPosition{}, &model.TradeShortOrder{}, &model.TradeSpotAssetLoan{}} {
		require.NoError(t, model.DB.AutoMigrate(table))
		t.Cleanup(func() { require.NoError(t, model.DB.Where("1 = 1").Delete(table).Error) })
	}
	setting := operation_setting.GetTradeSetting().Clone()
	setting.SprintEnabled = true
	setting.SprintEntryFeeUsd = 10
	operation_setting.SetTradeSettingForTest(setting)
	unit, err := model.TradeQuotaPerUsd()
	require.NoError(t, err)
	fundTradeTestUser(t, 7611, "30")
	fundTradeTestUser(t, 7612, "191")
	require.NoError(t, model.DB.Create(&model.TradePosition{UserId: 7611, Symbol: "BTCUSDT", Qty: 100000000, Cost: 78 * unit}).Error)
	require.NoError(t, model.DB.Create(&model.TradeSpotAssetLoan{UserId: 7612, Symbol: "BTCUSDT", Principal: 100000000, Proceeds: 77 * unit, ChargedUntil: time.Now().Unix() + 7200, DailyRate: "0.001"}).Error)
	setTradeTestBook(1, tradeTestLevels("80", "1"), tradeTestLevels("81", "1"))
	tradeMarket.tickers["BTCUSDT"] = binance.Ticker{Close: tradeTestDecimal("82")}
	syncAt := tradeMarket.bookSyncedAt
	t.Cleanup(func() { tradeMarket.bookSyncedAt = syncAt })
	tradeMarket.bookSyncedAt = time.Now()
	// 固定报名窗口，不依赖测试执行时刻距离自然封盘的时间。
	now := time.Now()
	key, _, _, _, _ := sprintWindowFor(model.TradeSprintKind4H, now)
	sprint, err := model.EnsureTradeSprint(model.TradeSprint{PeriodKey: key, Kind: model.TradeSprintKind4H, StartTime: now.Unix() - 60, DurationSec: 14400, RegisterDeadline: now.Unix() + 3600, EndTime: now.Unix() + 7200, EntryFee: 10 * unit, FeeBps: 500})
	require.NoError(t, err)
	ids := []int{7611, 7612}
	for _, id := range ids {
		entry, err := JoinCurrentTradeSprint(context.Background(), id, sprint.Kind)
		require.NoError(t, err)
		assert.Equal(t, 100*unit, entry.StartEquity)
	}
	require.NoError(t, model.DB.Model(&model.TradeAccount{}).Where("user_id = ?", 7611).Updates(map[string]any{"cash": 25 * unit, "bonus_principal": 5 * unit}).Error)
	require.NoError(t, model.DB.First(sprint, sprint.Id).Error)
	entries, err := model.ListTradeSprintEntries(sprint.Id)
	require.NoError(t, err)
	for _, id := range ids {
		_, me, err := buildSprintStandings(*sprint, entries, id)
		require.NoError(t, err)
		require.NotNil(t, me)
		assert.Zero(t, me.ReturnRate)
		assert.Zero(t, me.Profit)
	}
	order := model.TradeShortOrder{UserId: 7611, Kind: model.TradeShortKindFlash, Mode: model.TradeShortModeInstant, SymbolA: "BTCUSDT", Status: model.TradeShortStatusActive, Stake: 2 * unit, ExpiresAt: now.Unix() + 60}
	require.NoError(t, model.DB.Create(&order).Error)
	_, _, err = valueSprintEquity(context.Background(), ids, true)
	require.ErrorIs(t, err, model.ErrTradeMarkUnavailable)
	inFlight, _, err := valueSprintEquity(context.Background(), ids, false)
	require.NoError(t, err)
	assert.Equal(t, 107*unit, inFlight[7611].Value)
	require.NoError(t, model.DB.Model(&order).Update("expires_at", now.Unix()-1).Error)
	_, _, err = valueSprintEquity(context.Background(), ids, false)
	require.ErrorIs(t, err, model.ErrTradeMarkUnavailable)
	require.NoError(t, model.DB.Delete(&order).Error)
	values, _, err := valueSprintEquity(context.Background(), ids, false)
	require.NoError(t, err)
	setTradeTestBook(2, nil, nil)
	_, _, err = valueSprintEquity(context.Background(), ids, false)
	require.ErrorIs(t, err, model.ErrTradeMarkUnavailable)
	end := now.Unix() - 60
	require.NoError(t, model.DB.Model(sprint).Update("end_time", end).Error)
	require.ErrorIs(t, model.SettleTradeSprint(sprint.Id), model.ErrTradeMarkUnavailable)
	require.NoError(t, model.FreezeTradeSprintEntries(end, end-1, values))
	settleEndedSprints()
	final, err := model.ListTradeSprintEntries(sprint.Id)
	require.NoError(t, err)
	require.Len(t, final, 2)
	for i, row := range final {
		assert.Equal(t, entries[i].StartEquity, row.EndEquity)
		assert.Equal(t, entries[i].StartNetIn, row.EndNetIn)
		assert.Zero(t, row.ReturnBps)
		assert.Equal(t, model.TradeSprintEntrySettled, row.Status)
	}
}

func TestSprintCutoffIndependentOfPayoutOrder(t *testing.T) {
	for _, kind := range []string{model.TradeSprintKindDaily, model.TradeSprintKind4H} {
		t.Run(kind, func(t *testing.T) {
			setupTradeMarketTest(t, nil)
			require.NoError(t, model.DB.AutoMigrate(&model.TradeSprint{}, &model.TradeSprintEntry{}))
			t.Cleanup(func() {
				require.NoError(t, model.DB.Where("1 = 1").Delete(&model.TradeSprintEntry{}).Error)
				require.NoError(t, model.DB.Where("1 = 1").Delete(&model.TradeSprint{}).Error)
			})
			const end = int64(1700000000)
			unit, err := model.TradeQuotaPerUsd()
			require.NoError(t, err)
			accounts := []model.TradeAccount{{UserId: 7621, Cash: 110 * unit}, {UserId: 7622, Cash: 105 * unit}}
			require.NoError(t, model.DB.Create(&accounts).Error)
			values := map[int]model.TradeEquity{}
			for _, a := range accounts {
				values[a.UserId] = model.TradeEquity{Account: a, Known: true, Value: a.Cash}
			}
			var ids []int
			for _, k := range []string{model.TradeSprintKindDaily, model.TradeSprintKind4H} {
				sprint, err := model.EnsureTradeSprint(model.TradeSprint{PeriodKey: k, Kind: k, DurationSec: 14400, StartTime: end - 14400, EndTime: end, EntryFee: 10 * unit, PrizePool: 20 * unit, Participants: 2, FeeBps: 500})
				require.NoError(t, err)
				ids = append(ids, sprint.Id)
				for _, a := range accounts {
					require.NoError(t, model.DB.Create(&model.TradeSprintEntry{SprintId: sprint.Id, UserId: a.UserId, StartEquity: 100 * unit, EntryFee: 10 * unit, Status: model.TradeSprintEntryActive}).Error)
				}
			}
			require.NoError(t, model.FreezeTradeSprintEntries(end, end-1, values))
			require.NoError(t, model.DB.Model(&accounts[0]).Updates(map[string]any{"cash": 50 * unit, "asset_version": 1}).Error)
			if kind == model.TradeSprintKind4H {
				ids[0], ids[1] = ids[1], ids[0]
			}
			for _, id := range ids {
				require.NoError(t, model.SettleTradeSprint(id))
				require.NoError(t, model.RecoverPendingTradeSprintEntries(1))
				rows, err := model.ListTradeSprintEntries(id)
				require.NoError(t, err)
				require.Len(t, rows, 2)
				assert.Equal(t, 110*unit, rows[0].EndEquity)
				assert.Equal(t, int64(1000), rows[0].ReturnBps)
				assert.Equal(t, 1, rows[0].FinalRank)
				assert.Equal(t, 133*unit/10, rows[0].Prize)
				assert.Equal(t, 105*unit, rows[1].EndEquity)
			}
		})
	}
}

func TestSprintMissedCutoffRequiresReview(t *testing.T) {
	setupTradeMarketTest(t, nil)
	require.NoError(t, model.DB.AutoMigrate(&model.TradeSprint{}, &model.TradeSprintEntry{}))
	t.Cleanup(func() {
		require.NoError(t, model.DB.Where("1 = 1").Delete(&model.TradeSprintEntry{}).Error)
		require.NoError(t, model.DB.Where("1 = 1").Delete(&model.TradeSprint{}).Error)
	})
	sprint, err := model.EnsureTradeSprint(model.TradeSprint{PeriodKey: "missed", Kind: model.TradeSprintKind4H, DurationSec: 14400, EndTime: 1700000000, Participants: 2, PrizePool: 20, EntryFee: 10})
	require.NoError(t, err)
	for _, id := range []int{7631, 7632} {
		require.NoError(t, model.DB.Create(&model.TradeSprintEntry{SprintId: sprint.Id, UserId: id, EntryFee: 10, Status: model.TradeSprintEntryActive}).Error)
	}
	settleEndedSprints()
	require.NoError(t, model.DB.First(sprint, sprint.Id).Error)
	assert.Equal(t, model.TradeSprintStatusReview, sprint.Status)
	entries, err := model.ListTradeSprintEntries(sprint.Id)
	require.NoError(t, err)
	require.Len(t, entries, 2)
	for _, e := range entries {
		assert.Nil(t, e.FrozenAt)
		assert.Zero(t, e.FinalRank)
		assert.Zero(t, e.Prize)
		assert.Equal(t, model.TradeSprintEntryActive, e.Status)
	}
}

func TestTradeSprintZeroFee(t *testing.T) {
	setupTradeMarketTest(t, nil)
	require.NoError(t, model.DB.AutoMigrate(&model.TradeSprint{}, &model.TradeSprintEntry{}))
	now := time.Now().Unix()
	sprint, err := model.EnsureTradeSprint(model.TradeSprint{
		PeriodKey: "4h-zero", Kind: model.TradeSprintKind4H, DurationSec: 14400,
		StartTime: now - 60, RegisterDeadline: now + 600, EndTime: now + 14340, EntryFee: tradeTestUsd("10"), FeeBps: 0,
	})
	require.NoError(t, err)
	t.Cleanup(func() {
		require.NoError(t, model.DB.Where("sprint_id = ?", sprint.Id).Delete(&model.TradeSprintEntry{}).Error)
		require.NoError(t, model.DB.Delete(sprint).Error)
	})
	require.Zero(t, sprint.FeeBps)
	values := map[int]model.TradeEquity{}
	for _, userID := range []int{7351, 7352} {
		fundTradeTestUser(t, userID, "100")
		acc, err := model.GetTradeAccount(userID)
		require.NoError(t, err)
		_, err = model.JoinTradeSprint(sprint.Id, userID, model.TradeEquity{Value: acc.Cash, Known: true, Account: acc}, nil)
		require.NoError(t, err)
		acc, err = model.GetTradeAccount(userID)
		require.NoError(t, err)
		values[userID] = model.TradeEquity{Value: acc.Cash, Known: true, Account: acc}
	}
	end := now - 60
	require.NoError(t, model.DB.Model(sprint).Update("end_time", end).Error)
	require.NoError(t, model.FreezeTradeSprintEntries(end, end-1, values))
	settleEndedSprints()
	entries, err := model.ListTradeSprintEntries(sprint.Id)
	require.NoError(t, err)
	require.Len(t, entries, 2)
	assert.Equal(t, tradeTestUsd("14"), entries[0].Prize)
	assert.Equal(t, tradeTestUsd("6"), entries[1].Prize)
	assert.Equal(t, tradeTestUsd("104"), tradeTestCash(t, 7351))
	assert.Equal(t, tradeTestUsd("96"), tradeTestCash(t, 7352))
}
