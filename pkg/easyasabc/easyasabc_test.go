package easyasabc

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

type example struct {
	Seed     uint32  `json:"seed"`
	Puzzle   Puzzle  `json:"puzzle"`
	Solution [][]int `json:"solution"`
}

func TestGolden(t *testing.T) {
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture struct {
		Boards []example
		SHA256 []string
	}
	require.NoError(t, common.Unmarshal(raw, &fixture))
	require.Len(t, fixture.Boards, 24)
	require.Len(t, fixture.SHA256, 3)
	for _, board := range fixture.Boards {
		p, grid, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, p)
		assert.Equal(t, board.Solution, grid)
		assert.True(t, Verify(p, grid))
	}
	// Both languages hash the complete stream of public puzzles and witnesses.
	for i, n := range []int{5, 6, 7} {
		const samples = 2048
		h := sha256.New()
		public := make(map[string]struct{}, samples)
		var elapsed time.Duration
		for j := range samples {
			seed := uint32(j) * 0x9e3779b9
			before := time.Now()
			p, grid, err := Generate(i+1, seed)
			elapsed += time.Since(before)
			require.NoError(t, err)
			require.Equal(t, n, p.Size)
			require.True(t, Verify(p, grid), "level %d seed %d", i+1, seed)
			var counts [4]int
			for line := range n {
				require.True(t, p.Top[line] != 0 || p.Bottom[line] != 0)
				require.True(t, p.Left[line] != 0 || p.Right[line] != 0)
				for side, clues := range [][]int{p.Top, p.Bottom, p.Left, p.Right} {
					if clues[line] != 0 {
						counts[side]++
					}
				}
			}
			require.Positive(t, slices.Min(counts[:]))
			require.LessOrEqual(t, slices.Max(counts[:])-slices.Min(counts[:]), 1)
			total := counts[0] + counts[1] + counts[2] + counts[3]
			require.True(t, 65*4*n <= 100*total && 100*total <= 80*4*n)
			clues, err := common.Marshal(p)
			require.NoError(t, err)
			public[string(clues)] = struct{}{}
			wire, err := common.Marshal(example{seed, p, grid})
			require.NoError(t, err)
			h.Write(wire)
		}
		assert.Equal(t, fixture.SHA256[i], fmt.Sprintf("%x", h.Sum(nil)))
		// Count distinct public puzzles, excluding the seed and witness.
		assert.Len(t, public, samples)
		t.Logf("%dx%d: %d distinct legal boards, mean generation %v", n, n, len(public), elapsed/samples)
		// Wall time includes descheduling under -race. Enforce the actual
		// sub-millisecond budget across the batch.
		assert.Less(t, elapsed/samples, time.Millisecond)
	}
}

func TestFirstLetterAndMultipleSolutions(t *testing.T) {
	grid := [][]int{{1, 2, 3, 0, 0}, {2, 3, 0, 0, 1}, {3, 0, 0, 1, 2}, {0, 0, 1, 2, 3}, {0, 1, 2, 3, 0}}
	p := Puzzle{Level: 1, Size: 5, Top: []int{1, 2, 3, 1, 1}, Bottom: []int{3, 1, 2, 3, 3}, Left: []int{1, 2, 3, 1, 1}, Right: []int{3, 1, 2, 3, 3}}
	require.True(t, Verify(p, grid))
	for side, clues := range [][]int{p.Top, p.Bottom, p.Left, p.Right} {
		for i, want := range clues {
			for d := -1; d <= 4; d++ {
				clues[i] = d
				assert.Equal(t, d == 0 || d == want, Verify(p, grid), "side %d line %d clue %d", side, i, d)
			}
			clues[i] = want
		}
	}
	alt := slices.Clone(grid)
	alt[3], alt[4] = alt[4], alt[3]
	assert.False(t, Verify(p, alt))
	p.Bottom[2], p.Bottom[3] = 0, 0
	require.True(t, Verify(p, alt))
	require.True(t, Verify(p, grid))
	p.Givens = make([][]int, 5)
	for r := range p.Givens {
		p.Givens[r] = make([]int, 5)
	}
	p.Givens[3][2] = 1
	assert.True(t, Verify(p, grid))
	assert.False(t, Verify(p, alt))
	p.Givens[2][2] = 1
	assert.False(t, p.Valid())
	p.Givens[2] = nil
	assert.False(t, Verify(p, grid))
}

func TestAlphabetAndShape(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		assert.ErrorIs(t, err, ErrLevel)
	}
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	assert.False(t, Verify(p, grid[:4]))
	short := slices.Clone(grid)
	short[0] = grid[0][:4]
	assert.False(t, Verify(p, short))
	bad := p
	bad.Size = 6
	assert.False(t, Verify(bad, grid))
	bad = p
	bad.Left = p.Left[:4]
	assert.False(t, Verify(bad, grid))
	for r, row := range grid {
		for c, old := range row {
			for d := -1; d <= 4; d++ {
				grid[r][c] = d
				assert.Equal(t, d == old, Verify(p, grid))
			}
			grid[r][c] = old
		}
	}
	// Repeating a valid row or column must fail even without sight clues.
	p.Top, p.Bottom, p.Left, p.Right = make([]int, 5), make([]int, 5), make([]int, 5), make([]int, 5)
	require.True(t, Verify(p, grid))
	blankRow := slices.Clone(grid)
	blankRow[0] = make([]int, 5)
	assert.False(t, Verify(p, blankRow))
	blankColumn := make([][]int, 5)
	for i, row := range grid {
		blankColumn[i] = slices.Clone(row)
		blankColumn[i][0] = 0
	}
	assert.False(t, Verify(p, blankColumn))
	duplicate := slices.Clone(grid)
	duplicate[1] = duplicate[0]
	assert.False(t, Verify(p, duplicate))
	for _, row := range grid {
		row[1] = row[0]
	}
	assert.False(t, Verify(p, grid))
}
