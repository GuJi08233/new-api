/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package controller

import (
	"maps"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	jadeSortPath      = "/api/game/wendao/jade-sort"
	jadeSortSolvePath = jadeSortPath + "/solve"
)

func jadeSortChallenge(t *testing.T, p *gamePlayer) (map[string]any, []int) {
	t.Helper()
	view := p.ok(http.MethodGet, jadeSortPath, nil)
	require.ElementsMatch(t, []string{"day", "initial", "par", "done", "solves"}, slices.Collect(maps.Keys(view)))
	board, ok := view["initial"].([]any)
	require.True(t, ok)
	require.ElementsMatch(t, []any{1.0, 2.0, 3.0, 4.0, 5.0}, board)
	sorted := slices.Clone(board)
	var swaps []int
	for n := len(sorted); n > 1; n-- {
		for i := 0; i < n-1; i++ {
			if sorted[i].(float64) > sorted[i+1].(float64) {
				sorted[i], sorted[i+1] = sorted[i+1], sorted[i]
				swaps = append(swaps, i)
			}
		}
	}
	require.Equal(t, float64(len(swaps)), view["par"])
	return view, swaps
}

func TestWendaoJadeSortRetryConcurrentReplayAndIsolation(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	before := saveOf(t, p)
	require.False(t, before.Sect.IsFounded())
	view, swaps := jadeSortChallenge(t, p)
	assert.Equal(t, relicUTC, view["day"])
	assert.Equal(t, "private, no-store", p.send(http.MethodGet, jadeSortPath, nil).Header().Get("Cache-Control"))
	wrong := slices.Clone(swaps)
	wrong[0] = (wrong[0] + 1) % 4
	bad := map[string]any{"request_id": "same", "expected_day": relicUTC, "swaps": wrong}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, jadeSortSolvePath, bad))
	assert.Equal(t, before, saveOf(t, p))
	body := map[string]any{"request_id": "same", "expected_day": relicUTC, "swaps": swaps}
	replies := concurrentWendaoRequests(t, p, jadeSortSolvePath, 8, body, body, body, body, body, body, body, body)
	want := maps.Clone(view)
	want["done"], want["solves"] = true, 1.0
	want["reward"] = map[string]any{"exp": 10.0}
	want["steps"] = view["par"]
	want["final"] = []any{1.0, 2.0, 3.0, 4.0, 5.0}
	wins := 0
	for _, reply := range replies {
		require.Equal(t, true, reply["success"], "%v", reply["message"])
		data := reply["data"].(map[string]any)
		if data["replayed"] == false {
			wins++
		}
		assert.ElementsMatch(t, []string{"jade_sort_result", "replayed", "events"}, slices.Collect(maps.Keys(data)))
		assert.Equal(t, want, data["jade_sort_result"])
		assert.Equal(t, []any{map[string]any{"k": "hero_exp", "n": 10.0, "exp": 10.0}}, data["events"])
	}
	assert.Equal(t, 1, wins)
	assert.Equal(t, true, p.ok(http.MethodPost, jadeSortPath, body)["replayed"])
	assert.Equal(t, want, p.ok(http.MethodGet, jadeSortPath, nil))
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, jadeSortPath, bad))
	after := saveOf(t, p)
	require.Len(t, after.Receipts, 1)
	assert.Equal(t, before.Hero.Exp+10, after.Hero.Exp)
	assert.Equal(t, before.Sect.Res, after.Sect.Res)
	assert.Equal(t, before.Rift, after.Rift)
	assert.Equal(t, before.RiftHistory, after.RiftHistory)
	assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
	assert.Zero(t, p.balance())
	var logs int64
	require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
	assert.Zero(t, logs)
}

func TestWendaoJadeSortConcurrentDistinctIDs(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	_, swaps := jadeSortChallenge(t, p)
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = map[string]any{"request_id": strconv.Itoa(i), "expected_day": relicUTC, "swaps": swaps}
	}
	before := saveOf(t, p)
	wins := 0
	for _, reply := range concurrentWendaoRequests(t, p, jadeSortSolvePath, len(bodies), bodies...) {
		if reply["success"] == true {
			wins++
			assert.Equal(t, false, reply["data"].(map[string]any)["replayed"])
		} else {
			assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), reply["message"])
		}
	}
	assert.Equal(t, 1, wins)
	after := saveOf(t, p)
	assert.Len(t, after.Receipts, 1)
	assert.Equal(t, before.Hero.Exp+10, after.Hero.Exp)
}

func TestWendaoJadeSortStrictJSON(t *testing.T) {
	p := newRelicPlayer(t)
	before := saveOf(t, p)
	const prefix = `{"request_id":"strict","expected_day":"2024-01-01","swaps":`
	const valid = prefix + "[0,1,2,3]}"
	invalid := []string{
		"", "null", "[]", "{}", valid + "{}", valid + "x", valid + strings.Repeat(" ", gameRequestMaxBytes),
		strings.Replace(valid, `"swaps"`, `"hidden":true,"swaps"`, 1),
		strings.Replace(valid, `"swaps"`, `"Swaps"`, 1),
		strings.Replace(valid, `"request_id"`, `"request_id":"other","request_id"`, 1),
		strings.Replace(valid, `"expected_day"`, `"expected_day":"2024-01-01","expected_day"`, 1),
		strings.Replace(valid, `"swaps"`, `"swaps":[1,2,3,0],"sw\u0061ps"`, 1),
		strings.Replace(valid, "strict", "\xff", 1),
		strings.Replace(valid, "strict", `\ud800`, 1),
		strings.Replace(valid, "strict", " space", 1),
		strings.Replace(valid, `"strict"`, "null", 1),
		strings.Replace(valid, `"2024-01-01"`, "null", 1),
		strings.Replace(valid, "2024-01-01", "2024-02-30", 1),
		prefix + "null}", prefix + "[]}", prefix + "[0,1,2]}", prefix + "[0,1,2,3,0,1,2,3,0,1,2]}",
	}
	for _, value := range []string{"-0", "null", "-1", "4", "1.0", "2e0", "18446744073709551616", `"0"`, "{}", "[1]", "false"} {
		invalid = append(invalid, prefix+"[1,2,"+value+",3]}")
	}
	for _, raw := range invalid {
		reply := rawPillRefineResponse(t, p, jadeSortSolvePath, raw)
		assert.Equal(t, false, reply["success"], "%.128s", raw)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), reply["message"], "%.128s", raw)
		assert.NotContains(t, reply, "detail")
		assert.Empty(t, reply["data"])
	}
	for _, day := range []string{"2023-12-31", "2024-01-02"} {
		msg := p.fails(http.MethodPost, jadeSortPath, map[string]any{"request_id": "other", "expected_day": day, "swaps": []int{0, 1, 2, 3}})
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), msg)
	}
	assert.Equal(t, before, saveOf(t, p))
}

func TestWendaoJadeSortMidnightAndCorruptSave(t *testing.T) {
	p := newRelicPlayer(t)
	_, swaps := jadeSortChallenge(t, p)
	body := map[string]any{"request_id": "solved", "expected_day": relicUTC, "swaps": swaps}
	result := p.ok(http.MethodPost, jadeSortPath, body)
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit(strconv.Itoa(i), "other", wendaoNow().Unix()))
		}
	})
	require.Len(t, saveOf(t, p).JadeSortArchive, 1)
	now := wendaoNow().Add(time.Second)
	wendaoNow = func() time.Time { return now }
	next := p.ok(http.MethodGet, jadeSortPath, nil)
	assert.Equal(t, "2024-01-02", next["day"])
	assert.Equal(t, result["jade_sort_result"], next["history"])
	result["replayed"] = true
	assert.Equal(t, result, p.ok(http.MethodPost, jadeSortSolvePath, body))
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	now = now.Add(24 * time.Hour)
	assert.Equal(t, stale, p.fails(http.MethodPost, jadeSortPath, body))
	assert.NotContains(t, p.ok(http.MethodGet, jadeSortPath, nil), "history")
	raw, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	s := saveOf(t, p)
	for _, bad := range []string{
		strings.Replace(raw, `"jade_sort":{`, `"jade_sort":{"hidden":123456789123456789123456789,`, 1),
		strings.Replace(raw, s.JadeSort.MAC, strings.Repeat("0", 64), 1),
		strings.Replace(raw, s.JadeSortArchive[0].JadeSort.MAC, strings.Repeat("0", 64), 1),
	} {
		require.NotEqual(t, raw, bad)
		_, err := model.UpdateGameSave(p.user.Id, wendao.SaveKey, func(string) (string, error) { return bad, nil })
		require.NoError(t, err)
		for _, method := range []string{http.MethodGet, http.MethodPost} {
			reply := p.call(method, jadeSortPath, body)
			assert.Equal(t, false, reply["success"])
			assert.Equal(t, stale, reply["message"])
			assert.Empty(t, reply["data"])
			assert.NotContains(t, reply, "detail")
		}
		after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
		require.NoError(t, err)
		assert.Equal(t, bad, after)
	}
}
