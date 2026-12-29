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
	fourPalacePath      = "/api/game/wendao/four-palace"
	fourPalaceSolvePath = fourPalacePath + "/solve"
)

func solvePublicClues(grid *wendao.FourPalaceGrid, at int) bool {
	if at == 16 {
		return true
	}
	r, c := at/4, at%4
	if grid[r][c] != 0 {
		return solvePublicClues(grid, at+1)
	}
next:
	for n := 1; n <= 4; n++ {
		for i := 0; i < 4; i++ {
			if grid[r][i] == n || grid[i][c] == n || grid[r/2*2+i/2][c/2*2+i%2] == n {
				continue next
			}
		}
		grid[r][c] = n
		if solvePublicClues(grid, at+1) {
			return true
		}
		grid[r][c] = 0
	}
	return false
}

func fourPalaceChallenge(t *testing.T, p *gamePlayer) (map[string]any, wendao.FourPalaceGrid) {
	t.Helper()
	view := p.ok(http.MethodGet, fourPalacePath, nil)
	require.ElementsMatch(t, []string{"day", "clues", "done", "solves"}, slices.Collect(maps.Keys(view)))
	var grid wendao.FourPalaceGrid
	rows := view["clues"].([]any)
	require.Len(t, rows, 4)
	for r, row := range rows {
		require.Len(t, row, 4)
		for c, value := range row.([]any) {
			grid[r][c] = int(value.(float64))
		}
	}
	require.True(t, solvePublicClues(&grid, 0))
	return view, grid
}

func TestWendaoFourPalaceRetryConcurrentReplayAndIsolation(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	before := saveOf(t, p)
	require.False(t, before.Sect.IsFounded())
	view, grid := fourPalaceChallenge(t, p)
	assert.Equal(t, relicUTC, view["day"])
	assert.Equal(t, "private, no-store", p.send(http.MethodGet, fourPalacePath, nil).Header().Get("Cache-Control"))
	wrong := grid
	var rows, columns, boxes = []any{false, false, false, false}, []any{false, false, false, false}, []any{false, false, false, false}
	for r, row := range view["clues"].([]any) {
		if c := slices.Index(row.([]any), any(0.0)); c >= 0 {
			wrong[r][c] = wrong[r][c]%4 + 1
			rows[r], columns[c], boxes[r/2*2+c/2] = true, true, true
			break
		}
	}
	bad := map[string]any{"request_id": "same", "expected_day": relicUTC, "grid": wrong}
	retry := p.ok(http.MethodPost, fourPalaceSolvePath, bad)
	miss := maps.Clone(view)
	miss["conflicts"] = map[string]any{"rows": rows, "columns": columns, "boxes": boxes}
	miss["retryable"] = true
	assert.Equal(t, map[string]any{"four_palace_result": miss, "replayed": false, "events": []any{}}, retry)
	assert.Equal(t, before, saveOf(t, p))
	body := map[string]any{"request_id": "same", "expected_day": relicUTC, "grid": grid}
	bodies := slices.Repeat([]map[string]any{body}, 8)
	replies := concurrentWendaoRequests(t, p, fourPalaceSolvePath, len(bodies), bodies...)
	want := maps.Clone(view)
	want["done"], want["solves"] = true, 1.0
	want["reward"] = map[string]any{"exp": 10.0}
	wins := 0
	for _, reply := range replies {
		require.Equal(t, true, reply["success"], "%v", reply["message"])
		data := reply["data"].(map[string]any)
		if data["replayed"] == false {
			wins++
		}
		assert.ElementsMatch(t, []string{"four_palace_result", "replayed", "events"}, slices.Collect(maps.Keys(data)))
		assert.Equal(t, want, data["four_palace_result"])
		assert.Equal(t, []any{map[string]any{"k": "hero_exp", "n": 10.0, "exp": 10.0}}, data["events"])
	}
	assert.Equal(t, 1, wins)
	assert.Equal(t, true, p.ok(http.MethodPost, fourPalacePath, body)["replayed"])
	assert.Equal(t, want, p.ok(http.MethodGet, fourPalacePath, nil))
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, fourPalacePath, bad))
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

func TestWendaoFourPalaceConcurrentDistinctIDs(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	_, grid := fourPalaceChallenge(t, p)
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = map[string]any{"request_id": strconv.Itoa(i), "expected_day": relicUTC, "grid": grid}
	}
	before := saveOf(t, p)
	wins := 0
	for _, reply := range concurrentWendaoRequests(t, p, fourPalaceSolvePath, len(bodies), bodies...) {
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

func TestWendaoFourPalaceStrictJSON(t *testing.T) {
	p := newRelicPlayer(t)
	before := saveOf(t, p)
	const prefix = `{"request_id":"strict","expected_day":"2024-01-01","grid":`
	const board = "[[1,2,3,4],[3,4,1,2],[2,1,4,3],[4,3,2,1]]"
	const valid = prefix + board + "}"
	invalid := []string{
		"", "null", "[]", "{}", valid + "{}", valid + "x", valid + strings.Repeat(" ", gameRequestMaxBytes),
		strings.Replace(valid, `"grid"`, `"hidden":true,"grid"`, 1),
		strings.Replace(valid, `"grid"`, `"Grid"`, 1),
		strings.Replace(valid, `"request_id"`, `"request_id":"other","request_id"`, 1),
		strings.Replace(valid, `"expected_day"`, `"expected_day":"2024-01-01","expected_day"`, 1),
		strings.Replace(valid, `"grid"`, `"grid":`+board+`,"gr\u0069d"`, 1),
		strings.Replace(valid, "strict", "\xff", 1),
		strings.Replace(valid, "strict", `\ud800`, 1),
		strings.Replace(valid, "strict", " space", 1),
		strings.Replace(valid, `"strict"`, "null", 1),
		strings.Replace(valid, `"2024-01-01"`, "null", 1),
		strings.Replace(valid, "2024-01-01", "2024-02-30", 1),
		prefix + "null}", prefix + "[]}", prefix + "[1,2,3,4]}",
		strings.Replace(valid, "[1,2,3,4],", "", 1),
		strings.Replace(valid, "[1,2,3,4],", "[1,2,3,4],[1,2,3,4],", 1),
	}
	for _, row := range []string{"[1,2,3]", "[1,2,3,4,1]", "null", "1", "{}"} {
		invalid = append(invalid, strings.Replace(valid, "[1,2,3,4]", row, 1))
	}
	for _, value := range []string{"0", "-0", "null", "-1", "5", "1.0", "2e0", "18446744073709551616", `"1"`, "{}", "[1]", "false"} {
		invalid = append(invalid, strings.Replace(valid, "[1,2,3,4]", "["+value+",2,3,4]", 1))
	}
	for _, raw := range invalid {
		reply := rawPillRefineResponse(t, p, fourPalaceSolvePath, raw)
		assert.Equal(t, false, reply["success"], "%.128s", raw)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), reply["message"], "%.128s", raw)
		assert.NotContains(t, reply, "detail")
		assert.Empty(t, reply["data"])
	}
	_, grid := fourPalaceChallenge(t, p)
	// 循环置换仍满足行列宫，但改动了所有已知格。
	for r, row := range grid {
		for c, n := range row {
			grid[r][c] = n%4 + 1
		}
	}
	msg := p.fails(http.MethodPost, fourPalacePath, map[string]any{"request_id": "other", "expected_day": relicUTC, "grid": grid})
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), msg)
	for _, day := range []string{"2023-12-31", "2024-01-02"} {
		msg := p.fails(http.MethodPost, fourPalacePath, map[string]any{"request_id": "other", "expected_day": day, "grid": grid})
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), msg)
	}
	assert.Equal(t, before, saveOf(t, p))
}

func TestWendaoFourPalaceMidnightAndCorruptSave(t *testing.T) {
	p := newRelicPlayer(t)
	_, grid := fourPalaceChallenge(t, p)
	body := map[string]any{"request_id": "solved", "expected_day": relicUTC, "grid": grid}
	result := p.ok(http.MethodPost, fourPalacePath, body)
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit(strconv.Itoa(i), "other", wendaoNow().Unix()))
		}
	})
	require.Len(t, saveOf(t, p).FourPalaceArchive, 1)
	now := wendaoNow().Add(time.Second)
	wendaoNow = func() time.Time { return now }
	next := p.ok(http.MethodGet, fourPalacePath, nil)
	assert.Equal(t, "2024-01-02", next["day"])
	assert.Equal(t, result["four_palace_result"], next["history"])
	result["replayed"] = true
	assert.Equal(t, result, p.ok(http.MethodPost, fourPalaceSolvePath, body))
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	now = now.Add(24 * time.Hour)
	assert.Equal(t, stale, p.fails(http.MethodPost, fourPalacePath, body))
	assert.NotContains(t, p.ok(http.MethodGet, fourPalacePath, nil), "history")
	raw, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	s := saveOf(t, p)
	for _, bad := range []string{
		strings.Replace(raw, `"four_palace":{`, `"four_palace":{"hidden":123456789123456789123456789,`, 1),
		strings.Replace(raw, s.FourPalace.MAC, strings.Repeat("0", 64), 1),
		strings.Replace(raw, s.FourPalaceArchive[0].FourPalace.MAC, strings.Repeat("0", 64), 1),
	} {
		require.NotEqual(t, raw, bad)
		_, err := model.UpdateGameSave(p.user.Id, wendao.SaveKey, func(string) (string, error) { return bad, nil })
		require.NoError(t, err)
		for _, method := range []string{http.MethodGet, http.MethodPost} {
			reply := p.call(method, fourPalacePath, body)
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
