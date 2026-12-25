package model

import (
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestComputeSprintReturnBpsNeutralizesDeposits(t *testing.T) {
	minBase := tradeUsd(10)
	// 初始 100 USDT，期间盈利 20 USDT -> +20.00% (+2000 bps)
	bps, profit := ComputeSprintReturnBps(tradeUsd(100), tradeUsd(100), tradeUsd(120), tradeUsd(100), minBase)
	assert.Equal(t, int64(2000), bps)
	assert.Equal(t, tradeUsd(20), profit)

	// 盘中再转入 1000 USDT，无实际盈利 -> 0 bps，绝不会被误算为 +1000%
	bps, profit = ComputeSprintReturnBps(tradeUsd(100), tradeUsd(100), tradeUsd(1100), tradeUsd(1100), minBase)
	assert.Equal(t, int64(0), bps)
	assert.Equal(t, 0, profit)

	// 盘中加金 900 USDT 后赚了 100 USDT -> 分母扩大为 1000 USDT，收益率为 +10% (1000 bps)
	bps, profit = ComputeSprintReturnBps(tradeUsd(100), tradeUsd(100), tradeUsd(1100), tradeUsd(1000), minBase)
	assert.Equal(t, int64(1000), bps)
	assert.Equal(t, tradeUsd(100), profit)
}

func setupSprintTest(t *testing.T) {
	t.Helper()
	require.NoError(t, DB.AutoMigrate(&TradeSprint{}, &TradeSprintEntry{}))
	truncateTables(t)
	t.Cleanup(func() {
		require.NoError(t, DB.Where("1 = 1").Delete(&TradeSprintEntry{}).Error)
		require.NoError(t, DB.Where("1 = 1").Delete(&TradeSprint{}).Error)
	})

}

func TestTradeSprintJoinAndSettlement(t *testing.T) {
	setupSprintTest(t)
	seedTradeFuturesAccount(t, 7201, 100)
	seedTradeFuturesAccount(t, 7202, 15) // 扣 10 报名费后只剩 5 < 10 最低留存
	seedTradeFuturesAccount(t, 7203, 100)
	seedTradeFuturesAccount(t, 7204, 100)
	require.NoError(t, DB.Model(&TradeAccount{}).Where("user_id = ?", 7204).
		Updates(map[string]any{"bonus_principal": tradeUsd(50), "bonus_mode": TradeBonusModeMatch}).Error)

	now := time.Now().Unix()
	sprint, err := EnsureTradeSprint(TradeSprint{
		PeriodKey:        "4h-test-01",
		Kind:             TradeSprintKind4H,
		DurationSec:      14400,
		StartTime:        now - 60,
		RegisterDeadline: now + 3600,
		EndTime:          now + 7200,
		EntryFee:         tradeUsd(10),
		FeeBps:           500,
		Status:           TradeSprintStatusOpen,
	})
	require.NoError(t, err)

	equityOf := func(userId int) TradeEquity {
		acc := tradeTestAccount(t, userId)
		return TradeEquity{Value: acc.Cash, Known: true, Account: acc}
	}

	// 持有未结清体验金的账户拒绝参赛。
	_, err = JoinTradeSprint(sprint.Id, 7204, equityOf(7204), nil)
	require.ErrorIs(t, err, ErrTradeSprintBonusNotAllowed)

	// 报名后余额不足 10 USDT 拒绝参赛。
	_, err = JoinTradeSprint(sprint.Id, 7202, equityOf(7202), nil)
	require.ErrorIs(t, err, ErrTradeSprintEquityTooLow)

	// 并发充值 TOCTOU 竞态：估值后资产版本或 TotalIn 变动必须拒绝。
	staleEquity := equityOf(7201)
	require.NoError(t, DB.Model(&TradeAccount{}).Where("user_id = ?", 7201).Updates(map[string]any{
		"cash":          tradeUsd(1100),
		"total_in":      tradeUsd(1100),
		"asset_version": staleEquity.Account.AssetVersion + 1,
	}).Error)
	_, err = JoinTradeSprint(sprint.Id, 7201, staleEquity, nil)
	require.ErrorIs(t, err, ErrTradeValuationStale)
	// 恢复 7201 初始状态后用新鲜估值正常报名。
	require.NoError(t, DB.Model(&TradeAccount{}).Where("user_id = ?", 7201).Updates(map[string]any{
		"cash":     tradeUsd(100),
		"total_in": tradeUsd(100),
	}).Error)

	e1, err := JoinTradeSprint(sprint.Id, 7201, equityOf(7201), nil)
	require.NoError(t, err)
	assert.Equal(t, tradeUsd(90), e1.StartEquity)
	assert.Equal(t, tradeUsd(90), tradeTestAccount(t, 7201).Cash)

	// 不可重复报名。
	_, err = JoinTradeSprint(sprint.Id, 7201, equityOf(7201), nil)
	require.ErrorIs(t, err, ErrTradeSprintAlreadyJoined)

	e3, err := JoinTradeSprint(sprint.Id, 7203, equityOf(7203), nil)
	require.NoError(t, err)

	// 两人参赛，奖池 20 USDT，扣 5% = 19 USDT；按 70%/30% 分得 13.3 / 5.7。
	end := now - 1
	require.NoError(t, DB.Model(sprint).Update("end_time", end).Error)
	v1, v3 := equityOf(7201), equityOf(7203)
	v1.Value, v3.Value = tradeUsd(110), tradeUsd(95)
	require.NoError(t, FreezeTradeSprintEntries(end, end-1, map[int]TradeEquity{7201: v1, 7203: v3}))
	require.NoError(t, SettleTradeSprint(sprint.Id))
	require.NoError(t, SettleTradeSprint(sprint.Id))
	require.NoError(t, RecoverPendingTradeSprintEntries(1))
	require.NoError(t, RecoverPendingTradeSprintEntries(1))
	assert.Equal(t, tradeUsd(103.3), tradeTestAccount(t, 7201).Cash)
	assert.Equal(t, tradeUsd(95.7), tradeTestAccount(t, 7203).Cash)
	require.NoError(t, DB.First(e1, e1.Id).Error)
	require.NoError(t, DB.First(e3, e3.Id).Error)
	assert.Equal(t, int64(2222), e1.ReturnBps)
	assert.Equal(t, int64(556), e3.ReturnBps)
	assert.Equal(t, TradeSprintEntrySettled, e3.Status)
}

func TestFreezeTradeSprintEntriesRequiresCompleteSnapshot(t *testing.T) {
	setupSprintTest(t)
	const end = int64(1700000000)
	sprint := TradeSprint{PeriodKey: "cutoff", Kind: TradeSprintKind4H, RuleVersion: TradeSprintRuleVersion, Status: TradeSprintStatusOpen, EndTime: end, Participants: 2, EntryFee: 10, PrizePool: 20}
	require.NoError(t, DB.Create(&sprint).Error)
	entries := []TradeSprintEntry{
		{SprintId: sprint.Id, UserId: 1, Status: TradeSprintEntryActive, EntryFee: 10},
		{SprintId: sprint.Id, UserId: 2, Status: TradeSprintEntryActive, EntryFee: 10},
	}
	require.NoError(t, DB.Create(&entries).Error)
	accounts := []TradeAccount{{UserId: 1, Cash: 50}, {UserId: 2, Cash: 55}}
	require.NoError(t, DB.Create(&accounts).Error)
	vals := map[int]TradeEquity{1: {Account: accounts[0], Value: 50, Known: true}}
	require.ErrorIs(t, FreezeTradeSprintEntries(end, end-1, vals), ErrTradeValuationStale)
	vals[2] = TradeEquity{Account: accounts[1], Value: 55, Known: true}
	require.ErrorIs(t, FreezeTradeSprintEntries(end, end, vals), ErrTradeValuationStale)
	require.NoError(t, DB.Model(&accounts[1]).Update("asset_version", 1).Error)
	require.ErrorIs(t, FreezeTradeSprintEntries(end, end-1, vals), ErrTradeValuationStale)
	require.ErrorIs(t, SettleTradeSprint(sprint.Id), ErrTradeMarkUnavailable)
	var count int64
	require.NoError(t, DB.Model(&TradeSprintEntry{}).Where("frozen_at IS NOT NULL OR status <> ?", TradeSprintEntryActive).Count(&count).Error)
	assert.Zero(t, count)
	require.NoError(t, DB.First(&accounts[1], 2).Error)
	vals[2] = TradeEquity{Account: accounts[1], Value: 60, Known: true}
	require.NoError(t, FreezeTradeSprintEntries(end, end-1, vals))
	require.NoError(t, FreezeTradeSprintEntries(end, end-1, nil))
	frozen, err := ListTradeSprintEntries(sprint.Id)
	require.NoError(t, err)
	require.Len(t, frozen, 2)
	assert.Equal(t, 60, frozen[1].EndEquity)
	require.NoError(t, DB.Model(&sprint).Update("participants", 3).Error)
	require.ErrorIs(t, SettleTradeSprint(sprint.Id), ErrTradeValuationStale)
	require.NoError(t, DB.Model(&TradeLedger{}).Where("type = ?", TradeLedgerSprintPrize).Count(&count).Error)
	assert.Zero(t, count)
}

func TestSprintPayoutFailureIsolation(t *testing.T) {
	setupSprintTest(t)
	sprints := []TradeSprint{
		{PeriodKey: "prize", Kind: TradeSprintKind4H, Status: TradeSprintStatusPaying, Participants: 2, RuleVersion: TradeSprintRuleVersion},
		{PeriodKey: "refund", Kind: TradeSprintKindDaily, Status: TradeSprintStatusPaying, Participants: 1, RuleVersion: TradeSprintRuleVersion},
		{PeriodKey: "legacy", Kind: TradeSprintKindDaily, Status: TradeSprintStatusSettled, Participants: 2},
	}
	require.NoError(t, DB.Create(&sprints).Error)
	entries := []TradeSprintEntry{
		{SprintId: sprints[0].Id, UserId: 1, Prize: 10, Status: TradeSprintEntryPaying},
		{SprintId: sprints[0].Id, UserId: 2, Prize: 5, Status: TradeSprintEntryPaying},
		{SprintId: sprints[1].Id, UserId: 3, EntryFee: 4, Prize: 4, Status: TradeSprintEntryRefunding},
		{SprintId: sprints[2].Id, UserId: 1, Status: TradeSprintEntrySettled},
		{SprintId: sprints[2].Id, UserId: 2, Status: TradeSprintEntryActive},
	}
	require.NoError(t, DB.Create(&entries).Error)
	require.NoError(t, DB.Create(&[]TradeAccount{{UserId: 1, Cash: common.MaxQuota - 10}, {UserId: 2, Cash: 30}, {UserId: 3, Cash: 40}}).Error)
	require.ErrorIs(t, RecoverPendingTradeSprintEntries(1), ErrTradeAmountInvalid)
	assert.Equal(t, common.MaxQuota-10, tradeTestAccount(t, 1).Cash)
	assert.Equal(t, 35, tradeTestAccount(t, 2).Cash)
	assert.Equal(t, 44, tradeTestAccount(t, 3).Cash)
	require.NoError(t, DB.First(&sprints[2], sprints[2].Id).Error)
	assert.Equal(t, TradeSprintStatusReview, sprints[2].Status)
	require.NoError(t, DB.First(&entries[0], entries[0].Id).Error)
	assert.Equal(t, TradeSprintEntryPaying, entries[0].Status)
	require.NoError(t, DB.Model(&TradeAccount{}).Where("user_id = ?", 1).Update("cash", 20).Error)
	require.NoError(t, RecoverPendingTradeSprintEntries(1))
	require.NoError(t, RecoverPendingTradeSprintEntries(1))
	assert.Equal(t, 30, tradeTestAccount(t, 1).Cash)
	assert.Equal(t, 35, tradeTestAccount(t, 2).Cash)
	assert.Equal(t, 44, tradeTestAccount(t, 3).Cash)
	var ledgers []TradeLedger
	require.NoError(t, DB.Where("amount > 0").Order("user_id").Find(&ledgers).Error)
	require.Len(t, ledgers, 3)
	for i, row := range ledgers {
		assert.Equal(t, entries[i].Id, row.OrderId)
		assert.Equal(t, entries[i].UserId, row.UserId)
		assert.Equal(t, entries[i].Prize, row.Amount)
	}
	assert.Equal(t, TradeLedgerSprintRefund, ledgers[2].Type)
}
