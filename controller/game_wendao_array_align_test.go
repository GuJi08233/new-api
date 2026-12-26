package controller

import (
	"bytes"
	"math"
	"net/http"
	"net/http/httptest"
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
	arrayAlignPath      = "/api/game/wendao/array-align"
	arrayAlignSolvePath = arrayAlignPath + "/solve"
)

var arrayAlignDeltas = [3][3]int{{1, 1, 0}, {0, 1, 1}, {1, 0, 2}}

type arrayAlignNode struct {
	state [3]int
	moves []map[string]any
}

func arrayAlignSolution(initial [3]int, steps int) []map[string]any {
	queue := []arrayAlignNode{{state: initial}}
	seen := map[[4]int]bool{{initial[0], initial[1], initial[2], 0}: true}
	for head := 0; head < len(queue); head++ {
		node := queue[head]
		if len(node.moves) == steps {
			if node.state == [3]int{} {
				return node.moves
			}
			continue
		}
		for lever, delta := range arrayAlignDeltas {
			for _, dir := range []int{-1, 1} {
				next := node.state
				for ring, amount := range delta {
					next[ring] = (next[ring] + dir*amount + 8) % 8
				}
				key := [4]int{next[0], next[1], next[2], len(node.moves) + 1}
				if seen[key] {
					continue
				}
				seen[key] = true
				moves := append([]map[string]any(nil), node.moves...)
				moves = append(moves, map[string]any{"lever": lever, "dir": dir})
				queue = append(queue, arrayAlignNode{state: next, moves: moves})
			}
		}
	}
	return nil
}

func arrayAlignViewAndMoves(t *testing.T, p *gamePlayer) (map[string]any, []map[string]any) {
	t.Helper()
	view := p.ok(http.MethodGet, arrayAlignPath, nil)
	initialRaw, ok := view["initial"].([]any)
	require.True(t, ok)
	require.Len(t, initialRaw, 3)
	initial := [3]int{int(initialRaw[0].(float64)), int(initialRaw[1].(float64)), int(initialRaw[2].(float64))}
	par := int(view["par"].(float64))
	moves := arrayAlignSolution(initial, par)
	require.Len(t, moves, par)
	return view, moves
}

func rawArrayAlignRequest(t *testing.T, p *gamePlayer, raw string) map[string]any {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, arrayAlignSolvePath, bytes.NewBufferString(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("New-Api-User", strconv.Itoa(p.user.Id))
	for _, cookie := range p.cookies {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	p.env.router.ServeHTTP(rec, req)
	var reply map[string]any
	require.NoError(t, common.Unmarshal(rec.Body.Bytes(), &reply), rec.Body.String())
	return reply
}

func TestWendaoArrayAlignWALConcurrentReplayAndIsolation(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	before := saveOf(t, p)
	view, moves := arrayAlignViewAndMoves(t, p)
	assert.Equal(t, relicUTC, view["day"])
	assert.Equal(t, before, saveOf(t, p), "GET must not write the save")
	body := map[string]any{"request_id": "array-same", "expected_day": relicUTC, "moves": moves}
	responses := concurrentWendaoRequests(t, p, arrayAlignSolvePath, 8, body, body, body, body, body, body, body, body)
	original, replayed := 0, 0
	var first map[string]any
	for _, reply := range responses {
		require.Equal(t, true, reply["success"], "%v", reply["message"])
		data := reply["data"].(map[string]any)
		if data["replayed"] == true {
			replayed++
		} else {
			original++
		}
		if first == nil {
			first = data
		}
		assert.Equal(t, first["array_align_result"], data["array_align_result"])
		assert.Equal(t, first["events"], data["events"])
	}
	assert.Equal(t, 1, original)
	assert.Equal(t, 7, replayed)
	// Both POST routes share the same lock and idempotency scope.
	retry := p.ok(http.MethodPost, arrayAlignPath, body)
	assert.Equal(t, true, retry["replayed"])
	assert.Equal(t, first["array_align_result"], retry["array_align_result"])
	result := first["array_align_result"].(map[string]any)
	assert.Equal(t, "supreme", result["tier"])
	assert.Equal(t, true, result["done"])
	assert.Equal(t, view["initial"], result["initial"])
	after := saveOf(t, p)
	require.Len(t, after.Receipts, 1)
	assert.Equal(t, 1, after.ArrayAlign.Solves)
	assert.Equal(t, before.Sect.Res.Stone+36, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Rep+12, after.Sect.Res.Rep)
	assert.Equal(t, before.Hero.Exp+30, after.Hero.Exp)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)

	changed := map[string]any{"request_id": "array-same", "expected_day": relicUTC, "moves": moves[:len(moves)-1]}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, arrayAlignSolvePath, changed))
}

func TestWendaoArrayAlignStrictJSONAndExpectedDay(t *testing.T) {
	p := newRelicPlayer(t)
	view, moves := arrayAlignViewAndMoves(t, p)
	before := saveOf(t, p)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	const prefix = `{"request_id":"strict-array","expected_day":"2024-01-01","moves":`
	const move = `{"lever":0,"dir":1}`
	const valid = prefix + "[" + move + "]}"
	for _, raw := range []string{
		"null", valid + "\n{}", valid + "x", valid + strings.Repeat(" ", gameRequestMaxBytes),
		strings.Replace(valid, `"moves"`, `"extra":1,"moves"`, 1),
		strings.Replace(valid, `"moves"`, `"Moves"`, 1),
		strings.Replace(valid, `"request_id"`, `"request_id":"strict-array","request_id"`, 1),
		strings.Replace(valid, `"2024-01-01"`, `"2024-02-30"`, 1),
		strings.Replace(valid, `"strict-array"`, `null`, 1),
		strings.Replace(valid, `"2024-01-01"`, `null`, 1),
		prefix + "null}", prefix + "[]}", prefix + "[null]}",
		prefix + "[" + strings.Repeat(move+",", 10) + move + "]}",
		prefix + `[{"dir":1}]}`, prefix + `[{"lever":0}]}`,
		prefix + `[{"lever":0,"dir":1,"note":null}]}`,
		prefix + `[{"lever":0,"le\u0076er":1,"dir":1}]}`,
		prefix + `[{"lever":0,"dir":1,"dir":-1}]}`,
		prefix + `[{"lever":0,"dir":null}]}`,
		prefix + `[{"lever":null,"dir":1}]}`,
		prefix + `[{"lever":-0,"dir":1}]}`,
		prefix + `[{"lever":0.0,"dir":1}]}`,
		prefix + `[{"lever":0,"dir":1e0}]}`,
		prefix + `[{"lever":3,"dir":1}]}`,
		prefix + `[{"lever":0,"dir":0}]}`,
	} {
		reply := rawArrayAlignRequest(t, p, raw)
		assert.Equal(t, false, reply["success"])
		assert.Equal(t, invalid, reply["message"], "input %.150s", raw)
		assert.Empty(t, reply["data"])
	}
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	for _, day := range []string{"2023-12-31", "2024-01-02"} {
		assert.Equal(t, stale, p.fails(http.MethodPost, arrayAlignSolvePath, map[string]any{"request_id": "strict-array", "expected_day": day, "moves": moves}))
	}
	assert.Equal(t, stale, p.fails(http.MethodPost, arrayAlignSolvePath, map[string]any{"request_id": "strict-array", "expected_day": view["day"], "moves": moves[:len(moves)-1]}))
	assert.Equal(t, before, saveOf(t, p))
}

func TestWendaoArrayAlignWALDistinctRequestsAwardOnce(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	before := saveOf(t, p)
	view, moves := arrayAlignViewAndMoves(t, p)
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = map[string]any{"request_id": "array-" + strconv.Itoa(i), "expected_day": view["day"], "moves": moves}
	}
	wins := 0
	for _, reply := range concurrentWendaoRequests(t, p, arrayAlignSolvePath, len(bodies), bodies...) {
		if reply["success"] == true {
			wins++
			assert.Equal(t, false, reply["data"].(map[string]any)["replayed"])
		} else {
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
		}
	}
	require.Equal(t, 1, wins)
	after := saveOf(t, p)
	require.Len(t, after.Receipts, 1)
	assert.Equal(t, before.Sect.Res.Stone+36, after.Sect.Res.Stone)
	assert.Equal(t, before.Sect.Res.Rep+12, after.Sect.Res.Rep)
	assert.Equal(t, before.Hero.Exp+30, after.Hero.Exp)
}

func TestWendaoArrayAlignKeyRotationAndArchive(t *testing.T) {
	p := newRelicPlayer(t)
	oldSecret := common.CryptoSecret
	t.Cleanup(func() { common.CryptoSecret = oldSecret })
	common.CryptoSecret = "array-align-old-key"
	t.Setenv("WENDAO_ARRAY_ALIGN_PREVIOUS_KEYS", "")
	view, moves := arrayAlignViewAndMoves(t, p)
	p.ok(http.MethodPost, arrayAlignSolvePath, map[string]any{"request_id": "rotate", "expected_day": view["day"], "moves": moves})
	common.CryptoSecret = "array-align-new-key"
	t.Setenv("WENDAO_ARRAY_ALIGN_PREVIOUS_KEYS", "array-align-old-key")
	assert.Equal(t, view["day"], p.ok(http.MethodGet, arrayAlignPath, nil)["day"])

	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("archive-"+strconv.Itoa(i), "archive", wendaoNow().Unix()))
		}
	})
	old := saveOf(t, p)
	require.Len(t, old.ArrayAlignArchive, 1)
	next := wendaoNow().Add(time.Second)
	w := wendaoNow
	wendaoNow = func() time.Time { return next }
	t.Cleanup(func() { wendaoNow = w })
	day := p.ok(http.MethodGet, arrayAlignPath, nil)
	assert.Equal(t, "2024-01-02", day["day"])
	current := saveOf(t, p)
	assert.Len(t, current.ArrayAlignArchive, 1)
	replayed := p.ok(http.MethodPost, arrayAlignSolvePath, map[string]any{"request_id": "rotate", "expected_day": view["day"], "moves": moves})
	assert.Equal(t, true, replayed["replayed"])
	assert.Equal(t, day["history"], replayed["array_align_result"])
	assert.Equal(t, current, saveOf(t, p))

}

func TestWendaoArrayAlignFullNoWrite(t *testing.T) {
	p := newRelicPlayer(t)
	view, moves := arrayAlignViewAndMoves(t, p)
	editWendao(t, p, func(s *wendao.Save) {
		s.Sect.Res.Stone = math.MaxInt - 17
		s.Sect.Res.Rep = math.MaxInt - 5
	})
	before := saveOf(t, p)
	assert.Equal(t, true, p.ok(http.MethodGet, arrayAlignPath, nil)["full"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), p.fails(http.MethodPost, arrayAlignSolvePath, map[string]any{"request_id": "full", "expected_day": view["day"], "moves": moves}))
	assert.Equal(t, before, saveOf(t, p))
	editWendao(t, p, func(s *wendao.Save) {
		s.Sect.Res.Stone -= 20
		s.Sect.Res.Rep -= 10
	})
	p.ok(http.MethodPost, arrayAlignSolvePath, map[string]any{"request_id": "full", "expected_day": view["day"], "moves": moves})
}
