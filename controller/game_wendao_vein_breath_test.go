package controller

import (
	"maps"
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
	veinPath       = "/api/game/wendao/vein-breath"
	veinSettlePath = veinPath + "/settle"
)

// 仅依赖公开题面求解，同时检查未结算响应的完整字段白名单。
func veinRequest(t *testing.T, p *gamePlayer, id string) map[string]any {
	t.Helper()
	resp := p.send(http.MethodGet, veinPath, nil)
	require.Contains(t, resp.Header().Get("Cache-Control"), "no-store")
	var reply map[string]any
	require.NoError(t, common.Unmarshal(resp.Body.Bytes(), &reply))
	require.Equal(t, true, reply["success"], "%v", reply["message"])
	view := reply["data"].(map[string]any)
	require.ElementsMatch(t, []string{"day", "done", "initial", "par", "solves", "milestones"}, slices.Collect(maps.Keys(view)))
	require.False(t, view["done"].(bool))
	assert.NotContains(t, resp.Body.String(), "reference_moves")
	var initial [5]int
	for i, v := range view["initial"].([]any) {
		initial[i] = int(v.(float64))
	}
	queue := [][5]int{initial}
	paths := map[[5]int][]int{initial: nil}
	for head := 0; head < len(queue); head++ {
		b := queue[head]
		if b == [5]int{1, 1, 1, 1, 1} {
			require.EqualValues(t, view["par"], len(paths[b]))
			return map[string]any{"request_id": id, "expected_day": view["day"], "moves": paths[b]}
		}
		for i := range b {
			next := b
			for j, delta := range []int{1, 1, 2} {
				next[(i+j)%5] = (next[(i+j)%5] + delta) % 3
			}
			if _, ok := paths[next]; !ok {
				paths[next] = append(slices.Clone(paths[b]), i)
				queue = append(queue, next)
			}
		}
	}
	t.Fatal("unreachable board")
	return nil
}

func TestWendaoVeinBreathConcurrentReplay(t *testing.T) {
	// R25 遗府夹具使用 WAL，时钟固定在 UTC 午夜前一秒，存档中已有九幽战报。
	p := newRelicPlayer(t)
	before := saveOf(t, p)
	body := veinRequest(t, p, "breath")
	assert.Equal(t, relicUTC, body["expected_day"])
	assert.Equal(t, before, saveOf(t, p))
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = body
	}
	original := 0
	var report, events any
	for _, reply := range concurrentWendaoRequests(t, p, veinSettlePath, 8, bodies...) {
		require.Equal(t, true, reply["success"], "%v", reply["message"])
		data := reply["data"].(map[string]any)
		assert.ElementsMatch(t, []string{"replayed", "vein_breath_result", "events"}, slices.Collect(maps.Keys(data)))
		if data["replayed"] != true {
			original++
		}
		result := data["vein_breath_result"].(map[string]any)
		if report == nil {
			report, events = result, data["events"]
			assert.Equal(t, true, result["done"])
			assert.Equal(t, "supreme", result["tier"])
			assert.Len(t, result["reference_moves"], len(body["moves"].([]int)))
			assert.NotEmpty(t, events)
			raw, err := common.Marshal(data)
			require.NoError(t, err)
			for _, hidden := range []string{"request_id", "receipts", "vein_breath_mac", "vein_breath_archive", `"head"`, `"seed"`} {
				assert.NotContains(t, string(raw), hidden)
			}
		}
		assert.Equal(t, report, result)
		assert.Equal(t, events, data["events"])
	}
	assert.Equal(t, 1, original)
	assert.Equal(t, report, p.ok(http.MethodGet, veinPath, nil))
	after := saveOf(t, p)
	require.Len(t, after.Receipts, 1)
	assert.Equal(t, 1, after.VeinBreath.Solves)
	assert.Equal(t, before.Sect.Res.Stone+48, after.Sect.Res.Stone)
	assert.Equal(t, before.Hero.Exp+36, after.Hero.Exp)
	assert.Equal(t, before.Sect.Pills[wendao.PillQi]+1, after.Sect.Pills[wendao.PillQi])
	assert.Equal(t, before.Sect.Rng, after.Sect.Rng)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoVeinBreathConcurrentConflict(t *testing.T) {
	p := newRelicPlayer(t)
	body := veinRequest(t, p, "race")
	before := saveOf(t, p)
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = maps.Clone(body)
		if i%2 == 1 {
			bodies[i]["moves"] = append([]int{1, 1, 1}, body["moves"].([]int)...)
		}
	}
	conflict := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	replies := concurrentWendaoRequests(t, p, veinSettlePath, 8, bodies...)
	view := p.ok(http.MethodGet, veinPath, nil)
	require.Contains(t, []string{"supreme", "fine"}, view["tier"])
	original := 0
	for i, r := range replies {
		if (view["tier"] == "supreme") != (i%2 == 0) {
			assert.Equal(t, false, r["success"])
			assert.Equal(t, conflict, r["message"])
			assert.Empty(t, r["data"])
			continue
		}
		require.Equal(t, true, r["success"])
		data := r["data"].(map[string]any)
		if data["replayed"] != true {
			original++
		}
		assert.Equal(t, view, data["vein_breath_result"])
	}
	assert.Equal(t, 1, original)
	after := saveOf(t, p)
	require.Len(t, after.Receipts, 1)
	assert.Equal(t, before.Sect.Res.Stone+after.Receipts[0].VeinBreath.Reward.Stone, after.Sect.Res.Stone)
}

func TestWendaoVeinBreathConcurrentDistinctIDs(t *testing.T) {
	p := newRelicPlayer(t)
	body := veinRequest(t, p, "plain")
	body["moves"] = append([]int{0, 0, 0, 4, 4, 4}, body["moves"].([]int)...)
	before := saveOf(t, p)
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = maps.Clone(body)
		bodies[i]["request_id"] = "plain-" + strconv.Itoa(i)
	}
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	var winner any
	for i, reply := range concurrentWendaoRequests(t, p, veinSettlePath, 8, bodies...) {
		if reply["success"] != true {
			assert.Equal(t, stale, reply["message"])
			assert.Empty(t, reply["data"])
			continue
		}
		require.Nil(t, winner)
		winner = bodies[i]["request_id"]
		data := reply["data"].(map[string]any)
		assert.Equal(t, false, data["replayed"])
		assert.Equal(t, "plain", data["vein_breath_result"].(map[string]any)["tier"])
	}
	require.NotNil(t, winner)
	after := saveOf(t, p)
	require.Len(t, after.Receipts, 1)
	assert.Equal(t, winner, after.Receipts[0].Id)
	assert.Equal(t, before.Sect.Res.Stone+16, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Pills[wendao.PillQi]+1, after.Sect.Pills[wendao.PillQi])
	assert.Equal(t, before.Hero.Exp+12, after.Hero.Exp)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, p.balance())
}

func TestWendaoVeinBreathConcurrentMidnight(t *testing.T) {
	p := newRelicPlayer(t)
	old := veinRequest(t, p, "yesterday")
	report := p.ok(http.MethodPost, veinSettlePath, old)
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", wendaoNow().Unix()))
		}
	})
	before := saveOf(t, p)
	require.Len(t, before.VeinBreathArchive, 1)
	next := wendaoNow().Add(time.Second)
	wendaoNow = func() time.Time { return next }
	current := veinRequest(t, p, "today")
	require.Equal(t, "2024-01-02", current["expected_day"])
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	late := maps.Clone(old)
	late["request_id"] = "late"
	assert.Equal(t, stale, p.fails(http.MethodPost, veinSettlePath, late))
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = old
		if i%2 == 0 {
			bodies[i] = maps.Clone(current)
			bodies[i]["request_id"] = "today-" + strconv.Itoa(i)
		}
	}
	var today any
	report["replayed"] = true
	for i, r := range concurrentWendaoRequests(t, p, veinSettlePath, 8, bodies...) {
		if i%2 == 1 {
			require.Equal(t, true, r["success"])
			assert.Equal(t, report, r["data"])
			continue
		}
		if r["success"] != true {
			assert.Equal(t, stale, r["message"])
			assert.Empty(t, r["data"])
			continue
		}
		require.Nil(t, today)
		today = r["data"].(map[string]any)["vein_breath_result"]
	}
	require.NotNil(t, today)
	assert.Equal(t, today, p.ok(http.MethodGet, veinPath, nil))
	after := saveOf(t, p)
	assert.Equal(t, 2, after.VeinBreath.Solves)
	assert.Equal(t, before.Sect.Res.Stone+48, after.Sect.Res.Stone)
	assert.Equal(t, before.VeinBreathArchive, after.VeinBreathArchive)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Zero(t, p.balance())
	editWendao(t, p, func(s *wendao.Save) { s.VeinBreathArchive[0].VeinBreath.Reward.Exp-- })
	damaged := saveOf(t, p)
	assert.Equal(t, stale, p.fails(http.MethodPost, veinSettlePath, old))
	assert.Equal(t, stale, p.fails(http.MethodGet, veinPath, nil))
	assert.Equal(t, damaged, saveOf(t, p))
}

func TestWendaoVeinBreathFullStock(t *testing.T) {
	p := newRelicPlayer(t)
	body := veinRequest(t, p, "retry")
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	bad := maps.Clone(body)
	bad["moves"] = []int{2}
	assert.Equal(t, invalid, p.fails(http.MethodPost, veinSettlePath, bad))
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Pills[wendao.PillQi] = wendao.MaxItemStack })
	before := saveOf(t, p)
	view := p.ok(http.MethodGet, veinPath, nil)
	assert.Equal(t, true, view["full"])
	assert.NotContains(t, view, "reference_moves")
	limit := i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit)
	for _, req := range []map[string]any{bad, body} {
		reply := p.call(http.MethodPost, veinSettlePath, req)
		assert.Equal(t, false, reply["success"])
		assert.Equal(t, limit, reply["message"])
		assert.Empty(t, reply["data"])
	}
	assert.Nil(t, saveOf(t, p).Receipt("retry"))
	assert.Equal(t, before, saveOf(t, p))
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Pills[wendao.PillQi]-- })
	assert.Equal(t, false, p.ok(http.MethodPost, veinSettlePath, body)["replayed"])
	assert.Equal(t, wendao.MaxItemStack, saveOf(t, p).Sect.Pills[wendao.PillQi])
}

func TestWendaoVeinBreathStrictJSONBeforeReplay(t *testing.T) {
	p := newRelicPlayer(t)
	body := veinRequest(t, p, "strict")
	p.ok(http.MethodPost, veinSettlePath, body)
	before := saveOf(t, p)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for name, values := range map[string][]any{
		"request_id":      {nil, "", "bad ", "\u0000", strings.Repeat("字", 22)},
		"expected_day":    {nil, "", "2024-1-1", "2024-02-30"},
		"moves":           {nil, []int{}, []int{-1}, []int{5}, make([]int, 11), 1, []any{false}, []any{"1"}, []any{1.5}},
		"reference_moves": {nil, []int{1}}, "tier": {"supreme"},
	} {
		for _, value := range values {
			bad := maps.Clone(body)
			bad[name] = value
			assert.Equal(t, invalid, p.fails(http.MethodPost, veinSettlePath, bad))
		}
	}
	for key := range body {
		bad := maps.Clone(body)
		delete(bad, key)
		assert.Equal(t, invalid, p.fails(http.MethodPost, veinSettlePath, bad))
	}
	base := `{"request_id":"strict","expected_day":"2024-01-01","moves":`
	moves, err := common.Marshal(body["moves"])
	require.NoError(t, err)
	valid := string(moves)
	inputs := []string{"", "null", "[]", "{}", "false", "1", `"moves"`, base + "[0]}\n{}"}
	for _, suffix := range []string{
		`[-0]}`, `[0.0]}`, `[1e0]}`, `[null,1]}`, `[18446744073709551616]}`, `[0],"MOVES":[0]}`,
		valid + `,"expected_\u0064ay":"2024-01-01"}`, valid + `,"request_id":"strict"}`, valid + `,"m\u006fves":[1]}`,
		valid + `,"moves":` + valid + "}", valid + "}garbage", valid + "}{}", valid + "}null", valid + "}\xff", valid + "}\x00", valid + "}" + strings.Repeat(" ", gameRequestMaxBytes),
	} {
		inputs = append(inputs, base+suffix)
	}
	for _, input := range inputs {
		req := httptest.NewRequest(http.MethodPost, veinSettlePath, strings.NewReader(input))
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
	assert.Equal(t, before, saveOf(t, p))
}
