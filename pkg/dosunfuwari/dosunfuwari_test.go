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

package dosunfuwari

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"strconv"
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
		walls, regions, solutions := map[string]bool{}, map[string]bool{}, map[string]bool{}
		for _, base := range golden.Ranges {
			for offset := range uint32(512) {
				seed := base + offset
				start := time.Now()
				p, grid, err := Generate(level, seed)
				ok := Verify(p, grid)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.True(t, ok, "level %d seed %d", level, seed)
				require.Equal(t, 5+level, p.Size)
				require.Equal(t, level, p.Level)
				require.GreaterOrEqual(t, p.regionCount(), p.Size)
				var w, r, g []byte
				for y, row := range grid {
					for x, v := range row {
						if p.Walls[y][x] {
							w = append(w, byte(y*p.Size+x))
						}
						r = append(r, byte(p.Regions[y][x]+1))
						g = append(g, byte(v))
					}
				}
				require.NotEmpty(t, w)
				walls[string(w)], regions[string(r)], solutions[string(g)] = true, true, true
				pair, err := common.Marshal([]any{p, grid})
				require.NoError(t, err)
				sum.Write(pair)
			}
		}
		assert.Greater(t, len(walls), 2000)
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

func TestVerifyAllTwoBandPlacements(t *testing.T) {
	// Two three-cell rooms between walls. The upper iron forces the lower
	// iron's column, and the lower balloon forces the upper balloon's column.
	// Each room therefore has the same permutation of empty, white and black.
	p := Puzzle{Level: 1, Size: 6}
	var grid [][]int
	for r := range p.Size {
		p.Walls = append(p.Walls, make([]bool, p.Size))
		p.Regions = append(p.Regions, make([]int, p.Size))
		grid = append(grid, make([]int, p.Size))
		for c := range p.Size {
			p.Walls[r][c], p.Regions[r][c] = true, -1
			if (r == 1 || r == 2) && c >= 1 && c <= 3 {
				p.Walls[r][c], p.Regions[r][c] = false, r-1
			}
		}
	}
	var accepted []string
	for code := range 3 * 3 * 3 * 3 * 3 * 3 {
		cells := fmt.Sprintf("%06s", strconv.FormatInt(int64(code), 3))
		for i := range len(cells) {
			grid[1+i/3][1+i%3] = int(cells[i] - '0')
		}
		if Verify(p, grid) {
			accepted = append(accepted, cells)
		}
	}
	assert.Equal(t, []string{"012012", "021021", "102102", "120120", "201201", "210210"}, accepted)
}

func TestVerifyGravityAndRegionCounts(t *testing.T) {
	// A one-row region on top and another below. The two balloons
	// touch across the border and the top iron rests on a wall.
	p := Puzzle{Level: 1, Size: 6}
	var grid [][]int
	for r := range 6 {
		p.Regions = append(p.Regions, make([]int, 6))
		p.Walls = append(p.Walls, make([]bool, 6))
		grid = append(grid, make([]int, 6))
		for c := range 6 {
			p.Regions[r][c] = min(1, r)
		}
	}
	p.Walls[1][4], p.Regions[1][4] = true, -1
	grid[0][0], grid[1][0], grid[0][4], grid[5][3] = 1, 1, 2, 2
	require.True(t, Verify(p, grid))
	grid[1][0], grid[2][4] = 0, 1 // An equally legal solution beneath the wall.
	require.True(t, Verify(p, grid))
	for _, tc := range []struct {
		name        string
		r, c, value int
	}{
		{"missing balloon", 2, 4, 0}, {"missing iron", 5, 3, 0},
		{"extra balloon", 0, 1, 1}, {"extra iron", 5, 5, 2},
		{"wall balloon", 1, 4, 1}, {"wall iron", 1, 4, 2},
		{"negative", 0, 1, -1}, {"out of range", 0, 1, 3},
	} {
		old := grid[tc.r][tc.c]
		grid[tc.r][tc.c] = tc.value
		assert.False(t, Verify(p, grid), tc.name)
		grid[tc.r][tc.c] = old
	}
	grid[2][4], grid[1][2] = 0, 1
	assert.False(t, Verify(p, grid), "empty above")
	grid[1][2], grid[1][0] = 0, 1
	grid[5][3], grid[4][3] = 0, 2
	assert.False(t, Verify(p, grid), "empty below")
	grid[4][3], grid[5][3] = 0, 2
	grid[0][4], grid[0][2], grid[1][0], grid[1][2] = 0, 2, 0, 1
	assert.False(t, Verify(p, grid), "iron above balloon")
	// Reflect the first solution vertically and exchange colors.
	for r := range 3 {
		p.Walls[r], p.Walls[5-r] = p.Walls[5-r], p.Walls[r]
		p.Regions[r], p.Regions[5-r] = p.Regions[5-r], p.Regions[r]
		clear(grid[r])
		clear(grid[5-r])
	}
	grid[5][0], grid[4][0], grid[5][4], grid[0][3] = 2, 2, 1, 1
	assert.True(t, Verify(p, grid), "stacked iron")
}

func TestRejectMalformedBoards(t *testing.T) {
	for name, mutate := range map[string]func(*Puzzle, [][]int){
		"level":          func(p *Puzzle, g [][]int) { p.Level = 0 },
		"size":           func(p *Puzzle, g [][]int) { p.Size++ },
		"missing walls":  func(p *Puzzle, g [][]int) { p.Walls = nil },
		"short row":      func(p *Puzzle, g [][]int) { p.Regions[0] = nil },
		"incorrect wall": func(p *Puzzle, g [][]int) { p.Walls[0][0] = !p.Walls[0][0] },
		"label":          func(p *Puzzle, g [][]int) { p.Regions[0][0] = 100 },
		"singleton":      func(p *Puzzle, g [][]int) { p.Regions[0][0] = p.regionCount(); p.Walls[0][0] = false },
		"gap": func(p *Puzzle, g [][]int) {
			for _, row := range p.Regions {
				for i, id := range row {
					if id >= 0 {
						row[i]++
					}
				}
			}
		},
		"disconnected": func(p *Puzzle, g [][]int) {
			for r, row := range p.Regions {
				for c := range row {
					row[c] = r % 2
					p.Walls[r][c] = false
				}
			}
		},
	} {
		t.Run(name, func(t *testing.T) {
			p, g, err := Generate(1, 42)
			require.NoError(t, err)
			mutate(&p, g)
			assert.False(t, p.Valid())
			assert.False(t, Verify(p, g))
		})
	}
	p, g, err := Generate(2, 32)
	require.NoError(t, err)
	assert.False(t, Verify(p, g[:6]))
	g[6] = nil
	assert.False(t, Verify(p, g))
}

func BenchmarkGenerateVerify(b *testing.B) {
	for i := 0; b.Loop(); i++ {
		p, g, err := Generate(i%3+1, uint32(i))
		if err != nil || !Verify(p, g) {
			b.Fatal(i, err)
		}
	}
}
