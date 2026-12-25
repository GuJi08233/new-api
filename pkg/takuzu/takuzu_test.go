package takuzu

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenBoardsAndManySeeds(t *testing.T) {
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
	for _, board := range golden.Boards {
		puzzle, solution, err := Generate(board.Puzzle.Difficulty, board.Seed)
		require.NoError(t, err)
		require.Equal(t, board.Puzzle, puzzle)
		require.Equal(t, board.Solution, solution)
		require.True(t, Verify(puzzle, solution))
	}
	for difficulty := 1; difficulty <= 3; difficulty++ {
		for seed := uint32(0); seed < 1000; seed++ {
			puzzle, solution, err := Generate(difficulty, seed)
			require.NoError(t, err)
			assert.True(t, Verify(puzzle, solution), "difficulty %d seed %d", difficulty, seed)
			assert.Contains(t, puzzle.Givens, -1)
			assert.NotContains(t, puzzle.Givens, 2)
		}
	}
}

func TestBoundarySeedsHaveNonDegenerateBoards(t *testing.T) {
	seeds := []uint32{0, 1, 2, 3, 4, 5, 6, 7, ^uint32(0) - 1, ^uint32(0)}
	for difficulty := 1; difficulty <= len(Levels); difficulty++ {
		for _, seed := range seeds {
			puzzle, solution, err := Generate(difficulty, seed)
			require.NoError(t, err)
			require.True(t, Verify(puzzle, solution), "difficulty %d seed %d", difficulty, seed)
			for row := 0; row < puzzle.Size; row++ {
				assert.Contains(t, puzzle.Givens[row*puzzle.Size:(row+1)*puzzle.Size], -1)
			}
			for col := 0; col < puzzle.Size; col++ {
				values := make([]int, puzzle.Size)
				for row := range values {
					values[row] = puzzle.Givens[row*puzzle.Size+col]
				}
				assert.Contains(t, values, -1)
			}
		}
	}
}

func TestVerifyAcceptsAnyCompletionAndChecksEveryAxiom(t *testing.T) {
	puzzle, valid, err := Generate(1, 0)
	require.NoError(t, err)
	require.True(t, Verify(puzzle, valid))
	broken := map[string][]int{
		"triple":        append([]int{0, 0, 0}, valid[3:]...),
		"balance":       append([]int{0, 0, 0, 0, 0, 0}, valid[6:]...),
		"duplicate row": append(append([]int{}, valid[:6]...), valid[:30]...),
		"edited given":  append([]int{}, valid...),
	}
	broken["edited given"][0] ^= 1
	for name, grid := range broken {
		assert.False(t, Verify(puzzle, grid), name)
	}
	for _, grid := range [][]int{nil, valid[1:], append(append([]int{}, valid...), 0)} {
		assert.False(t, Verify(puzzle, grid))
	}
	for _, value := range []int{-1, 2} {
		grid := append([]int{}, valid...)
		grid[2] = value
		assert.False(t, Verify(puzzle, grid))
	}
}

func TestInvalidDifficultyAndPuzzleShape(t *testing.T) {
	for _, difficulty := range []int{-1, 0, 4} {
		_, _, err := Generate(difficulty, 1)
		assert.ErrorIs(t, err, ErrDifficulty)
	}
	puzzle, solution, err := Generate(1, 7)
	require.NoError(t, err)
	puzzle.Givens = puzzle.Givens[:len(puzzle.Givens)-1]
	assert.False(t, Verify(puzzle, solution))
	puzzle, _, _ = Generate(1, 7)
	puzzle.Givens[0] = 2
	assert.False(t, puzzle.Valid())
}
