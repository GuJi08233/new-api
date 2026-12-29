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
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func jadeSortWin(v *JadeSortView, id string) JadeSortAction {
	board := v.Initial
	var swaps []int
	for i := 1; i < len(board); i++ {
		for j := i; j > 0 && board[j-1] > board[j]; j-- {
			board[j-1], board[j] = board[j], board[j-1]
			swaps = append(swaps, j-1)
		}
	}
	return JadeSortAction{id, v.Day, swaps}
}

func TestJadeSortDailyBoard(t *testing.T) {
	s := relicFixture(t)
	start := s.JadeSortViewForDay(42, relicNow, relicDay)
	require.NotNil(t, start)
	assert.Equal(t, start, s.JadeSortViewForDay(42, relicNow+86399, relicDay))
	next := s.JadeSortViewForDay(42, relicNow+86400, "2024-01-02")
	other := s.JadeSortViewForDay(43, relicNow, relicDay)
	for _, v := range []*JadeSortView{start, next, other} {
		require.NotNil(t, v)
		assert.ElementsMatch(t, []int{1, 2, 3, 4, 5}, v.Initial[:])
		assert.GreaterOrEqual(t, v.Par, 4)
		assert.LessOrEqual(t, v.Par, 10)
		assert.Len(t, jadeSortWin(v, "win").Swaps, v.Par)
	}
	assert.NotEqual(t, start.Initial, next.Initial)
	assert.NotEqual(t, start.Initial, other.Initial)
}

// 用从目标出发的最短路径独立核对所有 120 个排列，包括完全逆序的十步解。
func TestJadeSortOptimalReplay(t *testing.T) {
	goal := [5]int{1, 2, 3, 4, 5}
	queue := [][5]int{goal}
	paths := map[[5]int][]int{goal: nil}
	for head := 0; head < len(queue); head++ {
		board := queue[head]
		path := paths[board]
		assert.Equal(t, len(path), jadeSortInversions(board), "%v", board)
		action := JadeSortAction{"shortest", relicDay, path}
		assert.Equal(t, len(path) >= 4, action.Valid())
		if action.Valid() {
			assert.True(t, action.solves(board))
			action.Swaps = append([]int{1, 1}, path...)
			assert.False(t, action.solves(board), "sorted but over par")
		}
		for i := range 4 {
			next := board
			next[i], next[i+1] = next[i+1], next[i]
			if _, seen := paths[next]; !seen {
				paths[next] = append([]int{i}, path...)
				queue = append(queue, next)
			}
		}
	}
	require.Len(t, paths, 120)
}

func TestJadeSortRetryAndSchema23(t *testing.T) {
	s := relicFixture(t)
	legacy, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, legacy, `"schema":23`)
	require.NotContains(t, legacy, "jade_sort")
	s, err = ParseSave(legacy)
	require.NoError(t, err)
	v := s.JadeSortViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	a := jadeSortWin(v, "retry")
	bad := a
	bad.Swaps = slices.Clone(a.Swaps)
	bad.Swaps[0] = (bad.Swaps[0] + 1) % 4
	for _, swaps := range [][]int{bad.Swaps, append([]int{0, 0}, a.Swaps...), a.Swaps[:len(a.Swaps)-1]} {
		miss, events, err := s.ApplyJadeSort(JadeSortAction{a.RequestID, v.Day, swaps}, 42, relicNow, relicDay)
		if len(swaps) < 4 || len(swaps) > 10 {
			require.ErrorIs(t, err, ErrAction)
		} else {
			require.ErrorIs(t, err, ErrStaleState)
		}
		assert.Nil(t, miss)
		assert.Empty(t, events)
	}
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, legacy, after)
	exp, stock := s.Hero.Exp, s.Sect.Res
	got, events, err := s.ApplyJadeSort(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.True(t, got.Done)
	assert.Equal(t, 1, got.Solves)
	assert.Equal(t, v.Par, got.Steps)
	assert.Equal(t, &[5]int{1, 2, 3, 4, 5}, got.Final)
	assert.Equal(t, &JadeSortReward{Exp: 10}, got.Reward)
	assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, events)
	assert.Equal(t, stock, s.Sect.Res)
	assert.Equal(t, exp+10, s.Hero.Exp)
	a.Swaps[0] = bad.Swaps[0]
	events[0].Exp = 90
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, s.Schema)
	assert.Equal(t, got, s.JadeSortViewForDay(42, relicNow, relicDay))
	assert.Nil(t, s.JadeSortViewForDay(43, relicNow, relicDay))
	_, _, err = s.ApplyJadeSort(a, 42, relicNow, relicDay)
	assert.ErrorIs(t, err, ErrRequestReused)
	_, _, err = s.ApplyJadeSort(jadeSortWin(v, "other"), 42, relicNow, relicDay)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestJadeSortMidnightReplayArchiveExpiryAndRollback(t *testing.T) {
	const now = relicNow + 86399
	const tomorrow = "2024-01-02"
	s := relicFixture(t)
	s.Hero.Last = now
	first := jadeSortWin(s.JadeSortViewForDay(42, now, relicDay), "first")
	done, events, err := s.ApplyJadeSort(first, 42, now, relicDay)
	require.NoError(t, err)
	for i := range ReceiptKeep {
		require.NoError(t, s.Admit("other-"+strconv.Itoa(i), "other", now))
	}
	require.Len(t, s.JadeSortArchive, 1)
	assert.ErrorIs(t, s.Admit("first", "different", now), ErrRequestReused)
	next := s.JadeSortViewForDay(42, now+1, tomorrow)
	require.NotNil(t, next)
	assert.False(t, next.Done)
	assert.Equal(t, tomorrow, next.Day)
	assert.Equal(t, done, next.History)
	second := jadeSortWin(next, "second")
	_, _, err = s.ApplyJadeSort(second, 42, now, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	dayTwo, _, err := s.ApplyJadeSort(second, 42, now+1, tomorrow)
	require.NoError(t, err)
	assert.Equal(t, 2, dayTwo.Solves)
	raw, err := s.Encode()
	require.NoError(t, err)
	s, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Nil(t, s.JadeSortViewForDay(42, now, relicDay))
	_, _, err = s.ApplyJadeSort(first, 42, now, relicDay)
	require.ErrorIs(t, err, ErrStaleState)
	replay, again, err := s.ApplyJadeSort(first, 42, now+86400, tomorrow)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, done, replay)
	assert.Equal(t, events, again)
	_, _, err = s.ApplyJadeSort(first, 42, now+86401, "2024-01-03")
	require.ErrorIs(t, err, ErrStaleState)
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)
	require.NoError(t, s.Admit("future", "other", now+2))
	_, _, err = s.ApplyJadeSort(second, 42, now+1, tomorrow)
	require.ErrorIs(t, err, ErrStaleState, "only a receipt advanced the clock")
	require.NoError(t, s.Admit("pruned", "other", now+2*86400+1))
	require.Empty(t, s.JadeSortArchive)
	later := s.JadeSortViewForDay(42, now+2*86400+1, "2024-01-04")
	require.NotNil(t, later)
	assert.Nil(t, later.History)
	assert.Equal(t, 2, later.Solves)
}

func TestJadeSortCapacityAndCrossPuzzleID(t *testing.T) {
	s := relicFixture(t)
	a := jadeSortWin(s.JadeSortViewForDay(42, relicNow, relicDay), "shared")
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 10
	s.Hero.Last -= 60
	require.True(t, s.JadeSortViewForDay(42, relicNow, relicDay).Full)
	_, _, err := s.ApplyJadeSort(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, s.Receipts)
	assert.Equal(t, relicNow-60, s.Hero.Last)
	s.Hero.Last = relicNow
	require.NoError(t, s.Admit("shared", "different", relicNow))
	_, _, err = s.ApplyJadeSort(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrRequestReused)
	a.RequestID = "boundary"
	_, _, err = s.ApplyJadeSort(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
}

func TestJadeSortArchiveRejectsCorruption(t *testing.T) {
	s := relicFixture(t)
	a := jadeSortWin(s.JadeSortViewForDay(42, relicNow, relicDay), "signed")
	done, _, err := s.ApplyJadeSort(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.NoError(t, s.Admit("other", "other", relicNow+86400))
	raw, err := s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	require.NoError(t, err)
	board, err := common.Marshal(done.Initial)
	require.NoError(t, err)
	for _, pair := range [][2]string{
		{`"jade_sort":`, `"JADE_SORT":`},
		{`"jade_sort":`, `"jade_sort":null,"jade_sort":`},
		{`"jade_sort_archive":`, `"bell_chime_archive":`},
		{`"jade_sort_archive":`, `"jade_sort_archive":[],"jade_sort_archive":`},
		{`"initial":` + string(board), `"initial":` + strings.TrimSuffix(string(board), "]") + ",0]"},
		{`"exp":10}`, `"exp":10.0000000000000000001}`},
		{`"swaps":`, `"swaps":null,"swaps":`},
		{`"solves":1`, `"solves":2`},
		{`"hero_exp"`, `"res"`},
	} {
		bad := strings.Replace(raw, pair[0], pair[1], 1)
		require.NotEqual(t, raw, bad, pair[0])
		_, err := ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState, pair[0])
	}
	s.JadeSortArchive = nil
	assert.Nil(t, s.JadeSortViewForDay(42, relicNow+86400, "2024-01-02"))
}
