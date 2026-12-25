package service

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/binance"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTradeMarketFreshMark(t *testing.T) {
	now := time.Now()
	old := now.Add(-time.Minute)
	for _, tc := range []struct {
		name     string
		event    int64
		received time.Time
		want     bool
	}{
		{"missing event", 0, now, false},
		{"delayed event", old.UnixMilli(), now, false},
		{"stale receipt", now.UnixMilli(), old, false},
		{"fresh", now.UnixMilli(), now, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m := newTradeMarket(true)
			m.dataConnected = true
			mark := binance.MarkPrice{Symbol: "ANTUSDT", Mark: tradeTestDecimal("100"), EventTime: tc.event}
			m.applyMark(m.generation, &mark, tc.received)
			got, ok := m.freshMark(mark.Symbol, tradeRiskMarkMaxAge)
			require.Equal(t, tc.want, ok)
			if tc.want {
				assert.Equal(t, mark.Mark, got)
			}
		})
	}
}

func TestTradeMarketRejectsNonPositiveMark(t *testing.T) {
	previousMaster := common.IsMasterNode
	common.IsMasterNode = true
	t.Cleanup(func() { common.IsMasterNode = previousMaster })
	m := newTradeMarket(true)
	m.dataConnected = true
	now := time.Now()
	mark := binance.MarkPrice{Symbol: "ANTUSDT", EventTime: now.UnixMilli(), NextFundingTime: now.Add(time.Hour).UnixMilli()}
	m.applyMark(m.generation, &mark, now)
	_, ok := m.freshMark(mark.Symbol, tradeRiskMarkMaxAge)
	assert.False(t, ok)
	assert.Empty(t, m.marks)
	assert.Empty(t, m.riskSignal)

	mark.Mark = tradeTestDecimal("100")
	m.applyMark(m.generation, &mark, now)
	require.Len(t, m.riskSignal, 1)
	<-m.riskSignal
	before := m.marks[mark.Symbol]
	mark.EventTime++
	mark.NextFundingTime++
	for _, price := range []string{"0", "-1"} {
		mark.Mark = tradeTestDecimal(price)
		m.applyMark(m.generation, &mark, now.Add(time.Second))
		assert.Equal(t, before, m.marks[mark.Symbol])
		assert.Empty(t, m.riskSignal)
	}
}

func TestTradeMarketRulesRecoverWithoutReconnect(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		m := newTradeMarket(false)
		// 上次加载过的规则，整批请求失败时仍可用，明确返回坏行后必须撤掉。
		m.rules["ANTBUSDT"] = binance.SymbolInfo{Symbol: "ANTBUSDT", TickSize: tradeTestDecimal("1")}
		var attempts []time.Time
		transport := roundTripFunc(func(r *http.Request) (*http.Response, error) {
			attempts = append(attempts, time.Now())
			status := http.StatusOK
			var body string
			switch len(attempts) {
			case 1:
				status = http.StatusServiceUnavailable
			case 2:
				old, ok := m.Rules("ANTBUSDT")
				assert.True(t, ok)
				assert.Equal(t, tradeTestDecimal("1"), old.TickSize)
				body = `{"symbols":[
					{"symbol":"BTCUSDT","filters":[{"filterType":"PRICE_FILTER","tickSize":"0.01"}]},
					{"symbol":"ANTBUSDT","filters":[{"filterType":"PRICE_FILTER","tickSize":"0.01x"}]}]}`
			case 3:
				btc, ok := m.Rules("BTCUSDT")
				assert.True(t, ok)
				assert.Equal(t, tradeTestDecimal("0.01"), btc.TickSize)
				_, ok = m.Rules("ANTBUSDT")
				assert.False(t, ok)
				assert.Equal(t, `["ANTBUSDT"]`, r.URL.Query().Get("symbols"))
				body = `{"symbols":[{"symbol":"ANTBUSDT","filters":[{"filterType":"PRICE_FILTER","tickSize":"0.1"}]}]}`
			default:
				t.Fatal("unexpected retry after recovery")
			}
			return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body))}, nil
		})
		h := tradeStreamHandler{market: m, ctx: context.Background(), symbols: []string{"BTCUSDT", "ANTBUSDT"},
			client: binance.NewClient("https://example.test", &http.Client{Transport: transport})}
		h.seedRules()
		require.Len(t, attempts, 3)
		firstDelay := attempts[1].Sub(attempts[0])
		assert.Positive(t, firstDelay)
		assert.Greater(t, attempts[2].Sub(attempts[1]), firstDelay)
		btc, ok := m.Rules("BTCUSDT")
		require.True(t, ok)
		assert.Equal(t, tradeTestDecimal("0.01"), btc.TickSize)
		ant, ok := m.Rules("ANTBUSDT")
		require.True(t, ok)
		assert.Equal(t, tradeTestDecimal("0.1"), ant.TickSize)
	})
}

func TestTradeMarketRulesIgnoreLateGeneration(t *testing.T) {
	m := newTradeMarket(false)
	transport := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		// 请求返回前切换配置，新连接已经发布了更精细的价格步长。
		m.mu.Lock()
		m.generation++
		m.rules["BTCUSDT"] = binance.SymbolInfo{Symbol: "BTCUSDT", TickSize: tradeTestDecimal("0.01")}
		m.mu.Unlock()
		body := `{"symbols":[{"symbol":"BTCUSDT","filters":[{"filterType":"PRICE_FILTER","tickSize":"1"}]}]}`
		return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(body))}, nil
	})
	h := tradeStreamHandler{market: m, ctx: context.Background(), symbols: []string{"BTCUSDT"},
		client: binance.NewClient("https://example.test", &http.Client{Transport: transport})}
	h.seedRules()
	btc, ok := m.Rules("BTCUSDT")
	require.True(t, ok)
	assert.Equal(t, tradeTestDecimal("0.01"), btc.TickSize)
}
