package controller

import (
	"bytes"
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
	bellChimePath      = "/api/game/wendao/bell-chime"
	bellChimeSolvePath = bellChimePath + "/solve"
)

func newBellChimePlayer(t *testing.T) *gamePlayer {
	t.Helper()
	p := newRelicPlayer(t)
	editWendao(t, p, func(s *wendao.Save) {
		s.Hero.Realm = wendao.FoundRealm
		s.Sect.Res.Stone = wendao.FoundCost
		_, err := s.FoundSect(wendaoNow().Unix())
		require.NoError(t, err)
	})
	return p
}

func TestWendaoBellChimeRequiresFoundedSect(t *testing.T) {
	p := newRelicPlayer(t)
	before := saveOf(t, p)
	require.False(t, before.Sect.IsFounded())
	unavailable := i18n.Translate(i18n.LangEn, i18n.MsgGameSectUnavailable)
	assert.Equal(t, unavailable, p.fails(http.MethodGet, bellChimePath, nil))
	body := map[string]any{"request_id": "early", "expected_day": relicUTC, "moves": []int{0, 1, 2}}
	for _, path := range []string{bellChimePath, bellChimeSolvePath} {
		assert.Equal(t, unavailable, p.fails(http.MethodPost, path, body))
	}
	assert.Equal(t, before, saveOf(t, p))
}

func bellChimeViewAndMoves(t *testing.T, p *gamePlayer) (map[string]any, []int) {
	t.Helper()
	view := p.ok(http.MethodGet, bellChimePath, nil)
	initial, ok := view["initial"].([]any)
	require.True(t, ok)
	require.Len(t, initial, 5)
	par := int(view["par"].(float64))
	require.Contains(t, []int{3, 4}, par)
	for code := range 243 {
		n := code
		counts := [5]int{}
		var moves []int
		for i := range counts {
			counts[i], n = n%3, n/3
			for range counts[i] {
				moves = append(moves, i)
			}
		}
		if len(moves) != par {
			continue
		}
		solved := true
		for i, tone := range initial {
			if (int(tone.(float64))+counts[(i+4)%5]+counts[i]+counts[(i+1)%5])%3 != 2 {
				solved = false
				break
			}
		}
		if solved {
			return view, moves
		}
	}
	t.Fatal("public par is unreachable")
	return nil, nil
}

func rawBellChimeRequest(t *testing.T, p *gamePlayer, raw string) map[string]any {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, bellChimeSolvePath, bytes.NewBufferString(raw))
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

func TestWendaoBellChimeWALConcurrentReplayAndIsolation(t *testing.T) {
	p := newBellChimePlayer(t)
	gameTestWAL(t, p.env)
	before := saveOf(t, p)
	view, moves := bellChimeViewAndMoves(t, p)
	assert.Equal(t, relicUTC, view["day"])
	public := []string{"day", "initial", "par", "done", "solves", "milestones"}
	assert.ElementsMatch(t, public, slices.Collect(maps.Keys(view)))
	assert.Equal(t, "private, no-store", p.send(http.MethodGet, bellChimePath, nil).Header().Get("Cache-Control"))
	assert.Equal(t, before, saveOf(t, p), "GET must not write the save")
	body := map[string]any{"request_id": "bell-same", "expected_day": relicUTC, "moves": moves}
	responses := concurrentWendaoRequests(t, p, bellChimeSolvePath, 8, body, body, body, body, body, body, body, body)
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
		assert.Equal(t, first["bell_chime_result"], data["bell_chime_result"])
		assert.Equal(t, first["events"], data["events"])
	}
	assert.Equal(t, 1, original)
	assert.Equal(t, 7, replayed)
	// Both POST routes share the same lock and idempotency scope.
	retry := p.ok(http.MethodPost, bellChimePath, body)
	assert.Equal(t, true, retry["replayed"])
	assert.Equal(t, first["bell_chime_result"], retry["bell_chime_result"])
	result := first["bell_chime_result"].(map[string]any)
	assert.ElementsMatch(t, []string{"bell_chime_result", "events", "replayed"}, slices.Collect(maps.Keys(first)))
	assert.ElementsMatch(t, append(public, "final", "tier", "steps", "reward"), slices.Collect(maps.Keys(result)))
	assert.Equal(t, []any{
		map[string]any{"at": 1.0, "lit": true},
		map[string]any{"at": 5.0, "lit": false},
		map[string]any{"at": 15.0, "lit": false},
	}, result["milestones"])
	assert.Equal(t, []any{
		map[string]any{"k": "res", "s": "stone", "n": 36.0},
		map[string]any{"k": "res", "s": "rep", "n": 12.0},
		map[string]any{"k": "hero_exp", "n": 30.0, "exp": 30.0},
	}, first["events"])
	assert.Equal(t, map[string]any{"stone": float64(36), "rep": float64(12), "exp": float64(30)}, result["reward"])
	assert.Equal(t, []any{2.0, 2.0, 2.0, 2.0, 2.0}, result["final"])
	assert.Equal(t, result, p.ok(http.MethodGet, bellChimePath, nil))
	assert.Equal(t, "supreme", result["tier"])
	assert.Equal(t, true, result["done"])
	assert.Equal(t, view["initial"], result["initial"])
	after := saveOf(t, p)
	require.Len(t, after.Receipts, 1)
	assert.Equal(t, 1, after.BellChime.Solves)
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

	changed := map[string]any{"request_id": "bell-same", "expected_day": relicUTC, "moves": moves[:len(moves)-1]}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, bellChimeSolvePath, changed))
}

func TestWendaoBellChimeStrictJSONAndExpectedDay(t *testing.T) {
	p := newBellChimePlayer(t)
	view, moves := bellChimeViewAndMoves(t, p)
	before := saveOf(t, p)
	invalid := i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams)
	const prefix = `{"request_id":"strict-bell","expected_day":"2024-01-01","moves":`
	const valid = prefix + "[0,1,2]}"
	for _, raw := range []string{
		"", "null", "[]", "{}", valid + "\n{}", valid + "x", valid + strings.Repeat(" ", gameRequestMaxBytes),
		strings.Replace(valid, `"moves"`, `"seed":1,"moves"`, 1),
		strings.Replace(valid, `"moves"`, `"Moves"`, 1),
		strings.Replace(valid, `"request_id"`, `"request_id":"other","request_id"`, 1),
		strings.Replace(valid, `"expected_day"`, `"expected_day":"2024-01-01","expected_day"`, 1),
		strings.Replace(valid, "strict-bell", "\xff", 1),
		strings.Replace(valid, "strict-bell", `\ud800`, 1),
		strings.Replace(valid, "strict-bell", " trailing ", 1),
		strings.Replace(valid, `"2024-01-01"`, `"2024-02-30"`, 1),
		strings.Replace(valid, `"strict-bell"`, `null`, 1),
		strings.Replace(valid, `"2024-01-01"`, `null`, 1),
		prefix + `[0],"mo\u0076es":[0]}`,
		prefix + "null}", prefix + "[]}", prefix + "[null]}", prefix + "[0,1,2,3,4,0,1,2,3,4,0]}",
		prefix + "[-0]}", prefix + "[1, -0 , 4]}", prefix + "[-1]}", prefix + "[5]}", prefix + "[2.0]}", prefix + "[1e0]}",
		prefix + "[18446744073709551616]}", prefix + "0}",
		prefix + `["1"]}`, prefix + `[{"bell":1}]}`, prefix + "[false]}", prefix + "[[1]]}",
	} {
		reply := rawBellChimeRequest(t, p, raw)
		assert.Equal(t, false, reply["success"])
		assert.Equal(t, invalid, reply["message"], "input %.150s", raw)
		assert.Empty(t, reply["data"])
	}
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	for _, day := range []string{"2023-12-31", "2024-01-02"} {
		assert.Equal(t, stale, p.fails(http.MethodPost, bellChimeSolvePath, map[string]any{"request_id": "strict-bell", "expected_day": day, "moves": moves}))
	}
	assert.Equal(t, stale, p.fails(http.MethodPost, bellChimeSolvePath, map[string]any{"request_id": "strict-bell", "expected_day": view["day"], "moves": moves[:len(moves)-1]}))
	assert.Equal(t, before, saveOf(t, p))
}

func TestWendaoBellChimeWALDistinctRequestsAwardOnce(t *testing.T) {
	p := newBellChimePlayer(t)
	gameTestWAL(t, p.env)
	before := saveOf(t, p)
	view, moves := bellChimeViewAndMoves(t, p)
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = map[string]any{"request_id": "bell-" + strconv.Itoa(i), "expected_day": view["day"], "moves": moves}
	}
	wins := 0
	for _, reply := range concurrentWendaoRequests(t, p, bellChimeSolvePath, len(bodies), bodies...) {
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

func TestWendaoBellChimeArchiveAndUTCExpiry(t *testing.T) {
	p := newBellChimePlayer(t)
	view, moves := bellChimeViewAndMoves(t, p)
	body := map[string]any{"request_id": "rotate", "expected_day": view["day"], "moves": moves}
	first := p.ok(http.MethodPost, bellChimeSolvePath, body)
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit("archive-"+strconv.Itoa(i), "archive", wendaoNow().Unix()))
		}
	})
	old := saveOf(t, p)
	require.Len(t, old.BellChimeArchive, 1)
	next := wendaoNow().Add(time.Second)
	w := wendaoNow
	wendaoNow = func() time.Time { return next }
	t.Cleanup(func() { wendaoNow = w })
	day := p.ok(http.MethodGet, bellChimePath, nil)
	assert.Equal(t, "2024-01-02", day["day"])
	current := saveOf(t, p)
	assert.Len(t, current.BellChimeArchive, 1)
	replayed := p.ok(http.MethodPost, bellChimeSolvePath, body)
	assert.Equal(t, true, replayed["replayed"])
	assert.Equal(t, first["bell_chime_result"], day["history"])
	assert.Equal(t, day["history"], replayed["bell_chime_result"])
	assert.Equal(t, current, saveOf(t, p))
	next = next.Add(24 * time.Hour)
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, bellChimeSolvePath, body))
	assert.NotContains(t, p.ok(http.MethodGet, bellChimePath, nil), "history")
	assert.Equal(t, current, saveOf(t, p))
}

func TestWendaoBellChimeCorruptSaveDoesNotExposeOrRewrite(t *testing.T) {
	p := newBellChimePlayer(t)
	view, moves := bellChimeViewAndMoves(t, p)
	body := map[string]any{"request_id": "original", "expected_day": view["day"], "moves": moves}
	p.ok(http.MethodPost, bellChimeSolvePath, body)
	raw, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	s := saveOf(t, p)
	for name, bad := range map[string]string{
		"unknown field": strings.Replace(raw, `"bell_chime":{`, `"bell_chime":{"hidden":123456789123456789123456789,`, 1),
		"progress MAC":  strings.Replace(raw, s.BellChime.MAC, strings.Repeat("0", 64), 1),
		"receipt MAC":   strings.Replace(raw, s.Receipt("original").BellChime.MAC, strings.Repeat("0", 64), 1),
	} {
		require.NotEqual(t, raw, bad, name)
		_, err := model.UpdateGameSave(p.user.Id, wendao.SaveKey, func(string) (string, error) { return bad, nil })
		require.NoError(t, err)
		for _, method := range []string{http.MethodGet, http.MethodPost} {
			reply := p.call(method, bellChimePath, body)
			assert.Equal(t, false, reply["success"], name)
			assert.Empty(t, reply["data"], name)
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"], name)
		}
		after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, bad, after, name)
	}
}

func TestWendaoBellChimeFullNoWrite(t *testing.T) {
	p := newBellChimePlayer(t)
	view, moves := bellChimeViewAndMoves(t, p)
	editWendao(t, p, func(s *wendao.Save) {
		s.Sect.Res.Stone = math.MaxInt - 17
		s.Sect.Res.Rep = math.MaxInt - 5
	})
	before := saveOf(t, p)
	assert.Equal(t, true, p.ok(http.MethodGet, bellChimePath, nil)["full"])
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit), p.fails(http.MethodPost, bellChimeSolvePath, map[string]any{"request_id": "full", "expected_day": view["day"], "moves": moves}))
	assert.Equal(t, before, saveOf(t, p))
	editWendao(t, p, func(s *wendao.Save) {
		s.Sect.Res.Stone -= 20
		s.Sect.Res.Rep -= 10
	})
	p.ok(http.MethodPost, bellChimeSolvePath, map[string]any{"request_id": "full", "expected_day": view["day"], "moves": moves})
}
