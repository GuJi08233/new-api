package controller

import (
	"net/http"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTradeRankingBonusTiedCutoffMatchesPublicBoard(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(nil))
	require.NoError(t, env.db.AutoMigrate(&model.QuotaData{}, &model.TradeAccount{}, &model.TradeBonusClaim{},
		&model.TradeLedger{}, &model.TradeBonusPoolDay{}))
	previous := operation_setting.GetTradeSetting()
	setting := operation_setting.DefaultTradeSetting()
	setting.Enabled, setting.RankingBonusEnabled = true, true
	setting.BonusTurnstileEnabled = false
	setting.RankingBonusPeriod = operation_setting.TradeBonusPeriodDaily
	setting.RankingBonusTopN, setting.RankingBonusAmountUsd = 2, 20
	operation_setting.SetTradeSettingForTest(setting)
	t.Cleanup(func() { operation_setting.SetTradeSettingForTest(previous) })

	const path = "/api/trade/bonus/ranking"
	env.router.GET("/rankings", GetUserRankings)
	env.router.GET(path, middleware.UserAuth(), GetTradeRankingBonus)
	env.router.POST(path+"/claim", middleware.UserAuth(), ClaimTradeRankingBonus)
	winner, outside := env.player(0, gameTestIpA), env.player(0, gameTestIpB)
	require.Less(t, winner.user.Id, outside.user.Id)
	now := time.Now()
	yesterday := now.AddDate(0, 0, -1)
	// 两期复用相同消费记录，分别验证公开的当日榜、昨日奖励榜的同额边界。
	for _, at := range []time.Time{yesterday, now} {
		require.NoError(t, env.db.Create(&[]model.QuotaData{
			{UserID: outside.user.Id, Username: "alice", CreatedAt: at.Unix(), Quota: 100},
			{UserID: winner.user.Id, Username: "zoe", CreatedAt: at.Unix(), Quota: 100},
			{UserID: outside.user.Id + 1, Username: "first", CreatedAt: at.Unix(), Quota: 200},
		}).Error)
	}
	board := winner.ok(http.MethodGet, "/rankings?period=today", nil)["quota_rankings"].([]any)
	require.Len(t, board, 3)
	assert.EqualValues(t, winner.user.Id, board[1].(map[string]any)["user_id"])
	assert.EqualValues(t, outside.user.Id, board[2].(map[string]any)["user_id"])
	view := winner.ok(http.MethodGet, path, nil)
	assert.EqualValues(t, 2, view["my_rank"])
	assert.EqualValues(t, 14, view["reward_usd"])
	assert.Equal(t, true, view["can_claim"])
	assert.Equal(t, false, outside.ok(http.MethodGet, path, nil)["can_claim"])
	forged := map[string]any{"period_key": now.AddDate(0, 0, 1).Format(time.DateOnly), "amount_usd": 999, "rank": 1}
	assert.Equal(t, gameMessage(i18n.MsgTradeBonusNotRanked), outside.fails(http.MethodPost, path+"/claim", forged))
	claimed := winner.ok(http.MethodPost, path+"/claim", forged)
	assert.Equal(t, true, claimed["claimed"])
	assert.Equal(t, false, claimed["can_claim"])
	assert.Equal(t, view["my_rank"], claimed["my_rank"])
	assert.Equal(t, view["reward_usd"], claimed["reward_usd"])
	var claims []model.TradeBonusClaim
	require.NoError(t, env.db.Find(&claims).Error)
	require.Len(t, claims, 1)
	assert.Equal(t, winner.user.Id, claims[0].UserId)
	assert.Equal(t, yesterday.Format(time.DateOnly), claims[0].Period)
	perUsd, err := model.TradeQuotaPerUsd()
	require.NoError(t, err)
	assert.Equal(t, 14*perUsd, claims[0].Amount)
}
