package controller

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const curioBoxAction = "/api/game/wendao/hero/action"

func newCurioBoxPlayer(t *testing.T) (*gamePlayer, time.Time) {
	t.Helper()
	require.NoError(t, i18n.Init())
	player := newGameTestEnv(t, sectSettings()).player(0, gameTestIpA)
	// 当地已是 26 日，UTC 仍是 25 日，离奇匣换日还差一秒。
	at := time.Date(2026, 12, 26, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, curioBoxAction, map[string]any{"action": "create", "class": "warrior"})
	editWendao(t, player, func(save *wendao.Save) {
		save.Sect.Created = 1767225619
		save.Sect.Res = wendao.Cost{Stone: 40}
	})
	return player, at
}

func TestWendaoCurioBoxReceiptAndIsolation(t *testing.T) {
	player, _ := newCurioBoxPlayer(t)
	player.ok(http.MethodPost, riftBase+"/start", map[string]any{"class": "mage"})
	run := riftRun(t, player.user.Id)
	before := saveOf(t, player)
	get := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)
	box := get["hero"].(map[string]any)["curio_box"].(map[string]any)
	assert.Equal(t, "2026-12-25", box["day"])
	assert.EqualValues(t, 2, box["daily_limit"])
	assert.EqualValues(t, 5, box["pity_limit"])
	assert.EqualValues(t, 20, box["cost_stone"])
	assert.Len(t, box["pool"], 4)
	assert.Nil(t, saveOf(t, player).Hero.CurioBox)

	req := map[string]any{"action": "open_curio_box", "expected_day": box["day"], "request_id": "a"}
	first := player.ok(http.MethodPost, curioBoxAction, req)
	opened := first["hero"].(map[string]any)["curio_box"].(map[string]any)
	assert.EqualValues(t, 1, opened["opened"])
	assert.EqualValues(t, 1, opened["pity"])
	assert.NotContains(t, opened, "request_id")
	assert.Equal(t, map[string]any{"tier": "herb", "herb": float64(40)}, opened["last"])
	assert.EqualValues(t, 20, first["res"].(map[string]any)["stone"])
	row := wendaoSaveRow(t, player)
	replay := player.ok(http.MethodPost, curioBoxAction, req)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, opened, replay["hero"].(map[string]any)["curio_box"])
	req["expected_day"] = "2026-12-26"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, curioBoxAction, req))
	assert.Equal(t, row, wendaoSaveRow(t, player))

	// 模拟通用收据已被其他操作挤出，不能把断网重发当成第二匣。
	editWendao(t, player, func(save *wendao.Save) { save.Receipts = nil })
	req["expected_day"] = box["day"]
	row = wendaoSaveRow(t, player)
	assert.Equal(t, true, player.ok(http.MethodPost, curioBoxAction, req)["replayed"])
	assert.Equal(t, row, wendaoSaveRow(t, player))
	req["request_id"] = "b"
	player.ok(http.MethodPost, curioBoxAction, req)
	row = wendaoSaveRow(t, player)
	req["request_id"] = "c"
	player.fails(http.MethodPost, curioBoxAction, req)
	assert.Equal(t, row, wendaoSaveRow(t, player))
	after := saveOf(t, player)
	assert.Equal(t, wendao.Cost{Herb: 40, Ore: 25}, after.Sect.Res)
	assert.Equal(t, 2, after.Hero.CurioBox.Opened)
	assert.Equal(t, 2, after.Hero.CurioBox.Pity)
	assert.Equal(t, "ore", after.Hero.CurioBox.Last.Tier)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Equal(t, run, riftRun(t, player.user.Id))
	assert.Zero(t, player.balance())
	var logs int64
	require.NoError(t, player.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoCurioBoxRejectsInvalidOrUnaffordableRequests(t *testing.T) {
	player, _ := newCurioBoxPlayer(t)
	row := wendaoSaveRow(t, player)
	for _, fields := range []map[string]any{
		{"request_id": "missing-day"},
		{"expected_day": "2026-12-25"},
		{"expected_day": "2026-12-25", "request_id": "  "},
		{"expected_day": "2026-12-25", "request_id": "ticket "},
		{"expected_day": nil, "request_id": "null-day"},
		{"expected_day": "2026-12-25", "request_id": nil},
		{"expected_day": "2026-12-25", "request_id": strings.Repeat("x", wendao.RequestIdMaxLen+1)},
		{"expected_day": "2026-12-26", "request_id": "local-day"},
	} {
		fields["action"] = "open_curio_box"
		player.fails(http.MethodPost, curioBoxAction, fields)
	}
	assert.Equal(t, row, wendaoSaveRow(t, player))
	editSect(t, player, func(s *wendao.Sect) { s.Res.Stone = 19 })
	row = wendaoSaveRow(t, player)
	req := map[string]any{"action": "open_curio_box", "expected_day": "2026-12-25", "request_id": "short"}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameSectResources), player.fails(http.MethodPost, curioBoxAction, req))
	assert.Equal(t, row, wendaoSaveRow(t, player))
	editSect(t, player, func(s *wendao.Sect) { s.Res.Stone = 20 })
	result := player.ok(http.MethodPost, curioBoxAction, req)
	assert.NotContains(t, result, "replayed")
	assert.Zero(t, saveOf(t, player).Sect.Res.Stone)
}

func TestWendaoCurioBoxUTCMidnightAtSaveLock(t *testing.T) {
	player, before := newCurioBoxPlayer(t)
	editWendao(t, player, func(save *wendao.Save) {
		save.Hero.CurioBox = &wendao.CurioBoxState{Day: "2026-12-24", Opened: 1, Pity: 3}
	})
	req := map[string]any{"action": "open_curio_box", "expected_day": "2026-12-25", "request_id": "fourth"}
	player.ok(http.MethodPost, curioBoxAction, req)
	row := wendaoSaveRow(t, player)
	crossMidnightOnSaveLock(t, player.env, before)
	req["request_id"] = "fifth"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, curioBoxAction, req))
	req["request_id"] = "fourth"
	replay := player.ok(http.MethodPost, curioBoxAction, req)
	assert.Equal(t, true, replay["replayed"])
	next := replay["hero"].(map[string]any)["curio_box"].(map[string]any)
	assert.Equal(t, "2026-12-26", next["day"])
	assert.Zero(t, next["opened"])
	assert.EqualValues(t, 4, next["pity"])
	assert.Equal(t, "herb", next["last"].(map[string]any)["tier"])
	assert.Equal(t, row, wendaoSaveRow(t, player))
	req["request_id"], req["expected_day"] = "fifth", next["day"]
	result := player.ok(http.MethodPost, curioBoxAction, req)
	box := result["hero"].(map[string]any)["curio_box"].(map[string]any)
	assert.EqualValues(t, 1, box["opened"])
	assert.Zero(t, box["pity"])
	assert.Equal(t, true, box["last"].(map[string]any)["guaranteed"])
	assert.Equal(t, "fortune", box["last"].(map[string]any)["tier"])
	assert.Equal(t, wendao.Cost{Herb: 100, Ore: 40}, saveOf(t, player).Sect.Res)
	row = wendaoSaveRow(t, player)
	replay = player.ok(http.MethodPost, curioBoxAction, req)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, box, replay["hero"].(map[string]any)["curio_box"])
	assert.Empty(t, replay["events"])
	assert.Equal(t, row, wendaoSaveRow(t, player))
}

func TestWendaoCurioBoxHeartbeatResetsOnlyDailyOpenings(t *testing.T) {
	player, before := newCurioBoxPlayer(t)
	for _, id := range []string{"curio:2026-12-25:1", "curio:2026-12-25:2"} {
		player.ok(http.MethodPost, curioBoxAction, map[string]any{
			"action": "open_curio_box", "expected_day": "2026-12-25", "request_id": id,
		})
	}
	row := wendaoSaveRow(t, player)
	for _, tc := range []struct {
		at     time.Time
		day    string
		opened int
	}{
		{before, "2026-12-25", 2},
		{before.Add(time.Second), "2026-12-26", 0},
	} {
		wendaoNow = func() time.Time { return tc.at }
		summary := player.ok(http.MethodGet, travelBase+"?summary=1", nil)
		hero := summary["hero"].(map[string]any)
		box, ok := hero["curio_box"].(map[string]any)
		require.True(t, ok, "the daily limit must not stay locked after UTC midnight")
		full := player.ok(http.MethodGet, travelBase, nil)
		assert.Equal(t, full["hero"].(map[string]any)["curio_box"], box)
		assert.Equal(t, tc.day, box["day"])
		assert.EqualValues(t, tc.opened, box["opened"])
		assert.EqualValues(t, 2, box["pity"])
		assert.Equal(t, "ore", box["last"].(map[string]any)["tier"])
		assert.NotContains(t, box, "request_id")
		assert.Equal(t, row, wendaoSaveRow(t, player))
	}
}
