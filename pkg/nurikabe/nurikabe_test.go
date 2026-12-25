package nurikabe

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenData struct {
	Boards []struct {
		Seed     uint32   `json:"seed"`
		Puzzle   Puzzle   `json:"puzzle"`
		Solution Solution `json:"solution"`
	} `json:"boards"`
}

func readGolden(t *testing.T) goldenData {
	t.Helper()
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden goldenData
	require.NoError(t, common.Unmarshal(data, &golden))
	return golden
}

func TestGenerateMatchesGoldenAndAllDifficultiesHaveLegalSolutions(t *testing.T) {
	golden := readGolden(t)
	require.Len(t, golden.Boards, 12)
	levels := map[int]bool{}
	for _, board := range golden.Boards {
		puzzle, solution, err := Generate(board.Puzzle.Difficulty, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, puzzle)
		assert.Equal(t, board.Solution, solution)
		assert.True(t, puzzle.Valid())
		assert.True(t, Verify(puzzle, solution.Cells))
		levels[puzzle.Difficulty] = true
	}
	assert.Equal(t, map[int]bool{1: true, 2: true, 3: true}, levels)
}

func TestNurikabeRejectsMalformedPuzzleAndAllFourRuleViolations(t *testing.T) {
	puzzle, answer, err := Generate(1, 0)
	require.NoError(t, err)

	t.Run("2x2 black pool", func(t *testing.T) {
		cells := append([]bool(nil), answer.Cells...)
		for _, cell := range []int{3, 4, 8, 9} {
			cells[cell] = false
		}
		assert.False(t, Verify(puzzle, cells))
	})

	t.Run("disconnected sea", func(t *testing.T) {
		cells := append([]bool(nil), answer.Cells...)
		// A white wall through the middle disconnects the remaining sea. The
		// changed cells intentionally also exercise the island checks.
		for row := 0; row < puzzle.Size; row++ {
			cells[row*puzzle.Size+2] = true
		}
		assert.False(t, Verify(puzzle, cells))
	})

	t.Run("two numbers in one island", func(t *testing.T) {
		bad := puzzle
		bad.Clues = append([]int(nil), puzzle.Clues...)
		bad.Clues[2] = 1
		assert.False(t, Verify(bad, answer.Cells))
	})

	t.Run("white island without a number", func(t *testing.T) {
		bad := puzzle
		bad.Clues = append([]int(nil), puzzle.Clues...)
		bad.Clues[1] = -1
		assert.False(t, Verify(bad, answer.Cells))
	})

	t.Run("changed number cell", func(t *testing.T) {
		cells := append([]bool(nil), answer.Cells...)
		cells[1] = false
		assert.False(t, Verify(puzzle, cells))
	})

	t.Run("size mismatch", func(t *testing.T) {
		bad := puzzle
		bad.Size = 7
		assert.False(t, Verify(bad, answer.Cells))
	})

	t.Run("missing sea", func(t *testing.T) {
		cells := make([]bool, puzzle.Size*puzzle.Size)
		for i := range cells {
			cells[i] = true
		}
		assert.False(t, Verify(puzzle, cells))
	})
}

func TestNurikabeInputBounds(t *testing.T) {
	assert.Equal(t, 0, Size(0))
	assert.Equal(t, 0, Size(4))
	_, _, err := Generate(0, 1)
	require.ErrorIs(t, err, ErrDifficulty)
	puzzle, solution, err := Generate(3, 99)
	require.NoError(t, err)
	assert.False(t, Verify(puzzle, solution.Cells[:len(solution.Cells)-1]))
	assert.False(t, Verify(Puzzle{Difficulty: 3, Size: 9, Clues: nil}, solution.Cells))
}
