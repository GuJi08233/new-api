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
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	lurePath       = "/api/game/wendao/beast-lure"
	lureProbePath  = lurePath + "/probe"
	lureSettlePath = lurePath + "/settle"
)

func TestWendaoBeastLureConcurrentReplay(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	before := saveOf(t, p)
	resp := p.send(http.MethodGet, lurePath, nil)
	require.Contains(t, resp.Header().Get("Cache-Control"), "no-store")
	view := p.ok(http.MethodGet, lurePath, nil)
	fields := []string{"day", "done", "probes", "solves", "milestones"}
	assert.ElementsMatch(t, fields, slices.Collect(maps.Keys(view)))
	assert.Equal(t, relicUTC, view["day"])
	assert.Equal(t, []any{}, view["probes"])
	assert.Equal(t, before, saveOf(t, p))
	body := map[string]any{"expected_day": relicUTC, "request_id": "try", "recipe": []int{0, 1, 2, 3}}
	var probe map[string]any
	for _, path := range []string{lureProbePath, lureSettlePath} {
		if path == lureSettlePath {
			body["request_id"] = "bond"
			fields = append(fields, "reward", "tier")
		}
		original := 0
		var first map[string]any
		for _, reply := range concurrentWendaoRequests(t, p, path, 8, body, body, body, body, body, body, body, body) {
			require.Equal(t, true, reply["success"], "%v", reply["message"])
			data := reply["data"].(map[string]any)
			assert.ElementsMatch(t, []string{"beast_lure_result", "events", "replayed"}, slices.Collect(maps.Keys(data)))
			if data["replayed"] == false {
				original++
			}
			data["replayed"] = true
			if first == nil {
				first = data
			}
			assert.Equal(t, first, data)
		}
		require.Equal(t, 1, original)
		result := first["beast_lure_result"].(map[string]any)
		require.Equal(t, result, p.ok(http.MethodGet, lurePath, nil))
		assert.ElementsMatch(t, fields, slices.Collect(maps.Keys(result)))
		raw, err := common.Marshal(first)
		require.NoError(t, err)
		for _, hidden := range []string{"secret", "seed", "request_id", "archive", "receipts", `"head"`, `"mac"`, "previous"} {
			assert.NotContains(t, string(raw), hidden)
		}
		if path == lureProbePath {
			probe = first
			assert.Empty(t, first["events"])
			assert.Equal(t, false, result["done"])
			require.Len(t, result["probes"], 1)
			clue := result["probes"].([]any)[0].(map[string]any)
			assert.ElementsMatch(t, []string{"recipe", "exact", "misplaced", "matched"}, slices.Collect(maps.Keys(clue)))
			assert.Equal(t, clue["exact"] == float64(4), clue["matched"])
			assert.Equal(t, before.Sect.Res, saveOf(t, p).Sect.Res)
			assert.Equal(t, before.Hero, saveOf(t, p).Hero)
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, lureSettlePath, body))
		} else {
			assert.Empty(t, result["probes"])
			assert.NotContains(t, string(raw), "recipe")
			assert.Equal(t, true, result["done"])
			assert.NotEmpty(t, first["events"])
			for _, url := range []string{"/api/game/wendao/hero", travelBase, travelBase + "?summary=1"} {
				hero := p.ok(http.MethodGet, url, nil)["hero"].(map[string]any)
				assert.Equal(t, map[string]any{"solves": float64(1), "milestones": result["milestones"]}, hero["beast_lure_marks"])
				assert.NotContains(t, hero, "beast_lure")
			}
		}
	}
	body["request_id"] = "try"
	after := saveOf(t, p)
	assert.Equal(t, probe, p.ok(http.MethodPost, lureProbePath, body))
	assert.Equal(t, after, saveOf(t, p))
	require.Len(t, after.Receipts, 2)
	assert.Equal(t, 1, after.BeastLure.Solves)
	reward := after.Receipts[1].BeastLure.Reward
	require.NotNil(t, reward)
	assert.Equal(t, before.Sect.Res.Stone+reward.Stone, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Herb+reward.Herb, after.Sect.Res.Herb)
	assert.Equal(t, before.Hero.Exp+reward.Exp, after.Hero.Exp)
	assert.Equal(t, before.Sect.Rng, after.Sect.Rng)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoBeastLureConcurrentDistinctIDsAndMidnight(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	before := saveOf(t, p)
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	var winner map[string]any
	var report map[string]any
	for _, path := range []string{lureProbePath, lureSettlePath} {
		bodies := make([]map[string]any, 8)
		for i := range bodies {
			bodies[i] = map[string]any{"expected_day": relicUTC, "recipe": []int{0, 1, 2, 3}, "request_id": path + strconv.Itoa(i)}
		}
		var attempts []int
		for i, reply := range concurrentWendaoRequests(t, p, path, 8, bodies...) {
			if reply["success"] != true {
				assert.Equal(t, stale, reply["message"])
				assert.Empty(t, reply["data"])
				continue
			}
			data := reply["data"].(map[string]any)
			require.Equal(t, false, data["replayed"])
			result := data["beast_lure_result"].(map[string]any)
			attempts = append(attempts, len(result["probes"].([]any)))
			if path == lureSettlePath {
				winner, report = bodies[i], data
			}
		}
		if path == lureProbePath {
			assert.ElementsMatch(t, []int{1, 2, 3}, attempts)
		} else {
			require.Equal(t, []int{0}, attempts)
		}
	}
	s := saveOf(t, p)
	require.Len(t, s.Receipts, 4)
	require.Equal(t, 1, s.BeastLure.Solves)
	assert.Equal(t, before.Sect.Res.Stone+s.Receipts[3].BeastLure.Reward.Stone, s.Sect.Res.Stone)
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("evict"+strconv.Itoa(i), "other", wendaoNow().Unix()))
		}
	})
	old := saveOf(t, p)
	require.Len(t, old.BeastLureArchive, 4)
	next := wendaoNow().Add(time.Second)
	wendaoNow = func() time.Time { return next }
	day := p.ok(http.MethodGet, lurePath, nil)
	assert.Equal(t, "2024-01-02", day["day"])
	assert.Equal(t, false, day["done"])
	assert.Empty(t, day["probes"])
	report["replayed"] = true
	assert.Equal(t, report, p.ok(http.MethodPost, lureSettlePath, winner))
	late := maps.Clone(winner)
	late["request_id"] = "late"
	assert.Equal(t, stale, p.fails(http.MethodPost, lureSettlePath, late))
	late["expected_day"] = "2024-01-03"
	assert.Equal(t, stale, p.fails(http.MethodPost, lureProbePath, late))
	assert.Equal(t, old, saveOf(t, p))
	late["expected_day"] = day["day"]
	late["request_id"] = winner["request_id"]
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, lureSettlePath, late))
	assert.Equal(t, old, saveOf(t, p))
	late["request_id"] = "late"
	assert.Equal(t, false, p.ok(http.MethodPost, lureSettlePath, late)["replayed"])
	assert.Equal(t, 2, saveOf(t, p).BeastLure.Solves)
	editWendao(t, p, func(s *wendao.Save) { s.BeastLureArchive[0].At++ })
	assert.Equal(t, stale, p.fails(http.MethodGet, lurePath, nil))
	assert.Equal(t, stale, p.fails(http.MethodPost, lureSettlePath, winner))
}

func TestWendaoBeastLureFullStockNoReceipt(t *testing.T) {
	p := newRelicPlayer(t)
	p.ok(http.MethodPost, lureProbePath, map[string]any{
		"request_id": "earlier", "expected_day": relicUTC, "recipe": []int{1, 2, 3, 4},
	})
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Res.Herb = math.MaxInt - 17 })
	var before, after model.GameSave
	require.NoError(t, p.env.db.First(&before, "user_id = ? AND game = ?", p.user.Id, wendao.SaveKey).Error)
	assert.Equal(t, true, p.ok(http.MethodGet, lurePath, nil)["full"])
	body := map[string]any{"request_id": "retry", "expected_day": relicUTC, "recipe": []int{4, 3, 2, 1}}
	for _, path := range []string{lureProbePath, lureSettlePath} {
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), p.fails(http.MethodPost, path, body))
	}
	require.NoError(t, p.env.db.First(&after, "user_id = ? AND game = ?", p.user.Id, wendao.SaveKey).Error)
	assert.Equal(t, before, after)
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Res.Herb-- })
	assert.Equal(t, false, p.ok(http.MethodPost, lureSettlePath, body)["replayed"])
}

func TestWendaoBeastLureStrictJSONBeforeReplay(t *testing.T) {
	p := newRelicPlayer(t)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	body := map[string]any{"expected_day": relicUTC, "recipe": []int{0, 1, 2, 3}, "request_id": "strict"}
	p.ok(http.MethodPost, lureProbePath, body)
	before := saveOf(t, p)
	base := `{"expected_day":"2024-01-01","request_id":"strict","recipe":`
	valid := base + `[0,1,2,3]}`
	inputs := []string{"", "null", "[]", "{}", "false", valid + "\n{}", valid + "\x00", valid + "\xff", valid + "x", valid + strings.Repeat(" ", gameRequestMaxBytes)}
	for _, recipe := range []string{`null`, `1`, `{}`, `[]`, `[0,1,2]`, `[0,1,2,3,4]`, `[0,1,2,0]`, `[0,1,2,5]`, `[-1,1,2,3]`, `[-0,1,2,3]`, `[0.0,1,2,3]`, `[0e0,1,2,3]`, `[null,1,2,3]`, `[false,1,2,3]`, `["0",1,2,3]`, `[18446744073709551616,1,2,3]`} {
		inputs = append(inputs, base+recipe+"}")
	}
	for _, extra := range []string{`"recipe":[0,1,2,3]`, `"r\u0065cipe":[0,1,2,3]`, `"expected_day":"2024-01-01"`, `"request_id":"strict"`, `"settle":true`, `"secret":null`, `"tier":"supreme"`, `"user_id":1`} {
		inputs = append(inputs, base+"[0,1,2,3],"+extra+"}")
	}
	for name := range body {
		inputs = append(inputs, strings.Replace(valid, name, strings.ToUpper(name), 1))
		bad := maps.Clone(body)
		delete(bad, name)
		raw, err := common.Marshal(bad)
		require.NoError(t, err)
		inputs = append(inputs, string(raw))
	}
	for _, id := range []string{"", " bad", "bad ", "\\u0000", "\\ud800", strings.Repeat("字", 22)} {
		inputs = append(inputs, strings.Replace(valid, "strict", id, 1))
	}
	inputs = append(inputs, strings.Replace(valid, relicUTC, "2024-02-30", 1))
	for _, path := range []string{lureProbePath, lureSettlePath} {
		for i, input := range inputs {
			req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(input))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
			for _, c := range p.cookies {
				req.AddCookie(c)
			}
			rec := httptest.NewRecorder()
			p.env.router.ServeHTTP(rec, req)
			assert.Contains(t, rec.Header().Get("Cache-Control"), "no-store")
			var reply map[string]any
			require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &reply))
			assert.Equal(t, false, reply["success"], "case %d", i)
			assert.Equal(t, invalid, reply["message"], "case %d", i)
			assert.Empty(t, reply["data"])
		}
	}
	assert.Equal(t, before, saveOf(t, p))
}

func TestWendaoBeastLurePrivateSaveErrors(t *testing.T) {
	p := newRelicPlayer(t)
	// 损坏的存档会产生带有私有字段路径或原始字符的解码错误。
	raw := `{"schema":23,"beast_lure":{"head":X}}`
	require.NoError(t, p.env.db.Model(&model.GameSave{}).
		Where("user_id = ? AND game = ?", p.user.Id, wendao.SaveKey).Update("data", raw).Error)
	body := map[string]any{"request_id": "read-error", "expected_day": relicUTC, "recipe": []int{0, 1, 2, 3}}
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, lurePath}, {http.MethodPost, lureProbePath}, {http.MethodPost, lureSettlePath},
	} {
		reply := p.call(route.method, route.path, body)
		assert.Equal(t, map[string]any{
			"success": false, "message": i18n.Translate(i18n.LangEn, i18n.MsgGamePlayFailed),
		}, reply)
	}
	saved, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, raw, saved)
}

func TestWendaoBeastLureDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	settings := sectSettings()
	settings.Wendao.Enabled = false
	p := newGameTestEnv(t, settings).player(0, gameTestIpA)
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, lurePath}, {http.MethodPost, lureProbePath}, {http.MethodPost, lureSettlePath},
	} {
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGamePlayDisabled), p.fails(route.method, route.path, nil))
	}
}
