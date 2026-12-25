package controller

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestWendaoCaveIncenseUTCReceiptsAndRewards(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	const day = "2026-12-24"
	// 当地已是 25 日；下一秒 UTC 才切日。
	before := time.Date(2026, 12, 25, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	previous := wendaoNow
	wendaoNow = func() time.Time { return before }
	t.Cleanup(func() { wendaoNow = previous })
	created := player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	initial := created["hero"].(map[string]any)["incense"].(map[string]any)
	assert.Equal(t, day, initial["day"])
	require.Len(t, initial["options"], 3)

	editWendao(t, player, func(s *wendao.Save) {
		s.Hero.IncenseDays, s.Hero.IncenseDay = 6, "2026-12-21"
		s.Hero.Layer = wendao.MaxLayer
		s.Hero.Exp = wendao.ExpNeed(s.Hero.Realm, s.Hero.Layer) - 3
		s.Sect.Res = wendao.Cost{Herb: 12}
		s.Rift.Crystals, s.Rift.Runs = 125, 9
		s.AbyssLoot = wendao.LootDay{Day: "2026-12-25", Runs: 2}
	})
	start, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	req := map[string]any{"action": "light_incense", "request_id": "incense-1", "expected_day": day, "kind": 1}
	result := player.ok(http.MethodPost, path, req)
	v := result["hero"].(map[string]any)["incense"].(map[string]any)
	assert.EqualValues(t, 7, v["progress"])
	assert.EqualValues(t, 7, v["total_days"])
	assert.Equal(t, map[string]any{
		"kind": 1.0, "key": "lotus", "cost": map[string]any{"herb": 12.0},
		"exp": 3.0, "resources": map[string]any{"stone": 24.0},
		"chest": map[string]any{"stone": 60.0, "herb": 30.0, "ore": 15.0},
	}, v["receipt"])
	assert.Contains(t, result["events"], map[string]any{"k": "incense_chest", "n": 1.0})
	assert.Equal(t, v, player.ok(http.MethodGet, "/api/game/wendao/hero", nil)["hero"].(map[string]any)["incense"])
	snapshot, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	replay := player.ok(http.MethodPost, path, req)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, result["events"], replay["events"])
	assert.Equal(t, result["res"], replay["res"])

	reused := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	for _, tc := range []struct {
		id, date string
		kind     int
		want     string
	}{
		{"incense-1", day, 0, reused},
		{"incense-1", "2026-12-25", 1, reused},
		{"another", day, 2, stale},
	} {
		assert.Equal(t, tc.want, player.fails(http.MethodPost, path, map[string]any{
			"action": "light_incense", "request_id": tc.id, "expected_day": tc.date, "kind": tc.kind,
		}))
	}

	crossMidnightOnSaveLock(t, env, before)
	next := map[string]any{"action": "light_incense", "request_id": "incense-2", "expected_day": day, "kind": 0}
	assert.Equal(t, stale, player.fails(http.MethodPost, path, next))
	// 洞府停留跨日时，心跳应以新选项替换昨日回执，不必先执行其他操作。
	heartbeat := player.ok(http.MethodGet, "/api/game/wendao/travel?summary=1", nil)
	reset := heartbeat["hero"].(map[string]any)["incense"].(map[string]any)
	assert.Equal(t, "2026-12-25", reset["day"])
	assert.EqualValues(t, 0, reset["progress"])
	assert.NotContains(t, reset, "receipt")
	assert.Len(t, reset["options"], 3)
	unchanged, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, unchanged)

	next["expected_day"] = "2026-12-25"
	today := player.ok(http.MethodPost, path, next)["hero"].(map[string]any)["incense"].(map[string]any)
	assert.EqualValues(t, 1, today["progress"])
	receipt := today["receipt"].(map[string]any)
	assert.EqualValues(t, 0, receipt["kind"])
	assert.NotContains(t, receipt, "exp")
	assert.NotContains(t, receipt, "chest")
	// 昨日请求断网重发，事件仍为原账，页面则显示今日回执。
	replay = player.ok(http.MethodPost, path, req)
	assert.Equal(t, result["events"], replay["events"])
	assert.Equal(t, today, replay["hero"].(map[string]any)["incense"])
	saved, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, 8, saved.Hero.IncenseDays)
	assert.Equal(t, wendao.Cost{Stone: 96, Herb: 30, Ore: 15}, saved.Sect.Res)
	assert.Equal(t, start.Rift, saved.Rift)
	assert.Equal(t, start.AbyssLoot, saved.AbyssLoot)
	assert.Zero(t, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoCaveIncenseInvalidAndUnaffordable(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	at := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassMage})
	editSect(t, player, func(s *wendao.Sect) { s.Res = wendao.Cost{Herb: 11, Stone: 29} })
	snapshot, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	short := i18n.Translate(i18n.LangEn, i18n.MsgGameSectResources)
	reused := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	const day = "2026-12-24"
	assert.Equal(t, invalid, player.fails(http.MethodPost, path, map[string]any{
		"action": "light_incense", "expected_day": day, "kind": 0,
	}))
	for _, tc := range []struct {
		id, date string
		kind     any
		want     string
	}{
		{"", day, 0, invalid}, {"   ", day, 0, invalid}, {"try", "", 0, invalid},
		{strings.Repeat("x", wendao.RequestIdMaxLen+1), day, 0, reused},
		{"try", day, nil, invalid}, {"try", day, -1, invalid}, {"try", day, 3, invalid},
		{"try", day, 0.5, invalid}, {"try", day, "0", invalid},
		{"try", day, 1, short}, {"try", day, 2, short},
	} {
		assert.Equal(t, tc.want, player.fails(http.MethodPost, path, map[string]any{
			"action": "light_incense", "request_id": tc.id, "expected_day": tc.date, "kind": tc.kind,
		}))
	}
	req := map[string]any{"action": "light_incense", "expected_day": day, "request_id": "try"}
	assert.Equal(t, invalid, player.fails(http.MethodPost, path, req))
	unchanged, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, unchanged)
	// 失败不占收据，补足灵石后同号可以再试。
	editSect(t, player, func(s *wendao.Sect) { s.Res.Stone++ })
	req["kind"] = 2
	result := player.ok(http.MethodPost, path, req)
	assert.Equal(t, map[string]any{"herb": 11.0, "ore": 12.0}, result["res"])
}

func TestWendaoCaveIncenseRollbackAndReceiptEviction(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	// UTC 零点前后，本地都是 24 日。首次燃香前也不能倒退到创建主角的前一天。
	at := time.Date(2026, 12, 24, 19, 0, 0, 0, time.FixedZone("UTC-5", -5*3600))
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	at = at.Add(-time.Second)
	hero := player.ok(http.MethodGet, "/api/game/wendao/hero", nil)["hero"].(map[string]any)
	assert.NotContains(t, hero, "incense")
	req := map[string]any{"action": "light_incense", "kind": 2, "request_id": "amber", "expected_day": "2026-12-24"}
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, player.fails(http.MethodPost, path, req))
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)

	at = at.Add(time.Second)
	editWendao(t, player, func(s *wendao.Save) {
		s.Hero.IncenseDays, s.Hero.IncenseDay = 13, "2026-12-22"
		s.Sect.Res = wendao.Cost{Stone: 30}
	})
	req["expected_day"] = "2026-12-25"
	result := player.ok(http.MethodPost, path, req)
	assert.Equal(t, map[string]any{"stone": 60.0, "herb": 30.0, "ore": 27.0}, result["res"])
	assert.Contains(t, result["events"], map[string]any{"k": "incense_chest", "n": 2.0})
	// 模拟请求收据已被后续操作淘汰。当日限制和实收回执仍须独立生效。
	editWendao(t, player, func(s *wendao.Save) { s.Receipts = nil })
	before, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, stale, player.fails(http.MethodPost, path, req))
	hero = player.ok(http.MethodGet, "/api/game/wendao/hero", nil)["hero"].(map[string]any)
	assert.Equal(t, result["hero"].(map[string]any)["incense"], hero["incense"])
	after, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
}
