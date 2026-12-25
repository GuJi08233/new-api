package service

import (
	"context"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/binance"
	"github.com/QuantumNous/new-api/pkg/tradesim"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/shopspring/decimal"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestEvaluateShortPKAndRangeOutcomes(t *testing.T) {
	// A 涨 5%，B 涨 2% -> A 胜
	assert.Equal(t, "A", EvaluateShortPKOutcome(
		decimal.NewFromInt(100), decimal.NewFromInt(105),
		decimal.NewFromInt(200), decimal.NewFromInt(204),
	))
	// A 跌 2%，B 跌 1% -> B 胜
	assert.Equal(t, "B", EvaluateShortPKOutcome(
		decimal.NewFromInt(100), decimal.NewFromInt(98),
		decimal.NewFromInt(100), decimal.NewFromInt(99),
	))
	// 涨幅完全一致 -> 退本
	assert.Equal(t, model.TradeShortOutcomeRefund, EvaluateShortPKOutcome(
		decimal.NewFromInt(100), decimal.NewFromInt(110),
		decimal.NewFromInt(50), decimal.NewFromInt(55),
	))

	// 4 档区间测试 (阈值 150 bps = 1.5%)
	assert.Equal(t, "B0", EvaluateShortRangeBucket(decimal.NewFromInt(100), decimal.RequireFromString("98.0"), 150))
	assert.Equal(t, "B1", EvaluateShortRangeBucket(decimal.NewFromInt(100), decimal.RequireFromString("99.2"), 150))
	// 价格完全持平(0%)必须判退本，杜绝休市/横盘品种白送 B2 获胜。
	assert.Equal(t, model.TradeShortOutcomeRefund, EvaluateShortRangeBucket(decimal.NewFromInt(100), decimal.NewFromInt(100), 150))
	assert.Equal(t, "B2", EvaluateShortRangeBucket(decimal.NewFromInt(100), decimal.RequireFromString("101.2"), 150))
	assert.Equal(t, "B3", EvaluateShortRangeBucket(decimal.NewFromInt(100), decimal.RequireFromString("102.0"), 150))
}

func TestShortEventCanonicalMarketAndFreshMidSpread(t *testing.T) {
	setting := operation_setting.DefaultTradeSetting()
	setting.Enabled = true
	setting.FuturesEnabled = false

	// 合约未开放时，BTCUSDT 走现货；仅合约品种 XAUUSDT 不允许开放。
	src, m, sym, ok := resolveShortEventMarket("BTCUSDT", setting)
	require.True(t, ok)
	assert.Equal(t, model.TradeShortSourceSpot, src)
	assert.Equal(t, tradeMarket, m)
	assert.Equal(t, "BTCUSDT", sym)

	_, _, _, ok = resolveShortEventMarket("XAUUSDT", setting)
	assert.False(t, ok)

	// 开放合约后，XAUUSDT 规范绑定 futures；同名 BTCUSDT 仍一致绑定 spot，绝不下单现货、结算合约。
	setting.FuturesEnabled = true
	src, m, sym, ok = resolveShortEventMarket("XAUUSDT", setting)
	require.True(t, ok)
	assert.Equal(t, model.TradeShortSourceFutures, src)
	assert.Equal(t, futuresMarket, m)
	assert.Equal(t, "XAUUSDT", sym)

	src, _, _, ok = resolveShortEventMarket("BTCUSDT", setting)
	require.True(t, ok)
	assert.Equal(t, model.TradeShortSourceSpot, src)

	// FreshMidPrice 返回真实买一/卖一中间价与点差，未连接或倒挂盘口拒绝。
	testMkt := newTradeMarket(false)
	testMkt.connected = true
	testMkt.books["BTCUSDT"] = &tradeBook{
		bids: []tradesim.Level{{Price: decimal.NewFromInt(99900), Qty: decimal.NewFromInt(1)}},
		asks: []tradesim.Level{{Price: decimal.NewFromInt(100100), Qty: decimal.NewFromInt(1)}},
	}
	mid, spreadBps, ok := testMkt.FreshMidPrice("BTCUSDT")
	require.True(t, ok)
	assert.True(t, mid.Equal(decimal.NewFromInt(100000)))
	assert.True(t, spreadBps.Equal(decimal.NewFromInt(20)))
}

func TestResolveTradePredictionMarketSpec(t *testing.T) {
	spec, ok := ResolveTradePredictionMarketSpec("", "")
	require.True(t, ok)
	assert.True(t, spec.DefaultBtc5m)
	assert.Equal(t, "btc-5m", spec.MarketKey)

	spec, ok = ResolveTradePredictionMarketSpec("eth", "15m")
	require.True(t, ok)
	assert.False(t, spec.DefaultBtc5m)
	assert.Equal(t, "eth-15m", spec.MarketKey)
	assert.Equal(t, int64(900), spec.IntervalSec)

	_, ok = ResolveTradePredictionMarketSpec("DOGE", "5m")
	assert.False(t, ok)
}

func TestShortQuoteFundingAndSynchronization(t *testing.T) {
	at := time.Unix(1700000000, 0)
	m := newTradeMarket(true)
	m.connected, m.dataConnected = true, true
	m.bookSyncedAt = at
	m.books["XAUUSDT"] = &tradeBook{bids: tradeTestLevels("999", "1"), asks: tradeTestLevels("1001", "1")}
	leg := shortQuoteLeg{m, "XAUUSDT"}
	end := at.Unix() + 60
	for _, tc := range []struct {
		name      string
		funding   int64
		connected bool
		age       time.Duration
		want      error
	}{
		{"missing", 0, true, 0, ErrTradeMarketStale},
		{"disconnected", end + 30, false, 0, ErrTradeMarketStale},
		{"stale", end + 30, true, 4 * time.Second, ErrTradeMarketStale},
		{"equal", end, true, 0, model.ErrTradeShortFundingWindow},
		{"buffer", end + 5, true, 0, model.ErrTradeShortFundingWindow},
		{"clear", end + 6, true, 0, nil},
	} {
		m.dataConnected = tc.connected
		m.marks[leg.symbol] = tradeMark{received: at.Add(-tc.age), MarkPrice: binance.MarkPrice{Mark: tradeTestDecimal("1000"), NextFundingTime: tc.funding * 1000, FundingRate: tradeTestDecimal("-0.0003")}}
		_, err := leg.priceLocked(at, 3*time.Second, end)
		require.ErrorIs(t, err, tc.want, tc.name)
	}
	m.bookSyncedAt = at.Add(-4 * time.Second)
	_, err := leg.priceLocked(at, 3*time.Second, 0)
	require.ErrorIs(t, err, ErrTradeMarketStale)
	m.bookSyncedAt = at
	m.books[leg.symbol].asks = tradeTestLevels("1002", "1")
	_, err = leg.priceLocked(at, 3*time.Second, 0)
	require.ErrorIs(t, err, model.ErrTradeShortSpreadTooWide)
}

func TestShortInstantCloseRequiresPairedCutoff(t *testing.T) {
	ord := model.TradeShortOrder{Kind: model.TradeShortKindPK, CreatedAt: 61, ExpiresAt: 361, CloseAtMs: 360999, CloseSource: "mid", SettlePriceA: "100", SettlePriceB: "200"}
	a, b, ok := instantClosePrices(context.Background(), ord, 800)
	require.True(t, ok)
	assert.Equal(t, "100", a.String())
	assert.Equal(t, "200", b.String())
	for _, ms := range []int64{0, 359999, 361000} {
		ord.CloseAtMs = ms
		_, _, ok = instantClosePrices(context.Background(), ord, 800)
		assert.False(t, ok)
	}
	ord.CloseAtMs, ord.SettlePriceB = 360500, ""
	_, _, ok = instantClosePrices(context.Background(), ord, 361)
	assert.False(t, ok)
}

func TestShortTouchRequiresCompleteWindow(t *testing.T) {
	bar := binance.Kline{OpenTime: 60000, CloseTime: 119999, Open: tradeTestDecimal("100"), Close: tradeTestDecimal("100")}
	for _, tc := range []struct{ high, low, high2, low2, want string }{
		{"101", "100", "100", "100", "TOUCH_UP"},
		{"100", "99", "100", "100", "TOUCH_DOWN"},
		{"101", "99", "100", "100", model.TradeShortOutcomeRefund},
		{"101", "100", "100", "99", model.TradeShortOutcomeRefund},
		{"100", "100", "100", "100", "NO_TOUCH"},
	} {
		bars := []binance.Kline{bar, bar}
		bars[0].High, bars[0].Low = tradeTestDecimal(tc.high), tradeTestDecimal(tc.low)
		bars[1].OpenTime, bars[1].CloseTime = 120000, 179999
		bars[1].High, bars[1].Low = tradeTestDecimal(tc.high2), tradeTestDecimal(tc.low2)
		start, _, high, low, ok := shortEventWindow(bars, 60, 180)
		require.True(t, ok)
		assert.Equal(t, tc.want, shortTouchOutcome(start, high, low, 100))
	}
	bar.High, bar.Low = bar.Open, bar.Open
	for _, window := range []struct {
		bars       []binance.Kline
		start, end int64
	}{
		{[]binance.Kline{bar}, 60, 180}, {[]binance.Kline{bar}, 0, 120}, {[]binance.Kline{bar, bar}, 60, 180}, {[]binance.Kline{bar}, 60, 119}, {[]binance.Kline{bar}, 61, 121},
	} {
		_, _, _, _, ok := shortEventWindow(window.bars, window.start, window.end)
		assert.False(t, ok)
	}
}

func touchMinute(start int64, high, low int64) binance.Kline {
	return binance.Kline{
		OpenTime: start * 1000, CloseTime: (start+60)*1000 - 1,
		Open: decimal.NewFromInt(100), Close: decimal.NewFromInt(100),
		High: decimal.NewFromInt(high), Low: decimal.NewFromInt(low),
	}
}

func TestTradeTouchFirstHit(t *testing.T) {
	const start = 3600
	round := model.TradeShortRound{StartPriceA: "100", ThresholdBps: 100, StartTime: start, EndTime: start + 300}
	flat := touchMinute(start, 100, 100)
	up := touchMinute(start+60, 101, 100)
	down := touchMinute(start+60, 100, 99)
	middle := touchMinute(start+120, 100, 100)
	fourth := touchMinute(start+180, 100, 100)
	double := touchMinute(start+60, 101, 99)
	gapOpen := double
	gapOpen.Open = decimal.NewFromInt(99)
	for _, tc := range []struct {
		name string
		bars []binance.Kline
		want string
	}{
		{"up then down", []binance.Kline{flat, up, middle, fourth, touchMinute(start+240, 100, 99)}, "TOUCH_UP"},
		{"down then up", []binance.Kline{flat, down, middle, fourth, touchMinute(start+240, 101, 100)}, "TOUCH_DOWN"},
		{"ambiguous", []binance.Kline{flat, double}, model.TradeShortOutcomeRefund},
		{"open already below", []binance.Kline{flat, gapOpen}, "TOUCH_DOWN"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			inProgress, _ := firstPoolTouch(round, tc.bars[:2], start+119)
			assert.Empty(t, inProgress)
			live, _ := firstPoolTouch(round, tc.bars[:2], start+120)
			replay, _ := firstPoolTouch(round, tc.bars, round.EndTime+30)
			assert.Equal(t, tc.want, live)
			assert.Equal(t, tc.want, replay)
		})
	}
	complete := []binance.Kline{flat, touchMinute(start+60, 100, 100), middle, fourth, touchMinute(start+240, 100, 100)}
	outcome, _ := firstPoolTouch(round, complete, round.EndTime)
	assert.Equal(t, "NO_TOUCH", outcome)
	for _, bars := range [][]binance.Kline{{up}, complete[:4], {flat, touchMinute(start+120, 101, 100)}} {
		outcome, _ = firstPoolTouch(round, bars, round.EndTime)
		assert.Empty(t, outcome)
	}
}

func setupTouchPoolWithBothSides(t *testing.T) *model.TradeShortRound {
	t.Helper()
	setupTradeMarketTest(t, nil)
	require.NoError(t, model.DB.AutoMigrate(&model.TradeShortRound{}, &model.TradeShortOrder{}))
	start := time.Now().Unix()/60*60 + 600
	round, err := model.EnsureTradeShortRound(model.TradeShortRound{
		RoundKey: "touch:zero", Kind: model.TradeShortKindTouch, SymbolA: "BTCUSDT",
		StartTime: start, LockTime: start, EndTime: start + 900, DurationSec: 900, ThresholdBps: 100, FeeBps: 0,
	})
	require.NoError(t, err)
	t.Cleanup(func() {
		require.NoError(t, model.DB.Where("round_id = ?", round.Id).Delete(&model.TradeShortOrder{}).Error)
		require.NoError(t, model.DB.Delete(round).Error)
	})
	require.Zero(t, round.FeeBps)
	for i, choice := range []string{"TOUCH_UP", "TOUCH_DOWN"} {
		userID := 7341 + i
		fundTradeTestUser(t, userID, "200")
		_, err = model.PlaceTradeShortOrder(model.TradeShortOrderInput{
			UserId: userID, RoundId: round.Id, Mode: model.TradeShortModePool, Kind: round.Kind, Choice: choice,
			SymbolA: round.SymbolA, DurationSec: 900, ExpiresAt: round.EndTime, Stake: tradeTestUsd("100"), MaxActive: tradeTestUsd("500"),
		})
		require.NoError(t, err)
	}
	return round
}

func TestTradeTouchPoolZeroFee(t *testing.T) {
	round := setupTouchPoolWithBothSides(t)
	start := round.StartTime
	first, second := touchMinute(start, 100, 100), touchMinute(start+60, 101, 100)
	settleTouchPoolRound(*round, []binance.Kline{first, second}, start+120)
	saved, err := model.GetTradeShortRound(round.Id)
	require.NoError(t, err)
	assert.Equal(t, "TOUCH_UP", saved.Outcome)
	assert.Equal(t, tradeTestUsd("300"), tradeTestCash(t, 7341))
	assert.Equal(t, tradeTestUsd("100"), tradeTestCash(t, 7342))
}

func TestTradeTouchGapRefund(t *testing.T) {
	round := setupTouchPoolWithBothSides(t)
	missingFirst := []binance.Kline{touchMinute(round.StartTime+60, 101, 100)}
	deadline := round.EndTime + tradeShortFallbackRefundSec
	settleTouchPoolRound(*round, missingFirst, deadline-1)
	saved, err := model.GetTradeShortRound(round.Id)
	require.NoError(t, err)
	require.Equal(t, model.TradeShortRoundOpen, saved.Status)
	assert.Equal(t, tradeTestUsd("100"), tradeTestCash(t, 7341))
	settleTouchPoolRound(*saved, missingFirst, deadline)
	settleTouchPoolRound(*saved, missingFirst, deadline+1)
	saved, err = model.GetTradeShortRound(round.Id)
	require.NoError(t, err)
	assert.Equal(t, model.TradeShortRoundRefunded, saved.Status)
	assert.Equal(t, tradeTestUsd("200"), tradeTestCash(t, 7341))
	assert.Equal(t, tradeTestUsd("200"), tradeTestCash(t, 7342))
}
