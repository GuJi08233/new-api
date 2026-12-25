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

func TestWendaoTribulationPrepHeroAndActions(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(19, gameTestIpA)
	var initialLogs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&initialLogs).Error)
	const path = "/api/game/wendao/hero"
	created := player.ok(http.MethodPost, path+"/action", map[string]any{
		"action": "create", "class": dungeon.ClassWarrior,
	})
	initial := created["hero"].(map[string]any)["tribulation_prep"].(map[string]any)
	assert.Equal(t, true, initial["locked"])
	assert.Equal(t, false, initial["complete"])
	assert.EqualValues(t, 1, initial["realm"])
	assert.Equal(t, []any{}, initial["tips"])

	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Realm = 2
		save.Sect.Pills[wendao.PillHeal] = 1
		save.Rift.BestTribulation, save.Rift.Crystals = 2, 71
	})
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	original, err := wendao.ParseSave(before)
	require.NoError(t, err)
	hero := player.ok(http.MethodGet, path, nil)["hero"].(map[string]any)
	prep := hero["tribulation_prep"].(map[string]any)
	assert.EqualValues(t, 1, prep["realm"])
	assert.EqualValues(t, 1, prep["strike"])
	assert.Equal(t, "A", prep["grade"])
	assert.EqualValues(t, 90, prep["readiness"])
	assert.Equal(t, hero["fight_max_hp"], prep["hp_margin"])
	assert.Equal(t, []any{
		map[string]any{"key": "steady", "target": "tribulation"},
		map[string]any{"key": "heal", "target": "tribulation"},
	}, prep["tips"])
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)

	start := map[string]any{"action": "tribulation_start", "item": "heal", "index": 1,
		"expected_realm": 2, "expected_step": 0, "request_id": "prep-ward"}
	result := player.ok(http.MethodPost, path+"/action", start)
	warded := result["hero"].(map[string]any)["tribulation_prep"].(map[string]any)
	assert.Equal(t, "S", warded["grade"])
	assert.EqualValues(t, 98, warded["readiness"])
	assert.EqualValues(t, 8, warded["resistance"])
	replay := player.ok(http.MethodPost, path+"/action", start)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, warded, replay["hero"].(map[string]any)["tribulation_prep"])

	strike := map[string]any{"action": "tribulation_strike", "option": "steady", "index": 1,
		"expected_realm": 2, "expected_step": 1, "request_id": "prep-next"}
	result = player.ok(http.MethodPost, path+"/action", strike)
	next := result["hero"].(map[string]any)["tribulation_prep"].(map[string]any)
	assert.EqualValues(t, 2, next["strike"])
	assert.EqualValues(t, 93, next["readiness"])
	assert.Equal(t, next, player.ok(http.MethodGet, path, nil)["hero"].(map[string]any)["tribulation_prep"])

	raw, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.NotContains(t, raw, "tribulation_prep")
	saved, err := wendao.ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, saved.Schema)
	assert.Zero(t, saved.Sect.Pills[wendao.PillHeal])
	assert.Equal(t, original.Rift, saved.Rift)
	assert.Equal(t, original.RiftHistory, saved.RiftHistory)
	assert.Equal(t, 19.0, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Equal(t, initialLogs, logs)
}
