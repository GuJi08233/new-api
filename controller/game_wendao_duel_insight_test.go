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

const duelInsightActionPath = "/api/game/wendao/hero/action"

func duelInsightFromResponse(t *testing.T, data map[string]any) map[string]any {
	t.Helper()
	hero, ok := data["hero"].(map[string]any)
	require.True(t, ok)
	view, ok := hero["duel_insight"].(map[string]any)
	require.True(t, ok)
	return view
}

func TestWendaoDuelInsightReceiptsAndZeroCoins(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	// 第三局的最优应手为 0。用东八区的同一记账日跨过 UTC 零点。
	now := time.Date(2024, 1, 2, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	for range 12 {
		if (&wendao.Hero{}).DuelInsightView(player.user.Id, now.Unix()).Key == "q03" {
			break
		}
		now = now.AddDate(0, 0, 1)
	}
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	day := now.UTC().Format(time.DateOnly)
	created := player.ok(http.MethodPost, duelInsightActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	sealed := map[string]any{"day": day, "key": "q03", "answered": false, "wins": 0.0}
	assert.Equal(t, sealed, duelInsightFromResponse(t, created))
	for _, url := range []string{"/api/game/wendao/hero", "/api/game/wendao/travel", "/api/game/wendao/travel?summary=1"} {
		assert.Equal(t, sealed, duelInsightFromResponse(t, player.ok(http.MethodGet, url, nil)), url)
	}

	// 先固定当日榜单，核对拆招不动秘境、斗法契约和战斗记录。
	player.ok(http.MethodPost, duelInsightActionPath, map[string]any{"action": "sync"})
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	body := map[string]any{"action": "duel_insight_answer", "choice": 0, "expected_day": day, "request_id": "first"}
	result := player.ok(http.MethodPost, duelInsightActionPath, body)
	solved := duelInsightFromResponse(t, result)
	assert.Equal(t, true, solved["answered"])
	assert.EqualValues(t, 0, solved["chosen"])
	assert.EqualValues(t, 0, solved["correct"])
	assert.EqualValues(t, 1, solved["wins"])
	assert.Equal(t, "wendao.duelInsight.q03.note", solved["commentary_key"])
	assert.Len(t, solved["commentary"], 7)
	assert.Equal(t, solved, duelInsightFromResponse(t, player.ok(http.MethodGet, "/api/game/wendao/travel", nil)))
	after, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, before.Hero.Stats, after.Hero.Stats)
	assert.Equal(t, before.Duels, after.Duels)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Equal(t, before.Sect.Rng, after.Sect.Rng)
	assert.Equal(t, before.Hero.Exp+30, after.Hero.Exp)
	assert.Equal(t, before.Sect.Res.Stone+30, after.Sect.Res.Stone)

	raw, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	replay := player.ok(http.MethodPost, duelInsightActionPath, body)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	assert.Equal(t, solved, duelInsightFromResponse(t, replay))
	delete(body, "choice")
	player.fails(http.MethodPost, duelInsightActionPath, body)
	body["choice"] = nil
	player.fails(http.MethodPost, duelInsightActionPath, body)
	body["choice"] = 1
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, duelInsightActionPath, body))
	body["request_id"] = "second"
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, player.fails(http.MethodPost, duelInsightActionPath, body))

	now = now.Add(time.Second)
	assert.Equal(t, stale, player.fails(http.MethodPost, duelInsightActionPath, body))
	replay = player.ok(http.MethodPost, duelInsightActionPath, map[string]any{
		"action": "duel_insight_answer", "choice": 0, "expected_day": day, "request_id": "first",
	})
	nextDay := now.UTC().Format(time.DateOnly)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, map[string]any{"day": nextDay, "key": "q04", "answered": false, "wins": 1.0}, duelInsightFromResponse(t, replay))
	unchanged, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, raw, unchanged)

	body["expected_day"] = nextDay
	missed := duelInsightFromResponse(t, player.ok(http.MethodPost, duelInsightActionPath, body))
	assert.EqualValues(t, 1, missed["chosen"])
	assert.EqualValues(t, 2, missed["correct"])
	assert.EqualValues(t, 1, missed["wins"])
	assert.Equal(t, "wendao.duelInsight.q04.note", missed["commentary_key"])
	saved, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, after.Sect.Res.Stone+8, saved.Sect.Res.Stone)
	// 时钟回拨到前一日时，旧收据和新请求都不能重开奖励或把次日评注带到前一日。
	raw, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	now = now.Add(-time.Second)
	replay = player.ok(http.MethodPost, duelInsightActionPath, body)
	assert.Equal(t, true, replay["replayed"])
	assert.Empty(t, replay["events"])
	assert.NotContains(t, replay["hero"], "duel_insight")
	summary := player.ok(http.MethodGet, "/api/game/wendao/travel?summary=1", nil)["hero"].(map[string]any)
	require.Contains(t, summary, "duel_insight")
	assert.Nil(t, summary["duel_insight"])
	body["expected_day"] = day
	body["request_id"] = "rollback"
	assert.Equal(t, stale, player.fails(http.MethodPost, duelInsightActionPath, body))
	unchanged, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, raw, unchanged)
	assert.Zero(t, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoDuelInsightInvalidInputDoesNotConsumeAttempt(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	result := player.ok(http.MethodPost, duelInsightActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	day := duelInsightFromResponse(t, result)["day"]
	raw, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for _, body := range []map[string]any{
		{"choice": 0, "expected_day": day},
		{"choice": 0, "expected_day": day, "request_id": "  "},
		{"choice": 0, "expected_day": day, "request_id": strings.Repeat("x", wendao.RequestIdMaxLen+1)},
		{"choice": 0, "request_id": "bad"},
		{"expected_day": day, "request_id": "bad"},
		{"choice": nil, "expected_day": day, "request_id": "bad"},
		{"choice": -1, "expected_day": day, "request_id": "bad"},
		{"choice": 3, "expected_day": day, "request_id": "bad"},
		{"choice": 0.5, "expected_day": day, "request_id": "bad"},
		{"choice": "0", "expected_day": day, "request_id": "bad"},
		{"choice": false, "expected_day": day, "request_id": "bad"},
	} {
		body["action"] = "duel_insight_answer"
		player.fails(http.MethodPost, duelInsightActionPath, body)
	}
	unchanged, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, raw, unchanged)
}

func TestWendaoDuelInsightMidnightUnderLockAndEvictedReceipt(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	before := time.Date(2024, 1, 1, 23, 59, 59, 0, time.UTC)
	previous := wendaoNow
	wendaoNow = func() time.Time { return before }
	t.Cleanup(func() { wendaoNow = previous })
	player.ok(http.MethodPost, duelInsightActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	raw, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	crossMidnightOnSaveLock(t, env, before)
	body := map[string]any{"action": "duel_insight_answer", "choice": 2, "expected_day": "2024-01-01", "request_id": "queued"}
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, player.fails(http.MethodPost, duelInsightActionPath, body))
	unchanged, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, raw, unchanged)

	body["expected_day"] = "2024-01-02"
	v := duelInsightFromResponse(t, player.ok(http.MethodPost, duelInsightActionPath, body))
	assert.Equal(t, true, v["answered"])
	assert.Equal(t, body["expected_day"], v["day"])
	editWendao(t, player, func(save *wendao.Save) { save.Receipts = nil })
	raw, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, stale, player.fails(http.MethodPost, duelInsightActionPath, body))
	unchanged, err = model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, raw, unchanged)
	assert.Equal(t, v, duelInsightFromResponse(t, player.ok(http.MethodGet, "/api/game/wendao/hero", nil)))
}
