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

package lookair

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
		assert.Equal(t, 1, countAnswers(p, newGrid(p.Size, -1)), "level %d seed %d", p.Level, fixture.Seed)
	}
	for level := 1; level <= 3; level++ {
		sum := sha256.New()
		var elapsed time.Duration
		boards := map[string]bool{}
		for _, base := range golden.Ranges {
			for offset := range uint32(512) {
				seed := base + offset
				start := time.Now()
				p, grid, err := Generate(level, seed)
				ok := Verify(p, grid)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.True(t, ok, "level %d seed %d", level, seed)
				require.Equal(t, []int{5, 6, 7}[level-1], p.Size)
				require.Equal(t, level, p.Level)
				zero, positive, missing := false, false, false
				for _, row := range p.Clues {
					for _, v := range row {
						zero = zero || v == 0
						positive = positive || v > 0
						missing = missing || v == -1
					}
				}
				require.True(t, zero && positive && missing, "level %d seed %d", level, seed)
				pair, err := common.Marshal([]any{p, grid})
				require.NoError(t, err)
				boards[string(pair)] = true
				sum.Write(pair)
			}
		}

		assert.Greater(t, len(boards), 2000)
		assert.Equal(t, golden.Sums[level-1], hex.EncodeToString(sum.Sum(nil)))
		t.Logf("level %d generation + verification mean over 2048 seeds: %v", level, elapsed/2048)
		assert.LessOrEqual(t, elapsed/2048, 5*time.Millisecond)
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 42)
		assert.ErrorIs(t, err, ErrLevel)
	}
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

func newGrid(n, fill int) [][]int {
	grid := make([][]int, n)
	for r := range grid {
		grid[r] = make([]int, n)
		for c := range grid[r] {
			grid[r][c] = fill
		}
	}
	return grid
}

// Enumerate answers independently of the generator's bit masks and budget.
// Branch on the smallest unfinished clue, prioritizing forced cells.
func countAnswers(p Puzzle, grid [][]int) int {
	n := p.Size
	at, fewest, force := -1, 10, -1
	for r, row := range p.Clues {
		for c, clue := range row {
			if grid[r][c] == -1 && at < 0 {
				at = r*n + c
			}
			if clue < 0 {
				continue
			}
			need, free, cell := clue, 0, 0
			for y := max(r-1, 0); y <= min(r+1, n-1); y++ {
				for x := max(c-1, 0); x <= min(c+1, n-1); x++ {
					if grid[y][x] < 0 {
						free++
						cell = y*n + x
					} else {
						need -= grid[y][x]
					}
				}
			}
			if need < 0 || need > free {
				return 0
			}
			if free == 0 {
				continue
			}
			if need == 0 || need == free {
				at, fewest, force = cell, 0, need/free
			} else if free < fewest {
				at, fewest = cell, free
			}
		}
	}
	if at < 0 {
		if Verify(p, grid) {
			return 1
		}
		return 0
	}
	total := 0
	for color := range 2 {
		if force >= 0 && force != color {
			continue
		}
		grid[at/n][at%n] = color
		total += countAnswers(p, grid)
		grid[at/n][at%n] = -1
	}
	return total
}

func TestVerifySquaresAndSight(t *testing.T) {
	for _, tc := range []struct {
		name string
		rows []string
		ok   bool
	}{
		{"empty", nil, false},
		{"single", []string{"1"}, true},
		{"diagonal", []string{"110", "110", "001"}, true},
		{"edge contact", []string{"111", "110"}, false},
		{"vertical extension", []string{"11", "11", "01"}, false},
		{"hole", []string{"111", "101", "111"}, false},
		{"rectangle", []string{"111", "111"}, false},
		{"different sizes", []string{"11001", "11000"}, true},
		{"equal row", []string{"10001"}, false},
		{"equal column", []string{"1", "0", "0", "1"}, false},
		{"offset row", []string{"11", "11011", "00011"}, false},
		{"offset column", []string{"11", "11", "000", "011", "011"}, false},
		{"blocked row", []string{"1011001", "0011000"}, true},
		{"blocked column", []string{"1", "0", "11", "11", "0", "0", "1"}, true},
		{"only one of two rows blocked", []string{"1101011", "1100011"}, false},
		{"only shared row blocked", []string{"11", "1101011", "0000011"}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := Puzzle{Level: 3, Size: 7, Clues: newGrid(7, -1)}
			g := newGrid(7, 0)
			for y, row := range tc.rows {
				for x, v := range row {
					g[y][x] = int(v - '0')
				}
			}
			assert.Equal(t, tc.ok, Verify(p, g))
		})
	}
}

func TestVerifyPublicClues(t *testing.T) {
	p := Puzzle{Level: 1, Size: 5, Clues: newGrid(5, -1)}
	p.Clues[0][0], p.Clues[2][2] = 0, 1
	for _, i := range []int{12, 13, 18} {
		g := newGrid(5, 0)
		g[i/5][i%5] = 1
		assert.True(t, Verify(p, g))
		g[0][0] = 1
		assert.False(t, Verify(p, g))
	}
	g := newGrid(5, 1)
	p.Clues[0][0], p.Clues[0][2], p.Clues[2][2] = 4, 6, 9
	assert.True(t, Verify(p, g))
	p.Clues[2][2] = 8
	assert.False(t, Verify(p, g))
}

func TestMalformedBoards(t *testing.T) {
	p := Puzzle{Level: 1, Size: 5, Clues: newGrid(5, -1)}
	grid := newGrid(5, 1)
	for _, bad := range []Puzzle{
		{}, {Level: 2, Size: 5, Clues: p.Clues}, {Level: 1, Size: 5, Clues: p.Clues[:4]},
		{Level: 1, Size: 5, Clues: newGrid(5, -2)}, {Level: 1, Size: 5, Clues: newGrid(5, 5)},
	} {
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, grid))
	}
	assert.False(t, Verify(p, grid[:4]))
	grid[1] = grid[1][:4]
	assert.False(t, Verify(p, grid))
	for _, value := range []int{-1, 2, 3, 255} {
		g := newGrid(5, 0)
		g[0][0] = value
		assert.False(t, Verify(p, g))
	}
	p.Clues[2] = nil
	assert.False(t, p.Valid())
}
