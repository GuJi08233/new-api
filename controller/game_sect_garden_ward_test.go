package controller

import (
	"maps"
	"math"
	"net/http"
	"strconv"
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

const gardenWardPath = "/api/game/wendao/sect/action"

func TestSectGardenWardReplayEvictionAndIsolation(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		foundTestSect(t, player)
		editWendao(t, player, func(save *wendao.Save) {
			save.Sect.GardenWardCount = 2
			save.Rift.Crystals, save.Rift.Runs, save.Rift.BestTribulation = 185, 4, 2
			save.AbyssLoot = wendao.LootDay{Day: "1999-12-31", Runs: 1}
		})
		view := player.ok(http.MethodGet, "/api/game/wendao/sect/outpost", nil)
		garden := view["sect"].(map[string]any)["garden_ward"].(map[string]any)
		assert.Equal(t, "2000-01-01", garden["day"])
		assert.NotContains(t, garden, "last_report")
		assert.Equal(t, []any{3.0, 10.0, 25.0}, garden["milestones"])
		beds := garden["beds"].([]any)
		require.ElementsMatch(t, []any{0.0, 1.0, 2.0}, beds)
		before := saveOf(t, player)
		req := map[string]any{
			"type": "garden_ward", "expected_day": garden["day"], "request_id": "ward-1",
			"bed": 0, "ward": beds[0], "count": 999, "tier": 7, "route": 2, "choice": 2, "team": []int{1, 2},
			"gain": map[string]int{"stone": 10000}, "matched": false,
		}
		first := player.ok(http.MethodPost, gardenWardPath, req)
		got := first["sect"].(map[string]any)["garden_ward"].(map[string]any)
		assert.Equal(t, 3.0, got["count"])
		assert.Equal(t, map[string]any{
			"bed": 0.0, "ward": beds[0], "day": garden["day"], "pest": beds[0],
			"matched": true, "gain": map[string]any{"herb": 28.0, "stone": 14.0},
		}, got["last_report"])
		assert.Equal(t, []any{
			map[string]any{"k": "res", "s": "stone", "n": 14.0},
			map[string]any{"k": "res", "s": "herb", "n": 28.0},
		}, first["events"])
		snapshot := wendaoSaveRow(t, player)
		req = map[string]any{
			"action": "garden_ward", "expected_day": garden["day"], "request_id": "ward-1",
			"bed": 0, "ward": beds[0], "tier": 4, "route": 1, "crop": "qingcao", "slot": 1, "expected_stage": 2,
		}
		replay := player.ok(http.MethodPost, gardenWardPath, req)
		assert.Equal(t, true, replay["replayed"])
		assert.Empty(t, replay["events"])
		assert.Equal(t, got, replay["sect"].(map[string]any)["garden_ward"])
		for _, response := range []map[string]any{first, replay} {
			assert.NotContains(t, response, "balance")
			assert.NotContains(t, response, "rift")
		}
		for field, other := range map[string]any{"bed": 1, "ward": beds[1], "expected_day": "2000-01-02"} {
			changed := maps.Clone(req)
			changed[field] = other
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, gardenWardPath, changed))
		}
		stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
		req["request_id"] = "ward-2"
		assert.Equal(t, stale, player.fails(http.MethodPost, gardenWardPath, req))
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))

		editWendao(t, player, func(save *wendao.Save) {
			for i := range wendao.ReceiptKeep {
				require.NoError(t, save.Admit("other-"+strconv.Itoa(i), "sync", time.Now().Unix()))
			}
		})
		require.Nil(t, saveOf(t, player).Receipt("ward-1"))
		snapshot = wendaoSaveRow(t, player)
		req["request_id"] = "ward-1"
		assert.Equal(t, stale, player.fails(http.MethodPost, gardenWardPath, req))
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
		after := saveOf(t, player)
		want := before.Sect.Res
		want.Stone += 14
		want.Herb += 28
		assert.Equal(t, want, after.Sect.Res)
		assert.Equal(t, before.Sect.Garden, after.Sect.Garden)
		assert.Equal(t, before.Rift, after.Rift)
		assert.Equal(t, before.RiftHistory, after.RiftHistory)
		assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
		assert.Equal(t, 0.0, player.balance())
		var logs int64
		require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
		assert.Zero(t, logs)
	})
}

func TestSectGardenWardFieldsDoNotChangeOtherReceipts(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		foundTestSect(t, player)
		req := map[string]any{"action": "sync", "request_id": "old-sync"}
		player.ok(http.MethodPost, gardenWardPath, req)
		before := wendaoSaveRow(t, player)
		// 旧客户端的共享表单可能附带未知字段，升级后仍应认出原来的同步收据。
		for _, value := range []any{0, "unused"} {
			req["bed"], req["ward"] = value, value
			replay := player.ok(http.MethodPost, gardenWardPath, req)
			assert.Equal(t, true, replay["replayed"])
			assert.Empty(t, replay["events"])
		}
		assert.Equal(t, before, wendaoSaveRow(t, player))
	})
}

func TestSectGardenWardRequiresFoundedSectAndExplicitInputs(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		req := map[string]any{
			"action": "garden_ward", "expected_day": "2000-01-01", "request_id": "retry", "bed": 0, "ward": 0,
		}
		store := player.ok(http.MethodPost, gardenWardPath, map[string]any{"action": "sync"})
		assert.NotContains(t, store["sect"], "garden_ward")
		player.fails(http.MethodPost, gardenWardPath, req)
		foundTestSect(t, player)
		before := wendaoSaveRow(t, player)
		for _, field := range []string{"bed", "ward", "expected_day", "request_id"} {
			body := maps.Clone(req)
			delete(body, field)
			player.fails(http.MethodPost, gardenWardPath, body)
			body[field] = nil
			player.fails(http.MethodPost, gardenWardPath, body)
		}
		for _, field := range []string{"bed", "ward"} {
			for _, bad := range []any{-1, 3, 1.5, "0", true} {
				body := maps.Clone(req)
				body[field] = bad
				player.fails(http.MethodPost, gardenWardPath, body)
			}
		}
		for _, changes := range []map[string]any{
			{"expected_day": "1999-12-31"}, {"expected_day": "2000-01-02"},
			{"request_id": "  "}, {"request_id": strings.Repeat("w", wendao.RequestIdMaxLen+1)},
			{"type": "sync"}, {"type": "garden_ward", "action": "sync"},
		} {
			body := maps.Clone(req)
			maps.Copy(body, changes)
			player.fails(http.MethodPost, gardenWardPath, body)
		}
		assert.Equal(t, before, wendaoSaveRow(t, player))
		player.ok(http.MethodPost, gardenWardPath, req)
		report := saveOf(t, player).Sect.GardenWardLast
		require.NotNil(t, report)
		assert.Zero(t, report.Bed)
		assert.Zero(t, report.Ward)
		assert.False(t, report.Matched)
		assert.Equal(t, wendao.Cost{Herb: 20, Stone: 10}, report.Gain)
		// 缺省和 null 也不能命中两项均为显式 0 的收据。
		snapshot := wendaoSaveRow(t, player)
		for _, field := range []string{"bed", "ward"} {
			body := maps.Clone(req)
			delete(body, field)
			player.fails(http.MethodPost, gardenWardPath, body)
			body[field] = nil
			player.fails(http.MethodPost, gardenWardPath, body)
		}
		req["type"], req["tier"], req["route"] = "garden_ward", 3, 2
		assert.Equal(t, true, player.ok(http.MethodPost, gardenWardPath, req)["replayed"])
		assert.Equal(t, snapshot, wendaoSaveRow(t, player))
	})
}

func TestSectGardenWardMidnightReplayDoesNotUseNewDay(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC)
		previous := wendaoNow
		wendaoNow = func() time.Time { return now }
		t.Cleanup(func() { wendaoNow = previous })
		editWendao(t, player, func(save *wendao.Save) { save.Sect = wendao.NewSect(17, now.Unix()) })
		req := map[string]any{
			"type": "garden_ward", "expected_day": "2026-12-25", "request_id": "before", "bed": 2, "ward": 1,
		}
		player.ok(http.MethodPost, gardenWardPath, req)
		before := wendaoSaveRow(t, player)
		now = now.Add(time.Second)
		replay := player.ok(http.MethodPost, gardenWardPath, req)
		assert.Equal(t, true, replay["replayed"])
		next := replay["sect"].(map[string]any)["garden_ward"].(map[string]any)
		assert.Equal(t, "2026-12-26", next["day"])
		assert.NotContains(t, next, "last_report")
		req["request_id"] = "after"
		player.fails(http.MethodPost, gardenWardPath, req)
		assert.Equal(t, before, wendaoSaveRow(t, player))
		req["expected_day"] = next["day"]
		player.ok(http.MethodPost, gardenWardPath, req)
		assert.Equal(t, 2, saveOf(t, player).Sect.GardenWardCount)
		// 共享收据过期后，原始请求也不能占用下一天的机会。
		now = now.Add(24 * time.Hour)
		before = wendaoSaveRow(t, player)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, gardenWardPath, req))
		assert.Equal(t, before, wendaoSaveRow(t, player))
	})
}

func TestSectGardenWardRollbackAndFullStockKeepReceiptAvailable(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	synctest.Test(t, func(t *testing.T) {
		player := env.player(0, gameTestIpA)
		foundTestSect(t, player)
		now := time.Now().Unix()
		req := map[string]any{
			"type": "garden_ward", "expected_day": "2000-01-01", "request_id": "retry", "bed": 1, "ward": 2,
		}
		for _, clock := range []string{"seen", "hero", "sect"} {
			editWendao(t, player, func(save *wendao.Save) {
				var err error
				save.Hero, err = wendao.NewHero(dungeon.ClassWarrior, now)
				require.NoError(t, err)
				save.Seen, save.Sect.Last = now, now
				switch clock {
				case "seen":
					save.Seen++
				case "hero":
					save.Hero.Last++
				case "sect":
					save.Sect.Last++
				}
			})
			before := wendaoSaveRow(t, player)
			preview := player.ok(http.MethodGet, "/api/game/wendao/sect/outpost", nil)
			garden := preview["sect"].(map[string]any)["garden_ward"].(map[string]any)
			assert.Equal(t, true, garden["clock_stale"], clock)
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, gardenWardPath, req), clock)
			assert.Equal(t, before, wendaoSaveRow(t, player))
		}
		editWendao(t, player, func(save *wendao.Save) {
			save.Sect.Last = now - 3600
			save.Sect.Res = wendao.Cost{Stone: math.MaxInt - 1, Herb: math.MaxInt - 1}
		})
		before := wendaoSaveRow(t, player)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), player.fails(http.MethodPost, gardenWardPath, req))
		assert.Equal(t, before, wendaoSaveRow(t, player))
		editWendao(t, player, func(save *wendao.Save) { save.Sect.Res.Herb = 0 })
		player.ok(http.MethodPost, gardenWardPath, req)
		save := saveOf(t, player)
		assert.NotNil(t, save.Receipt("retry"))
		assert.Equal(t, 1, save.Sect.GardenWardCount)
		assert.Equal(t, math.MaxInt, save.Sect.Res.Stone)
		assert.Equal(t, wendao.Cost{Herb: 28}, save.Sect.GardenWardLast.Gain)
	})
}
