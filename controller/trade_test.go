package controller

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 委托的成交均价按记下的成交价值算，数量很小时也不受金额取整到额度单位的影响；没有记成交价值的委托按成交金额算。
func TestTradeOrderViewAveragePrice(t *testing.T) {
	const perUsd = 500_000
	tests := []struct {
		name  string
		order model.TradeOrder
		want  string
	}{
		{
			name:  "0.00007 BTC at 85969.91, 6.0178937 USDT rounded up to 3008947 quota",
			order: model.TradeOrder{FilledQty: 7_000, FilledValue: "6.0178937", FilledAmount: 3_008_947},
			want:  "85969.91",
		},
		{
			name:  "filled before the value was recorded",
			order: model.TradeOrder{FilledQty: 7_000, FilledAmount: 3_008_947},
			want:  "85969.91428571",
		},
		{
			name:  "nothing filled",
			order: model.TradeOrder{},
			want:  "",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			assert.Equal(t, test.want, tradeOrderView(&test.order, perUsd)["avg_price"])
		})
	}
}

// 杠杆买入的倍数与借款随委托返回；加杠杆之前的委托没有记倍数，按 1 倍显示。
func TestTradeOrderViewExposesSpotLeverage(t *testing.T) {
	legacy := tradeOrderView(&model.TradeOrder{Id: 8}, 1)
	assert.Equal(t, 1, legacy["leverage"])
	assert.Equal(t, 0, legacy["borrowed"])

	leveraged := tradeOrderView(&model.TradeOrder{Id: 9, Leverage: 5, Borrowed: 123}, 1)
	assert.Equal(t, 5, leveraged["leverage"])
	assert.Equal(t, 123, leveraged["borrowed"])
}

// 钱包选择和整币数量在访问账户之前校验，非法输入不能落入默认额度转账路径。
func TestTradeTransferRejectsInvalidWalletInputs(t *testing.T) {
	require.NoError(t, i18n.Init())
	previousUnit := common.QuotaPerUnit
	common.QuotaPerUnit = 500_000
	t.Cleanup(func() { common.QuotaPerUnit = previousUnit })
	for _, tc := range []struct {
		name, body, message string
	}{
		{"unknown wallet", `{"direction":"in","amount":"1","wallet":"other"}`, "Invalid"},
		{"deposit coins finer than a quota unit", `{"direction":"in","amount":"1.0000001","wallet":"game_coin"}`, "Invalid transfer amount"},
		{"zero coins", `{"direction":"out","amount":"0","wallet":"game_coin"}`, "Invalid transfer amount"},
		{"negative coins", `{"direction":"out","amount":"-1","wallet":"game_coin"}`, "Invalid transfer amount"},
		{"oversized coins", `{"direction":"out","amount":"9007199254740992","wallet":"game_coin"}`, "Invalid transfer amount"},
		{"coins finer than a quota unit", `{"direction":"out","amount":"1.0000001","wallet":"game_coin"}`, "Invalid transfer amount"},
		{"coins in scientific notation", `{"direction":"out","amount":"1e3","wallet":"game_coin"}`, "Invalid transfer amount"},
		{"invalid direction", `{"direction":"send","amount":"1","wallet":"game_coin"}`, "Invalid"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			response := httptest.NewRecorder()
			ctx, _ := gin.CreateTestContext(response)
			ctx.Request = httptest.NewRequest("POST", "/api/trade/transfer", strings.NewReader(tc.body))
			ctx.Request.Header.Set("Accept-Language", "en")
			ctx.Set("id", 9001)
			TransferTrade(ctx)
			var body struct {
				Success bool   `json:"success"`
				Message string `json:"message"`
			}
			require.NoError(t, common.Unmarshal(response.Body.Bytes(), &body))
			assert.False(t, body.Success)
			assert.Contains(t, body.Message, tc.message)
		})
	}
}

func TestSellTradePredictionNormalizesMarketSpec(t *testing.T) {
	require.NoError(t, i18n.Init())
	response := httptest.NewRecorder()
	ctx, _ := gin.CreateTestContext(response)
	ctx.Params = gin.Params{{Key: "id", Value: "1"}}
	ctx.Request = httptest.NewRequest("POST", "/api/trade/prediction/positions/1/sell", strings.NewReader(`{"market_key":"invalid","shares":"1","min_price":"0.5"}`))
	ctx.Request.Header.Set("Accept-Language", "en")
	ctx.Set("id", 9001)
	SellTradePrediction(ctx)
	var body struct {
		Success bool   `json:"success"`
		Message string `json:"message"`
	}
	require.NoError(t, common.Unmarshal(response.Body.Bytes(), &body))
	assert.False(t, body.Success)
	assert.Contains(t, body.Message, "Invalid")
}

func TestTradeSelfViewCountsBonusPrincipalOnce(t *testing.T) {
	game := newGameTestEnv(t, gameSetting(nil))
	require.NoError(t, game.db.AutoMigrate(&model.Checkin{}, &model.TradeAccount{}, &model.TradePosition{}, &model.TradeLedger{},
		&model.TradeFuturesPosition{}, &model.TradeFuturesOrder{}, &model.TradeSpotMargin{}, &model.TradeSpotAssetLoan{},
		&model.TradePredictionPosition{}, &model.TradePredictionSeriesPosition{}, &model.TradeShortOrder{},
		&model.TradeProfitOutDay{}, &model.TradeBonusPoolDay{}, &model.TradeBonusClaim{}, &model.TradeSnapshot{}))

	first := game.player(0, gameTestIpA).user.Id
	require.NoError(t, game.db.Create(&model.TradeAccount{
		UserId: first, Cash: 50, BonusPrincipal: 50, BonusMode: model.TradeBonusModeFirst,
	}).Error)
	view, err := tradeSelfView(first)
	require.NoError(t, err)
	assert.Equal(t, 0, view["total_pnl"])
	assert.Equal(t, 0, view["today_pnl"])

	mixed := game.player(0, gameTestIpA).user.Id
	require.NoError(t, game.db.Create(&model.TradeAccount{
		UserId: mixed, Cash: 160, TotalIn: 120, TotalOut: 20, QuotaPrincipal: 100,
		BonusPrincipal: 50, BonusMode: model.TradeBonusModeRanking,
	}).Error)
	view, err = tradeSelfView(mixed)
	require.NoError(t, err)
	assert.Equal(t, 10, view["total_pnl"])
	assert.Equal(t, 10, view["today_pnl"])

	// 前日累计盈利 4，回收体验金不会改变累计盈利或当日盈利。
	require.NoError(t, game.db.Create(&model.TradeSnapshot{UserId: mixed, Day: "2020-01-01", Equity: 154, NetIn: 150}).Error)
	view, err = tradeSelfView(mixed)
	require.NoError(t, err)
	assert.Equal(t, 10, view["total_pnl"])
	assert.Equal(t, 6, view["today_pnl"])
	_, err = model.ForfeitTradeBonus(mixed)
	require.NoError(t, err)
	view, err = tradeSelfView(mixed)
	require.NoError(t, err)
	assert.Equal(t, 10, view["total_pnl"])
	assert.Equal(t, 6, view["today_pnl"])
}
