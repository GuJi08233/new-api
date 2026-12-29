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
	yinYangFlipPath      = "/api/game/wendao/yin-yang-flip"
	yinYangFlipSolvePath = yinYangFlipPath + "/solve"
)

func yinYangFlipChallenge(t *testing.T, p *gamePlayer) (map[string]any, [][2]int) {
	t.Helper()
	view := p.ok(http.MethodGet, yinYangFlipPath, nil)
	require.ElementsMatch(t, []string{"day", "initial", "done", "solves"}, slices.Collect(maps.Keys(view)))
	initial, ok := view["initial"].([]any)
	require.True(t, ok)
	require.Len(t, initial, 16)
	// 仅根据公开的初盘求解。每点一格，异或其对角掩码。
	var dark uint16
	for i, cell := range initial {
		require.Contains(t, []any{0.0, 1.0}, cell)
		if cell == 0.0 {
			dark |= 1 << i
		}
	}
	require.NotZero(t, dark)
	queue := []uint16{dark}
	paths := map[uint16][][2]int{dark: nil}
	for head := 0; head < len(queue); head++ {
		board := queue[head]
		if board == 0 {
			return view, paths[board]
		}
		for i, mask := range [...]uint16{
			0x0021, 0x0052, 0x00a4, 0x0048,
			0x0212, 0x0525, 0x0a4a, 0x0484,
			0x2120, 0x5250, 0xa4a0, 0x4840,
			0x1200, 0x2500, 0x4a00, 0x8400,
		} {
			next := board ^ mask
			if _, seen := paths[next]; !seen {
				paths[next] = append(slices.Clone(paths[board]), [2]int{i / 4, i % 4})
				queue = append(queue, next)
			}
		}
	}
	t.Fatal("unreachable daily board")
	return nil, nil
}

func TestWendaoYinYangFlipConcurrentReplayAndIsolation(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	before := saveOf(t, p)
	require.False(t, before.Sect.IsFounded())
	view, moves := yinYangFlipChallenge(t, p)
	assert.Equal(t, relicUTC, view["day"])
	assert.Equal(t, "private, no-store", p.send(http.MethodGet, yinYangFlipPath, nil).Header().Get("Cache-Control"))
	bad := map[string]any{"request_id": "same", "expected_day": relicUTC, "moves": moves[1:]}
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), p.fails(http.MethodPost, yinYangFlipSolvePath, bad))
	assert.Equal(t, before, saveOf(t, p))
	body := map[string]any{"request_id": "same", "expected_day": relicUTC, "moves": moves}
	replies := concurrentWendaoRequests(t, p, yinYangFlipSolvePath, 8, body, body, body, body, body, body, body, body)
	want := maps.Clone(view)
	want["done"], want["solves"] = true, 1.0
	want["reward"] = map[string]any{"exp": 10.0}
	want["steps"] = float64(len(moves))
	wins := 0
	for _, reply := range replies {
		require.Equal(t, true, reply["success"], "%v", reply["message"])
		data := reply["data"].(map[string]any)
		if data["replayed"] == false {
			wins++
		}
		assert.ElementsMatch(t, []string{"yin_yang_flip_result", "replayed", "events"}, slices.Collect(maps.Keys(data)))
		assert.Equal(t, want, data["yin_yang_flip_result"])
		assert.Equal(t, []any{map[string]any{"k": "hero_exp", "n": 10.0, "exp": 10.0}}, data["events"])
	}
	assert.Equal(t, 1, wins)
	assert.Equal(t, true, p.ok(http.MethodPost, yinYangFlipPath, body)["replayed"])
	assert.Equal(t, want, p.ok(http.MethodGet, yinYangFlipPath, nil))
	assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoRequestReused), p.fails(http.MethodPost, yinYangFlipPath, bad))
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

func TestWendaoYinYangFlipConcurrentDistinctIDs(t *testing.T) {
	p := newRelicPlayer(t)
	gameTestWAL(t, p.env)
	_, moves := yinYangFlipChallenge(t, p)
	bodies := make([]map[string]any, 8)
	for i := range bodies {
		bodies[i] = map[string]any{"request_id": strconv.Itoa(i), "expected_day": relicUTC, "moves": moves}
	}
	before := saveOf(t, p)
	wins := 0
	for _, reply := range concurrentWendaoRequests(t, p, yinYangFlipSolvePath, len(bodies), bodies...) {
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

func TestWendaoYinYangFlipStrictJSON(t *testing.T) {
	p := newRelicPlayer(t)
	before := saveOf(t, p)
	const prefix = `{"request_id":"strict","expected_day":"2024-01-01","moves":`
	const valid = prefix + "[[0,1],[2,3],[1,2]]}"
	invalid := []string{
		"", "null", "[]", "{}", valid + "{}", valid + "x", valid + strings.Repeat(" ", gameRequestMaxBytes),
		strings.Replace(valid, `"moves"`, `"hidden":true,"moves"`, 1),
		strings.Replace(valid, `"moves"`, `"Moves"`, 1),
		strings.Replace(valid, `"request_id"`, `"request_id":"other","request_id"`, 1),
		strings.Replace(valid, `"expected_day"`, `"expected_day":"2024-01-01","expected_day"`, 1),
		strings.Replace(valid, `"moves"`, `"moves":[[0,1]],"mo\u0076es"`, 1),
		strings.Replace(valid, "strict", "\xff", 1),
		strings.Replace(valid, "strict", `\ud800`, 1),
		strings.Replace(valid, "strict", " space", 1),
		strings.Replace(valid, `"strict"`, "null", 1),
		strings.Replace(valid, `"2024-01-01"`, "null", 1),
		strings.Replace(valid, "2024-01-01", "2024-02-30", 1),
		prefix + "null}", prefix + "[]}", prefix + "[0,1,2,3]}", prefix + "[[0,1],[2,3],[0,1]]}",
		prefix + "[[1]]}", prefix + "[[1,2,3]]}", prefix + "[null]}", prefix + "[[4,0]]}",
		// 转义键仍要逐对校验原文，不能让定长数组把缺项、null 或 -0 解码成合法的零。
		`{"request_id":"strict","expected_day":"2024-01-01","mo\u0076es":[[0],[1,null],[2,-0]]}`,
		prefix + "[" + strings.Repeat("[0,0],", 16) + "[1,2]]}",
	}
	for _, value := range []string{"-0", "null", "-1", "4", "1.0", "2e0", "18446744073709551616", `"0"`, "{}", "[1]", "false"} {
		invalid = append(invalid, prefix+"[[1,2],[0,"+value+"]]}")
	}
	for _, raw := range invalid {
		reply := rawPillRefineResponse(t, p, yinYangFlipSolvePath, raw)
		assert.Equal(t, false, reply["success"], "%.128s", raw)
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgInvalidParams), reply["message"], "%.128s", raw)
		assert.NotContains(t, reply, "detail")
		assert.Empty(t, reply["data"])
	}
	for _, day := range []string{"2023-12-31", "2024-01-02"} {
		msg := p.fails(http.MethodPost, yinYangFlipPath, map[string]any{"request_id": "other", "expected_day": day, "moves": [][2]int{{1, 2}}})
		assert.Equal(t, i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState), msg)
	}
	assert.Equal(t, before, saveOf(t, p))
}

func TestWendaoYinYangFlipMidnightAndCorruptSave(t *testing.T) {
	p := newRelicPlayer(t)
	_, moves := yinYangFlipChallenge(t, p)
	body := map[string]any{"request_id": "solved", "expected_day": relicUTC, "moves": moves}
	result := p.ok(http.MethodPost, yinYangFlipPath, body)
	editWendao(t, p, func(s *wendao.Save) {
		for i := range wendao.ReceiptKeep {
			require.NoError(t, s.Admit(strconv.Itoa(i), "other", wendaoNow().Unix()))
		}
	})
	require.Len(t, saveOf(t, p).YinYangFlipArchive, 1)
	now := wendaoNow().Add(time.Second)
	wendaoNow = func() time.Time { return now }
	next := p.ok(http.MethodGet, yinYangFlipPath, nil)
	assert.Equal(t, "2024-01-02", next["day"])
	assert.Equal(t, result["yin_yang_flip_result"], next["history"])
	result["replayed"] = true
	assert.Equal(t, result, p.ok(http.MethodPost, yinYangFlipSolvePath, body))
	stale := i18n.Translate(i18n.LangEn, i18n.MsgGameWendaoStaleState)
	now = now.Add(24 * time.Hour)
	assert.Equal(t, stale, p.fails(http.MethodPost, yinYangFlipPath, body))
	assert.NotContains(t, p.ok(http.MethodGet, yinYangFlipPath, nil), "history")
	raw, err := model.GetGameSave(p.user.Id, wendao.SaveKey)
	require.NoError(t, err)
	s := saveOf(t, p)
	for _, bad := range []string{
		strings.Replace(raw, `"yin_yang_flip":{`, `"yin_yang_flip":{"hidden":123456789123456789123456789,`, 1),
		strings.Replace(raw, s.YinYangFlip.MAC, strings.Repeat("0", 64), 1),
		strings.Replace(raw, s.YinYangFlipArchive[0].YinYangFlip.MAC, strings.Repeat("0", 64), 1),
	} {
		require.NotEqual(t, raw, bad)
		_, err := model.UpdateGameSave(p.user.Id, wendao.SaveKey, func(string) (string, error) { return bad, nil })
		require.NoError(t, err)
		for _, method := range []string{http.MethodGet, http.MethodPost} {
			reply := p.call(method, yinYangFlipPath, body)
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
