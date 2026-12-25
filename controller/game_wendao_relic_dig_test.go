package controller

import (
	"maps"
	"math"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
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

const (
	relicPath       = "/api/game/wendao/relic-dig"
	relicProbePath  = relicPath + "/probe"
	relicSettlePath = relicPath + "/settle"
	relicUTC        = "2024-01-01"
)

func newRelicPlayer(t *testing.T) *gamePlayer {
	t.Helper()
	require.NoError(t, i18n.Init())
	env := newGameTestEnv(t, sectSettings())
	var mode string
	require.NoError(t, env.db.Raw("PRAGMA journal_mode = WAL").Row().Scan(&mode))
	require.Equal(t, "wal", mode)
	p := env.player(0, gameTestIpA)
	old := wendaoNow
	at := time.Date(2024, 1, 2, 7, 59, 59, 0, time.FixedZone("UTC+8", 8*3600))
	wendaoNow = func() time.Time { return at }
	t.Cleanup(func() { wendaoNow = old })
	p.ok(http.MethodPost, heroActionPath, map[string]any{"action": "create", "class": dungeon.ClassWarrior})
	// 创角后先补齐当天功课，隔离抽取功课对宗门随机序列的影响。
	p.ok(http.MethodPost, heroActionPath, map[string]any{"action": "sync"})
	editWendao(t, p, func(s *wendao.Save) {
		s.Rift.Crystals, s.Rift.Earned, s.Rift.Runs = 13, 20, 1
		s.AbyssLoot = wendao.LootDay{Day: relicUTC, Runs: 1}
		s.RiftHistory = []wendao.RiftRecord{{At: at.Unix() - 20, Class: dungeon.ClassWarrior, Floor: 1, Cleared: 4, Crystals: 20}}
	})
	return p
}

// 白名单覆盖整个重放信封，包括可能夹带新进度的 hero 和事件字段。
func assertRelicProbe(t *testing.T, data map[string]any, n int) map[string]any {
	t.Helper()
	raw, err := common.Marshal(data)
	require.NoError(t, err)
	for _, hidden := range []string{`"seed"`, `"request_id"`, `"receipts"`, "relic_dig_archive", "relic_dig_events", "relic_dig_mac", `"board"`, `"distances"`} {
		assert.NotContains(t, string(raw), hidden)
	}
	board, ok := data["relic_dig_result"].(map[string]any)
	require.True(t, ok)
	assert.ElementsMatch(t, []string{"day", "done", "probes", "traps_hit"}, slices.Collect(maps.Keys(board)))
	assert.Equal(t, false, board["done"])
	assert.Equal(t, relicUTC, board["day"])
	probes, ok := board["probes"].([]any)
	require.True(t, ok)
	require.Len(t, probes, n)
	for _, probe := range probes {
		clue := probe.(map[string]any)
		assert.ElementsMatch(t, []string{"cell", "type", "dist_to_core", "adj_traps"}, slices.Collect(maps.Keys(clue)))
	}
	if data["replayed"] == true {
		assert.ElementsMatch(t, []string{"replayed", "relic_dig_result", "events"}, slices.Collect(maps.Keys(data)))
	} else {
		assert.Equal(t, board, data["hero"].(map[string]any)["relic_dig"])
	}
	assert.Empty(t, data["events"])
	return board
}

func TestWendaoRelicDigConcurrentReplay(t *testing.T) {
	p := newRelicPlayer(t)
	before := saveOf(t, p)
	assert.Equal(t, map[string]any{"day": relicUTC, "done": false, "probes": []any{}, "traps_hit": float64(0)}, p.ok(http.MethodGet, relicPath, nil))
	assert.Equal(t, before, saveOf(t, p))
	first := map[string]any{"request_id": "probe", "expected_day": relicUTC, "cell": 0}
	settle := map[string]any{"request_id": "open", "expected_day": relicUTC, "target": 0}
	var probe, report map[string]any
	for _, step := range []struct {
		path string
		body map[string]any
	}{{relicProbePath, first}, {relicSettlePath, settle}} {
		bodies := make([]map[string]any, 8)
		for i := range bodies {
			bodies[i] = step.body
		}
		original := 0
		for _, reply := range concurrentWendaoRequests(t, p, step.path, 8, bodies...) {
			require.Equal(t, true, reply["success"], "%v", reply["message"])
			data := reply["data"].(map[string]any)
			if data["replayed"] != true {
				original++
			}
			if step.path == relicProbePath {
				board := assertRelicProbe(t, data, 1)
				if probe == nil {
					probe = board
				}
				assert.Equal(t, probe, board)
			} else {
				board := data["relic_dig_result"].(map[string]any)
				if report == nil {
					report = board
				}
				assert.Equal(t, report, board)
				assert.Equal(t, true, board["done"])
				assert.Len(t, board["board"], 9)
				assert.EqualValues(t, 0, board["target"])
				assert.NotEmpty(t, data["events"])
			}
		}
		assert.Equal(t, 1, original)
		view := p.ok(http.MethodGet, relicPath, nil)
		if step.path == relicProbePath {
			assert.Equal(t, probe, view)
			for _, path := range []string{"/api/game/wendao/hero", travelBase, travelBase + "?summary=1"} {
				assert.Equal(t, probe, p.ok(http.MethodGet, path, nil)["hero"].(map[string]any)["relic_dig"])
			}
		} else {
			assert.Equal(t, report, view)
		}
	}
	after := saveOf(t, p)
	require.Len(t, after.Receipts, 2)
	require.NotNil(t, after.RelicDig.Reward)
	reward := after.RelicDig.Reward
	assert.Equal(t, before.Sect.Res.Stone+reward.Gain.Stone, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Ore+reward.Gain.Ore, after.Sect.Res.Ore)
	assert.Equal(t, before.Sect.Res.Herb+reward.Gain.Herb, after.Sect.Res.Herb)
	assert.Equal(t, before.Hero.Essence+reward.Essence, after.Hero.Essence)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.Sect.Rng, after.Sect.Rng)
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
	replay := p.ok(http.MethodPost, relicProbePath, first)
	assert.Equal(t, probe, assertRelicProbe(t, replay, 1))
	assert.Equal(t, true, replay["replayed"])
	assert.Equal(t, after, saveOf(t, p))
}

func TestWendaoRelicDigConcurrentDistinctIDs(t *testing.T) {
	p := newRelicPlayer(t)
	before := saveOf(t, p)
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	for _, step := range []struct {
		path, field string
		limit       int
	}{{relicProbePath, "cell", 3}, {relicSettlePath, "target", 1}} {
		var bodies []map[string]any
		for i := range 8 {
			bodies = append(bodies, map[string]any{"request_id": step.field + strconv.Itoa(i), "expected_day": relicUTC, step.field: i})
		}
		accepted := 0
		var lengths []int
		for i, reply := range concurrentWendaoRequests(t, p, step.path, 8, bodies...) {
			if reply["success"] != true {
				assert.Equal(t, stale, reply["message"])
				assert.Empty(t, reply["data"])
				continue
			}
			accepted++
			data := reply["data"].(map[string]any)
			assert.NotContains(t, data, "replayed")
			board := data["relic_dig_result"].(map[string]any)
			if step.field == "cell" {
				clues := board["probes"].([]any)
				lengths = append(lengths, len(clues))
				assertRelicProbe(t, data, len(clues))
				assert.EqualValues(t, i, clues[len(clues)-1].(map[string]any)["cell"])
			} else {
				assert.EqualValues(t, i, board["target"])
			}
		}
		assert.Equal(t, step.limit, accepted)
		if step.field == "cell" {
			assert.ElementsMatch(t, []int{1, 2, 3}, lengths)
		}
	}
	after := saveOf(t, p)
	assert.Len(t, after.Receipts, 4)
	require.NotNil(t, after.RelicDig.Reward)
	assert.Equal(t, before.Sect.Res.Stone+after.RelicDig.Reward.Gain.Stone, after.Sect.Res.Stone)
	assert.Equal(t, before.Hero.Essence+after.RelicDig.Reward.Essence, after.Hero.Essence)
	assert.Equal(t, before.Rift, after.Rift)
}

func TestWendaoRelicDigStrictJSONBeforeReplay(t *testing.T) {
	p := newRelicPlayer(t)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for _, step := range []struct{ path, field string }{{relicProbePath, "cell"}, {relicSettlePath, "target"}} {
		path, field := step.path, step.field
		id := field + "-zero"
		body := map[string]any{"expected_day": relicUTC, "request_id": id, field: 0}
		p.ok(http.MethodPost, path, body)
		before := saveOf(t, p)
		for name, values := range map[string][]any{
			"expected_day": {nil, "", "2024-1-1", "2024-02-30"},
			"request_id":   {nil, "", " bad", "a\u0000", strings.Repeat("字", 22)},
			"extra":        {nil}, "seed": {1}, field: {nil, "0", false, 9, -1, 0.5, []int{0}},
		} {
			for _, v := range values {
				bad := maps.Clone(body)
				bad[name] = v
				assert.Equal(t, invalid, p.fails(http.MethodPost, path, bad))
			}
		}
		for name := range body {
			bad := maps.Clone(body)
			delete(bad, name)
			assert.Equal(t, invalid, p.fails(http.MethodPost, path, bad))
		}
		base := `{"request_id":"` + id + `","expected_day":"2024-01-01","` + field + `":`
		other := "target"
		if field == "target" {
			other = "cell"
		}
		for _, suffix := range []string{
			`-0}`, `0.0}`, `0e0}`, `null}`, `1}garbage`, `0,"hidden":false}`, `0,"target":-0}`, `0,"cell":-0}`,
			`0,"expected_\u0064ay":"2024-01-01"}`, `0,"request_id":"\ud800"}`, "0}\xff", `1e0}`, `18446744073709551616}`, `0}{}`, `0}null`, "0}\x00", `0,"request_id":"` + id + `"}`,
			`0,"expected_day":"2024-01-01"}`, `0,"` + field + `":0}`, `0,"\u0072equest_id":"` + id + `"}`,
			`0,"` + strings.ToUpper(field) + `":0}`, `0,"` + other + `":null}`, `0,"` + other + `":0}`, `0}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
			req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(base+suffix))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
			for _, c := range p.cookies {
				req.AddCookie(c)
			}
			rec := httptest.NewRecorder()
			p.env.router.ServeHTTP(rec, req)
			var reply map[string]any
			require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &reply))
			assert.Equal(t, false, reply["success"])
			assert.Equal(t, invalid, reply["message"])
			assert.Empty(t, reply["data"])
		}
		assert.Equal(t, before, saveOf(t, p))
	}
}

func TestWendaoRelicDigFullStockConflictAndUTC(t *testing.T) {
	p := newRelicPlayer(t)
	editWendao(t, p, func(s *wendao.Save) {
		s.Sect.Res = wendao.Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
		s.Hero.Essence = math.MaxInt
	})
	before := saveOf(t, p)
	full := i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit)
	assert.Equal(t, true, p.ok(http.MethodGet, relicPath, nil)["full"])
	for i := range 9 {
		assert.Equal(t, full, p.fails(http.MethodPost, relicProbePath, map[string]any{"request_id": "try", "cell": i, "expected_day": relicUTC}))
		assert.Equal(t, full, p.fails(http.MethodPost, relicSettlePath, map[string]any{"request_id": "try", "target": i, "expected_day": relicUTC}))
	}
	assert.Equal(t, before, saveOf(t, p))
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Res.Stone = 0 })
	a := map[string]any{"request_id": "try", "cell": 1, "expected_day": relicUTC}
	original := assertRelicProbe(t, p.ok(http.MethodPost, relicProbePath, a), 1)
	conflict := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	assert.Equal(t, conflict, p.fails(http.MethodPost, relicProbePath, map[string]any{"request_id": "try", "cell": 2, "expected_day": relicUTC}))
	assert.Equal(t, conflict, p.fails(http.MethodPost, relicSettlePath, map[string]any{"request_id": "try", "target": 1, "expected_day": relicUTC}))
	assert.Equal(t, stale, p.fails(http.MethodPost, relicProbePath, map[string]any{"request_id": "other", "cell": 1, "expected_day": relicUTC}))
	done := map[string]any{"request_id": "lock", "target": 1, "expected_day": relicUTC}
	report := p.ok(http.MethodPost, relicSettlePath, done)
	next := wendaoNow().Add(time.Second)
	wendaoNow = func() time.Time { return next }
	assert.Equal(t, stale, p.fails(http.MethodPost, relicSettlePath, map[string]any{"request_id": "late", "target": 1, "expected_day": relicUTC}))
	today := p.ok(http.MethodPost, relicSettlePath, map[string]any{"request_id": "today", "target": 8, "expected_day": "2024-01-02"})
	current := saveOf(t, p)
	assert.Equal(t, original, assertRelicProbe(t, p.ok(http.MethodPost, relicProbePath, a), 1))
	assert.Equal(t, report["relic_dig_result"], p.ok(http.MethodPost, relicSettlePath, done)["relic_dig_result"])
	assert.Equal(t, today["relic_dig_result"], p.ok(http.MethodGet, relicPath, nil))
	assert.Equal(t, current, saveOf(t, p))
}

func TestWendaoRelicDigConcurrentCellAndMidnight(t *testing.T) {
	p := newRelicPlayer(t)
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = map[string]any{"request_id": "probe-" + strconv.Itoa(i), "expected_day": relicUTC, "cell": 8}
	}
	var probe, clue map[string]any
	for i, reply := range concurrentWendaoRequests(t, p, relicProbePath, 8, bodies...) {
		if reply["success"] != true {
			assert.Equal(t, stale, reply["message"])
			assert.Empty(t, reply["data"])
			continue
		}
		require.Nil(t, probe, "same chamber must consume just one attempt")
		probe, clue = bodies[i], assertRelicProbe(t, reply["data"].(map[string]any), 1)
	}
	require.NotNil(t, probe)
	old := map[string]any{"request_id": "old", "expected_day": relicUTC, "target": 8}
	report := p.ok(http.MethodPost, relicSettlePath, old)
	// 挤出通用窗口，隔日同时重放昨日战报和争抢今日奖励。
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", wendaoNow().Unix()))
		}
	})
	before := saveOf(t, p)
	require.Len(t, before.RelicDigArchive, 2)
	next := wendaoNow().Add(time.Second)
	wendaoNow = func() time.Time { return next }
	for i := range bodies {
		bodies[i] = old
		if i%2 == 0 {
			bodies[i] = map[string]any{"request_id": "today-" + strconv.Itoa(i), "expected_day": "2024-01-02", "target": i}
		}
	}
	var today map[string]any
	for i, reply := range concurrentWendaoRequests(t, p, relicSettlePath, 8, bodies...) {
		if i%2 == 1 {
			require.Equal(t, true, reply["success"])
			assert.Equal(t, map[string]any{"replayed": true, "events": report["events"], "relic_dig_result": report["relic_dig_result"]}, reply["data"])
			continue
		}
		if reply["success"] != true {
			assert.Equal(t, stale, reply["message"])
			assert.Empty(t, reply["data"])
			continue
		}
		require.Nil(t, today, "only one settlement for today")
		today = reply["data"].(map[string]any)["relic_dig_result"].(map[string]any)
		assert.EqualValues(t, i, today["target"])
		assert.Equal(t, "2024-01-02", today["day"])
		assert.Empty(t, today["probes"])
	}
	require.NotNil(t, today)
	assert.Equal(t, clue, assertRelicProbe(t, p.ok(http.MethodPost, relicProbePath, probe), 1))
	assert.Equal(t, today, p.ok(http.MethodGet, relicPath, nil))
	after := saveOf(t, p)
	assert.Equal(t, before.RelicDigArchive, after.RelicDigArchive)
	require.NotNil(t, after.RelicDig.Reward)
	gain := after.RelicDig.Reward
	assert.Equal(t, before.Hero.Essence+gain.Essence, after.Hero.Essence)
	assert.Equal(t, before.Sect.Res.Stone+gain.Gain.Stone, after.Sect.Res.Stone)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Zero(t, p.balance())
}

func TestWendaoRelicDigDamagedReceiptFailsClosed(t *testing.T) {
	p := newRelicPlayer(t)
	probe := map[string]any{"request_id": "scan", "expected_day": relicUTC, "cell": 0}
	settle := map[string]any{"request_id": "end", "expected_day": relicUTC, "target": 1}
	p.ok(http.MethodPost, relicProbePath, probe)
	p.ok(http.MethodPost, relicSettlePath, settle)
	editWendao(t, p, func(s *wendao.Save) {
		s.Receipt("scan").RelicDig = s.RelicDig
	})
	before := saveOf(t, p)
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	for _, req := range []struct {
		method, path string
		body         map[string]any
	}{
		{http.MethodGet, relicPath, nil},
		{http.MethodPost, relicProbePath, probe},
		{http.MethodPost, relicSettlePath, settle},
	} {
		response := p.send(req.method, req.path, req.body)
		assert.Contains(t, response.Header().Get("Cache-Control"), "no-store")
		var reply map[string]any
		require.NoError(t, common.Unmarshal(response.Body.Bytes(), &reply))
		assert.Equal(t, false, reply["success"])
		assert.Equal(t, stale, reply["message"])
		assert.Empty(t, reply["data"])
	}
	for _, path := range []string{"/api/game/wendao/hero", travelBase, travelBase + "?summary=1"} {
		response := p.send(http.MethodGet, path, nil)
		assert.Contains(t, response.Header().Get("Cache-Control"), "no-store")
		var reply map[string]any
		require.NoError(t, common.Unmarshal(response.Body.Bytes(), &reply))
		require.Equal(t, true, reply["success"])
		hero := reply["data"].(map[string]any)["hero"].(map[string]any)
		assert.Nil(t, hero["relic_dig"])
		if strings.Contains(path, "summary") {
			assert.Contains(t, hero, "relic_dig", "summary must clear previous truth")
		}
	}
	assert.Equal(t, before, saveOf(t, p))
}
