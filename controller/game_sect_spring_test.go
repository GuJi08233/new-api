package controller

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSectSpringActionAndReplay(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	view := sectView(t, player, map[string]any{"action": "sync"})
	beforeSave, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	beforeCoins, err := model.GetGameCoinAccount(player.user.Id)
	require.NoError(t, err)
	spring := view["spirit_spring"].(map[string]any)
	day := spring["day"].(string)
	before := view["res"].(map[string]any)["stone"].(float64)
	first := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action": "spring_draw", "expected_day": day, "request_id": "spring-controller-1",
	})
	got := first["sect"].(map[string]any)
	assert.True(t, got["spirit_spring"].(map[string]any)["drawn_today"].(bool))
	assert.Greater(t, got["res"].(map[string]any)["stone"].(float64), before)
	assert.NotNil(t, got["spirit_spring"].(map[string]any)["last_report"])

	replayed := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action": "spring_draw", "expected_day": day, "request_id": "spring-controller-1",
	})
	assert.Equal(t, true, replayed["replayed"])
	message := player.fails(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{
		"action": "spring_draw", "expected_day": day,
	})
	assert.NotEmpty(t, message)

	data := player.ok(http.MethodPost, "/api/game/wendao/sect/action", map[string]any{"action": "sync"})
	assert.Nil(t, data["rift"], "spirit spring is isolated from the Nine Nether realm")
	afterSave, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	afterCoins, err := model.GetGameCoinAccount(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, beforeSave.Rift, afterSave.Rift)
	assert.Equal(t, beforeCoins.Balance, afterCoins.Balance, "spring draw never touches game currency")
}
