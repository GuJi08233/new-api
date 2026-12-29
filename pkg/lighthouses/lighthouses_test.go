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

package lighthouses

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenBoards(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Boards []struct {
			Seed     uint32  `json:"seed"`
			Puzzle   Puzzle  `json:"puzzle"`
			Solution [][]int `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Len(t, golden.Boards, 16)
	for _, fixture := range golden.Boards {
		p, ships, err := Generate(fixture.Puzzle.Level, fixture.Seed)
		require.NoError(t, err)
		assert.Equal(t, fixture.Puzzle, p)
		assert.Equal(t, fixture.Solution, ships)
		assert.True(t, Verify(p, ships))
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 42)
		assert.ErrorIs(t, err, ErrLevel)
	}
}

func TestGeneratedBoardsRequireShips(t *testing.T) {
	// Formerly all-zero clues at each size, plus the 6x6 covered sea.
	for _, tc := range []struct {
		level int
		seed  uint32
	}{{1, 10}, {2, 4}, {3, 63}, {2, 1510}} {
		p, ships, err := Generate(tc.level, tc.seed)
		require.NoError(t, err)
		assert.True(t, Verify(p, ships))
		empty := make([][]int, p.Size)
		for i := range empty {
			empty[i] = make([]int, p.Size)
		}
		assert.False(t, Verify(p, empty), "level %d seed %d", tc.level, tc.seed)
	}
}

func seaPuzzle(clue int) Puzzle {
	p := Puzzle{Level: 1, Size: 5}
	for range p.Size {
		p.Clues = append(p.Clues, []int{-1, -1, -1, -1, -1})
	}
	p.Clues[0][0] = clue
	return p
}

func fleet(indices ...int) [][]int {
	ships := make([][]int, 5)
	for i := range ships {
		ships[i] = make([]int, 5)
	}
	for _, i := range indices {
		ships[i/5][i%5] = 1
	}
	return ships
}

func TestSightAndSeparation(t *testing.T) {
	for _, tc := range []struct {
		name  string
		clue  int
		ships []int
		valid bool
	}{
		{"east", 1, []int{2}, true},
		{"south", 1, []int{20}, true},
		{"unseen ships allowed", 1, []int{4, 12, 24}, true},
		{"ships do not block sight", 4, []int{2, 4, 10, 20}, true},
		{"too few", 2, []int{4}, false},
		{"too many", 1, []int{2, 10}, false},
		{"zero is a lighthouse", 0, []int{4}, false},
		{"empty sea", 0, nil, true},
		{"diagonal is out of sight", 0, []int{12}, true},
		{"on a lighthouse", 0, []int{0}, false},
		{"beside a lighthouse", 1, []int{1}, false},
		{"diagonal to a lighthouse", 0, []int{6}, false},
		{"ships share an edge", 2, []int{2, 3}, false},
		{"ships share a corner", 1, []int{2, 8}, false},
	} {
		assert.Equal(t, tc.valid, Verify(seaPuzzle(tc.clue), fleet(tc.ships...)), tc.name)
	}
	p := seaPuzzle(1)
	p.Clues[0][2] = 1
	assert.True(t, Verify(p, fleet(4)), "a second lighthouse cannot block sight")
	p.Clues[0][2] = 0
	assert.False(t, Verify(p, fleet(4)), "each lighthouse counts independently")
}

func TestInvalidBoards(t *testing.T) {
	p := seaPuzzle(1)
	for _, ships := range [][][]int{nil, fleet(2)[:4]} {
		assert.False(t, Verify(p, ships))
	}
	ships := fleet(2)
	for _, v := range []int{-1, 2} {
		ships[4][4] = v
		assert.False(t, Verify(p, ships))
	}
	ships[4] = nil
	assert.False(t, Verify(p, ships))
	for _, clue := range []int{-2, -1, 5, 9, 26} {
		assert.False(t, seaPuzzle(clue).Valid())
	}
	inner := seaPuzzle(-1)
	inner.Clues[1][1] = 3
	assert.False(t, inner.Valid())
	inner.Clues[1][1] = 2
	assert.True(t, Verify(inner, fleet(8, 16)))
	p.Level = 2
	assert.False(t, Verify(p, fleet(2)))
	p.Level = 1
	p.Clues[4] = nil
	assert.False(t, Verify(p, fleet(2)))
}
