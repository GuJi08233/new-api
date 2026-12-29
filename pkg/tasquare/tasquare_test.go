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

package tasquare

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
				s := search{geometry: boards[level-1]}
				var numbers uint64
				for r, row := range p.Clues {
					for c, clue := range row {
						if clue == 0 {
							continue
						}
						v := r*p.Size + c
						numbers |= 1 << v
						s.clues[v] = clue
						s.order = append(s.order, v)
					}
				}
				require.True(t, s.unique(numbers), "ambiguous level %d seed %d", level, seed)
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

func TestVerifyDistinctSquares(t *testing.T) {
	// A 2×2 square and singleton can touch the clue in either orientation.
	p := Puzzle{Level: 1, Size: 5, Clues: board5()}
	p.Clues[2][2] = 5
	first := board5(1, 2, 6, 7, 13)
	assert.True(t, Verify(p, first))
	assert.True(t, Verify(p, board5(11, 17, 18, 22, 23)))
	assert.True(t, Verify(p, board5(1, 2, 6, 7, 13, 24)), "a square need not touch any clue")
	for _, clue := range []int{1, 2, 4, 6} {
		p.Clues[2][2] = clue
		assert.False(t, Verify(p, first))
	}
	p.Clues[2][2] = 2
	assert.True(t, Verify(p, board5(7, 11)), "diagonal contact")
	p.Clues[2][2] = 4
	assert.False(t, Verify(p, board5(6, 7, 11, 12)), "clue shaded despite matching area")
	p.Clues[2][2] = 1
	for _, tc := range []struct {
		name  string
		cells []int
	}{
		{"empty", nil}, {"diagonal only", []int{6}}, {"rectangle elsewhere", []int{7, 20, 21}},
		{"L shape", []int{7, 18, 19, 24}}, {"disconnected corner", []int{1, 5, 13}},
		{"hole in a square", []int{0, 1, 2, 3, 4, 5, 9, 10, 14, 15, 19, 20, 21, 22, 23, 24}},
	} {
		assert.False(t, Verify(p, board5(tc.cells...)), tc.name)
	}
	p.Clues = board5(4)
	assert.False(t, Verify(p, board5(5)), "rows do not wrap")
	p.Clues[0][4] = 9
	assert.True(t, Verify(p, board5(1, 2, 3, 6, 7, 8, 11, 12, 13)))
	// A legal answer may use a larger square than the generator places.
	p.Clues[0][4] = 16
	assert.True(t, Verify(p, board5(0, 1, 2, 3, 5, 6, 7, 8, 10, 11, 12, 13, 15, 16, 17, 18)))
}

func TestVerifyAllClueNeighbors(t *testing.T) {
	p := Puzzle{Level: 1, Size: 5, Clues: board5()}
	for clue := 1; clue <= 4; clue++ {
		p.Clues[2][2] = clue
		for mask := range 16 {
			g := board5()
			count := 0
			for i, v := range []int{7, 11, 13, 17} {
				if mask&(1<<i) != 0 {
					g[v/5][v%5] = 1
					count++
				}
			}
			// Four separate squares would isolate the white clue itself.
			assert.Equal(t, count == clue && count < 4, Verify(p, g), "clue %d mask %d", clue, mask)
		}
	}
}

func TestRejectMalformedBoards(t *testing.T) {
	p := Puzzle{Level: 1, Size: 5, Clues: board5(1)}
	g := board5(0)
	require.True(t, Verify(p, g))
	for _, bad := range []Puzzle{
		{0, 5, p.Clues}, {2, 5, p.Clues}, {4, 0, nil}, {1, 5, nil}, {1, 5, board5()}, {1, 5, p.Clues[:4]},
	} {
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, g))
	}
	assert.False(t, Verify(p, g[:4]))
	for _, v := range []int{-1, 2, 99} {
		g[4][4] = v
		assert.False(t, Verify(p, g))
	}
	g[4] = nil
	assert.False(t, Verify(p, g))
	for _, clue := range []int{-1, 25, 100} {
		p.Clues[0][1] = clue
		assert.False(t, p.Valid())
	}
	p.Clues = board5(1)
	p.Clues[4] = nil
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
