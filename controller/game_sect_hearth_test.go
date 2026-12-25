package controller

import (
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const hearthActionPath = "/api/game/wendao/sect/action"

func TestSectHearthTuneAndReplay(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		player.ok(http.MethodPost, "/api/game/wendao/hero/action", map[string]any{"action": "create", "class": dungeon.ClassWarrior})
		view := sectView(t, player, map[string]any{"action": "sync"})
		hearth := view["alchemy_hearth"].(map[string]any)
		assert.Equal(t, time.Now().UTC().Format(time.DateOnly), hearth["day"])
		assert.Equal(t, 3.0, hearth["remaining"])
		assert.Equal(t, 4.0, hearth["goal"])
		assert.NotContains(t, hearth, "last")
		assert.NotContains(t, hearth, "target")
		editWendao(t, player, func(save *wendao.Save) {
			save.Rift.Crystals, save.Rift.Earned, save.Rift.Runs = 21, 42, 2
			save.AbyssLoot = wendao.LootDay{Day: hearth["day"].(string), Runs: 1}
		})
		before, err := loadWendaoSave(player.user.Id)
		require.NoError(t, err)

		flame := map[string]string{"dew": "gentle", "jade": "steady", "sun": "fierce"}[hearth["clue"].(string)]
		require.NotEmpty(t, flame)
		body := map[string]any{
			"action": "hearth_tune", "flame": flame, "expected_day": hearth["day"], "request_id": "first",
			"target": "forged", "resonance": 100, "remaining": 100, "gift": true,
		}
		first := player.ok(http.MethodPost, hearthActionPath, body)
		got := first["sect"].(map[string]any)["alchemy_hearth"].(map[string]any)
		assert.Equal(t, "perfect", got["last"].(map[string]any)["grade"])
		assert.Equal(t, 2.0, got["resonance"])
		assert.Equal(t, 2.0, got["remaining"])
		assert.Equal(t, false, got["claimed"])
		assert.NotContains(t, got, "turns")
		assert.NotContains(t, first, "balance")
		assert.NotContains(t, first, "rift")

		body["request_id"] = "second"
		second := player.ok(http.MethodPost, hearthActionPath, body)
		claimed := second["sect"].(map[string]any)["alchemy_hearth"].(map[string]any)
		assert.Equal(t, true, claimed["claimed"])
		assert.Equal(t, 12.0, claimed["gift_exp"])
		assert.Equal(t, 1.0, claimed["remaining"])
		saved := wendaoSaveRow(t, player)
		replayed := player.ok(http.MethodPost, hearthActionPath, body)
		assert.Equal(t, true, replayed["replayed"])
		assert.Empty(t, replayed["events"])
		assert.Equal(t, claimed, replayed["sect"].(map[string]any)["alchemy_hearth"])
		body["flame"] = "steady"
		if flame == "steady" {
			body["flame"] = "gentle"
		}
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, hearthActionPath, body))
		assert.Equal(t, saved, wendaoSaveRow(t, player))

		body["request_id"], body["flame"] = "third", flame
		third := player.ok(http.MethodPost, hearthActionPath, body)
		finished := third["sect"].(map[string]any)["alchemy_hearth"].(map[string]any)
		assert.Equal(t, 0.0, finished["remaining"])
		assert.Equal(t, 6.0, finished["resonance"])
		assert.Equal(t, true, finished["claimed"])
		read := player.ok(http.MethodGet, outpostPath, nil)
		assert.Equal(t, finished, read["sect"].(map[string]any)["alchemy_hearth"])
		body["request_id"] = "fourth"
		player.fails(http.MethodPost, hearthActionPath, body)

		// 其他操作挤掉了通用收据，重试收火的那一手仍应返回当前进度，不能再次结算。
		editWendao(t, player, func(save *wendao.Save) { save.Receipts = nil })
		saved = wendaoSaveRow(t, player)
		body["request_id"] = "second"
		replayed = player.ok(http.MethodPost, hearthActionPath, body)
		assert.Equal(t, true, replayed["replayed"])
		assert.Empty(t, replayed["events"])
		assert.Equal(t, finished, replayed["sect"].(map[string]any)["alchemy_hearth"])
		assert.Equal(t, saved, wendaoSaveRow(t, player))

		after, err := loadWendaoSave(player.user.Id)
		require.NoError(t, err)
		assert.Equal(t, before.Sect.Res.Herb+44, after.Sect.Res.Herb)
		assert.Equal(t, before.Sect.Res.Stone+30, after.Sect.Res.Stone)
		assert.Equal(t, before.Hero.Exp+24, after.Hero.Exp)
		assert.Equal(t, before.Rift, after.Rift)
		assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
		assert.Equal(t, before.RiftHistory, after.RiftHistory)
		assert.Equal(t, 0.0, player.balance())
		var coinLogs int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&coinLogs).Error)
		assert.Zero(t, coinLogs)
	})
}

func TestSectHearthRejectsInvalidActionsAndStaleDay(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	at := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC)
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })
	day := at.Format(time.DateOnly)
	body := map[string]any{"action": "hearth_tune", "flame": "steady", "expected_day": day, "request_id": "valid"}
	player.fails(http.MethodPost, hearthActionPath, body)
	foundTestSect(t, player)
	before := wendaoSaveRow(t, player)
	for _, tc := range []struct{ field, value string }{
		{"request_id", ""}, {"request_id", " "}, {"request_id", strings.Repeat("x", wendao.RequestIdMaxLen+1)},
		{"expected_day", ""}, {"expected_day", "2026-12-26"}, {"flame", ""}, {"flame", "extreme"},
	} {
		invalid := map[string]any{"action": "hearth_tune", "flame": "steady", "expected_day": day, "request_id": "valid"}
		if tc.value == "" {
			delete(invalid, tc.field)
		} else {
			invalid[tc.field] = tc.value
		}
		player.fails(http.MethodPost, hearthActionPath, invalid)
		assert.Equal(t, before, wendaoSaveRow(t, player), tc.field)
	}

	player.ok(http.MethodPost, hearthActionPath, body)
	at = at.Add(time.Second)
	body["request_id"] = "tomorrow"
	firstDay := wendaoSaveRow(t, player)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, hearthActionPath, body))
	assert.Equal(t, firstDay, wendaoSaveRow(t, player))
	body["expected_day"] = "2026-12-26"
	next := player.ok(http.MethodPost, hearthActionPath, body)
	got := next["sect"].(map[string]any)["alchemy_hearth"].(map[string]any)
	assert.Equal(t, "2026-12-26", got["day"])
	assert.Equal(t, 2.0, got["remaining"])
	assert.Equal(t, false, got["claimed"])
}
