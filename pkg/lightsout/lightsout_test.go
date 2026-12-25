package lightsout

import (
	"math/bits"
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Independently solve the toggle matrix over GF(2) and exercise every
// combination of free variables, including solutions longer than par.
func TestGeneratedBoardsAcceptAllSolutions(t *testing.T) {
	for difficulty := 1; difficulty <= 3; difficulty++ {
		p, _, err := Generate(difficulty, 42)
		require.NoError(t, err)
		n := len(p.Grid)
		rows := make([]uint64, n)
		for i := 0; i < n; i++ {
			for j := 0; j < n; j++ {
				dx, dy := i%p.Size-j%p.Size, i/p.Size-j/p.Size
				if dx*dx+dy*dy <= 1 {
					rows[i] |= 1 << j
				}
			}
			if p.Grid[i] {
				rows[i] |= 1 << n
			}
		}
		var pivots, free []int
		for col := 0; col < n; col++ {
			pivot := -1
			for r := len(pivots); r < n; r++ {
				if rows[r]&(1<<col) != 0 {
					pivot = r
					break
				}
			}
			if pivot < 0 {
				free = append(free, col)
				continue
			}
			r := len(pivots)
			rows[r], rows[pivot] = rows[pivot], rows[r]
			for other := 0; other < n; other++ {
				if other != r && rows[other]&(1<<col) != 0 {
					rows[other] ^= rows[r]
				}
			}
			pivots = append(pivots, col)
		}
		for _, row := range rows {
			require.NotEqual(t, uint64(1<<n), row, "盘面应可解")
		}
		if p.Size == 5 {
			require.Len(t, free, 2)
		} else {
			require.Len(t, free, 4)
		}
		for mask := 0; mask < 1<<len(free); mask++ {
			// Include the right-hand side in the parity calculation.
			chosen := uint64(1 << n)
			var moves []int
			for i, col := range free {
				if mask&(1<<i) != 0 {
					chosen |= 1 << col
					moves = append(moves, col)
				}
			}
			for r, col := range pivots {
				if bits.OnesCount64(rows[r]&chosen)%2 != 0 {
					moves = append(moves, col)
				}
			}
			assert.GreaterOrEqual(t, len(moves), Levels[difficulty-1].MinPar)
			assert.True(t, Verify(p, moves), "difficulty %d, moves %v", difficulty, moves)
		}
	}
}

func TestGenerateGolden(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Boards []struct {
			Puzzle   Puzzle `json:"puzzle"`
			Seed     uint32 `json:"seed"`
			Solution []int  `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	seen := map[int][]uint32{}
	for _, b := range golden.Boards {
		d := b.Puzzle.Difficulty
		p, solution, err := Generate(d, b.Seed)
		require.NoError(t, err)
		assert.Equal(t, b.Puzzle, p)
		assert.Equal(t, b.Solution, solution)
		assert.True(t, Verify(b.Puzzle, b.Solution))
		seen[d] = append(seen[d], b.Seed)
	}
	for d := 1; d <= 3; d++ {
		assert.Subset(t, seen[d], []uint32{0, 42, 0xffffffff})
	}
}

// Independently check the columns of the toggle matrix by Manhattan distance,
// including corners and row ends. Reversing the clicks must also solve it.
func TestGenerateDistinctSolvableBoards(t *testing.T) {
	for _, level := range []Level{{1, 4, 4, 6, 3}, {2, 5, 6, 10, 1}, {3, 5, 10, 15, 8}} {
		n := level.Size
		counts := map[int]bool{}
		// These seeds cover every par value for all three levels.
		for _, seed := range []uint32{0, 1, 2, 3, 5, 6} {
			p, moves, err := Generate(level.Difficulty, seed)
			require.NoError(t, err)
			require.Equal(t, level.Difficulty, p.Difficulty)
			require.Equal(t, n, p.Size)
			require.Len(t, p.Grid, n*n)
			require.Len(t, moves, p.Par)
			require.GreaterOrEqual(t, p.Par, level.MinPar)
			require.LessOrEqual(t, p.Par, level.MaxPar)
			counts[p.Par] = true
			var pressed [25]bool
			for _, cell := range moves {
				require.True(t, cell >= 0 && cell < n*n && !pressed[cell], "difficulty %d seed %d: invalid set %v", p.Difficulty, seed, moves)
				pressed[cell] = true
			}
			lit := 0
			for i, on := range p.Grid {
				if on {
					lit++
				}
				for _, cell := range moves {
					dr, dc := i/n-cell/n, i%n-cell%n
					if dr*dr+dc*dc <= 1 {
						on = !on
					}
				}
				require.False(t, on, "difficulty %d seed %d: light %d", p.Difficulty, seed, i)
			}
			require.GreaterOrEqual(t, lit, level.MinLit)
			before := slices.Clone(p.Grid)
			slices.Reverse(moves)
			require.True(t, Verify(p, moves))
			require.Equal(t, before, p.Grid)
		}
		assert.Len(t, counts, level.MaxPar-level.MinPar+1)
	}
}

func TestVerifyKernelEquivalentSolutionsAndReplayBounds(t *testing.T) {
	p, constructed, err := Generate(3, 1)
	require.NoError(t, err)
	require.Len(t, constructed, 14)
	// The two shortest solutions differ by a nonzero kernel vector.
	for _, moves := range [][]int{
		constructed,
		{0, 2, 3, 5, 6, 7, 8, 13, 15, 18, 21, 23},
		{0, 1, 6, 8, 9, 10, 11, 14, 17, 18, 19, 22},
	} {
		assert.True(t, Verify(p, moves))
		assert.False(t, Verify(p, moves[1:]))
	}
	before := slices.Clone(p.Grid)
	full := append(make([]int, 256-len(constructed)), constructed...)
	assert.True(t, Verify(p, full))
	// Use an odd-length solution so exactly 257 presses still clear the board.
	odd, solution, err := Generate(3, 0)
	require.NoError(t, err)
	require.Equal(t, 1, len(solution)%2)
	assert.False(t, Verify(odd, append(make([]int, 257-len(solution)), solution...)))
	for _, bad := range []int{-1, 25, 100} {
		assert.False(t, Verify(p, append([]int{bad, bad}, constructed...)))
	}
	assert.Equal(t, before, p.Grid)
	for _, d := range []int{-1, 0, 4} {
		_, _, err = Generate(d, 0)
		assert.ErrorIs(t, err, ErrDifficulty)
	}
	for _, bad := range []Puzzle{
		{0, 5, p.Grid, p.Par}, {1, 5, p.Grid, p.Par}, {3, 4, p.Grid, p.Par},
		{3, 5, p.Grid[:24], p.Par}, {3, 5, p.Grid, 16}, {3, 5, make([]bool, 25), 10},
	} {
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, constructed))
	}
}
