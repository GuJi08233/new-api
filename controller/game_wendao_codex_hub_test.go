package controller

import (
	"net/http"
	"testing"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoCodexHubIsIncludedInHeroViewWithoutSaveFields(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{
		"action": "create", "class": dungeon.ClassMage,
	})
	beforeCoins := player.balance()
	savedBefore, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)

	answer := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)
	hero, ok := answer["hero"].(map[string]any)
	require.True(t, ok)
	hub, ok := hero["codex_hub"].(map[string]any)
	require.True(t, ok)
	assert.Equal(t, float64(8), float64(len(hub["dimensions"].([]any))))
	assert.NotContains(t, hub, "save")
	assert.NotContains(t, hub, "coins")
	assert.Equal(t, beforeCoins, player.balance())

	saved, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, savedBefore, saved, "the read-only derived view must not rewrite the save")
	assert.NotContains(t, saved, "codex_hub")
}
