package skyscrapers

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGenerateGoldenAndVerify(t *testing.T) {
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
	require.Len(t, golden.Boards, 12)
	for _, board := range golden.Boards {
		puzzle, solution, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		require.Equal(t, board.Puzzle, puzzle)
		require.Equal(t, board.Solution, solution)
		require.True(t, puzzle.Valid())
		require.True(t, Verify(puzzle, solution))
		assert.Contains(t, puzzle.Givens, 0)
		assert.NotEqual(t, puzzle.Top, make([]int, puzzle.Size))
		assert.NotEqual(t, puzzle.Bottom, make([]int, puzzle.Size))
		assert.NotEqual(t, puzzle.Left, make([]int, puzzle.Size))
		assert.NotEqual(t, puzzle.Right, make([]int, puzzle.Size))
	}
}

func TestVerifyAcceptsAnotherLatinSquareWhenCluesPermitIt(t *testing.T) {
	p := Puzzle{
		Level: 1, Size: 4,
		Top: []int{0, 0, 0, 0}, Bottom: []int{0, 0, 0, 0},
		Left: []int{4, 0, 0, 0}, Right: []int{0, 0, 0, 0},
		Givens: make([]int, 16),
	}
	first := []int{1, 2, 3, 4, 2, 3, 4, 1, 3, 4, 1, 2, 4, 1, 2, 3}
	second := []int{1, 2, 3, 4, 3, 4, 1, 2, 2, 3, 4, 1, 4, 1, 2, 3}
	assert.True(t, Verify(p, first))
	assert.True(t, Verify(p, second))
	bad := append([]int(nil), first...)
	bad[0] = 2
	assert.False(t, Verify(p, bad))
}

func TestInvalidPuzzleAndSubmission(t *testing.T) {
	puzzle, solution, err := Generate(1, 42)
	require.NoError(t, err)
	for _, level := range []int{0, 4, -1} {
		_, _, err := Generate(level, 42)
		require.ErrorIs(t, err, ErrLevel)
	}
	for _, invalid := range [][]int{nil, solution[:len(solution)-1], append(solution, 1)} {
		assert.False(t, Verify(puzzle, invalid))
	}
	for _, digit := range []int{0, -1, puzzle.Size + 1} {
		edited := append([]int(nil), solution...)
		edited[1] = digit
		assert.False(t, Verify(puzzle, edited))
	}
	bad := puzzle
	bad.Top = make([]int, puzzle.Size)
	bad.Bottom = make([]int, puzzle.Size)
	bad.Left = make([]int, puzzle.Size)
	bad.Right = make([]int, puzzle.Size)
	assert.False(t, bad.Valid())
}
