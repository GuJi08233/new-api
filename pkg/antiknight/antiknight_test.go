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

package antiknight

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
		require.True(t, referenceVerify(fixture.Puzzle, fixture.Solution))
		checkSingles(t, fixture.Puzzle, fixture.Solution)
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
				require.True(t, referenceVerify(p, grid), "level %d seed %d", level, seed)
				require.Equal(t, []int{5, 6, 9}[level-1], p.Size)
				require.Equal(t, level, p.Level)
				if offset == 0 {
					checkSingles(t, p, grid)
				}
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

// Keep the test oracle independent of Verify, Puzzle.Valid and the generator.
// A complete row of n distinct digits in [1,n] is a permutation, as is
// every column and every rectangular box.
func referenceVerify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if p.Level < 1 || p.Level > 3 || n != [...]int{5, 6, 9}[p.Level-1] ||
		len(grid) != n || len(p.Clues) != n {
		return false
	}
	for r, row := range grid {
		if len(row) != n || len(p.Clues[r]) != n {
			return false
		}
		for c, d := range row {
			if clue := p.Clues[r][c]; clue != 0 && clue != d {
				return false
			}
			if d < 1 || d > n || !referenceAllows(grid, r, c, d) {
				return false
			}
		}
	}
	return true
}

func referenceAllows(grid [][]int, r, c, digit int) bool {
	for y, row := range grid {
		for x, other := range row {
			if other != digit || (y == r && x == c) {
				continue
			}
			// Only the integer distances 1 and 2 have product 2.
			product := (y - r) * (x - c)
			if y == r || x == c || product == 2 || product == -2 {
				return false
			}
			if x/3 == c/3 && ((len(grid) == 6 && y/2 == r/2) || (len(grid) == 9 && y/3 == r/3)) {
				return false
			}
		}
	}
	return true
}

// Reconstruct each missing digit using only visible constraints, without
// consulting the generator's removal order or the completed grid.
func checkSingles(t *testing.T, p Puzzle, solution [][]int) {
	t.Helper()
	n := p.Size
	grid := make([][]int, n)
	missing := 0
	for r, row := range p.Clues {
		grid[r] = append([]int(nil), row...)
		for _, d := range row {
			if d == 0 {
				missing++
			}
		}
	}
	require.GreaterOrEqual(t, missing, n*n/2)
	for missing > 0 {
		before := missing
		for r, row := range grid {
			for c, d := range row {
				if d != 0 {
					continue
				}
				candidate := 0
				for v := 1; v <= n; v++ {
					if referenceAllows(grid, r, c, v) {
						if candidate != 0 {
							candidate = 0
							break
						}
						candidate = v
					}
				}
				grid[r][c] = candidate
				if candidate != 0 {
					missing--
				}
			}
		}
		require.Less(t, missing, before)
	}
	assert.Equal(t, solution, grid)
}

func TestIndependentSolutionsAndConstraints(t *testing.T) {
	for level, n := range []int{5, 6, 9} {
		p := Puzzle{Level: level + 1, Size: n, Clues: make([][]int, n)}
		a, b, bad := make([][]int, n), make([][]int, n), make([][]int, n)
		for r := range n {
			p.Clues[r] = make([]int, n)
			shift := r
			if n == 6 {
				shift = 3*(r%2) + 2*(r/2)
			}
			if n == 9 {
				shift = 3*r + r/3
			}
			for c := range n {
				d := (shift+c)%n + 1
				a[r] = append(a[r], d)
				if d <= 2 {
					d = 3 - d
				}
				b[r] = append(b[r], d)
				// Latin squares with knight conflicts on 5 and 6 (the latter
				// still satisfies every box); box conflicts only on 9.
				invalid := 2 * r
				if n == 6 {
					invalid = 3*r + r/2
				}
				if n == 9 {
					invalid = r
				}
				bad[r] = append(bad[r], (invalid+c)%n+1)
			}
		}
		p.Clues[0][2] = 3
		require.True(t, referenceVerify(p, a))
		require.True(t, referenceVerify(p, b))
		require.False(t, referenceVerify(p, bad))
		require.True(t, Verify(p, a))
		require.True(t, Verify(p, b))
		assert.False(t, Verify(p, bad))
		p.Clues[0][0] = 1
		assert.False(t, Verify(p, b))
		assert.True(t, Verify(p, a))
	}
}

func TestMalformedGridAndClues(t *testing.T) {
	p, grid, err := Generate(3, 42)
	require.NoError(t, err)
	for _, bad := range [][][]int{nil, grid[1:], append(grid, grid[0]), {grid[0], nil}} {
		assert.False(t, Verify(p, bad))
		assert.False(t, Verify(Puzzle{Level: 3, Size: 9, Clues: bad}, grid))
	}
	for _, v := range []int{-1, 0, 10, grid[0][1]} {
		grid[0][0] = v
		assert.False(t, Verify(p, grid))
	}
	p.Clues[0][0], p.Clues[1][2] = 1, 1
	assert.False(t, p.Valid())
	assert.False(t, (Puzzle{}).Valid())
	assert.False(t, (Puzzle{Level: 1, Size: 9, Clues: p.Clues}).Valid())
	grid[0] = grid[0][:8]
	assert.False(t, Verify(Puzzle{Level: 3, Size: 9, Clues: grid}, grid))
}

func BenchmarkGenerateVerify(b *testing.B) {
	for i := 0; b.Loop(); i++ {
		p, g, err := Generate(i%3+1, uint32(i))
		if err != nil || !Verify(p, g) {
			b.Fatal(i, err)
		}
	}
}
