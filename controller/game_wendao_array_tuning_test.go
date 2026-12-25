package controller

import (
	"maps"
	"math"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const arrayHeroPath = "/api/game/wendao/hero"
const arrayActionPath = arrayHeroPath + "/action"

func arrayResponse(t *testing.T, data map[string]any) map[string]any {
	t.Helper()
	hero, ok := data["hero"].(map[string]any)
	require.True(t, ok)
	v, ok := hero["array_tuning"].(map[string]any)
	require.True(t, ok)
	return v
}

// 只看 HTTP 下发的五行与目标。点击可交换，按非递减顺序枚举至多五步。
func solveArray(t *testing.T, v map[string]any) []int {
	t.Helper()
	var board [5]int
	nodes := v["nodes"].([]any)
	require.Len(t, nodes, 5)
	for i, node := range nodes {
		board[i] = int(node.(float64))
		require.Contains(t, []int{0, 1, 2, 3, 4}, board[i])
	}
	target := int(v["target"].(float64))
	goal := [5]int{target, target, target, target, target}
	require.NotEqual(t, goal, board)
	var search func([5]int, int, []int) []int
	search = func(state [5]int, start int, steps []int) []int {
		if state == goal {
			return steps
		}
		if len(steps) == 5 {
			return nil
		}
		for i := start; i < 5; i++ {
			next := state
			for _, j := range []int{(i + 4) % 5, i, (i + 1) % 5} {
				next[j] = (next[j] + 1) % 5
			}
			if answer := search(next, i, append(steps, i)); answer != nil {
				return answer
			}
		}
		return nil
	}
	steps := search(board, 0, nil)
	require.GreaterOrEqual(t, len(steps), 3)
	return steps
}

func newArrayPlayer(t *testing.T, at time.Time) (*gameTestEnv, *gamePlayer, map[string]any) {
	t.Helper()
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })
	player := env.player(0, gameTestIpA)
	created := player.ok(http.MethodPost, arrayActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	return env, player, arrayResponse(t, created)
}

func TestWendaoArrayTuningViewsReceiptAndMidnight(t *testing.T) {
	// 本地记账日不变，存档加锁时恰好跨 UTC 零点。
	at := time.Date(2026, 12, 25, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	env, player, initial := newArrayPlayer(t, at)
	require.Equal(t, "2026-12-24", initial["day"])
	assert.Equal(t, false, initial["solved"])
	assert.NotContains(t, initial, "steps")
	assert.NotContains(t, initial, "seed")
	for _, url := range []string{arrayHeroPath, travelBase, travelBase + "?summary=1"} {
		assert.Equal(t, initial, arrayResponse(t, player.ok(http.MethodGet, url, nil)))
	}
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	steps := append([]int{0, 0, 0, 0, 0}, solveArray(t, initial)...)
	body := map[string]any{"action": "tune_array", "steps": steps, "expected_day": initial["day"], "request_id": "first", "user_id": player.user.Id + 1}
	result := player.ok(http.MethodPost, arrayActionPath, body)
	done := arrayResponse(t, result)
	assert.Equal(t, true, done["solved"])
	assert.EqualValues(t, 1, done["solves"])
	assert.EqualValues(t, 18, done["stone"])
	assert.Equal(t, []any{map[string]any{"k": "res", "s": "stone", "n": float64(18)}}, result["events"])
	snapshot, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	retry := maps.Clone(body)
	delete(retry, "action")
	retry["type"] = "tune_array"
	replay := player.ok(http.MethodPost, arrayActionPath, retry)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, result["events"], replay["events"])
	assert.Equal(t, done, arrayResponse(t, replay))
	assert.Equal(t, done, arrayResponse(t, player.ok(http.MethodGet, travelBase+"?summary=1", nil)))
	for field, value := range map[string]any{"steps": steps[5:], "expected_day": "2026-12-25"} {
		other := maps.Clone(body)
		other[field] = value
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), player.fails(http.MethodPost, arrayActionPath, other))
	}
	// 同号首步 null 不能误中 0 的收据。
	null := maps.Clone(body)
	badSteps := []any{nil}
	for _, i := range steps[1:] {
		badSteps = append(badSteps, i)
	}
	null["steps"] = badSteps
	player.fails(http.MethodPost, arrayActionPath, null)
	crossMidnightOnSaveLock(t, env, at)
	late := maps.Clone(body)
	late["request_id"] = "second"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), player.fails(http.MethodPost, arrayActionPath, late))
	replay = player.ok(http.MethodPost, arrayActionPath, body)
	assert.Equal(t, true, replay["replayed"])
	next := arrayResponse(t, replay)
	assert.Equal(t, "2026-12-25", next["day"])
	assert.Equal(t, false, next["solved"])
	assert.EqualValues(t, 1, next["solves"])
	unchanged, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, unchanged)
	late["expected_day"], late["steps"] = next["day"], solveArray(t, next)
	second := arrayResponse(t, player.ok(http.MethodPost, arrayActionPath, late))
	assert.EqualValues(t, 2, second["solves"])
	after, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, before.Sect.Res.Stone+36, after.Sect.Res.Stone)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, player.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", player.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoArrayTuningRejectAndRetry(t *testing.T) {
	at := time.Date(2026, 12, 25, 8, 0, 0, 0, time.UTC)
	_, player, v := newArrayPlayer(t, at)
	steps := solveArray(t, v)
	body := map[string]any{"type": "tune_array", "steps": steps, "expected_day": v["day"], "request_id": "retry"}
	// 失败的验算不能把窗口最早一张有效收据挤掉。
	editWendao(t, player, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit(strconv.Itoa(i), "other", at.Unix()))
		}
	})
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for _, field := range []string{"steps", "expected_day", "request_id"} {
		bad := maps.Clone(body)
		delete(bad, field)
		player.fails(http.MethodPost, arrayActionPath, bad)
	}
	for _, value := range []any{nil, 0, []int{}, []int{1}, []int{-1}, []int{5}, []any{nil}, []any{0.5}, []any{"1"}, make([]int, 12), make([]int, 13), append(steps, 0)} {
		bad := maps.Clone(body)
		bad["steps"] = value
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), player.fails(http.MethodPost, arrayActionPath, bad))
	}
	conflict := maps.Clone(body)
	conflict["action"] = "sync"
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), player.fails(http.MethodPost, arrayActionPath, conflict))
	for _, id := range []string{"  ", strings.Repeat("a", wendao.RequestIdMaxLen+1)} {
		bad := maps.Clone(body)
		bad["request_id"] = id
		player.fails(http.MethodPost, arrayActionPath, bad)
	}
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	editWendao(t, player, func(s *wendao.Save) { s.Sect.Res.Stone = math.MaxInt })
	fullSnapshot, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	full := arrayResponse(t, player.ok(http.MethodGet, arrayHeroPath, nil))
	assert.Equal(t, true, full["full"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), player.fails(http.MethodPost, arrayActionPath, body))
	stillFull, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, fullSnapshot, stillFull)
	saved, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, saved.Sect.Res.Stone)
	assert.Nil(t, saved.Receipt("retry"))
	assert.Empty(t, saved.Hero.ArrayDay)
	assert.Zero(t, saved.Hero.ArraySolves)
	editWendao(t, player, func(s *wendao.Save) { s.Sect.Res.Stone = 0 })
	data := player.ok(http.MethodPost, arrayActionPath, body)
	assert.EqualValues(t, 18, data["res"].(map[string]any)["stone"])
	assert.Equal(t, true, arrayResponse(t, data)["solved"])
}

func TestWendaoArrayTuningPreservesOtherHeroReceipts(t *testing.T) {
	_, player, _ := newArrayPlayer(t, time.Date(2026, 12, 25, 8, 0, 0, 0, time.UTC))
	body := map[string]any{"action": "sync", "request_id": "legacy"}
	player.ok(http.MethodPost, arrayActionPath, body)
	// 旧页面把问心阶层数和额外分类带回来时，不能按校阵动作解析或改变摘要。
	body["steps"] = 7
	body["type"] = "hero"
	replay := player.ok(http.MethodPost, arrayActionPath, body)
	assert.Equal(t, true, replay["replayed"])
}

func TestWendaoArrayTuningRejectClockRollbackAndExpiredReceipt(t *testing.T) {
	at := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC)
	_, player, v := newArrayPlayer(t, at)
	body := map[string]any{"action": "tune_array", "steps": solveArray(t, v), "expected_day": v["day"], "request_id": "solved"}
	player.ok(http.MethodPost, arrayActionPath, body)
	before, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	wendaoNow = func() time.Time { return at.Add(-time.Second) }
	for _, url := range []string{arrayHeroPath, travelBase, travelBase + "?summary=1"} {
		hero := player.ok(http.MethodGet, url, nil)["hero"].(map[string]any)
		assert.Nil(t, hero["array_tuning"])
	}
	old := maps.Clone(body)
	old["expected_day"], old["request_id"] = "2026-12-24", "rollback"
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, player.fails(http.MethodPost, arrayActionPath, old))
	wendaoNow = func() time.Time { return at.Add(wendao.ReceiptTTL * time.Second) }
	assert.Equal(t, stale, player.fails(http.MethodPost, arrayActionPath, body))
	after, err := model.GetGameSave(player.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	next := arrayResponse(t, player.ok(http.MethodGet, arrayHeroPath, nil))
	assert.Equal(t, false, next["solved"])
	assert.EqualValues(t, 1, next["solves"])
}

func TestWendaoArrayTuningConcurrentAndEvicted(t *testing.T) {
	at := time.Date(2026, 12, 25, 10, 0, 0, 0, time.UTC)
	env, player, v := newArrayPlayer(t, at)
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	before, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	body := map[string]any{"action": "tune_array", "steps": solveArray(t, v), "expected_day": v["day"], "request_id": "a"}
	other := maps.Clone(body)
	other["request_id"] = "b"
	requests := []map[string]any{body, other, body, other}
	responses := make([]map[string]any, len(requests))
	var batch sync.WaitGroup
	for i, request := range requests {
		batch.Go(func() {
			responses[i] = player.call(http.MethodPost, arrayActionPath, request)
		})
	}
	batch.Wait()
	var accepted, replayed, rejected int
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	for _, res := range responses {
		if res["success"] != true {
			assert.Equal(t, stale, res["message"])
			rejected++
		} else if res["data"].(map[string]any)["replayed"] == true {
			replayed++
		} else {
			accepted++
		}
	}
	assert.Equal(t, 1, accepted)
	assert.Equal(t, 1, replayed)
	assert.Equal(t, 2, rejected)
	editWendao(t, player, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit(strconv.Itoa(i), "other", at.Unix()))
		}
	})
	for _, request := range requests[:2] {
		assert.Equal(t, stale, player.fails(http.MethodPost, arrayActionPath, request))
	}
	after, err := loadWendaoSave(player.user.Id)
	require.NoError(t, err)
	assert.Nil(t, after.Receipt("a"))
	assert.Nil(t, after.Receipt("b"))
	assert.Equal(t, before.Sect.Res.Stone+18, after.Sect.Res.Stone)
	assert.Equal(t, 1, after.Hero.ArraySolves)
}
