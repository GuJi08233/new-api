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
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const qiSlidePath = "/api/game/wendao/qi-slide"

// 只用 GET 返回的九个数字和步数上限求解。
func solvePublicQiSlide(board []any, remaining int) []int {
	if slices.Equal(board, []any{1., 2., 3., 4., 5., 6., 7., 8., 0.}) {
		return []int{}
	}
	if remaining == 0 {
		return nil
	}
	blank := slices.Index(board, 0.)
	for cell := range board {
		dx, dy := cell%3-blank%3, cell/3-blank/3
		if dx*dx+dy*dy != 1 {
			continue
		}
		next := slices.Clone(board)
		next[blank], next[cell] = next[cell], next[blank]
		if path := solvePublicQiSlide(next, remaining-1); path != nil {
			return append([]int{cell}, path...)
		}
	}
	return nil
}

func TestQiSlideConcurrentSettlement(t *testing.T) {
	for _, mode := range []string{"same", "distinct"} {
		t.Run(mode, func(t *testing.T) {
			p := newRelicPlayer(t)
			gameTestWAL(t, p.env)
			before := saveOf(t, p)
			view := p.ok(http.MethodGet, qiSlidePath, nil)
			require.ElementsMatch(t, []string{"day", "initial", "par", "solves", "done"}, slices.Collect(maps.Keys(view)))
			assert.Equal(t, relicUTC, view["day"])
			assert.Equal(t, false, view["done"])
			assert.Equal(t, 0., view["solves"])
			assert.Equal(t, "private, no-store", p.send(http.MethodGet, qiSlidePath, nil).Header().Get("Cache-Control"))
			board := view["initial"].([]any)
			require.ElementsMatch(t, []any{1., 2., 3., 4., 5., 6., 7., 8., 0.}, board)
			par := int(view["par"].(float64))
			require.GreaterOrEqual(t, par, 4)
			require.LessOrEqual(t, par, 8)
			moves := solvePublicQiSlide(board, par)
			require.Len(t, moves, par)
			bodies := make([]map[string]any, 8)
			for i := range bodies {
				id := "same"
				if mode == "distinct" {
					id = strconv.Itoa(i)
				}
				bodies[i] = map[string]any{"request_id": id, "expected_day": relicUTC, "moves": moves}
			}
			bad := maps.Clone(bodies[0])
			wrong := slices.Clone(moves)
			wrong[0] = slices.Index(board, 0.)
			bad["moves"] = wrong
			stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
			assert.Equal(t, stale, p.fails(http.MethodPost, qiSlidePath, bad))
			assert.Equal(t, before, saveOf(t, p))
			want := maps.Clone(view)
			want["done"], want["solves"], want["steps"] = true, 1., view["par"]
			want["reward"] = map[string]any{"exp": 10.}
			want["final"] = []any{1., 2., 3., 4., 5., 6., 7., 8., 0.}
			wins := 0
			for _, reply := range concurrentWendaoRequests(t, p, qiSlidePath+"/solve", len(bodies), bodies...) {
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
				assert.ElementsMatch(t, []string{"qi_slide_result", "events", "replayed"}, slices.Collect(maps.Keys(data)))
				assert.Equal(t, want, data["qi_slide_result"])
				assert.Equal(t, []any{map[string]any{"k": "hero_exp", "n": 10., "exp": 10.}}, data["events"])
			}
			assert.Equal(t, 1, wins)
			assert.Equal(t, want, p.ok(http.MethodGet, qiSlidePath, nil))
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
				assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, qiSlidePath, bad))
				now := wendaoNow().Add(time.Second)
				wendaoNow = func() time.Time { return now }
				next := p.ok(http.MethodGet, qiSlidePath, nil)
				assert.Equal(t, "2024-01-02", next["day"])
				assert.Equal(t, want, next["history"])
				assert.Equal(t, true, p.ok(http.MethodPost, qiSlidePath, bodies[0])["replayed"])
				bad["request_id"] = "stale"
				bad["moves"] = moves
				assert.Equal(t, stale, p.fails(http.MethodPost, qiSlidePath, bad))
				assert.Equal(t, after, saveOf(t, p))
			}
		})
	}
}

func TestQiSlideStrictJSON(t *testing.T) {
	p := newRelicPlayer(t)
	before := saveOf(t, p)
	const prefix = `{"request_id":"strict","expected_day":"2024-01-01","moves":`
	const valid = prefix + "[1,4,7,8]}"
	invalid := []string{
		"null", valid + "{}", valid + strings.Repeat(" ", gameRequestMaxBytes),
		strings.Replace(valid, "strict", " space", 1),
		strings.Replace(valid, "strict", "\xff", 1),
		strings.Replace(valid, "2024-01-01", "2024-02-30", 1),
		strings.Replace(valid, "2024-01-01", "2024-1-1", 1),
		strings.Replace(valid, `"moves"`, `"Moves"`, 1),
		strings.Replace(valid, `"moves"`, `"extra":0,"moves"`, 1),
		strings.Replace(valid, `"moves"`, `"moves":[],"mo\u0076es"`, 1),
		prefix + "[1,2,3]}", prefix + "[1,2,3,4,5,6,7,8,0]}",
	}
	for _, item := range []string{"null", "-0", "-1", "9", "1.0", "2e0", `"0"`, "false", "18446744073709551616"} {
		invalid = append(invalid, prefix+"[1,4,"+item+",8]}")
	}
	for _, raw := range invalid {
		reply := rawPillRefineResponse(t, p, qiSlidePath+"/solve", raw)
		assert.Equal(t, false, reply["success"], "%.100s", raw)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), reply["message"], "%.100s", raw)
		assert.Empty(t, reply["data"])
		assert.NotContains(t, reply, "detail")
	}
	assert.Equal(t, before, saveOf(t, p))
}
