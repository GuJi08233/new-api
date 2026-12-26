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
	graftPath       = "/api/game/wendao/spirit-graft"
	graftSettlePath = graftPath + "/settle"
)

// 仅依赖公开题面求解，同时检查未结算响应的完整字段白名单。
func graftRequest(t *testing.T, p *gamePlayer, id string) map[string]any {
	t.Helper()
	resp := p.send(http.MethodGet, graftPath, nil)
	require.Contains(t, resp.Header().Get("Cache-Control"), "no-store")
	var reply map[string]any
	require.NoError(t, common.Unmarshal(resp.Body.Bytes(), &reply))
	require.Equal(t, true, reply["success"], "%v", reply["message"])
	view := reply["data"].(map[string]any)
	require.ElementsMatch(t, []string{"day", "done", "initial", "par", "solves", "milestones"}, slices.Collect(maps.Keys(view)))
	require.False(t, view["done"].(bool))
	assert.NotContains(t, resp.Body.String(), "reference_moves")
	var initial [9]int
	require.Len(t, view["initial"], 9)
	for i, v := range view["initial"].([]any) {
		initial[i] = int(v.(float64))
		require.True(t, initial[i] > 0 && initial[i] < 15)
	}
	par := int(view["par"].(float64))
	moves := solveGraft(initial, 0, par, nil)
	require.NotEmpty(t, moves)
	require.Len(t, moves, par)
	return map[string]any{"request_id": id, "expected_day": view["day"], "moves": moves}
}

// 只用 GET 的公开位掩码逐格试转，遇到不匹配的接缝立即回溯。
func solveGraft(board [9]int, cell, par int, moves []int) []int {
	if cell == 9 {
		reached := map[int]bool{7: true}
		for range board {
			for i, m := range board {
				if !reached[i] {
					continue
				}
				for bit, d := range [...]int{-3, 1, 3, -1} {
					if j := i + d; m&(1<<bit) != 0 && j >= 0 && j < 9 {
						reached[j] = true
					}
				}
			}
		}
		if len(reached) == 9 {
			return moves
		}
		return nil
	}
	for turns := 0; turns < 4 && len(moves) <= par; turns++ {
		m := board[cell]
		if (m&1 != 0) == (cell < 3 || board[cell-3]&4 != 0) &&
			(m&8 != 0) == (cell%3 != 0 && board[cell-1]&2 != 0) &&
			(cell%3 != 2 || m&2 == 0) && (cell < 6 || (m&4 != 0) == (cell == 7)) {
			if result := solveGraft(board, cell+1, par, moves); result != nil {
				return result
			}
		}
		board[cell] = m * 2 % 15
		moves = append(moves, cell)
	}
	return nil
}

func TestWendaoSpiritGraftConcurrentReplay(t *testing.T) {
	// R25 遗府夹具使用 WAL，时钟固定在 UTC 午夜前一秒，存档中已有九幽战报。
	p := newRelicPlayer(t)
	before := saveOf(t, p)
	body := graftRequest(t, p, "graft")
	assert.Equal(t, relicUTC, body["expected_day"])
	assert.Equal(t, before, saveOf(t, p))
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = body
	}
	original := 0
	var report, events any
	for _, reply := range concurrentWendaoRequests(t, p, graftSettlePath, 8, bodies...) {
		require.Equal(t, true, reply["success"], "%v", reply["message"])
		data := reply["data"].(map[string]any)
		assert.ElementsMatch(t, []string{"replayed", "spirit_graft_result", "events"}, slices.Collect(maps.Keys(data)))
		if data["replayed"] != true {
			original++
		}
		result := data["spirit_graft_result"].(map[string]any)
		if report == nil {
			report, events = result, data["events"]
			assert.Equal(t, true, result["done"])
			assert.Equal(t, "supreme", result["tier"])
			assert.Len(t, result["reference_moves"], len(body["moves"].([]int)))
			assert.NotEmpty(t, events)
			raw, err := common.Marshal(data)
			require.NoError(t, err)
			for _, hidden := range []string{"request_id", "receipts", "spirit_graft_mac", "spirit_graft_archive", `"head"`, `"seed"`} {
				assert.NotContains(t, string(raw), hidden)
			}
		}
		assert.Equal(t, report, result)
		assert.Equal(t, events, data["events"])
	}
	assert.Equal(t, 1, original)
	assert.Equal(t, report, p.ok(http.MethodGet, graftPath, nil))
	after := saveOf(t, p)
	require.Len(t, after.Receipts, 1)
	assert.Equal(t, 1, after.SpiritGraft.Solves)
	assert.Equal(t, before.Sect.Res.Stone+36, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Herb+18, after.Sect.Res.Herb)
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

func TestWendaoSpiritGraftConcurrentConflict(t *testing.T) {
	p := newRelicPlayer(t)
	body := graftRequest(t, p, "race")
	before := saveOf(t, p)
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = maps.Clone(body)
		if i%2 == 1 {
			bodies[i]["moves"] = append([]int{1, 1, 1, 1}, body["moves"].([]int)...)
		}
	}
	conflict := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused)
	replies := concurrentWendaoRequests(t, p, graftSettlePath, 8, bodies...)
	view := p.ok(http.MethodGet, graftPath, nil)
	require.Contains(t, []string{"supreme", "plain"}, view["tier"])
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
		assert.Equal(t, view, data["spirit_graft_result"])
	}
	assert.Equal(t, 1, original)
	after := saveOf(t, p)
	require.Len(t, after.Receipts, 1)
	assert.Equal(t, before.Sect.Res.Stone+after.Receipts[0].SpiritGraft.Reward.Stone, after.Sect.Res.Stone)
}

func TestWendaoSpiritGraftConcurrentDistinctIDs(t *testing.T) {
	p := newRelicPlayer(t)
	body := graftRequest(t, p, "fine")
	initial := p.ok(http.MethodGet, graftPath, nil)["initial"].([]any)
	straight := slices.IndexFunc(initial, func(n any) bool { return n == float64(5) || n == float64(10) })
	require.NotEqual(t, -1, straight)
	body["moves"] = append([]int{straight, straight}, body["moves"].([]int)...)
	before := saveOf(t, p)
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = maps.Clone(body)
		bodies[i]["request_id"] = "fine-" + strconv.Itoa(i)
	}
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	var winner any
	for i, reply := range concurrentWendaoRequests(t, p, graftSettlePath, 8, bodies...) {
		if reply["success"] != true {
			assert.Equal(t, stale, reply["message"])
			assert.Empty(t, reply["data"])
			continue
		}
		require.Nil(t, winner)
		winner = bodies[i]["request_id"]
		data := reply["data"].(map[string]any)
		assert.Equal(t, false, data["replayed"])
		assert.Equal(t, "fine", data["spirit_graft_result"].(map[string]any)["tier"])
	}
	require.NotNil(t, winner)
	after := saveOf(t, p)
	require.Len(t, after.Receipts, 1)
	assert.Equal(t, winner, after.Receipts[0].Id)
	assert.Equal(t, before.Sect.Res.Stone+24, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Pills[wendao.PillQi]+1, after.Sect.Pills[wendao.PillQi])
	assert.Equal(t, before.Sect.Res.Herb+12, after.Sect.Res.Herb)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, p.balance())
}

func TestWendaoSpiritGraftConcurrentMidnight(t *testing.T) {
	p := newRelicPlayer(t)
	old := graftRequest(t, p, "yesterday")
	report := p.ok(http.MethodPost, graftSettlePath, old)
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", wendaoNow().Unix()))
		}
	})
	before := saveOf(t, p)
	require.Len(t, before.SpiritGraftArchive, 1)
	next := wendaoNow().Add(time.Second)
	wendaoNow = func() time.Time { return next }
	current := graftRequest(t, p, "today")
	require.Equal(t, "2024-01-02", current["expected_day"])
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	late := maps.Clone(old)
	late["request_id"] = "late"
	assert.Equal(t, stale, p.fails(http.MethodPost, graftSettlePath, late))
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
	for i, r := range concurrentWendaoRequests(t, p, graftSettlePath, 8, bodies...) {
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
		today = r["data"].(map[string]any)["spirit_graft_result"]
	}
	require.NotNil(t, today)
	assert.Equal(t, today, p.ok(http.MethodGet, graftPath, nil))
	after := saveOf(t, p)
	assert.Equal(t, 2, after.SpiritGraft.Solves)
	assert.Equal(t, before.Sect.Res.Stone+36, after.Sect.Res.Stone)
	assert.Equal(t, before.SpiritGraftArchive, after.SpiritGraftArchive)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Zero(t, p.balance())
	editWendao(t, p, func(s *wendao.Save) { s.SpiritGraftArchive[0].SpiritGraft.Reward.Herb-- })
	damaged := saveOf(t, p)
	assert.Equal(t, stale, p.fails(http.MethodPost, graftSettlePath, old))
	assert.Equal(t, stale, p.fails(http.MethodGet, graftPath, nil))
	assert.Equal(t, damaged, saveOf(t, p))
}

func TestWendaoSpiritGraftFullStock(t *testing.T) {
	p := newRelicPlayer(t)
	body := graftRequest(t, p, "retry")
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	bad := maps.Clone(body)
	bad["moves"] = []int{2}
	assert.Equal(t, invalid, p.fails(http.MethodPost, graftSettlePath, bad))
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Pills[wendao.PillQi] = wendao.MaxItemStack })
	before := saveOf(t, p)
	view := p.ok(http.MethodGet, graftPath, nil)
	assert.Equal(t, true, view["full"])
	assert.ElementsMatch(t, []string{"day", "done", "initial", "par", "solves", "milestones", "full"}, slices.Collect(maps.Keys(view)))
	limit := i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit)
	straight := slices.IndexFunc(view["initial"].([]any), func(n any) bool { return n == float64(5) || n == float64(10) })
	require.NotEqual(t, -1, straight)
	fine, plain := maps.Clone(body), maps.Clone(body)
	fine["moves"] = append([]int{straight, straight}, body["moves"].([]int)...)
	plain["moves"] = append([]int{0, 0, 0, 0}, body["moves"].([]int)...)
	for _, reply := range concurrentWendaoRequests(t, p, graftSettlePath, 8, bad, body, fine, plain, bad, body, fine, plain) {
		assert.Equal(t, false, reply["success"])
		assert.Equal(t, limit, reply["message"])
		assert.Empty(t, reply["data"])
	}
	assert.Nil(t, saveOf(t, p).Receipt("retry"))
	assert.Equal(t, before, saveOf(t, p))
	editWendao(t, p, func(s *wendao.Save) { s.Sect.Pills[wendao.PillQi]-- })
	assert.Equal(t, false, p.ok(http.MethodPost, graftSettlePath, body)["replayed"])
	assert.Equal(t, wendao.MaxItemStack, saveOf(t, p).Sect.Pills[wendao.PillQi])
}

func TestWendaoSpiritGraftStrictJSONBeforeReplay(t *testing.T) {
	p := newRelicPlayer(t)
	body := graftRequest(t, p, "strict")
	p.ok(http.MethodPost, graftSettlePath, body)
	before := saveOf(t, p)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	for name, values := range map[string][]any{
		"request_id":      {nil, "", "bad ", "\u0000", strings.Repeat("字", 22)},
		"expected_day":    {nil, "", "2024-1-1", "2024-02-30"},
		"moves":           {nil, []int{}, []int{-1}, []int{9}, make([]int, 25), 1, []any{false}, []any{"1"}, []any{1.5}},
		"reference_moves": {nil, []int{1}}, "tier": {"supreme"},
	} {
		for _, value := range values {
			bad := maps.Clone(body)
			bad[name] = value
			assert.Equal(t, invalid, p.fails(http.MethodPost, graftSettlePath, bad))
		}
	}
	for key := range body {
		bad := maps.Clone(body)
		delete(bad, key)
		assert.Equal(t, invalid, p.fails(http.MethodPost, graftSettlePath, bad))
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
		req := httptest.NewRequest(http.MethodPost, graftSettlePath, strings.NewReader(input))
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
