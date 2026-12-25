package kakuro

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenFile struct {
	Boards []struct {
		Seed     uint32 `json:"seed"`
		Puzzle   Puzzle `json:"puzzle"`
		Solution []int  `json:"solution"`
	} `json:"boards"`
}

func readGolden(t *testing.T) goldenFile {
	t.Helper()
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var vectors goldenFile
	require.NoError(t, common.Unmarshal(data, &vectors))
	return vectors
}

func TestGenerateMatchesGoldenAndEveryLevelSolves(t *testing.T) {
	vectors := readGolden(t)
	require.Len(t, vectors.Boards, 6)
	seen := map[int]bool{}
	for _, vector := range vectors.Boards {
		puzzle, err := Generate(vector.Puzzle.Difficulty, vector.Seed)
		require.NoError(t, err)
		assert.Equal(t, vector.Puzzle, puzzle.Public())
		assert.Equal(t, vector.Solution, puzzle.Solution)
		assert.True(t, Verify(vector.Puzzle, vector.Solution))
		// Check every public clue against the fixture without reusing the
		// generator or the verifier's run traversal.
		n := puzzle.Size
		for i, cell := range puzzle.Cells {
			for step, target := range map[int]int{1: cell.Across, n: cell.Down} {
				if target == 0 {
					continue
				}
				var digits []int
				sum := 0
				for j := i + step; j < n*n && (step == n || j/n == i/n) && puzzle.Cells[j].Kind == "white"; j += step {
					digit := vector.Solution[j]
					assert.NotContains(t, digits, digit)
					digits = append(digits, digit)
					sum += digit
				}
				assert.GreaterOrEqual(t, len(digits), 2)
				assert.Equal(t, target, sum)
			}
		}
		seen[puzzle.Difficulty] = true
	}
	assert.Equal(t, map[int]bool{1: true, 2: true, 3: true}, seen)
}

func TestVerifyAcceptsAlternateSolutionsAndRejectsDuplicatesWithCorrectSums(t *testing.T) {
	p, err := Generate(1, 42)
	require.NoError(t, err)
	// Each substitution preserves both row and column sums of a 2x2 block.
	grid := slices.Clone(p.Solution)
	grid[7], grid[8], grid[13], grid[14] = 5, 9, 9, 2
	require.NotEqual(t, p.Solution, grid)
	assert.True(t, Verify(*p, grid))
	assert.True(t, Verify(p.Public(), grid))

	grid = slices.Clone(p.Solution)
	grid[21], grid[22], grid[27], grid[28] = 6, 9, 9, 4
	assert.False(t, Verify(*p, grid), "duplicate across only")
	grid = slices.Clone(p.Solution)
	grid[28], grid[29], grid[34], grid[35] = 9, 7, 6, 8
	assert.False(t, Verify(*p, grid), "duplicate down only")
}

func TestVerifyRejectsInvalidDigitsSumsAndStructuralEdits(t *testing.T) {
	vector := readGolden(t).Boards[0]
	puzzle, solution := vector.Puzzle, vector.Solution
	require.True(t, Verify(puzzle, solution))
	for _, change := range []struct{ index, value int }{
		{7, 0}, {7, -1}, {7, 10}, {7, 5}, {0, 1}, {1, 1},
	} {
		grid := slices.Clone(solution)
		grid[change.index] = change.value
		assert.False(t, Verify(puzzle, grid), "edit %+v", change)
	}
	assert.False(t, Verify(puzzle, solution[:len(solution)-1]))
	assert.False(t, Verify(puzzle, append(slices.Clone(solution), 0)))
	puzzle.Size++
	assert.False(t, Verify(puzzle, solution))
}

func TestInvalidDifficultyAndLayoutAreRejected(t *testing.T) {
	assert.Equal(t, 0, Size(0))
	assert.Equal(t, 0, Size(4))
	_, err := Generate(0, 1)
	assert.ErrorIs(t, err, ErrDifficulty)
	p := Puzzle{Difficulty: 1, Size: 6, Cells: make([]Cell, 36)}
	for i := range p.Cells {
		p.Cells[i].Kind = "black"
	}
	assert.False(t, Verify(p, make([]int, 36)))
	p.Cells[1] = Cell{Kind: "clue", Down: 4}
	p.Cells[6] = Cell{Kind: "clue", Across: 4}
	p.Cells[7] = Cell{Kind: "white"}
	assert.False(t, p.Valid(), "one-cell clues disclose the digit")

	valid := readGolden(t).Boards[0].Puzzle
	for index, cell := range map[int]Cell{
		0: {Kind: "clue", Across: 3},
		1: {Kind: "black"},
		6: {Kind: "clue", Across: 18},
		7: {Kind: "white", Down: 5},
		8: {Kind: "unknown"},
	} {
		damaged := valid.Public()
		damaged.Cells[index] = cell
		assert.False(t, damaged.Valid(), "cell %d", index)
	}
}
