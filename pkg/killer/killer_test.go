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

package killer

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenBoards(t *testing.T) {
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var vectors []struct {
		Seed     uint32  `json:"seed"`
		Puzzle   Puzzle  `json:"puzzle"`
		Solution [][]int `json:"solution"`
	}
	require.NoError(t, common.Unmarshal(raw, &vectors))
	require.Len(t, vectors, 9)
	for _, v := range vectors {
		p, g, err := Generate(v.Puzzle.Level, v.Seed)
		require.NoError(t, err)
		require.Equal(t, v.Puzzle, p)
		require.Equal(t, v.Solution, g)
		require.True(t, Verify(p, g))
		assert.Equal(t, 2, p.BoxRows)
		assert.Equal(t, p.Size/2, p.BoxCols)
		given := 0
		for r, row := range p.Clues {
			for c, d := range row {
				if d != 0 {
					given++
					assert.Equal(t, d, g[r][c])
				}
			}
		}
		assert.Equal(t, []int{0, 4, 6, 2}[p.Level], given)
		for _, cage := range p.Cages {
			assert.LessOrEqual(t, len(cage.Cells), p.Level+2)
			sum := 0
			for _, cell := range cage.Cells {
				sum += g[cell/p.Size][cell%p.Size]
			}
			assert.Equal(t, cage.Target, sum)
		}
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		assert.ErrorIs(t, err, ErrLevel)
	}
}

func rowPuzzle() Puzzle {
	p := Puzzle{Level: 1, Size: 4, BoxRows: 2, BoxCols: 2}
	for i := 0; i < 16; i += 4 {
		p.Clues = append(p.Clues, make([]int, 4))
		p.Cages = append(p.Cages, Cage{Cells: []int{i + 1, i + 3, i, i + 2}, Target: 10})
	}
	return p
}

func TestAcceptAnyCompletion(t *testing.T) {
	p := rowPuzzle()
	a := [][]int{{1, 2, 3, 4}, {3, 4, 1, 2}, {2, 1, 4, 3}, {4, 3, 2, 1}}
	b := [][]int{{2, 1, 4, 3}, {4, 3, 2, 1}, {1, 2, 3, 4}, {3, 4, 1, 2}}
	require.True(t, Verify(p, a))
	require.True(t, Verify(p, b))
	assert.False(t, Verify(p, [][]int{a[0], a[2], a[1], a[3]}), "Latin square with repeated box digits")
	assert.False(t, Verify(p, [][]int{a[0], a[1], a[0], a[1]}), "repeated column digits")
	assert.False(t, Verify(p, a[:3]))
	assert.False(t, Verify(p, [][]int{a[0][:3], a[1], a[2], a[3]}))
	p.Clues[0][0] = 1
	assert.True(t, Verify(p, a))
	assert.False(t, Verify(p, b))
	for _, bad := range []int{-1, 0, 1, 5} {
		a[0][1] = bad
		assert.False(t, Verify(p, a))
	}
}

func TestCagesRequireBothDistinctDigitsAndExactSum(t *testing.T) {
	p := rowPuzzle()
	grid := [][]int{{1, 2, 3, 4}, {3, 4, 1, 2}, {2, 1, 4, 3}, {4, 3, 2, 1}}
	// 4+1+4 has the right sum for a 2+3+4 cage, but repeats 4 across boxes.
	for _, tc := range []struct {
		cells  []int
		target int
		valid  bool
	}{
		{[]int{5, 10, 6}, 9, false},
		{[]int{5, 6, 7}, 8, false},
		{[]int{5, 6, 7}, 7, true},
	} {
		p.Cages = []Cage{{Cells: tc.cells, Target: tc.target}}
		for v := range 16 {
			if !slices.Contains(tc.cells, v) {
				p.Cages = append(p.Cages, Cage{Cells: []int{v}, Target: grid[v/4][v%4]})
			}
		}
		require.True(t, p.Valid())
		assert.Equal(t, tc.valid, Verify(p, grid))
	}
}

func TestRejectMalformedPuzzle(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*Puzzle)
	}{
		{"dimensions", func(p *Puzzle) { p.BoxRows = 1 }},
		{"level mismatch", func(p *Puzzle) { p.Level = 2 }},
		{"missing cell", func(p *Puzzle) { p.Cages = p.Cages[1:] }},
		{"empty cage", func(p *Puzzle) { p.Cages = append(p.Cages, Cage{}) }},
		{"overlap", func(p *Puzzle) { p.Cages[0].Cells[0] = 4 }},
		{"negative", func(p *Puzzle) { p.Cages[0].Cells[0] = -1 }},
		{"out of bounds", func(p *Puzzle) { p.Cages[0].Cells[0] = 16 }},
		{"wraparound", func(p *Puzzle) { p.Cages[0].Cells[2], p.Cages[1].Cells[2] = 4, 0 }},
		{"impossible sum", func(p *Puzzle) { p.Cages[0].Target = 11 }},
		{"bad clue row", func(p *Puzzle) { p.Clues[1] = nil }},
		{"box clue conflict", func(p *Puzzle) { p.Clues[0][0], p.Clues[1][1] = 2, 2 }},
		{"incompatible clue", func(p *Puzzle) {
			p.Cages = append(p.Cages[1:], Cage{[]int{0, 1}, 3}, Cage{[]int{2, 3}, 7})
			p.Clues[0][0] = 3
		}},
	} {
		p := rowPuzzle()
		tc.change(&p)
		assert.False(t, p.Valid(), tc.name)
		assert.False(t, Verify(p, nil), tc.name)
	}
}

func BenchmarkGenerateVerify(b *testing.B) {
	for _, level := range Levels {
		b.Run([]string{"", "easy", "normal", "hard"}[level.Level], func(b *testing.B) {
			for i := 0; i < b.N; i++ {
				p, g, err := Generate(level.Level, uint32(i))
				if err != nil || !Verify(p, g) {
					b.Fatal("invalid generated puzzle", level.Level, i, err)
				}
			}
		})
	}
}
