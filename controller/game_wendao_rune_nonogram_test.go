/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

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
	"fmt"
	"maps"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const runeNonogramPath = "/api/game/wendao/rune-nonogram"

// 按公开线索选行，填满后逐列校验。独立列出四格非平庸行的所有排法。
func solvePublicRuneNonogram(t *testing.T, view map[string]any) [4][4]int {
	t.Helper()
	lines := map[string][][4]int{
		"[1]":   {{1, 0, 0, 0}, {0, 1, 0, 0}, {0, 0, 1, 0}, {0, 0, 0, 1}},
		"[2]":   {{1, 1, 0, 0}, {0, 1, 1, 0}, {0, 0, 1, 1}},
		"[3]":   {{1, 1, 1, 0}, {0, 1, 1, 1}},
		"[1 1]": {{1, 0, 1, 0}, {1, 0, 0, 1}, {0, 1, 0, 1}},
		"[1 2]": {{1, 0, 1, 1}},
		"[2 1]": {{1, 1, 0, 1}},
	}
	rows, cols := view["rowClues"].([]any), view["colClues"].([]any)
	require.Len(t, rows, 4)
	require.Len(t, cols, 4)
	var grid [4][4]int
	var solve func(int) bool
	solve = func(r int) bool {
		if r == 4 {
			for i, col := range cols {
				column := [4]int{grid[0][i], grid[1][i], grid[2][i], grid[3][i]}
				if !slices.Contains(lines[fmt.Sprint(col)], column) {
					return false
				}
			}
			return true
		}
		for _, row := range lines[fmt.Sprint(rows[r])] {
			grid[r] = row
			if solve(r + 1) {
				return true
			}
		}
		return false
	}
	require.True(t, solve(0), "unsolvable public clues")
	return grid
}

func TestRuneNonogramConcurrentSettlement(t *testing.T) {
	for _, mode := range []string{"same", "distinct"} {
		t.Run(mode, func(t *testing.T) {
			p := newRelicPlayer(t)
			gameTestWAL(t, p.env)
			before := saveOf(t, p)
			view := p.ok(http.MethodGet, runeNonogramPath, nil)
			require.ElementsMatch(t, []string{"day", "rowClues", "colClues", "solves", "done"}, slices.Collect(maps.Keys(view)))
			assert.Equal(t, relicUTC, view["day"])
			assert.Equal(t, false, view["done"])
			assert.Equal(t, 0., view["solves"])
			assert.Equal(t, "private, no-store", p.send(http.MethodGet, runeNonogramPath, nil).Header().Get("Cache-Control"))
			grid := solvePublicRuneNonogram(t, view)
			for _, url := range []string{runeNonogramPath, runeNonogramPath + "/solve"} {
				assert.Equal(t, "private, no-store", p.send(http.MethodPost, url, nil).Header().Get("Cache-Control"))
			}
			bodies := make([]map[string]any, 8)
			for i := range bodies {
				id := "same"
				if mode == "distinct" {
					id = strconv.Itoa(i)
				}
				bodies[i] = map[string]any{"request_id": id, "expected_day": relicUTC, "grid": grid}
			}
			bad := maps.Clone(bodies[0])
			wrong := grid
			wrong[0][0] ^= 1
			bad["grid"] = wrong
			stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
			assert.Equal(t, stale, p.fails(http.MethodPost, runeNonogramPath, bad))
			assert.Equal(t, before, saveOf(t, p))
			want := maps.Clone(view)
			want["done"], want["solves"] = true, 1.
			want["reward"] = map[string]any{"exp": 10.}
			wins := 0
			for _, reply := range concurrentWendaoRequests(t, p, runeNonogramPath+"/solve", len(bodies), bodies...) {
				if reply["success"] != true {
					require.Equal(t, "distinct", mode, "%v", reply)
					assert.Equal(t, stale, reply["message"])
					continue
				}
				data := reply["data"].(map[string]any)
				if data["replayed"] == false {
					wins++
				} else {
					assert.Equal(t, "same", mode)
					assert.Equal(t, true, data["replayed"])
				}
				assert.ElementsMatch(t, []string{"rune_nonogram_result", "events", "replayed"}, slices.Collect(maps.Keys(data)))
				assert.Equal(t, want, data["rune_nonogram_result"])
				assert.Equal(t, []any{map[string]any{"k": "hero_exp", "n": 10., "exp": 10.}}, data["events"])
			}
			assert.Equal(t, 1, wins)
			assert.Equal(t, want, p.ok(http.MethodGet, runeNonogramPath, nil))
			after := saveOf(t, p)
			assert.Len(t, after.Receipts, 1)
			assert.Equal(t, before.Hero.Exp+10, after.Hero.Exp)
			assert.Equal(t, before.Sect.Res, after.Sect.Res)
			assert.Equal(t, before.Rift, after.Rift)
			assert.Equal(t, before.RiftHistory, after.RiftHistory)
			assert.Equal(t, before.AbyssLoot, after.AbyssLoot)
			assert.Zero(t, p.balance())
			var logs int64
			require.NoError(t, p.env.db.Model(&model.GameCoinLog{}).Where("user_id = ?", p.user.Id).Count(&logs).Error)
			assert.Zero(t, logs)
			if mode == "same" {
				assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, runeNonogramPath, bad))
				now := wendaoNow().Add(time.Second)
				wendaoNow = func() time.Time { return now }
				next := p.ok(http.MethodGet, runeNonogramPath, nil)
				assert.Equal(t, "2024-01-02", next["day"])
				assert.Equal(t, want, next["history"])
				assert.Equal(t, true, p.ok(http.MethodPost, runeNonogramPath, bodies[0])["replayed"])
				bad["request_id"] = "stale"
				bad["grid"] = grid
				assert.Equal(t, stale, p.fails(http.MethodPost, runeNonogramPath, bad))
				assert.Equal(t, after, saveOf(t, p))
			}
		})
	}
}

func TestRuneNonogramStrictJSON(t *testing.T) {
	p := newRelicPlayer(t)
	before := saveOf(t, p)
	const prefix = `{"request_id":"strict","expected_day":"2024-01-01","grid":`
	const row = "[1,0,1,0]"
	const tail = "," + row + "," + row + "," + row + "]}"
	const valid = prefix + "[" + row + tail
	invalid := []string{
		"null", valid + "{}", valid + strings.Repeat(" ", gameRequestMaxBytes),
		strings.Replace(valid, "strict", " space", 1),
		strings.Replace(valid, "strict", "", 1),
		strings.Replace(valid, "strict", "\xff", 1),
		strings.Replace(valid, "2024-01-01", "2024-02-30", 1),
		strings.Replace(valid, "2024-01-01", "2024-1-1", 1),
		strings.Replace(valid, "2024-01-01", "2024-01-01T00:00:00Z", 1),
		strings.Replace(valid, `"grid"`, `"Grid"`, 1),
		strings.Replace(valid, `"grid"`, `"extra":0,"grid"`, 1),
		strings.Replace(valid, `"grid"`, `"grid":[],"gr\u0069d"`, 1),
		`{"request_id":"strict","expected_day":"2024-01-01"}`,
		prefix + "null}", prefix + "[]}", prefix + "[" + row + "," + row + "," + row + "]}",
		prefix + "[" + row + "," + row + tail,
		prefix + "[null" + tail, prefix + "[[0,0,1]" + tail, prefix + "[[1,0,1,0,0]" + tail,
		prefix + "[1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0]}",
	}
	for _, item := range []string{"null", "-0", "-1", "2", "1.0", "1e0", `"0"`, "false", "18446744073709551616"} {
		invalid = append(invalid, prefix+"[[1,0,"+item+",0]"+tail)
	}
	for _, raw := range invalid {
		reply := rawPillRefineResponse(t, p, runeNonogramPath+"/solve", raw)
		assert.Equal(t, false, reply["success"], "%.100s", raw)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), reply["message"], "%.100s", raw)
		assert.Empty(t, reply["data"])
		assert.NotContains(t, reply, "detail")
	}
	assert.Equal(t, before, saveOf(t, p))
}
