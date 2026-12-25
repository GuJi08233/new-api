package controller

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoSpiritTreeDewActionAndReplay(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	created := player.ok(http.MethodPost, path, map[string]any{
		"action": "create", "class": dungeon.ClassWarrior,
	})
	dew := created["hero"].(map[string]any)["spirit_tree_dew"].(map[string]any)
	day := dew["day"].(string)
	beforeSave, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	beforeCoins, err := model.GetGameCoinAccount(player.user.Id)
	require.NoError(t, err)
	req := map[string]any{
		"action": "tree_dew", "expected_day": day, "request_id": "dew-controller-1",
	}
	result := player.ok(http.MethodPost, path, req)
	got := result["hero"].(map[string]any)["spirit_tree_dew"].(map[string]any)
	assert.True(t, got["claimed_today"].(bool))
	assert.Equal(t, day, got["day"])
	events := result["events"].([]any)
	require.NotEmpty(t, events)
	assert.Equal(t, "tree_dew", events[len(events)-1].(map[string]any)["k"])

	replayed := player.ok(http.MethodPost, path, req)
	assert.Equal(t, true, replayed["replayed"])
	assert.Equal(t, events, replayed["events"])
	assert.NotEmpty(t, player.fails(http.MethodPost, path, map[string]any{
		"action": "tree_dew", "expected_day": day,
	}))

	afterSave, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	afterCoins, err := model.GetGameCoinAccount(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, beforeSave.Rift, afterSave.Rift)
	assert.Equal(t, beforeCoins.Balance, afterCoins.Balance)
}
