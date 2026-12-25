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

const formationActionPath = "/api/game/wendao/hero/action"

func formationFromResponse(t *testing.T, data map[string]any) map[string]any {
	t.Helper()
	hero, ok := data["hero"].(map[string]any)
	require.True(t, ok)
	view, ok := hero["beast_formation"].(map[string]any)
	require.True(t, ok)
	return view
}

func newFormationPlayer(t *testing.T, at time.Time) (*gameTestEnv, *gamePlayer, map[string]any) {
	t.Helper()
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	p := env.player(0, gameTestIpA)
	previous := wendaoNow
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = previous })
	created := p.ok(http.MethodPost, formationActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	return env, p, formationFromResponse(t, created)
}

func TestWendaoBeastFormationViewsAndReplay(t *testing.T) {
	at := time.Date(2024, 1, 2, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	env, p, board := newFormationPlayer(t, at)
	require.Equal(t, "2024-01-01", board["day"])
	assert.Equal(t, false, board["claimed"])
	assert.NotContains(t, board, "result")
	assert.NotContains(t, board, "seed")
	polls := []string{"/api/game/wendao/hero", travelBase, travelBase + "?summary=1", travelBase + "?view=summary"}
	for _, path := range polls {
		assert.Equal(t, board, formationFromResponse(t, p.ok(http.MethodGet, path, nil)), path)
	}
	// 先同步创建主角后的功课，排除新身份补抽的随机数消耗。
	p.ok(http.MethodPost, formationActionPath, map[string]any{"action": "sync"})
	editWendao(t, p, func(s *wendao.Save) {
		s.Rift.Crystals, s.Rift.Earned, s.Rift.Runs = 19, 25, 1
		s.RiftHistory = []wendao.RiftRecord{{At: at.Unix() - 60, Class: dungeon.ClassWarrior, Floor: 2, Cleared: 4, Crystals: 25}}
		s.AbyssLoot = wendao.LootDay{Day: "2024-01-01", Runs: 1}
	})
	before, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	enemies := board["enemies"].([]any)
	require.Len(t, enemies, 3)
	var picks [3]int
	for i, enemy := range enemies {
		require.Contains(t, []float64{0, 1, 2, 3, 4}, enemy)
		require.NotContains(t, enemies[:i], enemy)
		picks[i] = [5]int{3, 0, 4, 2, 1}[int(enemy.(float64))]
	}
	body := map[string]any{"type": "beast_formation", "request_id": "formation", "expected_day": board["day"], "picks": picks,
		"user_id": p.user.Id + 1, "enemies": []int{0, 0, 0}, "bonus_pct": 999, "wins": 0, "essence": 999}
	first := p.ok(http.MethodPost, formationActionPath, body)
	done := formationFromResponse(t, first)
	assert.Equal(t, true, done["claimed"])
	assert.EqualValues(t, 1, done["count"])
	assert.EqualValues(t, 1, done["perfect"])
	report := done["result"].(map[string]any)
	assert.Equal(t, report, first["beast_formation_result"])
	assert.Equal(t, board["day"], report["day"])
	assert.Equal(t, enemies, report["enemies"])
	assert.Equal(t, []any{true, true, true}, report["broken"])
	assert.EqualValues(t, 3, report["wins"])
	assert.EqualValues(t, 80, report["bonus_pct"])
	assert.EqualValues(t, 9, report["essence"])
	assert.Equal(t, true, report["perfect"])
	require.NotEmpty(t, first["events"])
	after, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	assert.Equal(t, before.Sect.Res.Stone+72, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Herb+36, after.Sect.Res.Herb)
	assert.Equal(t, before.Sect.Res.Ore+22, after.Sect.Res.Ore)
	assert.Equal(t, before.Hero.Essence+9, after.Hero.Essence)
	assert.Equal(t, before.Sect.Rng, after.Sect.Rng)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	for _, path := range polls {
		assert.Equal(t, done, formationFromResponse(t, p.ok(http.MethodGet, path, nil)), path)
	}
	snapshot, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	body["action"] = body["type"]
	delete(body, "type")
	retry := maps.Clone(body)
	retry["choice"], retry["cell"], retry["count"], retry["index"] = 0, 3, 5, 2
	retry["moves"], retry["steps"], retry["team"] = []int{0, 1, 2}, []int{4, 2}, []int{1}
	retry["class"], retry["item"], retry["day"] = "mage", "stone", "2024-01-02"
	replay := p.ok(http.MethodPost, formationActionPath, retry)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, report, replay["beast_formation_result"])
	assert.Equal(t, first["events"], replay["events"])
	for key, value := range map[string]any{"picks": []int{picks[1], picks[0], picks[2]}, "action": "leyline_gather", "expected_day": "2024-01-02"} {
		bad := maps.Clone(body)
		bad[key] = value
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, formationActionPath, bad))
	}
	crossMidnightOnSaveLock(t, env, at)
	next := maps.Clone(body)
	next["request_id"] = "tomorrow"
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, stale, p.fails(http.MethodPost, formationActionPath, next))
	replay = p.ok(http.MethodPost, formationActionPath, body)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, report, replay["beast_formation_result"])
	assert.Equal(t, first["events"], replay["events"])
	today := formationFromResponse(t, replay)
	assert.Equal(t, "2024-01-02", today["day"])
	assert.Equal(t, false, today["claimed"])
	assert.NotContains(t, today, "result")
	unchanged, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, unchanged)
	next["expected_day"], next["picks"] = today["day"], today["enemies"]
	second := formationFromResponse(t, p.ok(http.MethodPost, formationActionPath, next))
	assert.EqualValues(t, 2, second["count"])
	assert.EqualValues(t, 1, second["perfect"])
	replay = p.ok(http.MethodPost, formationActionPath, body)
	assert.Equal(t, second, formationFromResponse(t, replay))
	assert.Equal(t, report, replay["beast_formation_result"])
	assert.Equal(t, first["events"], replay["events"])

	wendaoNow = func() time.Time { return at }
	future := p.ok(http.MethodPost, formationActionPath, next)
	assert.Equal(t, true, future["replayed"])
	assert.Empty(t, future["events"])
	assert.NotContains(t, future, "beast_formation_result")
	assert.NotContains(t, future["hero"], "beast_formation")
	summary := p.ok(http.MethodGet, travelBase+"?summary=1", nil)["hero"].(map[string]any)
	require.Contains(t, summary, "beast_formation")
	assert.Nil(t, summary["beast_formation"])
	body["request_id"] = "rollback"
	assert.Equal(t, stale, p.fails(http.MethodPost, formationActionPath, body))
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoBeastFormationStrictPicksAndAliases(t *testing.T) {
	_, p, v := newFormationPlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	body := map[string]any{"action": "beast_formation", "type": "beast_formation", "request_id": "strict", "expected_day": v["day"], "picks": []int{0, 1, 2}}
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for _, picks := range []any{nil, 0, []int{}, []int{0, 1}, []int{0, 1, 2, 3}, []int{-1, 1, 2}, []int{0, 1, 5}, []int{0, 1, 0}, []int{2, 2, 1},
		[]any{nil, 1, 2}, []any{0, nil, 2}, []any{0, 1, nil}, []any{"0", 1, 2}, []any{0, 1.5, 2}, []any{false, 1, 2}} {
		bad := maps.Clone(body)
		bad["picks"] = picks
		assert.Equal(t, invalid, p.fails(http.MethodPost, formationActionPath, bad), "%v", picks)
	}
	for _, key := range []string{"request_id", "expected_day", "picks"} {
		bad := maps.Clone(body)
		delete(bad, key)
		assert.Equal(t, invalid, p.fails(http.MethodPost, formationActionPath, bad))
	}
	for _, key := range []string{"type", "action"} {
		for _, name := range []any{"sync", "tune_array", "beast_sniff", "spar_bounty", "leyline_gather", true} {
			bad := maps.Clone(body)
			bad[key] = name
			assert.Equal(t, invalid, p.fails(http.MethodPost, formationActionPath, bad))
		}
	}
	for _, id := range []string{" ", strings.Repeat("x", wendao.RequestIdMaxLen+1)} {
		bad := maps.Clone(body)
		bad["request_id"] = id
		p.fails(http.MethodPost, formationActionPath, bad)
	}
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	p.ok(http.MethodPost, formationActionPath, body)
	// null 或截断的第四项绝不能命中已经有 0 号阵眼的收据。
	for _, picks := range []any{[]any{nil, 1, 2}, []int{0, 1, 2, 3}} {
		body["picks"] = picks
		assert.Equal(t, invalid, p.fails(http.MethodPost, formationActionPath, body))
	}
}

func TestWendaoBeastFormationFullStockConcurrentRetryAndEviction(t *testing.T) {
	at := time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC)
	env, p, v := newFormationPlayer(t, at)
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	full := wendao.Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
	editWendao(t, p, func(s *wendao.Save) {
		s.Sect.Res, s.Hero.Essence = full, math.MaxInt
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("kept-"+strconv.Itoa(i), "other", at.Unix()))
		}
	})
	body := map[string]any{"action": "beast_formation", "request_id": "retry", "expected_day": v["day"], "picks": []int{0, 2, 4}}
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, true, formationFromResponse(t, p.ok(http.MethodGet, travelBase+"?summary=1", nil))["full"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), p.fails(http.MethodPost, formationActionPath, body))
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	require.Equal(t, before, after)
	editWendao(t, p, func(s *wendao.Save) {
		assert.Nil(t, s.Receipt("retry"))
		assert.Empty(t, s.Hero.BeastFormationDay)
		assert.Nil(t, s.Hero.BeastFormationResult)
		s.Hero.Essence--
	})
	var responses [2]map[string]any
	var wg sync.WaitGroup
	for i := range responses {
		wg.Go(func() { responses[i] = p.call(http.MethodPost, formationActionPath, body) })
	}
	wg.Wait()
	for _, response := range responses {
		require.Equal(t, true, response["success"])
	}
	a, b := responses[0]["data"].(map[string]any), responses[1]["data"].(map[string]any)
	assert.NotEqual(t, a["replayed"] == true, b["replayed"] == true)
	assert.Equal(t, a["events"], b["events"])
	assert.Contains(t, a["events"], map[string]any{"k": "hero_essence", "n": 1.0})
	report := a["beast_formation_result"].(map[string]any)
	assert.Equal(t, report, b["beast_formation_result"])
	assert.Equal(t, true, report["capped"])
	assert.Empty(t, report["gain"])
	assert.EqualValues(t, 1, report["essence"])
	editWendao(t, p, func(s *wendao.Save) {
		assert.Equal(t, full, s.Sect.Res)
		assert.Equal(t, math.MaxInt, s.Hero.Essence)
		assert.Equal(t, 1, s.Hero.BeastFormationCount)
		assert.Equal(t, v["day"], s.Hero.BeastFormationDay)
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit(strconv.Itoa(i), "other", at.Unix()))
		}
		require.Nil(t, s.Receipt("retry"))
		s.Sect.Res, s.Hero.Essence = wendao.Cost{}, 0
	})
	before, err = model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for _, id := range []string{"retry", "new"} {
		body["request_id"] = id
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, formationActionPath, body))
	}
	after, err = model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	assert.Equal(t, report, formationFromResponse(t, p.ok(http.MethodGet, travelBase, nil))["result"])
}
