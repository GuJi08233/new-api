package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/shopspring/decimal"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func enableTradeBonusForTest(t *testing.T, mutate func(*operation_setting.TradeSetting)) {
	t.Helper()
	require.NoError(t, DB.Where("1 = 1").Delete(&TradeBonusPoolDay{}).Error)
	require.NoError(t, DB.Where("1 = 1").Delete(&TradeBonusClaim{}).Error)
	require.NoError(t, DB.Where("1 = 1").Delete(&TradeBonusIpClaim{}).Error)
	prev := operation_setting.GetTradeSetting()
	setting := operation_setting.DefaultTradeSetting()
	setting.Enabled = true
	setting.BonusEnabled = true
	setting.BonusPoolDailyUsd = 1000
	setting.BonusFirstAmountUsd = 100
	setting.BonusFirstProfitCapUsd = 20
	setting.BonusMatchEnabled = true
	setting.BonusMatchPeriod = operation_setting.TradeBonusPeriodWeekly
	setting.BonusMatchMaxUsd = 50
	setting.BonusTaskWagerCoins = 5
	if mutate != nil {
		mutate(setting)
	}
	operation_setting.SetTradeSettingForTest(setting)
	t.Cleanup(func() { operation_setting.SetTradeSettingForTest(prev) })
}

func TestTradeFirstBonusClaimProfitCapAndReclaim(t *testing.T) {
	truncateTables(t)
	enableTradeBonusForTest(t, func(s *operation_setting.TradeSetting) {
		s.BonusPoolDailyUsd = 150
	})

	const userId = 6701
	const otherSameIp = 6702
	const otherDiffIp = 6703
	seedTradeUser(t, userId, 0)
	seedTradeUser(t, otherSameIp, 0)
	seedTradeUser(t, otherDiffIp, 0)

	// 首次领取 100 USDT 体验金。
	account, granted, err := ClaimTradeFirstBonus(userId, "10.0.0.1", tradeTestDay)
	require.NoError(t, err)
	assert.Equal(t, tradeUsd(100), granted)
	assert.Equal(t, tradeUsd(100), account.Cash)
	assert.Equal(t, tradeUsd(100), account.BonusPrincipal)
	assert.Equal(t, TradeBonusModeFirst, account.BonusMode)

	// 同一账号不能重领；同 IP 其他账号不能领；全局池仅剩 50U 时第 3 人领 100U 被拒。
	_, _, err = ClaimTradeFirstBonus(userId, "10.0.0.1", tradeTestDay)
	require.ErrorIs(t, err, ErrTradeBonusAccountNotEmpty)
	_, _, err = ClaimTradeFirstBonus(otherSameIp, "10.0.0.1", tradeTestDay)
	require.ErrorIs(t, err, ErrTradeBonusIpLimit)
	_, _, err = ClaimTradeFirstBonus(otherDiffIp, "10.0.0.2", tradeTestDay)
	require.ErrorIs(t, err, ErrTradeBonusPoolExhausted)

	// 持有未结清体验金时不能混充自有资金。
	require.NoError(t, DB.Model(&User{}).Where("id = ?", userId).Update("quota", tradeUsd(50)).Error)
	_, err = TransferQuotaToTrade(userId, tradeUsd(10), tradeCashEquity(t, userId))
	require.ErrorIs(t, err, ErrTradeBonusActiveExists)

	// 纯体验金交易赚 35U(总现金 135U)，且不会错误消减游戏币流水锁。
	require.NoError(t, DB.Create(&GameCoinAccount{UserId: userId, Balance: coin(5), LockedWager: coin(15)}).Error)
	tradeRoundTrip(t, userId, 100, 135)
	coinAcc, err := GetGameCoinAccount(userId)
	require.NoError(t, err)
	assert.Equal(t, coin(15), coinAcc.LockedWager, "first bonus trades must not unlock game coin wager lock")

	// 超出首次盈利上限 20U 被拒绝；转出 20U 盈利时立即回收剩余 100U 体验金与超额 15U，防止二次绕过。
	_, _, err = TransferQuotaFromTrade(userId, tradeUsd(21), tradeTestDay, tradeUsd(100), nil, tradeCashEquity(t, userId))
	require.ErrorIs(t, err, ErrTradeBonusProfitCap)
	account, profit, err := TransferQuotaFromTrade(userId, tradeUsd(20), tradeTestDay, tradeUsd(100), nil, tradeCashEquity(t, userId))
	require.NoError(t, err)
	assert.Equal(t, tradeUsd(20), profit)
	assert.Zero(t, account.Cash)
	assert.Zero(t, account.BonusPrincipal)
	assert.Empty(t, account.BonusMode)
	quota, err := GetUserQuota(userId, true)
	require.NoError(t, err)
	assert.Equal(t, tradeUsd(70), quota)
}

func TestTradeMatchBonusTaskLockLossOrderReclaimAndZeroDeficit(t *testing.T) {
	truncateTables(t)
	enableTradeBonusForTest(t, nil)

	const userId = 6710
	seedTradeUser(t, userId, 100)

	// 1. 未完成游戏中心 5 币有效下注任务时，1:1 加赠被拒。
	_, _, err := TransferQuotaToTradeWithOptions(userId, tradeUsd(50), tradeCashEquity(t, userId), TradeTransferInOptions{
		ClaimMatch: true, Ip: "10.0.0.9", Day: tradeTestDay,
	})
	require.ErrorIs(t, err, ErrTradeBonusTaskIncomplete)

	// 2. 在游戏中心完成 5 币有效下注，解锁 1:1 体验金加赠(封顶 50U)。
	require.NoError(t, DB.Create(&GameCoinAccount{UserId: userId, Balance: coin(10)}).Error)
	_, err = SettleGameWager(userId, "dice", GameWager{
		Bet: coin(5), Day: tradeTestDay, Ip: "10.0.0.9",
		Play: func() (GameCoins, string, error) { return coin(5), "{}", nil },
	})
	require.NoError(t, err)

	account, bonusGranted, err := TransferQuotaToTradeWithOptions(userId, tradeUsd(60), tradeCashEquity(t, userId), TradeTransferInOptions{
		ClaimMatch: true, Ip: "10.0.0.9", Day: tradeTestDay,
	})
	require.NoError(t, err)
	assert.Equal(t, tradeUsd(50), bonusGranted, "1:1 match capped at bonus_match_max_usd")
	assert.Equal(t, tradeUsd(110), account.Cash)
	assert.Equal(t, tradeUsd(60), account.QuotaPrincipal)
	assert.Equal(t, tradeUsd(50), account.BonusPrincipal)
	assert.Equal(t, TradeBonusModeMatch, account.BonusMode)

	// 3. 亏损 40U(现金剩 70U)：亏损先扣自有本金，可转出上限 = 70 - 50 = 20U。
	tradeRoundTrip(t, userId, 100, 60)
	_, _, err = TransferQuotaFromTrade(userId, tradeUsd(21), tradeTestDay, tradeUsd(100), nil, tradeCashEquity(t, userId))
	require.ErrorIs(t, err, ErrTradeWithdrawExceeded)
	account, profit, err := TransferQuotaFromTrade(userId, tradeUsd(20), tradeTestDay, tradeUsd(100), nil, tradeCashEquity(t, userId))
	require.NoError(t, err)
	assert.Zero(t, profit)
	assert.Zero(t, account.Cash, "withdrawing reclaims the remaining 50U bonus immediately")
	assert.Zero(t, account.BonusPrincipal)

	// 4. 体验金保护区间穿仓：直接归零结清，绝不倒扣用户主余额或游戏币。
	const userId2 = 6711
	seedTradeUser(t, userId2, 20)
	_, _, err = ClaimTradeFirstBonus(userId2, "10.0.0.11", tradeTestDay)
	require.NoError(t, err)
	openTradeFutures(t, userId2, tradeFuturesSymbol, TradeFuturesIsolated, TradeFuturesLong, tradeFuturesCoin, "100", 10, 0, nil)
	// 手动消耗掉多余现金模拟满仓强平跳空穿仓。
	require.NoError(t, DB.Model(&TradeAccount{}).Where("user_id = ?", userId2).Update("cash", 0).Error)
	liquidated, err := LiquidateTradeFuturesPosition(userId2, tradeFuturesSymbol, TradeFuturesLong, decimal.NewFromInt(80),
		tradeTestMarket{}.Brackets(tradeFuturesSymbol), 0)
	require.NoError(t, err)
	require.True(t, liquidated)
	after := tradeTestAccount(t, userId2)
	assert.Zero(t, after.Cash)
	assert.Zero(t, after.BonusPrincipal)
	user2Quota, err := GetUserQuota(userId2, true)
	require.NoError(t, err)
	assert.Equal(t, tradeUsd(20), user2Quota, "bonus liquidation deficit must never charge user's main quota")
	_ = common.MaxQuota
}

func TestTradeRankingBonusClaimDedupePoolAndReclaim(t *testing.T) {
	truncateTables(t)
	enableTradeBonusForTest(t, func(s *operation_setting.TradeSetting) {
		s.RankingBonusEnabled = true
		s.RankingBonusPeriod = operation_setting.TradeBonusPeriodWeekly
		s.RankingBonusTopN = 10
		s.RankingBonusAmountUsd = 20
		s.BonusPoolDailyUsd = 30
	})

	const userId = 6720
	const userId2 = 6721
	seedTradeUser(t, userId, 50)
	seedTradeUser(t, userId2, 0)

	// 允许已有自有资金的用户领取上期榜单体验金。
	_, err := TransferQuotaToTrade(userId, tradeUsd(10), tradeCashEquity(t, userId))
	require.NoError(t, err)

	account, granted, err := ClaimTradeRankingBonus(userId, "2026-W46", 20, "10.0.0.20", tradeTestDay)
	require.NoError(t, err)
	assert.Equal(t, tradeUsd(20), granted)
	assert.Equal(t, tradeUsd(30), account.Cash)
	assert.Equal(t, tradeUsd(10), account.QuotaPrincipal)
	assert.Equal(t, tradeUsd(20), account.BonusPrincipal)
	assert.Equal(t, TradeBonusModeRanking, account.BonusMode)

	// 持有活跃体验金期间不可重复领取或叠加其他期。
	_, _, err = ClaimTradeRankingBonus(userId, "2026-W46", 20, "10.0.0.20", tradeTestDay)
	require.ErrorIs(t, err, ErrTradeBonusActiveExists)

	// 放弃体验金只回收体验金本金，保留用户自有资金；同一期仍不能重复领取。
	account, err = ForfeitTradeBonus(userId)
	require.NoError(t, err)
	assert.Equal(t, tradeUsd(10), account.Cash)
	assert.Zero(t, account.BonusPrincipal)

	_, _, err = ClaimTradeRankingBonus(userId, "2026-W46", 20, "10.0.0.20", tradeTestDay)
	require.ErrorIs(t, err, ErrTradeBonusAlreadyClaimed)

	// 全站每日体验金池仅剩 10U 时，第 2 位用户领 14U 被拒，领 8U 成功。
	_, _, err = ClaimTradeRankingBonus(userId2, "2026-W46", 14, "10.0.0.21", tradeTestDay)
	require.ErrorIs(t, err, ErrTradeBonusPoolExhausted)
	account2, granted2, err := ClaimTradeRankingBonus(userId2, "2026-W46", 8, "10.0.0.21", tradeTestDay)
	require.NoError(t, err)
	assert.Equal(t, tradeUsd(8), granted2)
	assert.Equal(t, tradeUsd(8), account2.Cash)
}

func TestTradeBonusDeficitPreservesPrincipalWhenExposureSurvives(t *testing.T) {
	truncateTables(t)
	enableTradeBonusForTest(t, func(s *operation_setting.TradeSetting) {
		s.RankingBonusEnabled = true
		s.RankingBonusPeriod = operation_setting.TradeBonusPeriodWeekly
		s.RankingBonusAmountUsd = 20
		s.BonusPoolDailyUsd = 100
	})

	const userId = 6730
	seedTradeUser(t, userId, 50)
	require.NoError(t, DB.Create(&GameCoinAccount{UserId: userId, Balance: coin(30)}).Error)

	// 转入 30 游戏币本金并领取 20U 榜单体验金。
	_, err := TransferGameCoinsToTrade(userId, coin(30), tradeCashEquity(t, userId))
	require.NoError(t, err)
	_, _, err = ClaimTradeRankingBonus(userId, "2026-W47", 20, "10.0.0.30", tradeTestDay)
	require.NoError(t, err)

	// 买入 40U 现货持仓保留敞口，并用剩余资金开逐仓合约模拟强平跳空穿仓。
	_, err = PlaceTradeOrder(TradeOrderInput{
		UserId: userId, Symbol: "BTCUSDT", Side: TradeSideBuy, Type: TradeOrderTypeMarket, Qty: 40_000_000,
		Fill: TradeFill{Qty: 40_000_000, Value: decimal.NewFromInt(40), Amount: tradeUsd(40), Fee: 0, Price: "100"},
	})
	require.NoError(t, err)
	openTradeFutures(t, userId, tradeFuturesSymbol, TradeFuturesIsolated, TradeFuturesLong, tradeFuturesCoin, "100", 10, 0, nil)

	liquidated, err := LiquidateTradeFuturesPosition(userId, tradeFuturesSymbol, TradeFuturesLong, decimal.NewFromInt(80),
		tradeTestMarket{}.Brackets(tradeFuturesSymbol), 0)
	require.NoError(t, err)
	require.True(t, liquidated)

	after := tradeTestAccount(t, userId)
	assert.Equal(t, -tradeUsd(10), after.Cash)
	assert.Equal(t, tradeUsd(20), after.BonusPrincipal)
	assert.Equal(t, TradeBonusModeRanking, after.BonusMode)
	assert.Equal(t, tradeUsd(30), after.QuotaPrincipal, "surviving spot exposure must retain QuotaPrincipal")
	assert.Equal(t, coin(30), after.CoinPrincipal, "surviving spot exposure must retain CoinPrincipal")
	_, err = PlaceTradeOrder(TradeOrderInput{
		UserId: userId, Symbol: "BTCUSDT", Side: TradeSideSell, Type: TradeOrderTypeMarket, Qty: 40_000_000,
		Fill: TradeFill{Qty: 40_000_000, Value: decimal.NewFromInt(40), Amount: tradeUsd(40), Price: "100"},
	})
	require.NoError(t, err)
	after = tradeTestAccount(t, userId)
	assert.Equal(t, tradeUsd(30), after.Cash)
	assert.Zero(t, TradeQuotaWithdrawable(after, after.Cash, after.Cash, 0, 0, 0))
	assert.Equal(t, coin(10), TradeCoinWithdrawable(after, after.Cash, after.Cash))
	_, _, err = TransferGameCoinsFromTrade(userId, coin(10), tradeTestDay, 0, nil, tradeCashEquity(t, userId))
	require.NoError(t, err)
	assert.Equal(t, coin(10), gameBalance(t, userId))
	userQuota, err := GetUserQuota(userId, true)
	require.NoError(t, err)
	assert.Equal(t, tradeUsd(50), userQuota, "bonus deficit shield must not debit main quota")
}

func TestTradeFirstBonusDeficitWithFrozenOrder(t *testing.T) {
	truncateTables(t)
	enableTradeBonusForTest(t, nil)
	const id = 6731
	seedTradeUser(t, id, 0)
	_, _, err := ClaimTradeFirstBonus(id, gameTestIp, tradeTestDay)
	require.NoError(t, err)
	openTradeFutures(t, id, tradeFuturesSymbol, TradeFuturesIsolated, TradeFuturesLong, tradeFuturesCoin, "100", 10, 0, nil)
	order, err := PlaceTradeOrder(TradeOrderInput{
		UserId: id, Symbol: "BTCUSDT", Side: TradeSideBuy, Type: TradeOrderTypeLimit,
		Price: "90", Qty: tradeFuturesCoin, Rest: true, Freeze: tradeUsd(90),
	})
	require.NoError(t, err)
	liquidated, err := LiquidateTradeFuturesPosition(id, tradeFuturesSymbol, TradeFuturesLong, decimal.NewFromInt(80),
		tradeTestMarket{}.Brackets(tradeFuturesSymbol), 0)
	require.NoError(t, err)
	require.True(t, liquidated)
	_, err = ForfeitTradeBonus(id)
	require.ErrorIs(t, err, ErrTradeBonusClosePositionsFirst)
	_, err = CancelTradeOrder(id, order.Id, "cancel")
	require.NoError(t, err)

	account := tradeTestAccount(t, id)
	assert.Equal(t, tradeUsd(80), account.Cash)
	assert.Equal(t, tradeUsd(100), account.BonusPrincipal)
	assert.Equal(t, TradeBonusModeFirst, account.BonusMode)
	assert.Zero(t, TradeQuotaWithdrawable(account, account.Cash, account.Cash, 0, tradeUsd(100), tradeUsd(20)))
	_, _, err = TransferQuotaFromTrade(id, 1, tradeTestDay, tradeUsd(100), nil, tradeCashEquity(t, id))
	require.ErrorIs(t, err, ErrTradeWithdrawExceeded)
	quota, err := GetUserQuota(id, true)
	require.NoError(t, err)
	assert.Zero(t, quota)
	after, err := ForfeitTradeBonus(id)
	require.NoError(t, err)
	assert.Zero(t, after.Cash)
	assert.Zero(t, after.BonusPrincipal)
}

func TestTradeFirstBonusDeficitWithSecondPosition(t *testing.T) {
	for _, tc := range []struct {
		closeValue                  string
		cash, bonus, profit, wallet float64
	}{
		{"935", 115, 100, 15, 25},
		{"815", 0, 0, 0, 20},
	} {
		t.Run(tc.closeValue, func(t *testing.T) {
			truncateTables(t)
			enableTradeBonusForTest(t, nil)
			const id = 6732
			seedTradeUser(t, id, 20)
			_, _, err := ClaimTradeFirstBonus(id, gameTestIp, tradeTestDay)
			require.NoError(t, err)
			openTradeFutures(t, id, tradeFuturesSymbol, TradeFuturesIsolated, TradeFuturesLong, tradeFuturesCoin, "100", 10, 0, nil)
			openTradeFutures(t, id, tradeFuturesOther, TradeFuturesIsolated, TradeFuturesLong, tradeFuturesCoin, "900", 10, 0, nil)
			liquidated, err := LiquidateTradeFuturesPosition(id, tradeFuturesSymbol, TradeFuturesLong, decimal.NewFromInt(80),
				tradeTestMarket{}.Brackets(tradeFuturesSymbol), 0)
			require.NoError(t, err)
			require.True(t, liquidated)
			_, err = closeTradeFutures(id, tradeFuturesOther, TradeFuturesLong, tradeFuturesCoin, tc.closeValue, 0)
			require.NoError(t, err)
			account := tradeTestAccount(t, id)
			assert.Equal(t, tradeUsd(tc.cash), account.Cash)
			assert.Equal(t, tradeUsd(tc.bonus), account.BonusPrincipal)
			assert.Equal(t, tradeUsd(tc.profit), TradeQuotaWithdrawable(account, account.Cash, account.Cash, 0, tradeUsd(100), tradeUsd(20)))
			var waived []int
			require.NoError(t, DB.Model(&TradeLedger{}).Where("user_id = ? AND type = ?", id, TradeLedgerBonusZero).
				Pluck("amount", &waived).Error)
			if tc.profit > 0 {
				assert.Empty(t, waived)
				after, profit, err := TransferQuotaFromTrade(id, tradeUsd(5), tradeTestDay, tradeUsd(5), nil, tradeCashEquity(t, id))
				require.NoError(t, err)
				assert.Equal(t, tradeUsd(5), profit)
				assert.Zero(t, after.Cash)
				assert.Zero(t, after.BonusPrincipal)
			} else {
				assert.Equal(t, []int{tradeUsd(5)}, waived, "只核销第二个逐仓释放保证金后仍未抵扣的亏空")
			}
			quota, err := GetUserQuota(id, true)
			require.NoError(t, err)
			assert.Equal(t, tradeUsd(tc.wallet), quota)
		})
	}
}

func TestTradeBonusForfeitAfterCampaignEnds(t *testing.T) {
	truncateTables(t)
	enableTradeBonusForTest(t, nil)
	const id = 6733
	seedTradeUser(t, id, 10)
	_, _, err := ClaimTradeFirstBonus(id, gameTestIp, tradeTestDay)
	require.NoError(t, err)
	setting := *operation_setting.GetTradeSetting()
	setting.BonusEnabled = false
	operation_setting.SetTradeSettingForTest(&setting)
	_, err = TransferQuotaToTrade(id, tradeUsd(10), tradeCashEquity(t, id))
	require.ErrorIs(t, err, ErrTradeBonusActiveExists)
	account, err := ForfeitTradeBonus(id)
	require.NoError(t, err)
	assert.Zero(t, account.Cash)
	assert.Zero(t, account.BonusPrincipal)
	account, err = TransferQuotaToTrade(id, tradeUsd(10), tradeCashEquity(t, id))
	require.NoError(t, err)
	assert.Equal(t, tradeUsd(10), account.QuotaPrincipal)
}
