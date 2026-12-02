package controller

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGameAdminAnalyticsAndDiagnosticsEndpoints(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, gameSetting(nil))
	require.NoError(t, env.db.AutoMigrate(&model.GameCoinWithdrawal{}))

	admin := env.router.Group("/api/game/admin")
	admin.GET("/analytics", GetGameAdminAnalytics)
	admin.GET("/diagnostics", GetGameAdminDiagnostics)

	unit, err := model.GameCoinUnit()
	require.NoError(t, err)
	now := common.GetTimestamp()
	require.NoError(t, env.db.Create(&model.GameCoinAccount{
		UserId:  9101,
		Balance: model.GameCoins(15 * unit),
	}).Error)
	require.NoError(t, env.db.Create(&model.GameSession{
		UserId:     9101,
		Game:       "slots",
		Status:     model.GameSessionStatusFinished,
		Bet:        model.GameCoins(10 * unit),
		Reward:     model.GameCoins(20 * unit),
		CreatedAt:  now - 60,
		FinishedAt: now - 60,
	}).Error)
	require.NoError(t, env.db.Create(&model.GameSave{
		UserId:    9101,
		Game:      "wendao",
		Data:      `{"schema":14}`,
		UpdatedAt: now - 30,
	}).Error)

	_, reportDefault := accountRequest(t, env.router, http.MethodGet, "/api/game/admin/analytics", nil, nil, "")
	require.Equal(t, true, reportDefault["success"], reportDefault["message"])
	defaultData := reportDefault["data"].(map[string]any)
	assert.Equal(t, float64(7), defaultData["days"])
	games := defaultData["games"].([]any)
	require.Len(t, games, 1)
	assert.Equal(t, "slots", games[0].(map[string]any)["game"])

	_, report30 := accountRequest(t, env.router, http.MethodGet, "/api/game/admin/analytics?days=30", nil, nil, "")
	require.Equal(t, true, report30["success"], report30["message"])
	assert.Equal(t, float64(30), report30["data"].(map[string]any)["days"])

	for _, badQuery := range []string{"?days=0", "?days=91", "?days=abc", "?days="} {
		_, failed := accountRequest(t, env.router, http.MethodGet, "/api/game/admin/analytics"+badQuery, nil, nil, "")
		assert.Equal(t, false, failed["success"], badQuery)
		assert.Equal(t, gameMessage(i18n.MsgInvalidParams), failed["message"], badQuery)
	}

	_, diagResp := accountRequest(t, env.router, http.MethodGet, "/api/game/admin/diagnostics", nil, nil, "")
	require.Equal(t, true, diagResp["success"], diagResp["message"])
	diagData := diagResp["data"].(map[string]any)
	assert.Equal(t, true, diagData["healthy"])
	wendaoSaves := diagData["wendao_saves"].(map[string]any)
	assert.Equal(t, float64(1), wendaoSaves["total_saves"])
}
