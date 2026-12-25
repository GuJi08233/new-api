package controller

import (
	"net/http"
	"testing"
	"testing/synctest"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSectDaoRiddleAnswerReplayAndIsolation(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	// synctest 的 UTC 起点为 2000-01-01，今天的体道秘卷正好是第 0 项。
	synctest.Test(t, func(t *testing.T) {
		const path = "/api/game/wendao/sect/action"
		for _, tc := range []struct{ choice, streak, stone, qi int }{
			{0, 1, 30, 1},
			{2, 0, 8, 0},
		} {
			player := env.player(7, gameTestIpA)
			foundTestSect(t, player)
			editWendao(t, player, func(save *wendao.Save) {
				save.Rift.Crystals, save.Rift.Runs, save.Rift.BestTribulation = 185, 4, 2
				save.AbyssLoot = wendao.LootDay{Day: "1999-12-31", Runs: 1}
			})
			view := sectView(t, player, map[string]any{"action": "sync"})
			assert.Equal(t, map[string]any{
				"day": "2000-01-01", "key": "q14", "answered": false, "streak": 0.0,
			}, view["dao_riddle"])
			before, coins := saveOf(t, player), player.balance()
			req := map[string]any{
				"action": "dao_riddle", "choice": tc.choice, "expected_day": "2000-01-01", "request_id": "riddle-1",
			}
			data := player.ok(http.MethodPost, path, req)
			sect := data["sect"].(map[string]any)
			riddle := sect["dao_riddle"].(map[string]any)
			assert.Equal(t, true, riddle["answered"])
			assert.Equal(t, float64(tc.choice), riddle["choice"])
			assert.Equal(t, 0.0, riddle["correct_choice"])
			assert.Equal(t, float64(tc.streak), riddle["streak"])
			assert.Equal(t, float64(tc.stone), riddle["gain"].(map[string]any)["stone"])
			notes := riddle["explanation"].(map[string]any)
			assert.Len(t, notes, 7)
			assert.Contains(t, notes["zh-CN"], "体道")
			assert.Contains(t, notes["en"], "Body Dao")
			snapshot := wendaoSaveRow(t, player)
			replay := player.ok(http.MethodPost, path, req)
			assert.Equal(t, true, replay["replayed"])
			assert.Empty(t, replay["events"])
			assert.Equal(t, riddle, replay["sect"].(map[string]any)["dao_riddle"])
			for _, response := range []map[string]any{data, replay} {
				assert.NotContains(t, response, "balance")
				assert.NotContains(t, response, "rift")
			}
			req["choice"] = 1
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, req))
			req["request_id"] = "riddle-2"
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, req))
			assert.Equal(t, snapshot, wendaoSaveRow(t, player))

			after := saveOf(t, player)
			assert.Equal(t, before.Sect.Res.Stone+tc.stone, after.Sect.Res.Stone)
			assert.Equal(t, before.Sect.Pills[wendao.PillQi]+tc.qi, after.Sect.Pills[wendao.PillQi])
			assert.Equal(t, before.Rift, after.Rift)
			assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
			assert.Equal(t, coins, player.balance())
		}
	})
}

func TestSectDaoRiddleRequiresExplicitAnswerDayAndReceipt(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		const path = "/api/game/wendao/sect/action"
		player := env.player(0, gameTestIpA)
		foundTestSect(t, player)
		snapshot := wendaoSaveRow(t, player)
		for _, body := range []map[string]any{
			{"expected_day": "2000-01-01", "request_id": "retry"},
			{"choice": nil, "expected_day": "2000-01-01", "request_id": "retry"},
			{"choice": -1, "expected_day": "2000-01-01", "request_id": "retry"},
			{"choice": 3, "expected_day": "2000-01-01", "request_id": "retry"},
			{"choice": 0.5, "expected_day": "2000-01-01", "request_id": "retry"},
			{"choice": "0", "expected_day": "2000-01-01", "request_id": "retry"},
			{"choice": 0, "request_id": "retry"},
			{"choice": 0, "expected_day": "1999-12-31", "request_id": "retry"},
			{"choice": 0, "expected_day": "2000-01-01"},
			{"choice": 0, "expected_day": "2000-01-01", "request_id": "   "},
		} {
			body["action"] = "dao_riddle"
			resp := player.call(http.MethodPost, path, body)
			assert.Equal(t, false, resp["success"], "%v", body)
			assert.Empty(t, resp["data"])
		}
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		view := sectView(t, player, map[string]any{
			"action": "dao_riddle", "choice": 0, "expected_day": "2000-01-01", "request_id": "retry",
		})
		assert.Equal(t, 1.0, view["dao_riddle"].(map[string]any)["streak"])
	})
}
