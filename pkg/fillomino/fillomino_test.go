package fillomino

import (
	"crypto/sha256"
	"fmt"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Independently flood the witness by row and column, including every shared
// edge. Two neighboring regions of the same size would be counted as one.
func checkRegions(t *testing.T, p Puzzle, grid [][]int, seed uint32) {
	t.Helper()
	seen := [9][9]bool{}
	regions, hints := 0, 0
	for r, row := range grid {
		for c, want := range row {
			if seen[r][c] {
				continue
			}
			regions++
			stack := [][2]int{{r, c}}
			seen[r][c] = true
			cells, clues := 0, 0
			for len(stack) > 0 {
				point := stack[len(stack)-1]
				stack = stack[:len(stack)-1]
				y, x := point[0], point[1]
				cells++
				if p.Clues[y][x] != 0 {
					require.Equal(t, want, p.Clues[y][x])
					clues++
				}
				for _, step := range [][2]int{{0, 1}, {0, -1}, {1, 0}, {-1, 0}} {
					ny, nx := y+step[0], x+step[1]
					if ny >= 0 && ny < p.Size && nx >= 0 && nx < p.Size && !seen[ny][nx] && grid[ny][nx] == want {
						seen[ny][nx] = true
						stack = append(stack, [2]int{ny, nx})
					}
				}
			}
			require.Equalf(t, want, cells, "seed=%d at (%d,%d)", seed, r, c)
			require.Positive(t, clues)
			hints += clues
		}
	}
	require.Greater(t, regions, 1)
	require.Less(t, regions, p.Size*p.Size)
	rate := float64(hints) / float64(p.Size*p.Size)
	require.InDelta(t, []float64{.48, .39, .32}[p.Level-1], rate, .04)
}

func TestFillominoGenerationAndParity(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture struct {
		Boards []struct {
			Seed     uint32
			Puzzle   Puzzle
			Solution [][]int
		}
		SHA256 []string
	}
	require.NoError(t, common.Unmarshal(data, &fixture))
	require.Len(t, fixture.SHA256, 3)
	seeds := map[int][]uint32{}
	for _, b := range fixture.Boards {
		p, g, err := Generate(b.Puzzle.Level, b.Seed)
		require.NoError(t, err)
		assert.Equal(t, b.Puzzle, p)
		assert.Equal(t, b.Solution, g)
		seeds[p.Level] = append(seeds[p.Level], b.Seed)
	}
	for i, size := range []int{5, 7, 9} {
		level := i + 1
		t.Run(fmt.Sprintf("%dx%d", size, size), func(t *testing.T) {
			assert.ElementsMatch(t, []uint32{0, 1, 42, 0x7fffffff, 0x80000000, 0xfffffffe, 0xffffffff}, seeds[level])
			// Hash the complete ordered corpus (including clues and solutions)
			// on both runtimes without storing thousands of large fixtures.
			h := sha256.New()
			var elapsed time.Duration
			for j := range 2000 {
				seed := uint32(j) * 2654435761
				start := time.Now()
				p, g, err := Generate(level, seed)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.Equal(t, level, p.Level)
				require.Equal(t, size, p.Size)
				require.Equal(t, size, p.MaxDigit)
				require.Truef(t, Verify(p, g), "seed=%d", seed)
				checkRegions(t, p, g, seed)
				raw, err := common.Marshal([]any{p, g})
				require.NoError(t, err)
				h.Write(raw)
			}
			assert.Equal(t, fixture.SHA256[i], fmt.Sprintf("%x", h.Sum(nil)))
			t.Logf("2000 valid boards, generation total %s, mean %s", elapsed, elapsed/2000)
		})
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 42)
		assert.ErrorIs(t, err, ErrLevel)
	}
}

func TestFillominoVerify(t *testing.T) {
	puzzle, solution, err := Generate(1, 0)
	require.NoError(t, err)
	require.True(t, Verify(puzzle, solution))
	other := [][]int{
		{2, 5, 5, 5, 5}, {2, 3, 3, 3, 5}, {1, 2, 2, 4, 4}, {3, 3, 5, 4, 4}, {3, 5, 5, 5, 5},
	}
	require.NotEqual(t, solution, other)
	assert.True(t, Verify(puzzle, other))
	for _, v := range []int{0, -1, 6, 3} {
		bad := slices.Clone(solution)
		bad[0] = slices.Clone(solution[0])
		bad[0][0] = v
		assert.False(t, Verify(puzzle, bad), "value=%d", v)
	}
	assert.False(t, Verify(puzzle, solution[:4]))
	ragged := slices.Clone(solution)
	ragged[4] = nil
	assert.False(t, Verify(puzzle, ragged))
	// Both rows of five are individually the right size, but sharing an
	// edge merges them into a single illegal region of ten.
	empty := Puzzle{Level: 1, Size: 5, MaxDigit: 5, Clues: make([][]int, 5)}
	for i := range empty.Clues {
		empty.Clues[i] = make([]int, 5)
	}
	rows := [][]int{{5, 5, 5, 5, 5}, {2, 2, 3, 3, 3}, {5, 5, 5, 5, 5}, {1, 4, 4, 4, 4}, {5, 5, 5, 5, 5}}
	require.True(t, Verify(empty, rows))
	rows[1] = rows[0]
	assert.False(t, Verify(empty, rows))
	// The completed grid is legal in isolation; only the fixed clue differs.
	puzzle.Clues[0][1] = 4
	assert.False(t, Verify(puzzle, solution))
	puzzle.Clues[0][1] = -1
	assert.False(t, puzzle.Valid())
	puzzle.Clues[0] = nil
	assert.False(t, Verify(puzzle, solution))
}
