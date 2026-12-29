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

package kuroshuto

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenBoards(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Ranges []uint32 `json:"ranges"`
		Sums   []string `json:"sha256"`
		Boards []struct {
			Seed     uint32  `json:"seed"`
			Puzzle   Puzzle  `json:"puzzle"`
			Solution [][]int `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Len(t, golden.Boards, 15)
	require.Len(t, golden.Sums, 3)
	require.Equal(t, []uint32{0, 2147483136, 2147483648, 4294966784}, golden.Ranges)
	for _, fixture := range golden.Boards {
		p, g, err := Generate(fixture.Puzzle.Level, fixture.Seed)
		require.NoError(t, err)
		assert.Equal(t, fixture.Puzzle, p)
		assert.Equal(t, fixture.Solution, g)
	}
	for level := 1; level <= 3; level++ {
		sum := sha256.New()
		var elapsed time.Duration
		different := map[string]bool{}
		for _, base := range golden.Ranges {
			for offset := range uint32(512) {
				seed := base + offset
				start := time.Now()
				p, grid, err := Generate(level, seed)
				ok := Verify(p, grid)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.True(t, ok, "level %d seed %d", level, seed)
				require.Equal(t, 4+level, p.Size)
				require.Equal(t, level, p.Level)
				// The fixture corpus must never fall back to ambiguous boards.
				var numbers uint64
				var clues []int
				for r, row := range p.Clues {
					clues = append(clues, row...)
					for c, d := range row {
						if d > 0 {
							numbers |= 1 << (r*p.Size + c)
						}
					}
				}
				require.True(t, boards[level-1].forced(clues, numbers), "ambiguous level %d seed %d", level, seed)
				pair, err := common.Marshal([]any{p, grid})
				require.NoError(t, err)
				sum.Write(pair)
				different[string(pair)] = true
			}
		}
		assert.Greater(t, len(different), 2000)
		assert.Equal(t, golden.Sums[level-1], hex.EncodeToString(sum.Sum(nil)))
		t.Logf("level %d generation + verification mean over 2048 seeds: %v", level, elapsed/2048)
		assert.LessOrEqual(t, elapsed/2048, 5*time.Millisecond)
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 42)
		assert.ErrorIs(t, err, ErrLevel)
	}
}

func board5(cells ...int) [][]int {
	grid := make([][]int, 5)
	for r := range grid {
		grid[r] = make([]int, 5)
	}
	for _, v := range cells {
		grid[v/5][v%5] = 1
	}
	return grid
}

func TestExactJumps(t *testing.T) {
	p := Puzzle{Level: 1, Size: 5, Clues: board5()}
	p.Clues[2][2] = 2
	// Exhaust the sixteen subsets of the four landings. All are isolated
	// and leave connected whites, so only the number of hits matters.
	for mask := range 16 {
		var cells []int
		for i, v := range []int{2, 10, 14, 22} {
			if mask&(1<<i) != 0 {
				cells = append(cells, v)
			}
		}
		assert.Equal(t, len(cells) == 1, Verify(p, board5(cells...)), mask)
	}
	for _, tc := range []struct {
		name  string
		cells []int
		valid bool
	}{
		{"all white", nil, false},
		{"one step short", []int{11}, false},
		{"diagonal only", []int{0}, false},
		{"diagonal contact allowed", []int{2, 6}, true},
		{"orthogonal contact", []int{2, 3}, false},
		{"black clue", []int{2, 12}, false},
		{"white corner cut off", []int{1, 5, 14}, false},
		{"unclued black", []int{0, 14}, true},
	} {
		assert.Equal(t, tc.valid, Verify(p, board5(tc.cells...)), tc.name)
	}
	p.Clues = board5()
	p.Clues[0][0] = 4
	assert.True(t, Verify(p, board5(4)))
	assert.True(t, Verify(p, board5(1, 4)))
	p.Clues[0][2] = 2
	assert.True(t, Verify(p, board5(1, 4)), "both jumps pass over cells without inspecting them")
	p.Clues = board5()
	p.Clues[0][4] = 2
	assert.False(t, Verify(p, board5(6)), "no wrapping across a row")
	assert.True(t, Verify(p, board5(14)))
}

func TestRejectMalformedBoards(t *testing.T) {
	p := Puzzle{Level: 1, Size: 5, Clues: board5(0)}
	grid := board5(1)
	require.True(t, Verify(p, grid))
	for _, bad := range []Puzzle{
		{}, {0, 5, p.Clues}, {2, 5, p.Clues}, {1, 6, p.Clues}, {1, 5, p.Clues[:4]},
		{1, 5, board5()}, {1, 5, board5(0, 1, 5)},
	} {
		assert.False(t, Verify(bad, grid))
	}
	for _, v := range []int{-1, 5, 1 << 30} {
		p.Clues[0][0] = v
		assert.False(t, Verify(p, grid))
	}
	p.Clues = board5()
	p.Clues[2][2] = 3
	assert.False(t, p.Valid())
	p.Clues = board5(0)
	assert.False(t, Verify(p, grid[:4]))
	for _, v := range []int{-1, 2, 1 << 30} {
		grid[4][4] = v
		assert.False(t, Verify(p, grid))
	}
	grid[4] = nil
	assert.False(t, Verify(p, grid))
	p.Clues[2] = nil
	assert.False(t, p.Valid())
}
func BenchmarkGenerateVerify(b *testing.B) {
	for i := 0; b.Loop(); i++ {
		p, g, err := Generate(i%3+1, uint32(i))
		if err != nil || !Verify(p, g) {
			b.Fatal(i, err)
		}
	}
}
