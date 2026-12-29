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
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func qiSlideSolution(initial [9]int) []int {
	type node struct {
		board [9]int
		path  []int
	}
	queue := []node{{board: initial}}
	seen := map[[9]int]bool{initial: true}
	for head := 0; head < len(queue); head++ {
		current := queue[head]
		if current.board == qiSlideGoal {
			return current.path
		}
		blank := slices.Index(current.board[:], 0)
		for _, cell := range qiSlideAdjacent[blank] {
			next := current.board
			next[blank], next[cell] = next[cell], next[blank]
			if seen[next] {
				continue
			}
			seen[next] = true
			path := append(slices.Clone(current.path), cell)
			queue = append(queue, node{board: next, path: path})
		}
	}
	return nil
}

func TestQiSlideBoardsAreSolvableAndNondegenerate(t *testing.T) {
	s := relicFixture(t)
	for _, userID := range []int{1, 2, 42, 99} {
		for day := int64(1704067200); day <= 1704326400; day += 86400 {
			view := s.QiSlideViewForDay(userID, day, time.Unix(day, 0).UTC().Format(time.DateOnly))
			require.NotNil(t, view)
			assert.GreaterOrEqual(t, view.Par, 4)
			assert.LessOrEqual(t, view.Par, 8)
			path := qiSlideSolution(view.Initial)
			assert.Len(t, path, view.Par)
			assert.True(t, (QiSlideAction{RequestID: "solve", ExpectedDay: view.Day, Moves: path}).solves(view.Initial))
		}
	}
}

func TestQiSlideApplyReplayAndParameterReuse(t *testing.T) {
	s := relicFixture(t)
	view := s.QiSlideViewForDay(42, relicNow, relicDay)
	require.NotNil(t, view)
	path := qiSlideSolution(view.Initial)
	a := QiSlideAction{RequestID: "qi-replay", ExpectedDay: view.Day, Moves: path}
	result, events, err := s.ApplyQiSlide(a, 42, relicNow, relicDay)
	require.NoError(t, err)
	assert.True(t, result.Done)
	assert.Equal(t, []Ev{{K: "hero_exp", N: 10, Exp: 10}}, events)
	replay, replayEvents, err := s.ApplyQiSlide(a, 42, relicNow, relicDay)
	require.ErrorIs(t, err, ErrReplayed)
	assert.Equal(t, result, replay)
	assert.Equal(t, events, replayEvents)
	a.Moves = append([]int(nil), path...)
	a.Moves[0] = qiSlideAdjacent[slices.Index(view.Initial[:], 0)][0]
	_, _, err = s.ApplyQiSlide(a, 42, relicNow, relicDay)
	assert.ErrorIs(t, err, ErrRequestReused)
}
