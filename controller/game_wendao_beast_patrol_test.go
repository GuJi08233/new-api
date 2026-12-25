package controller

import (
	"net/http"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoBeastPatrolActions(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	now := time.Date(2026, 1, 4, 12, 0, 0, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })

	const path = "/api/game/wendao/hero/action"
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.Cave[wendao.RoomDen] = wendao.MaxRoomLevel
		save.Hero.Beasts = []*wendao.Beast{{Id: 1, Kind: wendao.BeastTiger, Aptitude: 3, Level: 1}}
		save.Hero.NextBeast = 1
	})
	beforeCoins := player.balance()
	start := map[string]any{"action": "start_beast_patrol", "beast": 1, "site": wendao.BeastPatrolMistValley}
	player.fails(http.MethodPost, path, start)
	start["request_id"] = "patrol-start"
	started := player.ok(http.MethodPost, path, start)
	hero := started["hero"].(map[string]any)
	patrols := hero["beast_patrols"].([]any)
	require.Len(t, patrols, 1)
	assert.Equal(t, wendao.BeastPatrolMistValley, patrols[0].(map[string]any)["site"])
	assert.Equal(t, true, player.ok(http.MethodPost, path, start)["replayed"])
	conflict := player.fails(http.MethodPost, path, map[string]any{
		"action": "start_beast_patrol", "beast": 1, "site": wendao.BeastPatrolStarMine, "request_id": "patrol-start",
	})

	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), conflict)
	cancel := map[string]any{"action": "cancel_beast_patrol", "patrol_id": 1}
	player.fails(http.MethodPost, path, cancel)
	cancel["request_id"] = "patrol-cancel"
	cancelled := player.ok(http.MethodPost, path, cancel)
	assert.Empty(t, cancelled["hero"].(map[string]any)["beast_patrols"])
	assert.Equal(t, started["res"], cancelled["res"])
	assert.Equal(t, started["rare"], cancelled["rare"])
	start["request_id"] = "patrol-restart"
	player.ok(http.MethodPost, path, start)
	replayed := player.ok(http.MethodPost, path, cancel)
	assert.Equal(t, true, replayed["replayed"])
	assert.Len(t, replayed["hero"].(map[string]any)["beast_patrols"], 1)

	claim := map[string]any{"action": "claim_beast_patrol", "patrol_id": 2}
	now = now.Add(2*time.Hour - time.Second)
	claim["request_id"] = "patrol-claim"
	player.fails(http.MethodPost, path, claim)
	now = now.Add(time.Second)
	player.fails(http.MethodPost, path, map[string]any{"action": "claim_beast_patrol", "patrol_id": 2})
	claimed := player.ok(http.MethodPost, path, claim)
	assert.Empty(t, claimed["hero"].(map[string]any)["beast_patrols"])
	assert.NotEqual(t, started["res"], claimed["res"])
	beforeReplay, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	replayed = player.ok(http.MethodPost, path, claim)
	assert.Equal(t, true, replayed["replayed"])
	assert.Empty(t, replayed["events"])
	assert.Equal(t, claimed["res"], replayed["res"])
	assert.Equal(t, claimed["rare"], replayed["rare"])
	assert.Equal(t, claimed["hero"].(map[string]any)["essence"], replayed["hero"].(map[string]any)["essence"])
	afterReplay, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, beforeReplay, afterReplay)
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
	assert.Equal(t, beforeCoins, player.balance(), "patrol never grants game coins")
}
