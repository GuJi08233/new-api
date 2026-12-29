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

package sandwich

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSharedBoards(t *testing.T) {
	var golden struct {
		Boards []struct {
			Puzzle   Puzzle  `json:"puzzle"`
			Seed     uint32  `json:"seed"`
			Solution [][]int `json:"solution"`
		} `json:"boards"`
	}
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Len(t, golden.Boards, 12)
	for _, board := range golden.Boards {
		p, grid, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		require.Equal(t, board.Puzzle, p)
		require.Equal(t, board.Solution, grid)
		require.True(t, Verify(p, grid))
		for _, edge := range [][]int{p.RowClues, p.ColClues} {
			assert.Contains(t, edge, 0)
			count, positive := 0, 0
			for _, sum := range edge {
				if sum >= 0 {
					count++
				}
				if sum > 0 {
					positive++
				}
			}
			assert.GreaterOrEqual(t, count, p.Size-1)
			assert.Positive(t, positive)
		}
		for _, row := range p.Clues {
			nonzero := 0
			for _, v := range row {
				if v != 0 {
					nonzero++
				}
			}
			assert.Positive(t, nonzero)
			assert.Less(t, nonzero, p.Size)
		}
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		assert.ErrorIs(t, err, ErrLevel)
	}
}

func TestAnyMatchingLatinSquare(t *testing.T) {
	p := Puzzle{Level: 1, Size: 4,
		Clues:    [][]int{{0, 2, 0, 0}, {0, 0, 0, 0}, {0, 0, 0, 0}, {0, 0, 0, 0}},
		RowClues: []int{5, 0, -1, 0}, ColClues: []int{5, 0, 0, -1}}
	a := [][]int{{1, 2, 3, 4}, {2, 3, 4, 1}, {3, 4, 1, 2}, {4, 1, 2, 3}}
	b := [][]int{{4, 2, 3, 1}, {2, 3, 1, 4}, {3, 1, 4, 2}, {1, 4, 2, 3}}
	require.True(t, Verify(p, a))
	require.True(t, Verify(p, b))
	p.Clues[0][1] = 3
	assert.False(t, Verify(p, a), "a valid Latin square cannot overwrite givens")
	p.Clues[0][1] = 0
	for _, edge := range [][]int{p.RowClues, p.ColClues} {
		edge[1] = 2
		assert.False(t, Verify(p, a), "adjacent endpoints have sum zero")
		edge[1] = 0
		edge[0] = 0
		assert.False(t, Verify(p, a), "zero is a constraint")
		edge[0] = -1
		assert.True(t, Verify(p, a))
	}
	// Column order 0,1,3,2 creates gaps containing only one digit.
	partial := [][]int{{1, 2, 4, 3}, {2, 3, 1, 4}, {3, 4, 2, 1}, {4, 1, 3, 2}}
	p.RowClues = []int{2, 0, 2, 0}
	p.ColClues = []int{5, 0, 0, 0}
	assert.True(t, Verify(p, partial))
	p.RowClues[2] = 3
	assert.False(t, Verify(p, partial))
}

func TestMalformedPuzzleAndGrid(t *testing.T) {
	p, grid, err := Generate(1, 42)
	require.NoError(t, err)
	for _, mutate := range []func(*Puzzle){
		func(p *Puzzle) { p.Level = 2 },
		func(p *Puzzle) { p.Size = 0 },
		func(p *Puzzle) { p.Clues = nil },
		func(p *Puzzle) { p.Clues[2] = p.Clues[2][:3] },
		func(p *Puzzle) { p.Clues[0][0] = -1 },
		func(p *Puzzle) { p.Clues[0][1] = 5 },
		func(p *Puzzle) { p.Clues[0][0], p.Clues[0][1] = 2, 2 },
		func(p *Puzzle) { p.Clues[0][0], p.Clues[1][0] = 3, 3 },
		func(p *Puzzle) { p.RowClues = nil },
		func(p *Puzzle) { p.ColClues = append(p.ColClues, 0) },
		func(p *Puzzle) { p.RowClues[0] = -2 },
		func(p *Puzzle) { p.ColClues[2] = 6 },
		func(p *Puzzle) { p.ColClues[0] = 1 },
		func(p *Puzzle) { p.RowClues[0] = 5; p.Clues[0] = []int{1, 4, 0, 0} },
	} {
		bad, _, err := Generate(1, 42)
		require.NoError(t, err)
		mutate(&bad)
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, grid))
	}
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, append(grid, grid[0])))
	p.RowClues = []int{-1, -1, -1, -1}
	p.ColClues = []int{-1, -1, -1, -1}
	for r := range p.Clues {
		clear(p.Clues[r])
	}
	for _, v := range []int{0, -1, 5, 1 << 30, grid[0][1]} {
		grid[0][0] = v
		assert.False(t, Verify(p, grid))
	}
	grid[0] = grid[1]
	assert.False(t, Verify(p, grid), "each column must also be a permutation")
	grid[0] = grid[0][:3]
	assert.False(t, Verify(p, grid))
}

func BenchmarkGenerateAndVerify(b *testing.B) {
	for i := 0; i < b.N; i++ {
		p, grid, err := Generate(3, uint32(i))
		if err != nil || !Verify(p, grid) {
			b.Fatal("invalid hard board")
		}
	}
}
