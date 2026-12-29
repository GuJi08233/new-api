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

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/wendao"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const runeSumPath = "/api/game/wendao/rune-sum"

// 完全从公开算笼独立搜索，不读取服务端密钥或存档。
func solvePublicRuneSum(t *testing.T, view map[string]any) [4][4]int {
	t.Helper()
	var cages []wendao.RuneSumCage
	raw, err := common.Marshal(view["cages"])
	require.NoError(t, err)
	require.NoError(t, common.Unmarshal(raw, &cages))
	require.NotEmpty(t, cages)
	require.Less(t, len(cages), 16)
	var used [16]bool
	for i, cage := range cages {
		item := view["cages"].([]any)[i].(map[string]any)
		require.ElementsMatch(t, []string{"op", "target", "cells"}, slices.Collect(maps.Keys(item)))
		require.NotEmpty(t, cage.Cells)
		require.LessOrEqual(t, len(cage.Cells), 3)
		for _, cell := range cage.Cells {
			require.False(t, used[cell])
			used[cell] = true
		}
	}
	require.NotContains(t, used, false)
	var grid [4][4]int
	var search func(int) bool
	search = func(index int) bool {
		if index == 16 {
			for _, cage := range cages {
				total := 0
				for _, cell := range cage.Cells {
					total += grid[cell/4][cell%4]
				}
				if cage.Op == "-" {
					first := cage.Cells[0]
					total = 2*grid[first/4][first%4] - total
					if total < 0 {
						total = -total
					}
				}
				if total != cage.Target {
					return false
				}
			}
			return true
		}
		r, c := index/4, index%4
	digits:
		for digit := 1; digit <= 4; digit++ {
			for j := range 4 {
				if j < r && grid[j][c] == digit || j < c && grid[r][j] == digit {
					continue digits
				}
			}
			grid[r][c] = digit
			if search(index + 1) {
				return true
			}
		}
		return false
	}
	require.True(t, search(0))
	return grid
}

func TestRuneSumFullDoesNotClaimReward(t *testing.T) {
	t.Setenv("WENDAO_RUNE_SUM_PREVIOUS_KEYS", "")
	p := newRelicPlayer(t)
	editWendao(t, p, func(s *wendao.Save) {
		s.Hero.Layer = wendao.MaxLayer
		s.Hero.Exp = wendao.ExpNeed(s.Hero.Realm, s.Hero.Layer)
	})
	before := saveOf(t, p)
	view := p.ok(http.MethodGet, runeSumPath, nil)
	require.Equal(t, true, view["full"])
	assert.NotContains(t, view, "reward")
	body := map[string]any{"request_id": "full", "expected_day": relicUTC, "grid": solvePublicRuneSum(t, view)}
	want := map[string]any{"success": false, "message": i18n.Translate(i18n.LangEn, i18n.MsgGameShopItemLimit)}
	assert.Equal(t, want, p.call(http.MethodPost, runeSumPath+"/solve", body))
	assert.Equal(t, before, saveOf(t, p))
	assert.Zero(t, p.balance())
}

func TestRuneSumConcurrentSettlement(t *testing.T) {
	for _, mode := range []string{"same", "distinct"} {
		t.Run(mode, func(t *testing.T) {
			t.Setenv("WENDAO_RUNE_SUM_PREVIOUS_KEYS", "")
			p := newRelicPlayer(t)
			gameTestWAL(t, p.env)
			before := saveOf(t, p)
			view := p.ok(http.MethodGet, runeSumPath, nil)
			require.ElementsMatch(t, []string{"day", "cages", "solves", "done"}, slices.Collect(maps.Keys(view)))
			assert.Equal(t, relicUTC, view["day"])
			assert.Equal(t, false, view["done"])
			assert.Equal(t, 0., view["solves"])
			assert.Equal(t, "private, no-store", p.send(http.MethodGet, runeSumPath, nil).Header().Get("Cache-Control"))
			grid := solvePublicRuneSum(t, view)
			for _, url := range []string{runeSumPath, runeSumPath + "/solve"} {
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
			wrong[0][0] = grid[0][1]
			bad["grid"] = wrong
			stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
			assert.Equal(t, stale, p.fails(http.MethodPost, runeSumPath, bad))
			assert.Equal(t, before, saveOf(t, p))
			want := maps.Clone(view)
			want["done"], want["solves"] = true, 1.
			want["reward"] = map[string]any{"exp": 10.}
			wins := 0
			for _, reply := range concurrentWendaoRequests(t, p, runeSumPath+"/solve", len(bodies), bodies...) {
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
				assert.ElementsMatch(t, []string{"rune_sum_result", "events", "replayed"}, slices.Collect(maps.Keys(data)))
				assert.Equal(t, want, data["rune_sum_result"])
				assert.Equal(t, []any{map[string]any{"k": "hero_exp", "n": 10., "exp": 10.}}, data["events"])
			}
			assert.Equal(t, 1, wins)
			assert.Equal(t, want, p.ok(http.MethodGet, runeSumPath, nil))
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
				assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, runeSumPath, bad))
				now := wendaoNow().Add(time.Second)
				wendaoNow = func() time.Time { return now }
				next := p.ok(http.MethodGet, runeSumPath, nil)
				assert.Equal(t, "2024-01-02", next["day"])
				assert.Equal(t, want, next["history"])
				replay := p.ok(http.MethodPost, runeSumPath, bodies[0])
				assert.Equal(t, true, replay["replayed"])
				assert.Equal(t, want, replay["rune_sum_result"])
				assert.ElementsMatch(t, []string{"rune_sum_result", "events", "replayed"}, slices.Collect(maps.Keys(replay)))
				bad["request_id"] = "stale"
				bad["grid"] = grid
				assert.Equal(t, stale, p.fails(http.MethodPost, runeSumPath, bad))
				assert.Equal(t, after, saveOf(t, p))
			}
		})
	}
}

func TestRuneSumCorruptReceiptReturnsStaleState(t *testing.T) {
	t.Setenv("WENDAO_RUNE_SUM_PREVIOUS_KEYS", "")
	p := newRelicPlayer(t)
	view := p.ok(http.MethodGet, runeSumPath, nil)
	body := map[string]any{"request_id": "solve", "expected_day": relicUTC, "grid": solvePublicRuneSum(t, view)}
	p.ok(http.MethodPost, runeSumPath, body)
	raw, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	bad := strings.Replace(raw, `"initial":[`, `"initial":[1e999,`, 1)
	require.NotEqual(t, raw, bad)
	_, err = model.UpdateGameSave(p.user.Id, wendao.SaveKey, func(string) (string, error) { return bad, nil })
	require.NoError(t, err)
	want := map[string]any{"success": false, "message": i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)}
	assert.Equal(t, want, p.call(http.MethodGet, runeSumPath, nil))
	assert.Equal(t, want, p.call(http.MethodPost, runeSumPath+"/solve", body))
	after, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	assert.Equal(t, bad, after)
}

func TestRuneSumStrictJSON(t *testing.T) {
	t.Setenv("WENDAO_RUNE_SUM_PREVIOUS_KEYS", "")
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
		prefix + "[1,2,3,4,1,2,3,4,1,2,3,4,1,2,3,4]}",
	}
	for _, item := range []string{"null", "-0", "-1", "0", "5", "1.0", "1e0", `"0"`, "false", "18446744073709551616"} {
		invalid = append(invalid, prefix+"[[1,2,"+item+",4]"+tail)
	}
	for _, raw := range invalid {
		reply := rawPillRefineResponse(t, p, runeSumPath+"/solve", raw)
		assert.Equal(t, false, reply["success"], "%.100s", raw)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), reply["message"], "%.100s", raw)
		assert.Empty(t, reply["data"])
		assert.NotContains(t, reply, "detail")
	}
	assert.Equal(t, before, saveOf(t, p))
}
