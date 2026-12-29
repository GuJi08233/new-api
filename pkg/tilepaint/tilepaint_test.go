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

package tilepaint

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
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
		regions, solutions := map[string]bool{}, map[string]bool{}
		for _, base := range golden.Ranges {
			for offset := range uint32(512) {
				seed := base + offset
				start := time.Now()
				p, grid, err := Generate(level, seed)
				ok := Verify(p, grid)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.True(t, ok, "level %d seed %d", level, seed)
				require.Equal(t, []int{5, 6, 8}[level-1], p.Size)
				require.Equal(t, level, p.Level)
				require.GreaterOrEqual(t, p.regionCount(), p.Size)
				var r, g []byte
				var sizes [maxCells]int
				for y, row := range grid {
					for x, v := range row {
						id := p.Regions[y][x]
						sizes[id]++
						r = append(r, byte(id))
						g = append(g, byte(v))
					}
				}
				for _, size := range sizes[:p.regionCount()] {
					require.GreaterOrEqual(t, size, 2)
				}
				regions[string(r)], solutions[string(g)] = true, true
				pair, err := common.Marshal([]any{p, grid})
				require.NoError(t, err)
				sum.Write(pair)
			}
		}

		assert.Greater(t, len(regions), 2000)
		assert.Greater(t, len(solutions), 2000)
		assert.Equal(t, golden.Sums[level-1], hex.EncodeToString(sum.Sum(nil)))
		t.Logf("level %d generation + verification mean over 2048 seeds: %v", level, elapsed/2048)
		assert.LessOrEqual(t, elapsed/2048, 5*time.Millisecond)
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 42)
		assert.ErrorIs(t, err, ErrLevel)
	}
}

// Exhaust all colorings independently of the generator's search on the
// fixture boards. A line count is the number of cells, not of tiles.
func TestUniqueFixtures(t *testing.T) {
	for _, level := range Levels {
		for _, seed := range []uint32{0, 42, 2147483647, 2147483648, 4294967295} {
			p, grid, err := Generate(level.Level, seed)
			require.NoError(t, err)
			k := p.regionCount()
			require.True(t, Verify(p, grid))
			missing := 0
			for _, clues := range [][]int{p.RowClues, p.ColClues} {
				for _, v := range clues {
					if v == -1 {
						missing++
					}
				}
			}
			assert.Equal(t, []int{0, 2, 5}[level.Level-1], missing)
			solutions := 0
			for mask := range 1 << k {
				var cols [MaxSize]int
				matches := true
				for r, row := range p.Regions {
					black := 0
					for c, id := range row {
						v := mask >> id & 1
						black += v
						cols[c] += v
					}
					if p.RowClues[r] >= 0 && p.RowClues[r] != black {
						matches = false
						break
					}
				}
				if !matches {
					continue
				}
				for c, clue := range p.ColClues {
					if clue >= 0 && clue != cols[c] {
						matches = false
						break
					}
				}
				if matches {
					assert.NotZero(t, mask)
					assert.NotEqual(t, (1<<k)-1, mask)
					solutions++
				}
			}
			assert.Equal(t, 1, solutions, "level %d seed %d", p.Level, seed)
		}
	}
}

func TestVerifyAnyColoring(t *testing.T) {
	// The top left singleton is white, and one of the other four rows
	// can be black. The remaining cells of row zero form their own tile.
	p := Puzzle{Level: 1, Size: 5,
		Regions:  [][]int{{5, 0, 0, 0, 0}, {1, 1, 1, 1, 1}, {2, 2, 2, 2, 2}, {3, 3, 3, 3, 3}, {4, 4, 4, 4, 4}},
		RowClues: []int{0, -1, -1, -1, -1}, ColClues: []int{1, 1, -1, 1, 1}}
	require.True(t, p.Valid())
	for mask := range 64 {
		grid := make([][]int, 5)
		for r, row := range p.Regions {
			grid[r] = make([]int, 5)
			for c, id := range row {
				grid[r][c] = mask >> id & 1
			}
		}
		want := mask == 2 || mask == 4 || mask == 8 || mask == 16
		assert.Equal(t, want, Verify(p, grid), "mask %d", mask)
		// No hint covers the changed cell, but its region must still be uniform.
		grid[2][2] ^= 1
		assert.False(t, Verify(p, grid))
	}
}

func TestVerifyRejectsSingleColorAnswers(t *testing.T) {
	for _, color := range []int{0, 1} {
		p := Puzzle{Level: 1, Size: 5,
			Regions:  [][]int{{0, 0, 0, 0, 0}, {1, 1, 1, 1, 1}, {2, 2, 2, 2, 2}, {3, 3, 3, 3, 3}, {4, 4, 4, 4, 4}},
			RowClues: []int{5 * color, -1, -1, -1, -1}, ColClues: []int{-1, -1, -1, -1, -1}}
		grid := make([][]int, p.Size)
		for r := range grid {
			grid[r] = []int{color, color, color, color, color}
		}
		assert.False(t, Verify(p, grid), "single color %d", color)
		for c := range grid[1] {
			grid[1][c] ^= 1
		}
		assert.True(t, Verify(p, grid), "mixed answer with clue %d", p.RowClues[0])
		// The last column touches every tile, forcing a single color.
		p.ColClues[4] = 5 * color
		assert.False(t, p.Valid(), "forced color %d", color)
	}
}

func TestRejectMalformedBoardsAndAnswers(t *testing.T) {
	p, grid, err := Generate(1, 42)
	require.NoError(t, err)
	for _, mutate := range []func(*Puzzle){
		func(p *Puzzle) { p.Level = 2 },
		func(p *Puzzle) { p.Size = 0 },
		func(p *Puzzle) { p.ColClues = p.ColClues[1:] },
		func(p *Puzzle) { p.RowClues[1] = -2 },
		func(p *Puzzle) { p.ColClues[2] = 6 },
		func(p *Puzzle) { p.Regions[2] = nil },
		func(p *Puzzle) { p.Regions[0][0] = -1 },
		func(p *Puzzle) { p.Regions[0][0] = 25 },
		func(p *Puzzle) { p.Regions[0][0] = 21 },
		func(p *Puzzle) {
			for _, row := range p.Regions {
				clear(row)
			}
		},
		func(p *Puzzle) { p.Regions[4][4] = p.Regions[0][0] },
	} {
		q, g, err := Generate(1, 42)
		require.NoError(t, err)
		mutate(&q)
		assert.False(t, q.Valid())
		assert.False(t, Verify(q, g))
	}
	assert.False(t, Verify(p, grid[1:]))
	for _, v := range []int{2, -1} {
		grid[0][0] = v
		assert.False(t, Verify(p, grid))
	}
	grid[0] = nil
	assert.False(t, Verify(p, grid))
}

func BenchmarkGenerateAndVerify(b *testing.B) {
	for _, level := range Levels {
		b.Run(fmt.Sprintf("%dx%d", level.Size, level.Size), func(b *testing.B) {
			var seed uint32
			for b.Loop() {
				p, grid, err := Generate(level.Level, seed)
				if err != nil || !Verify(p, grid) {
					b.Fatal("invalid generated board", seed, err)
				}
				seed++
			}
		})
	}
}
