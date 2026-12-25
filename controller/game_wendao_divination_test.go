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

func TestWendaoDivinationReceiptsAndZeroCoins(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	const day = "2024-01-03"
	now := time.Date(2024, 1, 3, 23, 59, 59, 0, time.Local)
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })

	created := player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	initial := created["hero"].(map[string]any)["divination"].(map[string]any)
	assert.Equal(t, day, initial["day"])
	assert.Equal(t, true, initial["can_draw"])
	assert.EqualValues(t, 60, initial["reroll_cost"])
	editWendao(t, player, func(save *wendao.Save) {
		save.Sect.Daily.Chest = true
		save.Sect.Rng = wendao.Rng{S: 20}
		save.Sect.Res = wendao.Cost{Stone: 30}
	})
	initialTravel := player.ok(http.MethodGet, "/api/game/wendao/travel", nil)["travel"].(map[string]any)
	baseExp := initialTravel["rates"].([]any)[0].(map[string]any)["exp"].(float64)
	for _, tc := range []struct {
		action, id           string
		lot, bonus, rerolled int
	}{
		{"divine_lot", "draw", 1, 10, 0},
		{"reroll_lot", "incense", 2, 18, 1},
	} {
		body := map[string]any{"action": tc.action, "expected_day": day, "request_id": tc.id}
		result := player.ok(http.MethodPost, path, body)
		v := result["hero"].(map[string]any)["divination"].(map[string]any)
		assert.EqualValues(t, tc.lot, v["lot"])
		assert.EqualValues(t, tc.bonus, v["bonus"])
		assert.EqualValues(t, tc.rerolled, v["rerolled"])
		assert.Equal(t, "travel", v["blessing"])
		rates := result["travel"].(map[string]any)["rates"].([]any)
		assert.InDelta(t, baseExp*float64(100+tc.bonus)/100, rates[0].(map[string]any)["exp"], 1e-9)
		assert.Equal(t, false, v["can_draw"])
		assert.Equal(t, tc.rerolled == 0, v["can_reroll"])
		before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		replay := player.ok(http.MethodPost, path, body)
		assert.Equal(t, true, replay["replayed"])
		assert.Empty(t, replay["events"])
		assert.Equal(t, v, replay["hero"].(map[string]any)["divination"])
		body["expected_day"] = "2024-01-04"
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, body))
		body["request_id"] = "stale-" + tc.id
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, body))
		body["expected_day"] = day
		player.fails(http.MethodPost, path, body)
		after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, before, after)
	}
	saved, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, wendao.Cost{Herb: 12}, saved.Sect.Res)
	assert.Equal(t, 2, saved.Hero.Essence)

	// 旧收据跨日重发只读，未成功的请求可带新日期重试。
	crossMidnightOnSaveLock(t, env, now)
	draw := map[string]any{"action": "divine_lot", "expected_day": day, "request_id": "next"}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, draw))
	replay := player.ok(http.MethodPost, path, map[string]any{"action": "reroll_lot", "expected_day": day, "request_id": "incense"})
	assert.Equal(t, true, replay["replayed"])
	next := replay["hero"].(map[string]any)["divination"].(map[string]any)
	assert.Equal(t, "2024-01-04", next["day"])
	assert.Equal(t, true, next["can_draw"])
	assert.EqualValues(t, 0, next["lot"])
	assert.EqualValues(t, 0, next["rerolled"])
	draw["expected_day"] = "2024-01-04"
	result := player.ok(http.MethodPost, path, draw)
	assert.EqualValues(t, 4, result["hero"].(map[string]any)["essence"])
	assert.Zero(t, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}
