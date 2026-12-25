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

const leylineHeroPath = "/api/game/wendao/hero"
const leylineActionPath = leylineHeroPath + "/action"

func leylineResponse(t *testing.T, data map[string]any) map[string]any {
	t.Helper()
	hero, ok := data["hero"].(map[string]any)
	require.True(t, ok)
	view, ok := hero["leyline_gather"].(map[string]any)
	require.True(t, ok)
	return view
}

func newLeylinePlayer(t *testing.T, now time.Time) (*gameTestEnv, *gamePlayer, map[string]any) {
	t.Helper()
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	player := env.player(0, gameTestIpA)
	previous := wendaoNow
	wendaoNow = func() time.Time { return now }
	t.Cleanup(func() { wendaoNow = previous })
	created := player.ok(http.MethodPost, leylineActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	return env, player, leylineResponse(t, created)
}

func TestWendaoLeylineGatherViewsAndCrossDayReplay(t *testing.T) {
	at := time.Date(2024, 1, 2, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	env, p, board := newLeylinePlayer(t, at)
	const day = "2024-01-01"
	require.Equal(t, day, board["day"])
	assert.Equal(t, false, board["claimed"])
	assert.NotContains(t, board, "result")
	assert.NotContains(t, board, "seed")
	polls := []string{leylineHeroPath, travelBase, travelBase + "?summary=1", travelBase + "?view=summary"}
	for _, url := range polls {
		assert.Equal(t, board, leylineResponse(t, p.ok(http.MethodGet, url, nil)), url)
	}
	// 创建主角后的首次同步会按新身份补抽功课，先完成同步再检查采集对随机数的影响。
	synced := p.ok(http.MethodPost, leylineActionPath, map[string]any{"action": "sync"})
	assert.Equal(t, board, leylineResponse(t, synced))
	before, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	// 只从公开盘面找出金、水、木，伪造的用户、丰度和倍率均不参与结算。
	nodes := board["nodes"].([]any)
	require.Len(t, nodes, 5)
	var indices [5]int
	for i, raw := range nodes {
		node := raw.(map[string]any)
		element := int(node["element"].(float64))
		require.Contains(t, []int{0, 1, 2, 3, 4}, element)
		assert.Contains(t, []float64{1, 2, 3}, node["abundance"])
		indices[element] = i
	}
	picks := []int{indices[0], indices[2], indices[1]}
	body := map[string]any{"type": "leyline_gather", "picks": picks, "expected_day": day, "request_id": "first", "user_id": p.user.Id + 1, "abundance": 999, "bonus_pct": 999}
	first := p.ok(http.MethodPost, leylineActionPath, body)
	done := leylineResponse(t, first)
	assert.Equal(t, true, done["claimed"])
	assert.EqualValues(t, 1, done["count"])
	assert.EqualValues(t, 1, done["perfect"])
	report, ok := done["result"].(map[string]any)
	require.True(t, ok)
	assert.Equal(t, report, first["leyline_gather_result"])
	assert.Equal(t, []any{0.0, 2.0, 1.0}, report["elements"])
	assert.EqualValues(t, 65, report["bonus_pct"])
	assert.Equal(t, true, report["perfect"])
	var abundance float64
	for _, i := range picks {
		abundance += nodes[i].(map[string]any)["abundance"].(float64)
	}
	assert.Equal(t, abundance, report["abundance"])
	require.NotEmpty(t, first["events"])
	after, err := loadWendaoSave(p.user.Id)
	require.NoError(t, err)
	require.NotNil(t, after.Hero.LeylineResult)
	reward := after.Hero.LeylineResult
	assert.Equal(t, before.Sect.Res.Stone+reward.Gain.Stone, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Herb+reward.Gain.Herb, after.Sect.Res.Herb)
	assert.Equal(t, before.Sect.Res.Ore+reward.Gain.Ore, after.Sect.Res.Ore)
	assert.Equal(t, before.Hero.Essence+reward.Essence, after.Hero.Essence)
	assert.Equal(t, before.Sect.Rng, after.Sect.Rng)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	for _, url := range polls {
		assert.Equal(t, done, leylineResponse(t, p.ok(http.MethodGet, url, nil)), url)
	}
	snapshot, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	delete(body, "type")
	body["action"] = "leyline_gather"
	// 共用历练表单中的额外字段不改变采集收据。重放仍只认原日期和有序节点。
	retry := maps.Clone(body)
	retry["choice"], retry["cell"], retry["count"], retry["index"] = 2, 0, 5, 1
	retry["team"], retry["moves"], retry["steps"] = []int{1}, []int{0, 1, 2}, []int{4}
	retry["class"], retry["item"], retry["day"] = "mage", "stone", "2023-12-31"
	replay := p.ok(http.MethodPost, leylineActionPath, retry)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, first["events"], replay["events"])
	assert.Equal(t, report, replay["leyline_gather_result"])
	for field, value := range map[string]any{"picks": []int{picks[1], picks[0], picks[2]}, "expected_day": "2024-01-02"} {
		other := maps.Clone(body)
		other[field] = value
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, leylineActionPath, other))
	}
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	next := maps.Clone(body)
	next["request_id"] = "second"
	assert.Equal(t, stale, p.fails(http.MethodPost, leylineActionPath, next))
	crossMidnightOnSaveLock(t, env, at)
	assert.Equal(t, stale, p.fails(http.MethodPost, leylineActionPath, next))
	replay = p.ok(http.MethodPost, leylineActionPath, body)
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, report, replay["leyline_gather_result"])
	assert.Equal(t, first["events"], replay["events"])
	today := leylineResponse(t, replay)
	assert.Equal(t, "2024-01-02", today["day"])
	assert.Equal(t, false, today["claimed"])
	assert.NotContains(t, today, "result")
	unchanged, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, snapshot, unchanged)
	next["expected_day"] = today["day"]
	second := p.ok(http.MethodPost, leylineActionPath, next)
	assert.EqualValues(t, 2, leylineResponse(t, second)["count"])
	replay = p.ok(http.MethodPost, leylineActionPath, body)
	assert.Equal(t, report, replay["leyline_gather_result"])
	assert.Equal(t, first["events"], replay["events"])
	assert.Equal(t, leylineResponse(t, second), leylineResponse(t, replay))

	wendaoNow = func() time.Time { return at }
	future := p.ok(http.MethodPost, leylineActionPath, next)
	assert.Equal(t, true, future["replayed"])
	assert.Empty(t, future["events"])
	assert.NotContains(t, future, "leyline_gather_result")
	assert.NotContains(t, future["hero"], "leyline_gather")
	summary := p.ok(http.MethodGet, travelBase+"?summary=1", nil)["hero"].(map[string]any)
	require.Contains(t, summary, "leyline_gather")
	assert.Nil(t, summary["leyline_gather"])
	body["request_id"] = "rollback"
	assert.Equal(t, stale, p.fails(http.MethodPost, leylineActionPath, body))
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoLeylineGatherStrictPicksAndAliases(t *testing.T) {
	_, p, v := newLeylinePlayer(t, time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC))
	body := map[string]any{"action": "leyline_gather", "type": "leyline_gather", "request_id": "zero", "expected_day": v["day"], "picks": []int{0, 2, 4}}
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for _, picks := range []any{nil, 0, []int{}, []int{0, 1}, []int{0, 1, 2, 3}, []int{-1, 1, 2}, []int{2, 3, 5}, []int{0, 1, 0}, []int{2, 2, 1}, []any{nil, 2, 4}, []any{0, nil, 1}, []any{0, 1, nil}, []any{0, 1, "2"}, []any{0.5, 1, 2}, []any{false, 1, 2}} {
		bad := maps.Clone(body)
		bad["picks"] = picks
		assert.Equal(t, invalid, p.fails(http.MethodPost, leylineActionPath, bad), "%v", picks)
	}
	for _, field := range []string{"expected_day", "request_id", "picks"} {
		bad := maps.Clone(body)
		delete(bad, field)
		assert.Equal(t, invalid, p.fails(http.MethodPost, leylineActionPath, bad))
	}
	for _, name := range []string{"sync", "tune_array", "beast_sniff", "spar_bounty"} {
		for _, field := range []string{"type", "action"} {
			bad := maps.Clone(body)
			bad[field] = name
			assert.Equal(t, invalid, p.fails(http.MethodPost, leylineActionPath, bad))
		}
	}
	for _, id := range []string{"  ", strings.Repeat("x", wendao.RequestIdMaxLen+1)} {
		bad := maps.Clone(body)
		bad["request_id"] = id
		p.fails(http.MethodPost, leylineActionPath, bad)
	}
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	p.ok(http.MethodPost, leylineActionPath, body)
	body["picks"] = []any{nil, 2, 4}
	assert.Equal(t, invalid, p.fails(http.MethodPost, leylineActionPath, body))
	legacy := map[string]any{"action": "sync", "request_id": "legacy"}
	p.ok(http.MethodPost, leylineActionPath, legacy)
	legacy["type"], legacy["picks"] = "hero", 5
	assert.Equal(t, true, p.ok(http.MethodPost, leylineActionPath, legacy)["replayed"])

	// picks 只在采集动作中解码。旧动作的两种写法须命中同一份收据。
	board := arrayResponse(t, p.ok(http.MethodGet, leylineHeroPath, nil))
	for _, action := range []map[string]any{
		{"type": "tune_array", "steps": solveArray(t, board)},
		{"type": "beast_sniff", "cell": 0},
		{"type": "spar_bounty", "moves": []int{0, 1, 2}},
	} {
		action["expected_day"], action["request_id"] = v["day"], action["type"]
		first := p.ok(http.MethodPost, leylineActionPath, action)
		action["action"], action["picks"] = action["type"], []any{nil, 2, 4}
		delete(action, "type")
		replayed := p.ok(http.MethodPost, leylineActionPath, action)
		assert.Equal(t, true, replayed["replayed"])
		assert.Equal(t, first["events"], replayed["events"])
	}
}

func TestWendaoLeylineGatherConcurrentFullStockAndEviction(t *testing.T) {
	at := time.Date(2024, 1, 1, 12, 0, 0, 0, time.UTC)
	env, p, v := newLeylinePlayer(t, at)
	db, err := env.db.DB()
	require.NoError(t, err)
	db.SetMaxOpenConns(1)
	full := wendao.Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
	editWendao(t, p, func(s *wendao.Save) {
		s.Sect.Res = full
		s.Hero.Essence = math.MaxInt
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("kept-"+strconv.Itoa(i), "other", at.Unix()))
		}
	})
	body := map[string]any{"action": "leyline_gather", "request_id": "full", "expected_day": v["day"], "picks": []int{0, 4, 1}}
	snapshot, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for _, url := range []string{leylineHeroPath, travelBase, travelBase + "?summary=1"} {
		board := leylineResponse(t, p.ok(http.MethodGet, url, nil))
		assert.Equal(t, true, board["full"])
		assert.Equal(t, false, board["claimed"])
	}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), p.fails(http.MethodPost, leylineActionPath, body))
	unchanged, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	require.Equal(t, snapshot, unchanged, "满仓不能挤掉旧收据、推进日常或消耗今日采集")

	// 只给器魂腾出一格。原编号可并发重试，填满后仍须重放唯一一笔实收。
	editWendao(t, p, func(s *wendao.Save) {
		assert.Nil(t, s.Receipt("full"))
		assert.Empty(t, s.Hero.LeylineDay)
		assert.Zero(t, s.Hero.LeylineCount)
		assert.Nil(t, s.Hero.LeylineResult)
		s.Hero.Essence--
	})
	assert.NotContains(t, leylineResponse(t, p.ok(http.MethodGet, leylineHeroPath, nil)), "full")
	var results [2]map[string]any
	var wg sync.WaitGroup
	for i := range results {
		wg.Go(func() { results[i] = p.call(http.MethodPost, leylineActionPath, body) })
	}
	wg.Wait()
	for _, res := range results {
		require.Equal(t, true, res["success"])
	}
	first := results[0]["data"].(map[string]any)
	second := results[1]["data"].(map[string]any)
	assert.NotEqual(t, first["replayed"] == true, second["replayed"] == true)
	assert.NotEmpty(t, first["events"])
	assert.Equal(t, first["events"], second["events"])
	report := first["leyline_gather_result"].(map[string]any)
	assert.Equal(t, report, second["leyline_gather_result"])
	assert.Equal(t, true, report["capped"])
	assert.Empty(t, report["gain"])
	assert.EqualValues(t, 1, report["essence"])
	assert.Contains(t, first["events"], map[string]any{"k": "hero_essence", "n": 1.0})
	editWendao(t, p, func(s *wendao.Save) {
		assert.Equal(t, full, s.Sect.Res)
		assert.Equal(t, math.MaxInt, s.Hero.Essence)
		assert.Equal(t, 1, s.Hero.LeylineCount)
		assert.Equal(t, v["day"], s.Hero.LeylineDay)
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit(strconv.Itoa(i), "other", at.Unix()))
		}
		require.Nil(t, s.Receipt("full"))
		s.Sect.Res = wendao.Cost{}
		s.Hero.Essence = 0
	})
	before, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	for _, id := range []string{"full", "different"} {
		body["request_id"] = id
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, leylineActionPath, body))
	}
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, before, after)
	assert.Equal(t, report, leylineResponse(t, p.ok(http.MethodGet, leylineHeroPath, nil))["result"])
}
