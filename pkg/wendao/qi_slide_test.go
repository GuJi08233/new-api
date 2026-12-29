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

package wendao

import (
	"slices"
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 独立按行列坐标枚举最短解，不依赖出题表、邻接表或服务端的目标常量。
func qiSlideSolutions() map[[9]int][]int {
	goal := [9]int{1, 2, 3, 4, 5, 6, 7, 8, 0}
	queue := [][9]int{goal}
	paths := map[[9]int][]int{goal: nil}
	for head := 0; head < len(queue); head++ {
		board := queue[head]
		path := paths[board]
		if len(path) == 8 {
			break
		}
		blank := slices.Index(board[:], 0)
		for cell := range board {
			dx, dy := cell%3-blank%3, cell/3-blank/3
			if dx*dx+dy*dy != 1 {
				continue
			}
			next := board
			next[cell], next[blank] = next[blank], next[cell]
			if _, seen := paths[next]; !seen {
				paths[next] = append([]int{blank}, path...)
				queue = append(queue, next)
			}
		}
	}
	return paths
}

func TestQiSlideBoardsAreSolvableAndNondegenerate(t *testing.T) {
	paths := qiSlideSolutions()
	var want [][9]int
	for board, path := range paths {
		assert.Equal(t, len(path), qiSlideDistance(board), "%v", board)
		a := QiSlideAction{"solve", relicDay, path}
		if len(path) < 4 {
			assert.False(t, a.solves(board))
			continue
		}
		want = append(want, board)
		inversions := 0
		for i, left := range board {
			for _, right := range board[i+1:] {
				if right != 0 && left > right {
					inversions++
				}
			}
		}
		assert.Zero(t, inversions%2)
		require.True(t, a.solves(board), "%v", board)
		// 加入一次来回，终盘相同仍不是最短解。
		a.Moves = append([]int{path[0], slices.Index(board[:], 0)}, path...)
		assert.False(t, a.solves(board))
	}
	require.ElementsMatch(t, want, qiSlideBoards)
	for _, board := range [][9]int{{2, 1, 3, 4, 5, 6, 7, 8, 0}, {1, 2, 3, 4, 5, 6, 7, 8, 8}} {
		assert.Equal(t, -1, qiSlideDistance(board))
	}
	s := relicFixture(t)
	v := s.QiSlideViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	assert.Equal(t, v, s.QiSlideViewForDay(42, relicNow+86399, relicDay))
	assert.Len(t, paths[v.Initial], v.Par)
	assert.NotEqual(t, v.Initial, s.QiSlideViewForDay(43, relicNow, relicDay).Initial)
}

func TestQiSlideRejectsInvalidMovesAndInsufficientCapacity(t *testing.T) {
	s := relicFixture(t)
	raw, err := s.Encode()
	require.NoError(t, err)
	require.Contains(t, raw, `"schema":23`)
	require.NotContains(t, raw, "qi_slide")
	s, err = ParseSave(raw)
	require.NoError(t, err)
	v := s.QiSlideViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	path := qiSlideSolutions()[v.Initial]
	blank := slices.Index(v.Initial[:], 0)
	illegal := slices.Clone(path)
	illegal[0] = blank
	unfinished := slices.Clone(path)
	unfinished[len(path)-1] = path[len(path)-3]
	for _, tc := range []struct {
		moves []int
		want  error
	}{
		{illegal, ErrStaleState}, {unfinished, ErrStaleState},
		{[]int{1, 2, 3, 9}, ErrAction}, {[]int{1, 2, -1, 4}, ErrAction},
		{path[:3], ErrAction}, {make([]int, 9), ErrAction},
	} {
		result, events, err := s.ApplyQiSlide(QiSlideAction{"retry", relicDay, tc.moves}, 42, relicNow, relicDay)
		require.ErrorIs(t, err, tc.want)
		assert.Nil(t, result)
		assert.Empty(t, events)
	}
	// 手顺完全正确时也必须绑定当天 UTC 日期，拒绝后不占用编号。
	for _, day := range []string{"2023-12-31", "2024-01-02"} {
		_, _, err := s.ApplyQiSlide(QiSlideAction{"retry", day, path}, 42, relicNow, relicDay)
		require.ErrorIs(t, err, ErrStaleState)
	}
	after, err := s.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, after)
	a := QiSlideAction{"retry", relicDay, path}
	s.Hero.Layer = MaxLayer
	s.Hero.Exp = ExpNeed(s.Hero.Realm, MaxLayer) - 10
	s.Hero.Last -= 60
	require.True(t, s.QiSlideViewForDay(42, relicNow, relicDay).Full)
	_, _, err = s.ApplyQiSlide(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Empty(t, s.Receipts)
	assert.Equal(t, relicNow-60, s.Hero.Last)
	s.Hero.Last = relicNow
	_, _, err = s.ApplyQiSlide(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, s.Hero.Bottleneck())
}

func TestQiSlideMidnightArchiveAndReplay(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		const before = relicNow + 86399
		const tomorrow = "2024-01-02"
		start := time.Now()
		s := relicFixture(t)
		s.Hero.Last = before
		paths := qiSlideSolutions()
		v := s.QiSlideViewForDay(42, before, relicDay)
		require.NotNil(t, v)
		a := QiSlideAction{"first", relicDay, slices.Clone(paths[v.Initial])}
		done, events, err := s.ApplyQiSlide(a, 42, before, relicDay)
		require.NoError(t, err)
		require.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, events)
		a.Moves[0] = (a.Moves[0] + 1) % 9
		events[0].Exp = 99
		for i := range ReceiptKeep {
			require.NoError(t, s.Admit(strconv.Itoa(i), "other", before))
		}
		require.Len(t, s.QiSlideArchive, 1)
		require.ErrorIs(t, s.Admit("first", "other", before), ErrRequestReused)
		<-time.After(time.Second)
		midnight := before + int64(time.Since(start)/time.Second)
		next := s.QiSlideViewForDay(42, midnight, tomorrow)
		require.NotNil(t, next)
		assert.Equal(t, tomorrow, next.Day)
		assert.Equal(t, done, next.History)
		assert.NotEqual(t, v.Initial, next.Initial)
		_, _, err = s.ApplyQiSlide(a, 42, midnight, tomorrow)
		require.ErrorIs(t, err, ErrRequestReused)
		b := QiSlideAction{"first", tomorrow, paths[next.Initial]}
		_, _, err = s.ApplyQiSlide(b, 42, midnight, tomorrow)
		require.ErrorIs(t, err, ErrRequestReused)
		b.RequestID = "second"
		second, _, err := s.ApplyQiSlide(b, 42, midnight, tomorrow)
		require.NoError(t, err)
		assert.Equal(t, 2, second.Solves)
		raw, err := s.Encode()
		require.NoError(t, err)
		s, err = ParseSave(raw)
		require.NoError(t, err)
		assert.Equal(t, 23, s.Schema)
		assert.Nil(t, s.QiSlideViewForDay(43, midnight, tomorrow))
		assert.Nil(t, s.QiSlideViewForDay(42, before, relicDay))
		a.Moves = paths[v.Initial]
		replay, again, err := s.ApplyQiSlide(a, 42, midnight+86399, tomorrow)
		require.ErrorIs(t, err, ErrReplayed)
		assert.Equal(t, done, replay)
		assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, again)
		_, _, err = s.ApplyQiSlide(a, 42, midnight+86400, "2024-01-03")
		require.ErrorIs(t, err, ErrStaleState)
		after, err := s.Encode()
		require.NoError(t, err)
		assert.Equal(t, raw, after)
		require.NoError(t, s.Admit("future", "other", midnight+1))
		_, _, err = s.ApplyQiSlide(b, 42, midnight, tomorrow)
		require.ErrorIs(t, err, ErrStaleState)
		require.NoError(t, s.Admit("prune", "other", midnight+2*86400))
		assert.Empty(t, s.QiSlideArchive)
		later := s.QiSlideViewForDay(42, midnight+2*86400, "2024-01-04")
		require.NotNil(t, later)
		assert.Equal(t, 2, later.Solves)
		assert.Nil(t, later.History)
	})
}

func TestQiSlideRejectsCorruptArchive(t *testing.T) {
	s := relicFixture(t)
	v := s.QiSlideViewForDay(42, relicNow, relicDay)
	require.NotNil(t, v)
	a := QiSlideAction{"signed", relicDay, qiSlideSolutions()[v.Initial]}
	_, _, err := s.ApplyQiSlide(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	require.NoError(t, s.Admit("other", "other", relicNow+86400))
	raw, err := s.Encode()
	require.NoError(t, err)
	_, err = ParseSave(raw)
	require.NoError(t, err)
	initial, err := common.Marshal(v.Initial)
	require.NoError(t, err)
	for _, change := range [][2]string{
		{`"qi_slide":`, `"qi_slide":null,"qi_slide":`},
		{`"qi_slide_archive":`, `"jade_sort_archive":`},
		{string(initial), strings.TrimSuffix(string(initial), "]") + ",0]"},
		{string(initial), `[2,1,3,4,5,6,7,8,0]`},
		{`"moves":`, `"moves":[],"moves":`},
		{`"hero_exp"`, `"res"`},
	} {
		bad := strings.Replace(raw, change[0], change[1], 1)
		require.NotEqual(t, raw, bad)
		_, err = ParseSave(bad)
		assert.ErrorIs(t, err, ErrStaleState, change[0])
	}
	// 合法格式、错误道印也不能用来重放领奖。
	s.QiSlide.MAC = strings.Repeat("0", 64)
	assert.Nil(t, s.QiSlideViewForDay(42, relicNow+86400, "2024-01-02"))
	_, _, err = s.ApplyQiSlide(a, 42, relicNow+86400, "2024-01-02")
	require.ErrorIs(t, err, ErrStaleState)
}

func BenchmarkQiSlideSettlement(b *testing.B) {
	s := &Save{Sect: NewSect(5, relicNow)}
	_, err := s.HeroApply(HeroAction{Type: "create", Class: dungeon.ClassWarrior}, relicNow, relicDay, 0)
	require.NoError(b, err)
	view := s.QiSlideViewForDay(42, relicNow, relicDay)
	require.NotNil(b, view)
	a := QiSlideAction{"solve", relicDay, qiSlideSolutions()[view.Initial]}
	raw, err := s.Encode()
	require.NoError(b, err)
	for b.Loop() {
		_, err := UpdateSave(raw, func(save *Save) error {
			_, _, err := save.ApplyQiSlide(a, 42, relicNow, relicDay)
			return err
		})
		if err != nil {
			b.Fatal(err)
		}
	}
}
