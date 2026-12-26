package kakurasu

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

func TestKakurasuGolden(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture struct {
		SHA256 []string
		Boards []struct {
			Seed     uint32
			Puzzle   Puzzle
			Solution [][]int
		}
	}
	require.NoError(t, common.Unmarshal(data, &fixture))
	require.Len(t, fixture.SHA256, 3)
	seeds := map[int][]uint32{}
	for _, board := range fixture.Boards {
		level := board.Puzzle.Level
		seeds[level] = append(seeds[level], board.Seed)
		p, grid, err := Generate(level, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, p)
		assert.Equal(t, board.Solution, grid)
		assert.True(t, Verify(p, grid))
	}

	const samples = 2000
	for i, n := range []int{5, 6, 7} {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			assert.ElementsMatch(t, []uint32{0, 1, 21, 42, 65535, 65536, 2147483647, 2147483648, 2147483649, 4294967294, 4294967295}, seeds[i+1])
			// JS hashes the same ordered sequence, including the private grid.
			hash := sha256.New()
			var elapsed time.Duration
			for seed := range samples {
				start := time.Now()
				p, grid, err := Generate(i+1, uint32(seed))
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.Equal(t, n, p.Size)
				require.True(t, Verify(p, grid), "seed %d", seed)
				total := 0
				for r, row := range grid {
					blackRow, blackCol := 0, 0
					rowSum, colSum := 0, 0
					for c, v := range row {
						blackRow += v
						blackCol += grid[c][r]
						rowSum += v * (c + 1)
						colSum += grid[c][r] * (c + 1)
					}
					require.True(t, blackRow > 0 && blackRow < n && blackCol > 0 && blackCol < n, "seed %d, line %d", seed, r)
					require.Equal(t, p.RowTargets[r], rowSum)
					require.Equal(t, p.ColTargets[r], colSum)
					total += blackRow
				}
				require.True(t, 100*total >= 35*n*n && 100*total <= 65*n*n, "seed %d, black %d", seed, total)
				wire, err := common.Marshal([]any{seed, p, grid})
				require.NoError(t, err)
				hash.Write(wire)
			}
			assert.Equal(t, fixture.SHA256[i], hex.EncodeToString(hash.Sum(nil)))
			t.Logf("%d legal nondegenerate boards, mean generation %s", samples, elapsed/samples)
			assert.Less(t, elapsed/samples, 50*time.Microsecond)
		})
	}
}

func TestKakurasuWeightedSums(t *testing.T) {
	// The first three rows and columns can exchange weights 1+2 and 3.
	// The two answers have different numbers of black cells.
	p := Puzzle{1, 5, []int{3, 3, 3, 4, 5}, []int{3, 3, 3, 4, 5}}
	grid := [][]int{{1, 1, 0, 0, 0}, {1, 1, 0, 0, 0}, {0, 0, 1, 0, 0}, {0, 0, 0, 1, 0}, {0, 0, 0, 0, 1}}
	other := [][]int{{0, 0, 1, 0, 0}, {0, 0, 1, 0, 0}, {1, 1, 0, 0, 0}, grid[3], grid[4]}
	require.True(t, Verify(p, grid))
	require.True(t, Verify(p, other))
	// A partial exchange keeps all row sums correct. Its transpose keeps
	// all column sums correct. Neither is a complete solution.
	for name, bad := range map[string][][]int{
		"columns":                {other[0], grid[1], grid[2], grid[3], grid[4]},
		"rows":                   {{0, 1, 0, 0, 0}, {0, 1, 0, 0, 0}, {1, 0, 1, 0, 0}, grid[3], grid[4]},
		"truncated":              grid[:4],
		"extra":                  append(grid, grid[0]),
		"nil":                    nil,
		"short row":              {grid[0][:4], grid[1], grid[2], grid[3], grid[4]},
		"long row":               {append(grid[0], 0), grid[1], grid[2], grid[3], grid[4]},
		"nonbinary":              {{3, 0, 0, 0, 0}, {0, 0, 1, 0, 0}, {0, 1, 0, 0, 0}, grid[3], grid[4]},
		"signed with exact sums": {{5, -1, 0, 0, 0}, {-1, 2, 0, 0, 0}, grid[2], grid[3], grid[4]},
	} {
		assert.False(t, Verify(p, bad), name)
	}
}

func TestKakurasuMalformedClues(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		assert.ErrorIs(t, err, ErrLevel)
	}
	for name, corrupt := range map[string]func(*Puzzle){
		"unknown level":     func(p *Puzzle) { p.Level = 0 },
		"wrong size":        func(p *Puzzle) { p.Size = 6 },
		"missing rows":      func(p *Puzzle) { p.RowTargets = nil },
		"extra columns":     func(p *Puzzle) { p.ColTargets = append(p.ColTargets, 1) },
		"empty":             func(p *Puzzle) { clear(p.RowTargets); clear(p.ColTargets) },
		"full":              func(p *Puzzle) { p.RowTargets[0] = 15 },
		"overflow":          func(p *Puzzle) { p.ColTargets[0] = int(^uint(0) >> 1) },
		"weighted mismatch": func(p *Puzzle) { p.RowTargets[0]++ },
	} {
		p, grid, err := Generate(1, 0)
		require.NoError(t, err)
		corrupt(&p)
		assert.False(t, p.Valid(), name)
		assert.False(t, Verify(p, grid), name)
	}
}
