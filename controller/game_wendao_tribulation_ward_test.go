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
	wardPath       = "/api/game/wendao/tribulation-ward"
	wardSettlePath = wardPath + "/settle"
)

func TestWendaoTribulationWardWALConcurrentReplay(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	before := saveOf(t, p)
	resp := p.send(http.MethodGet, wardPath, nil)
	require.Contains(t, resp.Header().Get("Cache-Control"), "no-store")
	view := p.ok(http.MethodGet, wardPath, nil)
	fields := []string{"day", "done", "par", "initial", "solves", "milestones"}
	assert.ElementsMatch(t, fields, slices.Collect(maps.Keys(view)))
	require.Equal(t, relicUTC, view["day"])
	assert.Equal(t, before, saveOf(t, p))
	body := map[string]any{"request_id": "ward", "expected_day": relicUTC, "moves": []int{}}
	var first map[string]any
	writes := 0
	for _, reply := range concurrentWendaoRequests(t, p, wardSettlePath, 8, body, body, body, body, body, body, body, body) {
		require.Equal(t, true, reply["success"], "%v", reply["message"])
		data := reply["data"].(map[string]any)
		assert.ElementsMatch(t, []string{"tribulation_ward_result", "events", "replayed"}, slices.Collect(maps.Keys(data)))
		if data["replayed"] == false {
			writes++
		}
		data["replayed"] = true
		if first == nil {
			first = data
		}
		assert.Equal(t, first, data)
	}
	require.Equal(t, 1, writes)
	result := first["tribulation_ward_result"].(map[string]any)
	assert.ElementsMatch(t, append(fields, "steps", "tier", "reward", "final"), slices.Collect(maps.Keys(result)))
	assert.Equal(t, result, p.ok(http.MethodGet, wardPath, nil))
	assert.Equal(t, view["initial"], result["final"])
	assert.Equal(t, float64(0), result["steps"])
	assert.Equal(t, "steady", result["tier"])
	assert.Equal(t, map[string]any{"stone": float64(12), "ore": float64(6), "exp": float64(10)}, result["reward"])
	after := saveOf(t, p)
	require.Len(t, after.Receipts, 1)
	assert.Equal(t, 1, after.TribulationWard.Solves)
	assert.Equal(t, before.Sect.Res.Stone+12, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Ore+6, after.Sect.Res.Ore)
	assert.Equal(t, before.Hero.Exp+10, after.Hero.Exp)
	assert.Equal(t, before.Sect.Rng, after.Sect.Rng)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoTribulationWardWALDistinctIDsAndMidnight(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = map[string]any{"expected_day": relicUTC, "moves": make([]int, 16), "request_id": "ward" + strconv.Itoa(i)}
	}
	var winner, report map[string]any
	for i, reply := range concurrentWendaoRequests(t, p, wardSettlePath, 8, bodies...) {
		if reply["success"] != true {
			assert.Equal(t, stale, reply["message"])
			assert.Empty(t, reply["data"])
			continue
		}
		require.Nil(t, winner)
		winner, report = bodies[i], reply["data"].(map[string]any)
		assert.Equal(t, false, report["replayed"])
	}
	require.NotNil(t, winner)
	require.Len(t, saveOf(t, p).Receipts, 1)
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("other"+strconv.Itoa(i), "other", wendaoNow().Unix()))
		}
	})
	old := saveOf(t, p)
	require.Len(t, old.TribulationWardArchive, 1)
	next := wendaoNow().Add(time.Second)
	wendaoNow = func() time.Time { return next }
	day := p.ok(http.MethodGet, wardPath, nil)
	assert.Equal(t, "2024-01-02", day["day"])
	assert.Equal(t, false, day["done"])
	assert.Equal(t, report["tribulation_ward_result"], day["history"])
	report["replayed"] = true
	assert.Equal(t, report, p.ok(http.MethodPost, wardSettlePath, winner))
	late := maps.Clone(winner)
	late["request_id"] = "late"
	assert.Equal(t, stale, p.fails(http.MethodPost, wardSettlePath, late))
	late["expected_day"] = "2024-01-03"
	assert.Equal(t, stale, p.fails(http.MethodPost, wardSettlePath, late))
	late["expected_day"] = day["day"]
	late["request_id"] = winner["request_id"]
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, wardSettlePath, late))
	assert.Equal(t, old, saveOf(t, p))
	late["request_id"] = "late"
	assert.Equal(t, false, p.ok(http.MethodPost, wardSettlePath, late)["replayed"])
	assert.Equal(t, 2, saveOf(t, p).TribulationWard.Solves)
	assert.Equal(t, report, p.ok(http.MethodPost, wardSettlePath, winner))
	editWendao(t, p, func(s *wendao.Save) { s.TribulationWardArchive[0].At++ })
	assert.Equal(t, stale, p.fails(http.MethodGet, wardPath, nil))
	assert.Equal(t, stale, p.fails(http.MethodPost, wardSettlePath, winner))
}

func TestWendaoTribulationWardFullBeforeSettlement(t *testing.T) {
	p := newRelicPlayer(t)
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Res.Ore = math.MaxInt - 17 })
	var before, after model.GameSave
	require.NoError(t, p.env.db.First(&before, "user_id = ? AND game = ?", p.user.Id, wendao.SaveKey).Error)
	assert.Equal(t, true, p.ok(http.MethodGet, wardPath, nil)["full"])
	body := map[string]any{"request_id": "retry", "expected_day": relicUTC, "moves": []int{}}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), p.fails(http.MethodPost, wardSettlePath, body))
	require.NoError(t, p.env.db.First(&after, "user_id = ? AND game = ?", p.user.Id, wendao.SaveKey).Error)
	assert.Equal(t, before, after)
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Res.Ore-- })
	assert.Equal(t, false, p.ok(http.MethodPost, wardSettlePath, body)["replayed"])
}

func TestWendaoTribulationWardStrictJSONBeforeReplay(t *testing.T) {
	p := newRelicPlayer(t)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	body := map[string]any{"expected_day": relicUTC, "moves": []int{0, 1, 2, 3}, "request_id": "strict"}
	p.ok(http.MethodPost, wardSettlePath, body)
	before := saveOf(t, p)
	base := `{"expected_day":"2024-01-01","request_id":"strict","moves":`
	valid := base + `[0,1,2,3]}`
	inputs := []string{"", "null", "[]", "{}", "false", valid + "\n{}", valid + "\x00", valid + "\xff", valid + "x", valid + strings.Repeat(" ", gameRequestMaxBytes)}
	for _, moves := range []string{`null`, `1`, `{}`, `[0,1,2,3,0,1,2,3,0,1,2,3,0,1,2,3,0]`, `[4]`, `[0,1,2,5]`, `[-1,1,2,3]`, `[-0,1,2,3]`, `[0.0,1,2,3]`, `[0e0,1,2,3]`, `[null,1,2,3]`, `[false,1,2,3]`, `["0",1,2,3]`, `[18446744073709551616,1,2,3]`} {
		inputs = append(inputs, base+moves+"}")
	}
	for _, extra := range []string{`"moves":[0,1,2,3]`, `"m\u006fves":[0,1,2,3]`, `"expected_day":"2024-01-01"`, `"request_id":"strict"`, `"settle":true`, `"secret":null`, `"tier":"supreme"`, `"user_id":1`} {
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

	for i, input := range inputs {
		req := httptest.NewRequest(http.MethodPost, wardSettlePath, strings.NewReader(input))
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
	assert.Equal(t, before, saveOf(t, p))
}

func TestWendaoTribulationWardPrivateSaveErrors(t *testing.T) {
	p := newRelicPlayer(t)
	// 损坏的存档会产生带有私有字段路径或原始字符的解码错误。
	raw := `{"schema":23,"tribulation_ward":{"head":X}}`
	require.NoError(t, p.env.db.Model(&model.GameSave{}).
		Where("user_id = ? AND game = ?", p.user.Id, wendao.SaveKey).Update("data", raw).Error)
	body := map[string]any{"request_id": "read-error", "expected_day": relicUTC, "moves": []int{0, 1, 2, 3}}
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, wardPath}, {http.MethodPost, wardSettlePath},
	} {
		reply := p.call(route.method, route.path, body)
		assert.Equal(t, map[string]any{
			"success": false, "message": i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState),
		}, reply)
	}
	saved, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, raw, saved)
}

func TestWendaoTribulationWardDisabled(t *testing.T) {
	require.NoError(t, i18n.Init())
	settings := sectSettings()
	settings.Wendao.Enabled = false
	p := newGameTestEnv(t, settings).player(0, gameTestIpA)
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, wardPath}, {http.MethodPost, wardSettlePath},
	} {
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGamePlayDisabled), p.fails(route.method, route.path, nil))
	}
}
