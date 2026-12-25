package futoshiki

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGenerateGoldenAndSolvability(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Boards []struct {
			Seed     uint32 `json:"seed"`
			Puzzle   Puzzle `json:"puzzle"`
			Solution []int  `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	seen := map[int][]uint32{}
	for _, board := range golden.Boards {
		d := board.Puzzle.Difficulty
		p, solution, err := Generate(d, board.Seed)
		require.NoError(t, err)
		require.Equal(t, board.Puzzle, p)
		require.Equal(t, board.Solution, solution)
		require.True(t, Verify(board.Puzzle, board.Solution))
		seen[d] = append(seen[d], board.Seed)

		// Independently check the witness, including the orientation of each
		// sign on the public board. Both axes must have usable clues.
		n := 3 + d
		require.Equal(t, n, p.Size)
		digits := make([]int, n)
		for i := range n {
			digits[i] = i + 1
		}
		for i := range n {
			column, clues := make([]int, n), make([]int, n)
			for j := range n {
				column[j] = solution[j*n+i]
				clues[j] = p.Givens[j*n+i]
			}
			assert.Contains(t, clues, 0, "prefilled column %d at seed %d", i, board.Seed)
			assert.Contains(t, p.Givens[i*n:i*n+n], 0, "prefilled row %d at seed %d", i, board.Seed)
			assert.ElementsMatch(t, digits, column)
			assert.ElementsMatch(t, digits, solution[i*n:i*n+n])
		}
		fixed := 0
		for i, given := range p.Givens {
			if given != 0 {
				assert.Equal(t, solution[i], given)
				fixed++
			}
		}
		assert.GreaterOrEqual(t, fixed, n)
		assert.LessOrEqual(t, fixed, n*n/3)
		axes := map[int]int{}
		for _, e := range p.Inequalities {
			i, step := e.Cell, 1
			if e.Op == "^" || e.Op == "v" {
				step = n
			} else {
				require.Less(t, i%n, n-1)
			}
			axes[step]++
			assert.True(t, p.Givens[i] == 0 || p.Givens[i+step] == 0)
			assert.Equal(t, e.Op == "<" || e.Op == "^", solution[i] < solution[i+step])
		}
		assert.Equal(t, 2*n-5, axes[1])
		assert.Equal(t, axes[1], axes[n])
		assert.Equal(t, 1, countCompletions(n, slices.Clone(p.Givens), p.Inequalities, 2))
		assert.Equal(t, 2, countCompletions(n, slices.Clone(p.Givens), nil, 2),
			"signs must distinguish at least two possible Latin squares")
	}
	// 66 and 4975 used to prefill an entire row and column respectively.
	// The last vector on each level exercises rejection of a weak candidate.
	for i, regression := range []uint32{66, 4975, 11} {
		assert.ElementsMatch(t, []uint32{0, 42, 0xffffffff, regression}, seen[i+1])
	}
}

// Count completions up to limit by trying actual digits, independently of
// both the generation masks and Verify. The fixtures have consistent givens.
func countCompletions(n int, grid []int, edges []Inequality, limit int) int {
	i := slices.Index(grid, 0)
	if i == -1 {
		return 1
	}
	total := 0
digits:
	for digit := 1; digit <= n; digit++ {
		for k := range n {
			if grid[i/n*n+k] == digit || grid[k*n+i%n] == digit {
				continue digits
			}
		}
		grid[i] = digit
		for _, edge := range edges {
			step := 1
			if edge.Op == "^" || edge.Op == "v" {
				step = n
			}
			a, b := grid[edge.Cell], grid[edge.Cell+step]
			if a != 0 && b != 0 && (a < b) != (edge.Op == "<" || edge.Op == "^") {
				grid[i] = 0
				continue digits
			}
		}
		total += countCompletions(n, grid, edges, limit-total)
		grid[i] = 0
		if total == limit {
			break
		}
	}
	return total
}

func TestVerifyAllowsDifferentLatinSquaresAndRejectsSingleRuleViolations(t *testing.T) {
	p := Puzzle{Difficulty: 1, Size: 4, Givens: make([]int, 16), Inequalities: []Inequality{{0, "<"}, {0, "^"}}}
	p.Givens[15] = 3
	grid := []int{1, 2, 3, 4, 2, 3, 4, 1, 3, 4, 1, 2, 4, 1, 2, 3}
	require.True(t, Verify(p, grid))
	assert.True(t, Verify(p, []int{1, 4, 3, 2, 4, 3, 2, 1, 3, 2, 1, 4, 2, 1, 4, 3}))
	for name, invalid := range map[string][]int{
		"edited given":          {1, 3, 2, 4, 3, 2, 4, 1, 2, 4, 1, 3, 4, 1, 3, 2},
		"row duplicate only":    {1, 2, 2, 4, 2, 3, 3, 1, 3, 4, 4, 2, 4, 1, 1, 3},
		"column duplicate only": {1, 2, 3, 4, 2, 3, 4, 1, 2, 3, 4, 1, 4, 1, 2, 3},
		"horizontal only":       {2, 1, 3, 4, 3, 2, 4, 1, 4, 3, 1, 2, 1, 4, 2, 3},
		"vertical only":         {2, 3, 4, 1, 1, 2, 3, 4, 3, 4, 1, 2, 4, 1, 2, 3},
		"short":                 grid[1:], "long": append(slices.Clone(grid), 1), "missing": nil,
	} {
		assert.False(t, Verify(p, invalid), name)
	}
	for _, digit := range []int{0, -1, 5} {
		edited := slices.Clone(grid)
		edited[10] = digit
		assert.False(t, Verify(p, edited))
	}
	for _, op := range []string{">", "v"} {
		p.Inequalities = []Inequality{{0, op}}
		assert.False(t, Verify(p, grid))
		p.Inequalities[0].Cell = 6
		assert.True(t, Verify(p, grid))
	}
}

func TestInvalidDifficultyDimensionsAndEdges(t *testing.T) {
	for _, d := range []int{-1, 0, 4} {
		_, _, err := Generate(d, 42)
		require.ErrorIs(t, err, ErrDifficulty)
	}
	p, grid, err := Generate(1, 42)
	require.NoError(t, err)
	for _, edges := range [][]Inequality{
		nil, {{-1, "<"}}, {{16, ">"}}, {{3, ">"}}, {{12, "v"}}, {{1, "?"}},
		{{0, "<"}, {0, "<"}}, {{0, "^"}, {0, "v"}},
	} {
		bad := p
		bad.Inequalities = edges
		assert.False(t, bad.Valid(), "%+v", edges)
		assert.False(t, Verify(bad, grid))
	}
	p.Size = 5
	assert.False(t, Verify(p, grid))
	p.Difficulty = 2
	assert.False(t, Verify(p, grid))
	p.Size, p.Difficulty = 4, 1
	p.Givens = p.Givens[1:]
	assert.False(t, Verify(p, grid))
}

func TestRejectContradictoryPublicClues(t *testing.T) {
	for name, givens := range map[string][]int{
		"duplicate row":          {2, 0, 2},
		"duplicate column":       {2, 0, 0, 0, 2},
		"wrong horizontal order": {3, 2},
		"wrong vertical order":   {3, 0, 0, 0, 2},
		"nothing larger":         {4},
		"nothing smaller":        {0, 1},
		"negative":               {-1},
		"out of range":           {0, 5},
	} {
		p := Puzzle{Difficulty: 1, Size: 4, Givens: make([]int, 16), Inequalities: []Inequality{{0, "<"}, {0, "^"}}}
		copy(p.Givens, givens)
		assert.False(t, p.Valid(), name)
	}
}
