package queens

import (
	"fmt"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGenerateGolden(t *testing.T) {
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
	seeds := map[int][]uint32{}
	for _, b := range golden.Boards {
		d := b.Puzzle.Difficulty
		t.Run(fmt.Sprintf("level%d/seed%d", d, b.Seed), func(t *testing.T) {
			t.Parallel()
			p, grid, err := Generate(d, b.Seed)
			require.NoError(t, err)
			assert.Equal(t, b.Puzzle, p)
			assert.Equal(t, b.Solution, grid)
			assert.True(t, Verify(p, grid))
		})
		seeds[d] = append(seeds[d], b.Seed)
	}
	for d := 1; d <= 3; d++ {
		assert.ElementsMatch(t, []uint32{0, 42, 0xffffffff}, seeds[d])
	}
}

func TestGeneratedBoardsHaveConnectedRegionsAndLegalWitnesses(t *testing.T) {
	for level, n := range []int{6, 7, 8} {
		for i := range 512 {
			// Deterministic samples spread across the entire uint32 range.
			seed := uint32(i) * 0x9e3779b9
			p, grid, err := Generate(level+1, seed)
			require.NoError(t, err)
			require.Equal(t, n, p.Size)
			require.Len(t, p.Regions, n)
			require.Len(t, grid, n)
			require.True(t, Verify(p, grid), "level %d, seed %d", level+1, seed)

			// Check the witness without the verifier's masks, and flood
			// from each crown using only shared sides, never corners.
			sizes := make([]int, n)
			columns := make([]int, n)
			crowns := make([]int, 0, n)
			for r, row := range p.Regions {
				require.Len(t, row, n)
				require.Len(t, grid[r], n)
				rowCount := 0
				for c, id := range row {
					require.True(t, id >= 0 && id < n)
					sizes[id]++
					if grid[r][c] == 0 {
						continue
					}
					require.Equal(t, 1, grid[r][c])
					rowCount++
					columns[c]++
					for _, pos := range crowns {
						require.True(t, r-pos/n > 1 || c-pos%n > 1 || pos%n-c > 1)
					}
					crowns = append(crowns, r*n+c)
				}
				require.Equal(t, 1, rowCount)
			}
			for _, count := range columns {
				require.Equal(t, 1, count)
			}
			seen := make([]bool, n*n)
			for _, pos := range crowns {
				require.False(t, seen[pos], "two crowns in a region")
				id := p.Regions[pos/n][pos%n]
				seen[pos] = true
				q := []int{pos}
				for k := 0; k < len(q); k++ {
					at := q[k]
					for _, j := range []int{at - n, at + n, at - 1, at + 1} {
						if j < 0 || j >= n*n || (j/n != at/n && j%n != at%n) || seen[j] || p.Regions[j/n][j%n] != id {
							continue
						}
						seen[j] = true
						q = append(q, j)
					}
				}
				require.GreaterOrEqual(t, len(q), 2)
				require.Equal(t, sizes[id], len(q), "disconnected region %d, seed %d", id, seed)
			}
			require.NotContains(t, seen, false)
		}
	}
}

func TestVerifyIndependentRulesAndAlternateSolutions(t *testing.T) {
	p, witness, err := Generate(1, 0)
	require.NoError(t, err)
	board := func(positions ...int) [][]int {
		grid := make([][]int, 6)
		for i := range grid {
			grid[i] = make([]int, 6)
		}
		for _, i := range positions {
			grid[i/6][i%6] = 1
		}
		return grid
	}
	other := board(0, 9, 13, 22, 26, 35)
	require.NotEqual(t, witness, other)
	assert.True(t, Verify(p, other))
	for name, positions := range map[string][]int{
		"row only":      {0, 9, 11, 13, 22, 26},
		"column only":   {0, 9, 12, 22, 26, 35},
		"region only":   {0, 8, 16, 19, 27, 35},
		"diagonal only": {0, 9, 13, 22, 29, 32},
		"missing":       {0, 9, 13, 22, 26},
		"extra":         {0, 9, 13, 22, 26, 35, 31},
	} {
		assert.False(t, Verify(p, board(positions...)), name)
	}
	for _, v := range []int{-1, 2} {
		other[0][1] = v
		assert.False(t, Verify(p, other))
	}
	other[0][1] = 0
	assert.False(t, Verify(p, other[1:]))
	assert.False(t, Verify(p, append(other, other[0])))
	other[4] = other[4][1:]
	assert.False(t, Verify(p, other))
}

func TestRejectMalformedRegionsAndLevels(t *testing.T) {
	for _, d := range []int{-1, 0, 4} {
		_, _, err := Generate(d, 0)
		require.ErrorIs(t, err, ErrDifficulty)
	}
	for name, corrupt := range map[string]func(*Puzzle){
		"size":            func(p *Puzzle) { p.Size = 7 },
		"difficulty":      func(p *Puzzle) { p.Difficulty = 2 },
		"missing row":     func(p *Puzzle) { p.Regions = p.Regions[1:] },
		"ragged":          func(p *Puzzle) { p.Regions[3] = p.Regions[3][1:] },
		"negative":        func(p *Puzzle) { p.Regions[0][0] = -1 },
		"too large":       func(p *Puzzle) { p.Regions[0][0] = 6 },
		"singleton":       func(p *Puzzle) { p.Regions[0][1] = 4 },
		"missing region":  func(p *Puzzle) { p.Regions[0][0], p.Regions[0][1] = 4, 4 },
		"diagonal island": func(p *Puzzle) { p.Regions[0][0] = 4 },
	} {
		p, grid, err := Generate(1, 0)
		require.NoError(t, err)
		corrupt(&p)
		assert.False(t, p.Valid(), name)
		assert.False(t, Verify(p, grid), name)
	}
}
