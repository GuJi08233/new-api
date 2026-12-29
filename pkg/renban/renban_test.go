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

package renban

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGolden(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Boards []struct {
			Seed     uint32
			Puzzle   Puzzle
			Solution []int
		}
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Len(t, golden.Boards, 9)
	for _, tc := range golden.Boards {
		p, solution, err := Generate(tc.Puzzle.Difficulty, tc.Seed)
		require.NoError(t, err)
		assert.Equal(t, tc.Puzzle, p)
		assert.Equal(t, tc.Solution, solution)
		require.True(t, Verify(p, solution))
		assert.Contains(t, p.Givens, 0)
		assert.False(t, Verify(p, p.Givens))
		groups := 0
		for _, c := range p.Cages {
			if len(c.Cells) > 1 {
				groups++
			}
		}
		assert.GreaterOrEqual(t, groups, p.Size-1)
	}
	for _, difficulty := range []int{-1, 0, 4} {
		_, _, err := Generate(difficulty, 42)
		assert.ErrorIs(t, err, ErrDifficulty)
	}
}

func TestGenerateAvoidsGroupsThatOnlyRepeatBoxes(t *testing.T) {
	// The first partition for this seed consists of three complete boxes
	// and singletons. It imposes no Renban constraint.
	p, grid, err := Generate(1, 102685344)
	require.NoError(t, err)
	require.True(t, Verify(p, grid))
	assert.True(t, slices.ContainsFunc(p.Cages, func(cage Cage) bool {
		return len(cage.Cells) > 1 && len(cage.Cells) < p.Size
	}), "expected a group that requires a proper consecutive range")
}

func fourByFour(group ...int) Puzzle {
	p := Puzzle{Difficulty: 1, Size: 4, Givens: make([]int, 16)}
	covered := map[int]bool{}
	if len(group) > 0 {
		p.Cages = append(p.Cages, Cage{Cells: group})
		for _, cell := range group {
			covered[cell] = true
		}
	}
	for i := range p.Givens {
		if !covered[i] {
			p.Cages = append(p.Cages, Cage{Cells: []int{i}})
		}
	}
	return p
}

func TestVerifyAcceptsEveryLegalCompletion(t *testing.T) {
	grid := []int{1, 2, 3, 4, 3, 4, 1, 2, 2, 1, 4, 3, 4, 3, 2, 1}
	other := []int{4, 3, 2, 1, 2, 1, 4, 3, 3, 4, 1, 2, 1, 2, 3, 4}
	p := fourByFour(1, 4, 0)
	require.True(t, Verify(p, grid))
	require.True(t, Verify(p, other))
	p.Givens[0], p.Givens[4] = 1, 3
	assert.True(t, Verify(p, grid), "the gap can be filled by 2")
	assert.False(t, Verify(p, other), "fixed digits must match")
	assert.False(t, Verify(fourByFour(0, 4), grid), "gap in a pair")
	assert.False(t, Verify(fourByFour(2, 6, 5, 4), grid), "same digit in distinct rows, columns and boxes")
	for _, bad := range [][]int{
		nil, grid[1:], append(grid, 1),
		{1, 2, 3, 4, 2, 3, 4, 1, 3, 4, 1, 2, 4, 1, 2, 3}, // Latin, but not Sudoku
		{1, 2, 3, 4, 3, 4, 1, 2, 1, 2, 3, 4, 3, 4, 1, 2}, // columns
		{1, 3, 1, 3, 2, 4, 2, 4, 3, 1, 3, 1, 4, 2, 4, 2}, // rows
	} {
		assert.False(t, Verify(fourByFour(), bad))
	}
	for _, digit := range []int{-1, 0, 5} {
		bad := append([]int(nil), grid...)
		bad[0] = digit
		assert.False(t, Verify(fourByFour(), bad))
	}
}

func TestRejectMalformedPuzzle(t *testing.T) {
	for _, cells := range [][]int{{0, 0}, {3, 4}, {0, 2}, {-1}, {16}, {0, 1, 2, 3, 7}} {
		assert.False(t, fourByFour(cells...).Valid())
	}
	p := fourByFour(0, 1, 5)
	p.Givens[0], p.Givens[5] = 1, 4
	assert.False(t, p.Valid(), "the span cannot fit the group")
	p = fourByFour()
	p.Cages = p.Cages[1:]
	assert.False(t, p.Valid())
	p = fourByFour()
	p.Givens[0], p.Givens[5] = 2, 2
	assert.False(t, p.Valid(), "same digit in a box")
	p = fourByFour()
	p.Difficulty = 2
	assert.False(t, p.Valid())
	assert.False(t, Verify(Puzzle{}, nil))
}
