package service

import (
	"context"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/binance"

	"github.com/QuantumNous/new-api/model"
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
