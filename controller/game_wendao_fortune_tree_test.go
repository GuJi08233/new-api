package controller

import (
	"math"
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

func TestWendaoFortuneTreeActionReplayAndReset(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	const day = "2026-12-24"
	// 服务器当地已经是 25 日，下一秒才是 UTC 零点。
	at := time.Date(2026, 12, 25, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })

	created := player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	view := created["hero"].(map[string]any)["fortune_tree"]
	assert.Equal(t, map[string]any{"day": day, "limit": 3.0, "remaining": 3.0, "used": 0.0}, view)
	editWendao(t, player, func(s *wendao.Save) {
		s.Rift.Crystals, s.Rift.Runs, s.Rift.BestTribulation = 125, 9, 2
		s.AbyssLoot = wendao.LootDay{Day: day, Runs: 2}
	})
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	coins, err := model.GetGameCoinAccount(player.user.Id)
	require.NoError(t, err)

	req := map[string]any{"action": "shake_fortune_tree", "expected_day": day}
	var firstEvents any
	for i, id := range []string{"one", "two", "three"} {
		req["request_id"] = id
		got := player.ok(http.MethodPost, path, req)
		tree := viewOfFortuneTree(got)
		assert.Equal(t, day, tree["day"])
		assert.EqualValues(t, i+1, tree["used"])
		assert.EqualValues(t, 2-i, tree["remaining"])
		assert.NotContains(t, tree, "request_ids")
		events := got["events"].([]any)
		require.NotEmpty(t, events)
		event := events[len(events)-1].(map[string]any)
		assert.Equal(t, "fortune_tree", event["k"])
		assert.EqualValues(t, i+1, event["n"])
		reward := tree["last_reward"].(map[string]any)
		assert.Equal(t, reward, event["fortune_tree"])
		assert.Contains(t, []string{"stone", "herb", "ore", "exp"}, reward["kind"])
		assert.Positive(t, reward["amount"])
		assert.Equal(t, i == 2, reward["golden"] == true)
		if i == 0 {
			firstEvents = events
		}
	}
	snapshot, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	req["request_id"] = "one"
	replay := player.ok(http.MethodPost, path, req)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, firstEvents, replay["events"])
	assert.EqualValues(t, 0, viewOfFortuneTree(replay)["remaining"])
	req["request_id"] = "four"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable), player.fails(http.MethodPost, path, req))

	at = at.Add(time.Second)
	next := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)
	assert.Equal(t, map[string]any{"day": "2026-12-25", "limit": 3.0, "remaining": 3.0, "used": 0.0}, viewOfFortuneTree(next))
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, req))
	// 零点前提交的同号重试仍可拿回原收据，但视图必须是今天，不能占用今天的次数。
	req["request_id"] = "one"
	late := player.ok(http.MethodPost, path, req)
	assert.Equal(t, true, late["replayed"])
	assert.Equal(t, firstEvents, late["events"])
	assert.Equal(t, viewOfFortuneTree(next), viewOfFortuneTree(late))
	req["expected_day"] = "2026-12-25"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, req))
	unchanged, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, unchanged)

	req["request_id"] = "four"
	got := player.ok(http.MethodPost, path, req)
	assert.EqualValues(t, 2, viewOfFortuneTree(got)["remaining"])
	after, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	afterCoins, err := model.GetGameCoinAccount(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, coins, afterCoins)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
}

func viewOfFortuneTree(data map[string]any) map[string]any {
	return data["hero"].(map[string]any)["fortune_tree"].(map[string]any)
}

func TestWendaoFortuneTreeRequiresValidRequestAndSurvivesReceiptEviction(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	at := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })
	created := player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassMage})
	day := viewOfFortuneTree(created)["day"]
	for _, req := range []map[string]any{
		{"action": "shake_fortune_tree", "expected_day": day},
		{"action": "shake_fortune_tree", "expected_day": day, "request_id": "  "},
		{"action": "shake_fortune_tree", "request_id": "first"},
		{"action": "shake_fortune_tree", "expected_day": "2026-02-30", "request_id": "first"},
		{"action": "shake_fortune_tree", "expected_day": day, "request_id": "first", "count": 0},
		{"action": "shake_fortune_tree", "expected_day": day, "request_id": "first", "count": 5},
	} {
		assert.NotEmpty(t, player.fails(http.MethodPost, path, req))
	}
	req := map[string]any{"action": "shake_fortune_tree", "expected_day": day, "request_id": "first"}
	first := player.ok(http.MethodPost, path, req)
	assert.EqualValues(t, 1, viewOfFortuneTree(first)["used"])
	editWendao(t, player, func(save *wendao.Save) { save.Receipts = nil })
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	replayed := player.ok(http.MethodPost, path, req)
	assert.Equal(t, true, replayed["replayed"])
	assert.Equal(t, viewOfFortuneTree(first), viewOfFortuneTree(replayed))
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestWendaoFortuneTreeFullStockGoldenReplay(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	at := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })

	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	editWendao(t, player, func(s *wendao.Save) {
		s.Sect.Created = 0 // 固定今日第三摇为灵石。
		s.Sect.Res.Stone = math.MaxInt
	})
	req := map[string]any{"action": "shake_fortune_tree", "expected_day": "2026-12-20", "request_id": "one"}
	player.ok(http.MethodPost, path, req)
	req["request_id"] = "two"
	player.ok(http.MethodPost, path, req)
	req["request_id"] = "three"
	got := player.ok(http.MethodPost, path, req)
	reward := map[string]any{"kind": "stone", "amount": 0.0, "golden": true, "capped": true}
	assert.Equal(t, reward, viewOfFortuneTree(got)["last_reward"])
	assert.Equal(t, []any{map[string]any{"k": "fortune_tree", "n": 3.0, "fortune_tree": reward}}, got["events"])

	// 腾出空间后重发也不能补领已经结算过的溢出部分。
	editWendao(t, player, func(s *wendao.Save) {
		require.Equal(t, math.MaxInt, s.Sect.Res.Stone)
		s.Sect.Res.Stone = 100
	})
	replay := player.ok(http.MethodPost, path, req)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, got["events"], replay["events"])
	assert.Equal(t, reward, viewOfFortuneTree(replay)["last_reward"])
	assert.EqualValues(t, 100, replay["res"].(map[string]any)["stone"])
}
