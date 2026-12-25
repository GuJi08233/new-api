package controller

import (
	"net/http"
	"strconv"
	"testing"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoDaoTitleEquipReplayAndShare(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(17, gameTestIpA)
	viewer := env.player(0, gameTestIpB)
	const path = "/api/game/wendao/hero/action"
	const cardPath = "/api/game/wendao/dao-card"
	publicPath := cardPath + "?user_id=" + strconv.Itoa(player.user.Id)
	created := player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassMage})
	hero := created["hero"].(map[string]any)
	assert.NotContains(t, hero, "title")
	titles := hero["dao_titles"].([]any)
	require.Len(t, titles, 8)
	assert.Equal(t, map[string]any{
		"id": "dao_initiate", "progress": 1.0, "target": 1.0, "unlocked": true,
	}, titles[0])

	first := map[string]any{"action": "equip_title", "title": "dao_initiate", "request_id": "title-first"}
	worn := player.ok(http.MethodPost, path, first)
	assert.Equal(t, "dao_initiate", worn["hero"].(map[string]any)["title"])
	assert.Equal(t, created["res"], worn["res"])
	assert.Equal(t, "dao_initiate", readDaoCard(t, viewer, publicPath, false)["title"])

	editWendao(t, player, func(save *wendao.Save) { save.Hero.TideCount = 9 })
	second := map[string]any{"action": "equip_title", "title": "dao_roamer", "request_id": "title-second"}
	switched := player.ok(http.MethodPost, path, second)
	assert.Equal(t, "dao_roamer", switched["hero"].(map[string]any)["title"])
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	replayed := player.ok(http.MethodPost, path, first)
	assert.Equal(t, true, replayed["replayed"])
	assert.Empty(t, replayed["events"])
	assert.Equal(t, "dao_roamer", replayed["hero"].(map[string]any)["title"])
	conflict := player.fails(http.MethodPost, path, map[string]any{
		"action": "equip_title", "title": "", "request_id": "title-second",
	})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), conflict)
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)

	read := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)
	assert.Equal(t, "dao_roamer", read["hero"].(map[string]any)["title"])
	assert.Equal(t, "dao_roamer", readDaoCard(t, player, cardPath, false)["title"])
	assert.Equal(t, "dao_roamer", readDaoCard(t, viewer, publicPath, false)["title"])
	clear := map[string]any{"action": "equip_title", "title": "", "request_id": "title-clear"}
	unworn := player.ok(http.MethodPost, path, clear)
	assert.NotContains(t, unworn["hero"], "title")
	assert.Equal(t, true, player.ok(http.MethodPost, path, clear)["replayed"])
	assert.Empty(t, readDaoCard(t, viewer, publicPath, false)["title"])
	assert.Equal(t, 17.0, player.balance())
}

func TestWendaoDaoTitleRejectsInvalidRequests(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassRanger})
	player.ok(http.MethodPost, path, map[string]any{
		"action": "equip_title", "title": "dao_initiate", "request_id": "wear",
	})
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for _, req := range []map[string]any{
		{"action": "equip_title", "title": ""},
		{"action": "equip_title", "request_id": "missing"},
		{"action": "equip_title", "title": nil, "request_id": "null"},
		{"action": "equip_title", "title": 1, "request_id": "number"},
		{"action": "equip_title", "title": "unknown", "request_id": "unknown"},
		{"action": "equip_title", "title": "dao_evergreen", "request_id": "locked", "unlocked": true},
		{"action": "set_title", "item": "dao_evergreen", "request_id": "legacy"},
	} {
		player.fails(http.MethodPost, path, req)
	}
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	assert.Zero(t, player.balance())
}
