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

package wendao

import (
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 独立按行列距离构造点击结果，枚举不超过五步的子集，保留每个盘面的最短解。
var yinYangFlipSolutions = func() map[[16]int][][2]int {
	solutions := make(map[[16]int][][2]int)
	var visit func([16]int, [][2]int, int)
	visit = func(board [16]int, moves [][2]int, start int) {
		if old, ok := solutions[board]; !ok || len(moves) < len(old) {
			solutions[board] = append([][2]int(nil), moves...)
		}
		if len(moves) == 5 {
			return
		}
		for pos := start; pos < 16; pos++ {
			r, c := pos/4, pos%4
			next := board
			for i := range next {
				dr, dc := i/4-r, i%4-c
				if i == pos || (dr*dr == 1 && dc*dc == 1) {
					next[i] ^= 1
				}
			}
			visit(next, append(moves, [2]int{r, c}), pos+1)
		}
	}
	var goal [16]int
	for i := range goal {
		goal[i] = 1
	}
	visit(goal, nil, 0)
	return solutions
}()

func yinYangFlipWin(v *YinYangFlipView, id string) YinYangFlipAction {
	return YinYangFlipAction{id, v.Day, append([][2]int(nil), yinYangFlipSolutions[v.Initial]...)}
}

func TestYinYangFlipDiagonalDailyBoards(t *testing.T) {
	for _, board := range yinYangFlipBoards {
		var initial [16]int
		for i := range initial {
			initial[i] = int(board >> i & 1)
		}
		moves := yinYangFlipSolutions[initial]
		require.GreaterOrEqual(t, len(moves), 3, "initial %v", initial)
		require.LessOrEqual(t, len(moves), 5)
		require.True(t, YinYangFlipAction{Moves: moves}.solves(initial))
	}
	s := relicFixture(t)
	v := s.YinYangFlipViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	assert.Equal(t, v, s.YinYangFlipViewForDay(42, relicNow+86399, relicDay))
	assert.NotEqual(t, v.Initial, s.YinYangFlipViewForDay(43, relicNow, relicDay).Initial)
	assert.NotEqual(t, v.Initial, s.YinYangFlipViewForDay(42, relicNow+86400, "2024-01-02").Initial)
	assert.Empty(t, s.Receipts)
}

func TestYinYangFlipReplayAndSchema23(t *testing.T) {
	s := relicFixture(t)
	legacy, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, legacy, `"schema":23`)
	require.NotContains(t, legacy, "yin_yang_flip")
	s, err = ParseSave(legacy)
	require.NoError(t, err)
	v := s.YinYangFlipViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	a := yinYangFlipWin(v, "retry")
	require.GreaterOrEqual(t, len(a.Moves), 3)
	for _, moves := range [][][2]int{nil, {{0, 0}, {0, 0}}, {{0, -1}}, {{4, 0}}, {{0, 4}}} {
		_, _, err := s.ApplyYinYangFlip(YinYangFlipAction{"bad", v.Day, moves}, 42, relicNow, relicDay)
		require.ErrorIs(t, err, ErrAction)
	}
	bad := a
	bad.Moves = a.Moves[1:]
	miss, events, err := s.ApplyYinYangFlip(bad, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, miss)
	assert.Empty(t, events)
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, legacy, after)
	exp, stock := s.Hero.Exp, s.Sect.Res
	got, events, err := s.ApplyYinYangFlip(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.True(t, got.Done)
	assert.Equal(t, 1, got.Solves)
	assert.Equal(t, len(a.Moves), got.Steps)
	assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, events)
	assert.Equal(t, stock, s.Sect.Res)
	assert.Equal(t, exp+10, s.Hero.Exp)
	a.Moves[0], a.Moves[1] = a.Moves[1], a.Moves[0]
	events[0].Exp = 90
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, s.Schema)
	assert.Equal(t, got, s.YinYangFlipViewForDay(42, relicNow, relicDay))
	assert.Nil(t, s.YinYangFlipViewForDay(43, relicNow, relicDay))
	_, _, err = s.ApplyYinYangFlip(a, 42, relicNow, relicDay)
	assert.ErrorIs(t, err, ErrRequestReused)
	_, _, err = s.ApplyYinYangFlip(yinYangFlipWin(v, "other"), 42, relicNow, relicDay)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestYinYangFlipAcceptsLongerSolution(t *testing.T) {
	s := relicFixture(t)
	view := s.YinYangFlipViewForDay(42, relicNow, relicDay)
	require.NotNil(t, view)
	// 四角和中间两行各点一次，每格恰被翻偶数次。与最短解抵消重合的点击后仍是全阳解。
	var selected [16]bool
	for _, cell := range []int{0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15} {
		selected[cell] = true
	}
	for _, move := range yinYangFlipSolutions[view.Initial] {
		cell := 4*move[0] + move[1]
		selected[cell] = !selected[cell]
	}
	action := YinYangFlipAction{RequestID: "longer", ExpectedDay: view.Day}
	for cell, pressed := range selected {
		if pressed {
			action.Moves = append(action.Moves, [2]int{cell / 4, cell % 4})
		}
	}
	require.Greater(t, len(action.Moves), 5)
	done, events, err := s.ApplyYinYangFlip(action, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.NotNil(t, done)
	assert.Equal(t, len(action.Moves), done.Steps)
	assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, events)
	assert.Equal(t, done, s.YinYangFlipViewForDay(42, relicNow, relicDay))
}

func TestYinYangFlipMidnightReplayArchiveExpiryAndRollback(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		start := time.Now()
		now := relicNow + 86399
		const tomorrow = "2024-01-02"
		s := relicFixture(t)
		s.Hero.Last = now
		first := yinYangFlipWin(s.YinYangFlipViewForDay(42, now, relicDay), "first")
		done, events, err := s.ApplyYinYangFlip(first, 42, now, relicDay)
		require.NoError(t, err)
		for i := range ReceiptKeep {
			require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", now))
		}
		require.Len(t, s.YinYangFlipArchive, 1)
		assert.ErrorIs(t, s.Admit("first", "different", now), ErrRequestReused)
		<-time.After(time.Second)
		midnight := now + int64(time.Since(start)/time.Second)
		next := s.YinYangFlipViewForDay(42, midnight, tomorrow)
		require.NotNil(t, next)
		assert.False(t, next.Done)
		assert.Equal(t, tomorrow, next.Day)
		assert.Equal(t, done, next.History)
		second := yinYangFlipWin(next, "second")
		_, _, err = s.ApplyYinYangFlip(second, 42, now, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		dayTwo, _, err := s.ApplyYinYangFlip(second, 42, now+1, tomorrow)
		require.NoError(t, err)
		assert.Equal(t, 2, dayTwo.Solves)
		raw, err := s.Encode()
		require.NoError(t, err)
		s, err = ParseSave(raw)
		require.NoError(t, err)
		assert.Nil(t, s.YinYangFlipViewForDay(42, now, relicDay))
		_, _, err = s.ApplyYinYangFlip(first, 42, now, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
		replay, again, err := s.ApplyYinYangFlip(first, 42, now+86400, tomorrow)
		require.ErrorIs(t, err, ErrReplayed)
		assert.Equal(t, done, replay)
		assert.Equal(t, events, again)
		_, _, err = s.ApplyYinYangFlip(first, 42, now+86401, "2024-01-03")
		require.ErrorIs(t, err, ErrStaleState)
		after, err := s.Encode()
		require.NoError(t, err)
		assert.Equal(t, raw, after)
		require.NoError(t, s.Admit("future", "other", now+2))
		_, _, err = s.ApplyYinYangFlip(second, 42, now+1, tomorrow)
		require.ErrorIs(t, err, ErrStaleState, "only a receipt advanced the clock")
		require.NoError(t, s.Admit("pruned", "other", now+2*86400+1))
		require.Empty(t, s.YinYangFlipArchive)
		later := s.YinYangFlipViewForDay(42, now+2*86400+1, "2024-01-04")
		require.NotNil(t, later)
		assert.Nil(t, later.History)
		assert.Equal(t, 2, later.Solves)
	})
}

func TestYinYangFlipCapacityAndCrossPuzzleID(t *testing.T) {
	s := relicFixture(t)
	a := yinYangFlipWin(s.YinYangFlipViewForDay(42, relicNow, relicDay), "shared")
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 10
	s.Hero.Last -= 60
	require.True(t, s.YinYangFlipViewForDay(42, relicNow, relicDay).Full)
	_, _, err := s.ApplyYinYangFlip(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, s.Receipts)
	assert.Equal(t, relicNow-60, s.Hero.Last)
	s.Hero.Last = relicNow
	require.NoError(t, s.Admit("shared", "different", relicNow))
	_, _, err = s.ApplyYinYangFlip(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrRequestReused)
	a.RequestID = "boundary"
	_, _, err = s.ApplyYinYangFlip(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
}

func TestYinYangFlipArchiveRejectsCorruption(t *testing.T) {
	s := relicFixture(t)
	a := yinYangFlipWin(s.YinYangFlipViewForDay(42, relicNow, relicDay), "signed")
	done, _, err := s.ApplyYinYangFlip(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.NoError(t, s.Admit("other", "other", relicNow+86400))
	raw, err := s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	require.NoError(t, err)
	board, err := common.Marshal(done.Initial)
	require.NoError(t, err)
	for _, pair := range [][2]string{
		{`"yin_yang_flip":`, `"YIN_YANG_FLIP":`},
		{`"yin_yang_flip":`, `"yin_yang_flip":null,"yin_yang_flip":`},
		{`"yin_yang_flip_archive":`, `"bell_chime_archive":`},
		{`"yin_yang_flip_archive":`, `"yin_yang_flip_archive":[],"yin_yang_flip_archive":`},
		{`"initial":` + string(board), `"initial":` + strings.TrimSuffix(string(board), "]") + ",0]"},
		{`"exp":10}`, `"exp":10.0000000000000000001}`},
		{`"moves":`, `"moves":null,"moves":`},
		{`"solves":1`, `"solves":2`},
		{`"hero_exp"`, `"res"`},
	} {
		bad := strings.Replace(raw, pair[0], pair[1], 1)
		require.NotEqual(t, raw, bad, pair[0])
		_, err := ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState, pair[0])
	}
	s.YinYangFlipArchive = nil
	assert.Nil(t, s.YinYangFlipViewForDay(42, relicNow+86400, "2024-01-02"))
}
