package service

import (
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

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
	for _, userID := range []int{7351, 7352} {
		fundTradeTestUser(t, userID, "100")
		acc, err := model.GetTradeAccount(userID)
		require.NoError(t, err)
		_, err = model.JoinTradeSprint(sprint.Id, userID, model.TradeEquity{Value: acc.Cash, Known: true, Account: acc}, nil)
		require.NoError(t, err)
	}
	require.NoError(t, model.DB.Model(sprint).Update("end_time", now-1).Error)
	settleEndedSprints()
	entries, err := model.ListTradeSprintEntries(sprint.Id)
	require.NoError(t, err)
	require.Len(t, entries, 2)
	assert.Equal(t, tradeTestUsd("14"), entries[0].Prize)
	assert.Equal(t, tradeTestUsd("6"), entries[1].Prize)
	assert.Equal(t, tradeTestUsd("104"), tradeTestCash(t, 7351))
	assert.Equal(t, tradeTestUsd("96"), tradeTestCash(t, 7352))
}
