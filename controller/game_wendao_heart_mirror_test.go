package controller

import (
	"maps"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func mirrorResponse(t *testing.T, data map[string]any) map[string]any {
	t.Helper()
	hero, ok := data["hero"].(map[string]any)
	require.True(t, ok)
	mirror, ok := hero["heart_mirror"].(map[string]any)
	require.True(t, ok)
	return mirror
}

func TestWendaoHeartMirrorActionAndReceipts(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	const hero = "/api/game/wendao/hero"
	const path = hero + "/action"
	const day = "2026-12-24"
	// 服务器记账日已是 25 日，距 UTC 换日还剩一秒。
	now := time.Date(2026, 12, 25, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })

	created := player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	initial := mirrorResponse(t, created)
	saved, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	require.Nil(t, saved.Hero.HeartMirror)
	scene := saved.Hero.HeartMirrorView(player.user.Id, now.Unix()).Scene
	assert.Equal(t, map[string]any{"day": day, "scene": scene, "score": float64(0), "step": float64(0)}, initial)
	for _, url := range []string{hero, travelBase, travelBase + "?summary=1"} {
		assert.Equal(t, initial, mirrorResponse(t, player.ok(http.MethodGet, url, nil)))
	}
	last := initial
	var body map[string]any
	for step, id := range []string{"first", "second", "third"} {
		body = map[string]any{"action": "heart_mirror_choose", "step": step, "choice": step % 2, "expected_day": day, "request_id": id}
		data := player.ok(http.MethodPost, path, body)
		v := mirrorResponse(t, data)
		assert.EqualValues(t, step+1, v["step"])
		results, ok := v["results"].([]any)
		require.True(t, ok)
		require.Len(t, results, step+1)
		result := results[step].(map[string]any)
		assert.Equal(t, last["scene"], result["scene"])
		assert.Equal(t, []string{"clear", "temper", "clear"}[step], result["choice"])
		assert.NotEmpty(t, result["comment"])
		assert.Contains(t, []float64{1, 2}, result["points"])
		assert.Equal(t, last["score"].(float64)+result["points"].(float64), v["score"])
		if step < 2 {
			assert.NotContains(t, v, "gift")
			assert.NotEmpty(t, v["scene"])
			// 未抉择的境象只能有名称，不能随下一境一同下发契合度或答案。
			assert.Len(t, v, 5)
			for _, url := range []string{hero, travelBase, travelBase + "?summary=1"} {
				assert.Equal(t, v, mirrorResponse(t, player.ok(http.MethodGet, url, nil)))
			}
			assert.Equal(t, created["res"], data["res"])
		} else {
			assert.NotContains(t, v, "scene")
			require.Contains(t, v, "gift")
		}
		before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		replayed := player.ok(http.MethodPost, path, body)
		assert.Equal(t, true, replayed["replayed"])
		assert.Empty(t, replayed["events"])
		assert.Equal(t, v, mirrorResponse(t, replayed))
		for field, changed := range map[string]any{"step": (step + 1) % 3, "choice": 1 - step%2, "expected_day": "2026-12-25"} {
			other := maps.Clone(body)
			other[field] = changed
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, path, other))
		}
		other := maps.Clone(body)
		other["request_id"] = id + "-again"
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, other))
		after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, before, after)
		last = v
	}
	done, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	gift := last["gift"].(map[string]any)
	assert.Positive(t, gift["exp"])
	assert.Positive(t, gift["stone"])
	assert.EqualValues(t, gift["exp"], done.Hero.Exp-saved.Hero.Exp)
	assert.EqualValues(t, gift["stone"], done.Sect.Res.Stone-saved.Sect.Res.Stone)
	assert.Equal(t, saved.Rift, done.Rift)
	assert.Equal(t, saved.AbyssLoot, done.AbyssLoot)
	assert.Equal(t, last, mirrorResponse(t, player.ok(http.MethodGet, travelBase, nil)))

	crossMidnightOnSaveLock(t, env, now)
	late := maps.Clone(body)
	late["request_id"], late["step"] = "late", 0
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, path, late))
	replayed := player.ok(http.MethodPost, path, body)
	assert.Equal(t, true, replayed["replayed"])
	next := mirrorResponse(t, replayed)
	assert.Equal(t, "2026-12-25", next["day"])
	assert.EqualValues(t, 0, next["step"])
	assert.NotContains(t, next, "results")
	assert.NotContains(t, next, "gift")
	late["expected_day"] = next["day"]
	fresh := player.ok(http.MethodPost, path, late)
	assert.EqualValues(t, 1, mirrorResponse(t, fresh)["step"])
	assert.EqualValues(t, done.Sect.Res.Stone, fresh["res"].(map[string]any)["stone"])
	assert.Zero(t, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoHeartMirrorRequiredFields(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	previous := wendaoNow
	wendaoNow = func() time.Time { return time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC) }
	t.Cleanup(func() { wendaoNow = previous })
	player := env.player(0, gameTestIpA)
	const path = "/api/game/wendao/hero/action"
	created := player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	day := mirrorResponse(t, created)["day"]
	body := map[string]any{"action": "heart_mirror_choose", "step": 0, "choice": 0, "expected_day": day, "request_id": "zero"}
	player.ok(http.MethodPost, path, body)
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	// 缺失与 null 即使碰到同编号、显式 0 的收据，也不能认作重放。
	for _, field := range []string{"choice", "step", "expected_day", "request_id"} {
		bad := maps.Clone(body)
		delete(bad, field)
		player.fails(http.MethodPost, path, bad)
		bad[field] = nil
		player.fails(http.MethodPost, path, bad)
	}
	body["step"], body["request_id"] = 1, "next"
	for _, tc := range []struct {
		field string
		value any
	}{
		{"choice", 2}, {"choice", 0.5}, {"step", 3}, {"step", "1"},
		{"expected_day", ""}, {"request_id", "  "}, {"request_id", strings.Repeat("a", wendao.RequestIdMaxLen+1)},
	} {
		bad := maps.Clone(body)
		bad[tc.field] = tc.value
		player.fails(http.MethodPost, path, bad)
	}
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestWendaoHeartMirrorConcurrentFinalStep(t *testing.T) {
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	// SQLite 单写者。并发 HTTP 请求在数据库连接上排队，必须按锁内最新进度判重。
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	previous := wendaoNow
	wendaoNow = func() time.Time { return time.Date(2026, 12, 25, 9, 0, 0, 0, time.UTC) }
	t.Cleanup(func() { wendaoNow = previous })
	const path = "/api/game/wendao/hero/action"
	player := env.player(0, gameTestIpA)
	created := player.ok(http.MethodPost, path, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	final := map[string]any{
		"action": "heart_mirror_choose", "step": 2, "choice": 0,
		"expected_day": mirrorResponse(t, created)["day"], "request_id": "last",
	}
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, player.fails(http.MethodPost, path, final))
	for i, id := range []string{"start", "middle"} {
		body := maps.Clone(final)
		body["step"], body["request_id"] = i, id
		player.ok(http.MethodPost, path, body)
	}
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	// 两页提交不同选择，每页都因未收到响应而重发同一请求。哪一页先到都只能发一份礼。
	other := maps.Clone(final)
	other["choice"], other["request_id"] = 1, "other"
	start := make(chan struct{})
	requests := []map[string]any{final, other, final, other}
	responses := make([]*httptest.ResponseRecorder, len(requests))
	var batch sync.WaitGroup
	for i, body := range requests {
		batch.Go(func() {
			<-start
			responses[i] = player.send(http.MethodPost, path, body)
		})
	}
	close(start)
	batch.Wait()
	var accepted, replays, rejected int
	var settled map[string]any
	for _, rec := range responses {
		require.NotNil(t, rec)
		var response map[string]any
		require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &response))
		if response["success"] != true {
			rejected++
			assert.Equal(t, stale, response["message"])
			continue
		}
		data := response["data"].(map[string]any)
		v := mirrorResponse(t, data)
		if settled != nil {
			assert.Equal(t, settled, v)
		}
		settled = v
		if data["replayed"] == true {
			replays++
			assert.Empty(t, data["events"])
		} else {
			accepted++
			assert.Len(t, data["events"], 1)
		}
	}
	require.Equal(t, 1, accepted)
	assert.Equal(t, 1, replays)
	assert.Equal(t, 2, rejected)
	after, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	require.NotNil(t, after.Hero.HeartMirror)
	require.NotNil(t, after.Hero.HeartMirror.Gift)
	gift := after.Hero.HeartMirror.Gift
	assert.Equal(t, before.Hero.Exp+gift.Exp, after.Hero.Exp)
	assert.Equal(t, before.Sect.Res.Stone+gift.Stone, after.Sect.Res.Stone)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, player.balance())

	// 即使请求收据已被后面的操作挤出窗口，第三境本身仍然封账。
	editWendao(t, player, func(save *wendao.Save) { save.Receipts = nil })
	assert.Equal(t, stale, player.fails(http.MethodPost, path, final))
	assert.Equal(t, stale, player.fails(http.MethodPost, path, other))
	saved, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, after.Hero.HeartMirror, saved.Hero.HeartMirror)
	assert.Equal(t, after.Hero.Exp, saved.Hero.Exp)
	assert.Equal(t, after.Sect.Res, saved.Sect.Res)
}
