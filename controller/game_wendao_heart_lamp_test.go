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
	lampPath       = "/api/game/wendao/heart-lamp"
	lampSettlePath = lampPath + "/settle"
	lampProbePath  = lampPath + "/probe"
)

// 仅依据公开盘面解题，验证最短步数，不使用出题密钥或私有存档。
func lampRequest(t *testing.T, p *gamePlayer) map[string]any {
	t.Helper()
	resp := p.send(http.MethodGet, lampPath, nil)
	require.Contains(t, resp.Header().Get("Cache-Control"), "no-store")
	var reply map[string]any
	require.NoError(t, common.Unmarshal(resp.Body.Bytes(), &reply))
	require.Equal(t, true, reply["success"], "%v", reply["message"])
	v := reply["data"].(map[string]any)
	require.ElementsMatch(t, []string{"day", "par", "initial_mask", "done", "solves", "milestones", "probes_used"}, slices.Collect(maps.Keys(v)))
	require.Equal(t, false, v["done"])
	for subset := 1; subset < 512; subset++ {
		mask := int(v["initial_mask"].(float64))
		var taps []int
		for i := range 9 {
			if subset&(1<<i) == 0 {
				continue
			}
			taps = append(taps, i)
			mask ^= 1 << i
			if i >= 3 {
				mask ^= 1 << (i - 3)
			}
			if i < 6 {
				mask ^= 1 << (i + 3)
			}
			if i%3 > 0 {
				mask ^= 1 << (i - 1)
			}
			if i%3 < 2 {
				mask ^= 1 << (i + 1)
			}
		}
		if mask == 511 {
			require.EqualValues(t, len(taps), v["par"])
			return map[string]any{"request_id": "light", "expected_day": v["day"], "taps": taps}
		}
	}
	require.FailNow(t, "unreachable board")
	return nil
}

func TestWendaoHeartLampWALConcurrentSettle(t *testing.T) {
	for _, distinct := range []bool{false, true} {
		t.Run("distinct="+strconv.FormatBool(distinct), func(t *testing.T) {
			p := newRelicPlayer(t)
			gameTestWAL(t, p.env)
			before := saveOf(t, p)
			body := lampRequest(t, p)
			assert.Equal(t, relicUTC, body["expected_day"])
			assert.Equal(t, before, saveOf(t, p))
			bodies := make([]map[string]any, 8)
			for i := range bodies {
				bodies[i] = maps.Clone(body)
				if distinct {
					bodies[i]["request_id"] = "lamp-" + strconv.Itoa(i)
				}
			}
			original, replays := 0, 0
			var report, events any
			for _, reply := range concurrentWendaoRequests(t, p, lampSettlePath, 8, bodies...) {
				if distinct && reply["success"] != true {
					assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
					assert.Empty(t, reply["data"])
					continue
				}
				require.Equal(t, true, reply["success"], "%v", reply["message"])
				data := reply["data"].(map[string]any)
				assert.ElementsMatch(t, []string{"heart_lamp_result", "replayed", "events"}, slices.Collect(maps.Keys(data)))
				if data["replayed"] == true {
					replays++
				} else {
					original++
				}
				v := data["heart_lamp_result"].(map[string]any)
				if report == nil {
					report, events = v, data["events"]
					assert.ElementsMatch(t, []string{"day", "par", "initial_mask", "done", "solves", "milestones", "probes_used", "reward", "steps", "tier"}, slices.Collect(maps.Keys(v)))
					assert.Equal(t, "supreme", v["tier"])
					assert.Equal(t, true, v["done"])
					assert.NotEmpty(t, events)
				}
				assert.Equal(t, report, v)
				assert.Equal(t, events, data["events"])
			}
			assert.Equal(t, 1, original)
			if distinct {
				assert.Zero(t, replays)
			} else {
				assert.Equal(t, 7, replays)
			}
			view := p.ok(http.MethodGet, lampPath, nil)
			assert.Equal(t, report, view)
			hero := p.ok(http.MethodGet, "/api/game/wendao/hero", nil)["hero"].(map[string]any)
			assert.Equal(t, map[string]any{"solves": float64(1), "milestones": view["milestones"]}, hero["heart_lamp"])
			after := saveOf(t, p)
			require.Len(t, after.Receipts, 1)
			assert.Equal(t, 1, after.HeartLamp.Solves)
			assert.Equal(t, before.Sect.Res.Stone+36, after.Sect.Res.Stone)
			assert.Equal(t, before.Sect.Res.Herb+18, after.Sect.Res.Herb)
			assert.Equal(t, before.Hero.Exp+36, after.Hero.Exp)
			assert.Equal(t, before.Sect.Rng, after.Sect.Rng)
			assert.Equal(t, before.Rift, after.Rift)
			assert.Equal(t, before.RiftHistory, after.RiftHistory)
			assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
			var logs int64
			require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
			assert.Zero(t, logs)
		})
	}
}

func TestWendaoHeartLampWALConcurrentProbe(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	settle := lampRequest(t, p)
	before := saveOf(t, p)
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = map[string]any{"request_id": "probe-" + strconv.Itoa(i), "expected_day": relicUTC}
	}
	hints := make([]any, 3)
	var rejected []string
	for i, reply := range concurrentWendaoRequests(t, p, lampProbePath, 8, bodies...) {
		if reply["success"] != true {
			require.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
			assert.Empty(t, reply["data"])
			rejected = append(rejected, bodies[i]["request_id"].(string))
			continue
		}
		result := reply["data"].(map[string]any)["heart_lamp_result"].(map[string]any)
		require.Len(t, result["hints"], 1)
		step := int(result["probes_used"].(float64))
		require.GreaterOrEqual(t, step, 1)
		require.LessOrEqual(t, step, 3)
		hint := result["hints"].([]any)[0]
		assert.NotContains(t, hints, hint)
		hints[step-1] = hint
	}
	require.Len(t, rejected, 5)
	assert.Equal(t, hints, p.ok(http.MethodGet, lampPath, nil)["hints"])
	after := saveOf(t, p)
	require.Len(t, after.Receipts, 3)
	assert.Equal(t, before.Sect.Res, after.Sect.Res)
	assert.Equal(t, before.Hero.Exp, after.Hero.Exp)
	for _, id := range rejected {
		assert.Nil(t, after.Receipt(id))
	}
	settle["request_id"] = rejected[0]
	win := p.ok(http.MethodPost, lampSettlePath, settle)
	assert.Equal(t, "steady", win["heart_lamp_result"].(map[string]any)["tier"])
}

func TestWendaoHeartLampProbeAndMidnight(t *testing.T) {
	p := newRelicPlayer(t)
	body := lampRequest(t, p)
	first := map[string]any{"expected_day": relicUTC, "request_id": "mirror-0"}
	hints := []any{}
	for i := range 3 {
		probe := maps.Clone(first)
		probe["request_id"] = "mirror-" + strconv.Itoa(i)
		reply := p.ok(http.MethodPost, lampProbePath, probe)
		v := reply["heart_lamp_result"].(map[string]any)
		assert.ElementsMatch(t, []string{"day", "par", "initial_mask", "done", "solves", "milestones", "probes_used", "hints"}, slices.Collect(maps.Keys(v)))
		require.Len(t, v["hints"], 1)
		hint := v["hints"].([]any)[0]
		assert.NotContains(t, hints, hint)
		assert.Contains(t, body["taps"], int(hint.(float64)))
		hints = append(hints, hint)
		assert.Equal(t, hints, p.ok(http.MethodGet, lampPath, nil)["hints"])
		replayed := p.ok(http.MethodPost, lampProbePath, first)
		assert.Equal(t, true, replayed["replayed"])
		assert.Equal(t, hints[:1], replayed["heart_lamp_result"].(map[string]any)["hints"])
	}
	p.fails(http.MethodPost, lampProbePath, map[string]any{"request_id": "excess", "expected_day": relicUTC})
	settled := p.ok(http.MethodPost, lampSettlePath, body)
	assert.Equal(t, "steady", settled["heart_lamp_result"].(map[string]any)["tier"])
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", wendaoNow().Unix()))
		}
	})
	before := saveOf(t, p)
	require.Len(t, before.HeartLampArchive, 4)
	for range 2 {
		replay := p.ok(http.MethodPost, lampProbePath, first)
		assert.Equal(t, true, replay["replayed"])
		assert.Empty(t, replay["events"])
		assert.NotContains(t, replay, "hero")
		v := replay["heart_lamp_result"].(map[string]any)
		assert.ElementsMatch(t, []string{"day", "par", "initial_mask", "done", "solves", "milestones", "probes_used"}, slices.Collect(maps.Keys(v)))
		assert.EqualValues(t, 1, v["probes_used"])
		assert.EqualValues(t, 0, v["solves"])
		settled["replayed"] = true
		assert.Equal(t, settled, p.ok(http.MethodPost, lampSettlePath, body))
		next := wendaoNow().Add(time.Second)
		wendaoNow = func() time.Time { return next }
	}
	assert.Equal(t, before, saveOf(t, p))
	next := lampRequest(t, p)
	assert.Equal(t, "2024-01-02", next["expected_day"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, lampSettlePath, next))
	next["request_id"] = "new"
	p.ok(http.MethodPost, lampSettlePath, next)
	assert.Equal(t, 2, saveOf(t, p).HeartLamp.Solves)
	editWendao(t, p, func(s *wendao.Save) { s.HeartLampArchive[0].HeartLamp.ProbesUsed++ })
	damaged := saveOf(t, p)
	p.fails(http.MethodGet, lampPath, nil)
	p.fails(http.MethodPost, lampProbePath, first)
	assert.Equal(t, damaged, saveOf(t, p))
}

func TestWendaoHeartLampFullNoWrite(t *testing.T) {
	p := newRelicPlayer(t)
	body := lampRequest(t, p)
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Res.Herb = math.MaxInt - 17 })
	before := saveOf(t, p)
	assert.Equal(t, true, p.ok(http.MethodGet, lampPath, nil)["full"])
	limit := i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit)
	probe := maps.Clone(body)
	delete(probe, "taps")
	assert.Equal(t, limit, p.fails(http.MethodPost, lampProbePath, probe))
	for _, extra := range [][]int{nil, {0}, {4, 4}, {3, 3, 1, 1}} {
		req := maps.Clone(body)
		req["taps"] = append(extra, body["taps"].([]int)...)
		assert.Equal(t, limit, p.fails(http.MethodPost, lampSettlePath, req))
	}
	assert.Equal(t, before, saveOf(t, p))
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Res.Herb-- })
	p.ok(http.MethodPost, lampSettlePath, body)
	assert.Equal(t, math.MaxInt, saveOf(t, p).Sect.Res.Herb)
}

func TestWendaoHeartLampStrictJSONBeforeReplay(t *testing.T) {
	p := newRelicPlayer(t)
	body := lampRequest(t, p)
	p.ok(http.MethodPost, lampSettlePath, body)
	before := saveOf(t, p)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	assert.Equal(t, invalid, p.fails(http.MethodPost, lampProbePath, body))
	for key := range body {
		bad := maps.Clone(body)
		delete(bad, key)
		assert.Equal(t, invalid, p.fails(http.MethodPost, lampSettlePath, bad))
	}
	for key, values := range map[string][]any{
		"request_id":   {nil, "", "a ", "\u0000", strings.Repeat("x", 65)},
		"expected_day": {nil, "2024-02-31", "2024-1-1", false},
		"taps":         {nil, []int{}, make([]int, 16), []int{-1}, []int{9}, []any{"1"}, []any{true}, []any{nil}, 1},
		"tier":         {"supreme"}, "opt_mask": {1}, "probes_used": {0}, "TAPS": {[]int{1}},
	} {
		for _, value := range values {
			bad := maps.Clone(body)
			bad[key] = value
			assert.Equal(t, invalid, p.fails(http.MethodPost, lampSettlePath, bad))
		}
	}
	base := `{"request_id":"light","expected_day":"2024-01-01"`
	for _, path := range []string{lampProbePath, lampSettlePath} {
		for _, input := range []string{
			"", "null", "[]", "{}", base + `,"taps":[-0]}`, base + `,"taps":[1e0]}`, base + `,"taps":[0.0]}`,
			base + `,"taps":[18446744073709551616]}`, base + `,"taps":[0],"t\u0061ps":[0]}`,
			base + `,"request_id":"light"}`, base + `,"expected_\u0064ay":"2024-01-01","taps":[1]}`,
			base + `,"taps":[0]}{}`, base + "}\xff", base + "}garbage", base + `,"taps":[0]}` + strings.Repeat(" ", gameRequestMaxBytes),
		} {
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
			assert.Equal(t, false, reply["success"])
			assert.Equal(t, invalid, reply["message"])
			assert.Empty(t, reply["data"])
		}
	}
	assert.Equal(t, before, saveOf(t, p))
}
