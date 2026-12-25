package controller

import (
	"math"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const meritStelePath = "/api/game/wendao/sect/action"

func TestSectMeritSteleClaimReplayAndIsolation(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		foundTestSect(t, player)
		editWendao(t, player, func(save *wendao.Save) {
			save.Sect.Garden.Harvests["qingcao"] = 40
			save.Rift.Crystals, save.Rift.Runs, save.Rift.BestTribulation = 185, 4, 2
			save.AbyssLoot = wendao.LootDay{Day: "1999-12-31", Runs: 1}
		})
		view := sectView(t, player, map[string]any{"action": "sync"})
		stele := view["merit_stele"].(map[string]any)
		assert.Equal(t, "2000-01-01", stele["day"])
		assert.Equal(t, 100.0, stele["score"])
		assert.Equal(t, 1.0, stele["tier"])
		assert.Equal(t, false, stele["claimed"])
		assert.NotContains(t, stele, "gain")
		want := map[string]any{"stone": 30.0, "herb": 15.0}
		assert.Equal(t, want, stele["preview"])

		before := saveOf(t, player)
		req := map[string]any{
			"type": "merit_stipend", "expected_day": stele["day"], "request_id": "merit-1",
			"score": 9999, "tier": 4, "stone": 100000, "herb": 100000,
		}
		first := player.ok(http.MethodPost, meritStelePath, req)
		got := first["sect"].(map[string]any)["merit_stele"].(map[string]any)
		assert.Equal(t, true, got["claimed"])
		assert.Equal(t, want, got["gain"])
		assert.Equal(t, []any{
			map[string]any{"k": "res", "s": "stone", "n": 30.0},
			map[string]any{"k": "res", "s": "herb", "n": 15.0},
		}, first["events"])
		snapshot := wendaoSaveRow(t, player)
		// 宗门页通用 action 与 type 共享收据。重放只交回视图，不再播放奖励。
		req = map[string]any{"action": "merit_stipend", "expected_day": stele["day"], "request_id": "merit-1"}
		replay := player.ok(http.MethodPost, meritStelePath, req)
		assert.Equal(t, true, replay["replayed"])
		assert.Empty(t, replay["events"])
		assert.Equal(t, got, replay["sect"].(map[string]any)["merit_stele"])
		for _, response := range []map[string]any{first, replay} {
			assert.NotContains(t, response, "balance")
			assert.NotContains(t, response, "rift")
		}
		req["expected_day"] = "2000-01-02"
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, meritStelePath, req))
		req["expected_day"], req["request_id"] = stele["day"], "merit-2"
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, meritStelePath, req))
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))

		editWendao(t, player, func(save *wendao.Save) {
			for i := range wendao.ReceiptKeep {
				require.NoError(t, save.Admit("other-"+strconv.Itoa(i), "sync", time.Now().Unix()))
			}
		})
		require.Nil(t, saveOf(t, player).Receipt("merit-1"))
		evicted := wendaoSaveRow(t, player)
		req["request_id"] = "merit-1"
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, meritStelePath, req))
		assert.Equal(t, evicted, wendaoSaveRow(t, player))
		after := saveOf(t, player)
		res := before.Sect.Res
		res.Stone += 30
		res.Herb += 15
		assert.Equal(t, res, after.Sect.Res)
		assert.Equal(t, before.Rift, after.Rift)
		assert.Equal(t, before.RiftHistory, after.RiftHistory)
		assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
		assert.Equal(t, 0.0, player.balance())
		var logs int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
		assert.Zero(t, logs)
	})
}

func TestSectMeritSteleRequiresFoundedSectReceiptAndCurrentUTCDate(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC)
		previous := wendaoNow
		wendaoNow = func() time.Time { return now }
		t.Cleanup(func() { wendaoNow = previous })
		const day = "2026-12-25"
		req := map[string]any{"action": "merit_stipend", "request_id": "today", "expected_day": day}
		store := player.ok(http.MethodPost, meritStelePath, map[string]any{"action": "sync"})
		assert.NotContains(t, store["sect"], "merit_stele")
		player.fails(http.MethodPost, meritStelePath, req)

		editWendao(t, player, func(save *wendao.Save) {
			save.Sect = wendao.NewSect(17, now.Unix())
		})
		before := wendaoSaveRow(t, player)
		for _, fields := range []map[string]any{
			{"expected_day": day},
			{"expected_day": day, "request_id": "  "},
			{"expected_day": day, "request_id": strings.Repeat("x", wendao.RequestIdMaxLen+1)},
			{"request_id": "today"},
			{"expected_day": nil, "request_id": "today"},
			{"expected_day": "2026-12-26", "request_id": "today"},
			{"expected_day": day, "request_id": "today", "type": "sync"},
		} {
			fields["action"] = "merit_stipend"
			player.fails(http.MethodPost, meritStelePath, fields)
			assert.Equal(t, before, wendaoSaveRow(t, player), "%v", fields)
		}
		player.ok(http.MethodPost, meritStelePath, req)
		snapshot := wendaoSaveRow(t, player)
		now = now.Add(time.Second)
		// 跨日重发昨天的成功请求不能占用今天的领俸资格。
		replay := player.ok(http.MethodPost, meritStelePath, req)
		assert.Equal(t, true, replay["replayed"])
		stele := replay["sect"].(map[string]any)["merit_stele"].(map[string]any)
		assert.Equal(t, "2026-12-26", stele["day"])
		assert.Equal(t, false, stele["claimed"])
		assert.NotContains(t, stele, "gain")
		req["request_id"] = "tomorrow"
		player.fails(http.MethodPost, meritStelePath, req)
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		req["expected_day"] = stele["day"]
		next := sectView(t, player, req)["merit_stele"].(map[string]any)
		assert.Equal(t, true, next["claimed"])
		assert.Equal(t, "2026-12-26", saveOf(t, player).Sect.MeritDay)
	})
}

func TestSectMeritSteleRollbackAndFullStockDoNotSpendReceipt(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		foundTestSect(t, player)
		now := time.Now().Unix()
		req := map[string]any{"type": "merit_stipend", "expected_day": "2000-01-01", "request_id": "retry"}
		editWendao(t, player, func(save *wendao.Save) { save.Seen = now + 1 })
		before := wendaoSaveRow(t, player)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, meritStelePath, req))
		assert.Equal(t, before, wendaoSaveRow(t, player))
		editWendao(t, player, func(save *wendao.Save) {
			save.Seen, save.Sect.Last = now, now-3600
			save.Sect.Res = wendao.Cost{Stone: math.MaxInt - 1, Herb: math.MaxInt - 1}
		})
		before = wendaoSaveRow(t, player)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), player.fails(http.MethodPost, meritStelePath, req))
		assert.Equal(t, before, wendaoSaveRow(t, player))
		editWendao(t, player, func(save *wendao.Save) { save.Sect.Res.Herb = 0 })
		view := sectView(t, player, req)
		assert.Equal(t, map[string]any{"herb": 10.0}, view["merit_stele"].(map[string]any)["gain"])
		assert.Equal(t, math.MaxInt, saveOf(t, player).Sect.Res.Stone)
	})
}
