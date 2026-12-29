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

const peakSightPath = "/api/game/wendao/peak-sight"

// 只从 GET 的四边可见数求解，不读取种子或存档。完成一条线即从两端核对。
func solvePublicPeakSight(t *testing.T, view map[string]any) [4][4]int {
	t.Helper()
	var edges [4][4]int
	for i, name := range []string{"top", "bottom", "left", "right"} {
		line, ok := view[name].([]any)
		require.True(t, ok)
		require.Len(t, line, 4)
		visible := 0
		for j, n := range line {
			value, ok := n.(float64)
			require.True(t, ok)
			require.Contains(t, []float64{0, 1, 2, 3, 4}, value)
			edges[i][j] = int(value)
			if value != 0 {
				visible++
			}
		}
		assert.Equal(t, 2, visible, name)
	}
	matches := func(line [4]int, front, back int) bool {
		for _, need := range []int{front, back} {
			seen := 0
			high := 0
			for _, n := range line {
				if n > high {
					high = n
					seen++
				}
			}
			if need != 0 && need != seen {
				return false
			}
			slices.Reverse(line[:])
		}
		return true
	}
	var grid [4][4]int
	var fill func(int) bool
	fill = func(pos int) bool {
		if pos == 16 {
			return true
		}
		r, c := pos/4, pos%4
		col := [4]int{grid[0][c], grid[1][c], grid[2][c], grid[3][c]}
		for n := 1; n <= 4; n++ {
			if slices.Contains(grid[r][:c], n) || slices.Contains(col[:r], n) {
				continue
			}
			grid[r][c], col[r] = n, n
			if c == 3 && !matches(grid[r], edges[2][r], edges[3][r]) {
				continue
			}
			if r == 3 && !matches(col, edges[0][c], edges[1][c]) {
				continue
			}
			if fill(pos + 1) {
				return true
			}
		}
		return false
	}
	require.True(t, fill(0))
	return grid
}

func TestPeakSightConcurrentSettlement(t *testing.T) {
	for _, mode := range []string{"same", "distinct"} {
		t.Run(mode, func(t *testing.T) {
			t.Setenv("WENDAO_PEAK_SIGHT_PREVIOUS_KEYS", "")
			p := newRelicPlayer(t)
			gameTestWAL(t, p.env)
			before := saveOf(t, p)
			view := p.ok(http.MethodGet, peakSightPath, nil)
			require.ElementsMatch(t, []string{"day", "top", "bottom", "left", "right", "solves", "done"}, slices.Collect(maps.Keys(view)))
			assert.Equal(t, relicUTC, view["day"])
			assert.Equal(t, false, view["done"])
			assert.Equal(t, 0., view["solves"])
			assert.Equal(t, "private, no-store", p.send(http.MethodGet, peakSightPath, nil).Header().Get("Cache-Control"))
			grid := solvePublicPeakSight(t, view)
			for _, url := range []string{peakSightPath, peakSightPath + "/solve"} {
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
			wrong[0][0] = wrong[0][1]
			bad["grid"] = wrong
			stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
			assert.Equal(t, stale, p.fails(http.MethodPost, peakSightPath, bad))
			assert.Equal(t, before, saveOf(t, p))
			want := maps.Clone(view)
			want["done"], want["solves"] = true, 1.
			want["reward"] = map[string]any{"exp": 10.}
			wins := 0
			for _, reply := range concurrentWendaoRequests(t, p, peakSightPath+"/solve", len(bodies), bodies...) {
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
				assert.ElementsMatch(t, []string{"peak_sight_result", "events", "replayed"}, slices.Collect(maps.Keys(data)))
				assert.Equal(t, want, data["peak_sight_result"])
				assert.Equal(t, []any{map[string]any{"k": "hero_exp", "n": 10., "exp": 10.}}, data["events"])
			}
			assert.Equal(t, 1, wins)
			assert.Equal(t, want, p.ok(http.MethodGet, peakSightPath, nil))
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
				assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, peakSightPath, bad))
				now := wendaoNow().Add(time.Second)
				wendaoNow = func() time.Time { return now }
				next := p.ok(http.MethodGet, peakSightPath, nil)
				assert.Equal(t, "2024-01-02", next["day"])
				assert.Equal(t, want, next["history"])
				replay := p.ok(http.MethodPost, peakSightPath, bodies[0])
				assert.Equal(t, true, replay["replayed"])
				assert.Equal(t, want, replay["peak_sight_result"])
				assert.ElementsMatch(t, []string{"peak_sight_result", "events", "replayed"}, slices.Collect(maps.Keys(replay)))
				bad["request_id"] = "stale"
				bad["grid"] = grid
				assert.Equal(t, stale, p.fails(http.MethodPost, peakSightPath, bad))
				assert.Equal(t, after, saveOf(t, p))
			}
		})
	}
}

func TestWendaoPeakSightFullCapacity(t *testing.T) {
	t.Setenv("WENDAO_PEAK_SIGHT_PREVIOUS_KEYS", "")
	p := newRelicPlayer(t)
	editWendao(t, p, func(s *wendao.Save) {
		s.Hero.Layer = wendao.MaxLayer
		s.Hero.Exp = wendao.ExpNeed(s.Hero.Realm, s.Hero.Layer)
	})
	before := saveOf(t, p)
	view := p.ok(http.MethodGet, peakSightPath, nil)
	require.Equal(t, true, view["full"])
	assert.NotContains(t, view, "reward")
	body := map[string]any{"request_id": "retry", "expected_day": relicUTC, "grid": solvePublicPeakSight(t, view)}
	assert.Equal(t, map[string]any{"success": false, "message": i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit)}, p.call(http.MethodPost, peakSightPath, body))
	assert.Equal(t, before, saveOf(t, p))
	editWendao(t, p, func(s *wendao.Save) { s.Hero.Exp -= 10 })
	claim := p.ok(http.MethodPost, peakSightPath, body)
	assert.Equal(t, false, claim["replayed"])
	assert.Equal(t, []any{
		map[string]any{"k": "hero_bottleneck"},
		map[string]any{"k": "hero_exp", "n": 10., "exp": 10.},
	}, claim["events"])
	assert.Equal(t, before.Hero.Exp, saveOf(t, p).Hero.Exp)
}

func TestPeakSightCorruptReceiptReturnsStaleState(t *testing.T) {
	t.Setenv("WENDAO_PEAK_SIGHT_PREVIOUS_KEYS", "")
	p := newRelicPlayer(t)
	view := p.ok(http.MethodGet, peakSightPath, nil)
	body := map[string]any{"request_id": "solve", "expected_day": relicUTC, "grid": solvePublicPeakSight(t, view)}
	p.ok(http.MethodPost, peakSightPath, body)
	raw, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	bad := strings.Replace(raw, `"initial":[`, `"initial":[1e999,`, 1)
	require.NotEqual(t, raw, bad)
	_, err = model.UpdateGameSave(p.user.Id, wendao.SaveKey, func(string) (string, error) { return bad, nil })
	require.NoError(t, err)
	want := map[string]any{"success": false, "message": i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)}
	assert.Equal(t, want, p.call(http.MethodGet, peakSightPath, nil))
	assert.Equal(t, want, p.call(http.MethodPost, peakSightPath+"/solve", body))
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, bad, after)
}

func TestPeakSightStrictJSON(t *testing.T) {
	t.Setenv("WENDAO_PEAK_SIGHT_PREVIOUS_KEYS", "")
	p := newRelicPlayer(t)
	before := saveOf(t, p)
	const prefix = `{"request_id":"strict","expected_day":"2024-01-01","grid":`
	const row = "[1,2,3,4]"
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
		prefix + "[null" + tail, prefix + "[[1,2,3]" + tail, prefix + "[[1,2,3,4,1]" + tail,
		prefix + "[1,2,3,4,2,3,4,1,3,4,1,2,4,1,2,3]}",
	}
	for _, item := range []string{"null", "-0", "-1", "0", "5", "1.0", "1e0", `"0"`, "false", "18446744073709551616"} {
		invalid = append(invalid, prefix+"[[1,2,"+item+",4]"+tail)
	}
	for _, raw := range invalid {
		reply := rawPillRefineResponse(t, p, peakSightPath+"/solve", raw)
		assert.Equal(t, false, reply["success"], "%.100s", raw)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), reply["message"], "%.100s", raw)
		assert.Empty(t, reply["data"])
		assert.NotContains(t, reply, "detail")
	}
	assert.Equal(t, before, saveOf(t, p))
}
