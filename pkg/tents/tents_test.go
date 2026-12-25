// Package tents generates and verifies Tents and Trees puzzles.
package tents

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestGenerateGoldenBoundariesAreLegal(t *testing.T) {
	for _, level := range Levels {
		for _, seed := range []uint32{0, 42, 1 << 31, ^uint32(0)} {
			puzzle, solution, err := Generate(level.Difficulty, seed)
			require.NoError(t, err)
			require.True(t, puzzle.Valid())
			require.Len(t, solution, level.Size*level.Size)
			require.True(t, Verify(puzzle, solution), "level %d seed %d", level.Difficulty, seed)
		}
	}
}

func TestVerifyUsesMatchingAndAcceptsIndexLists(t *testing.T) {
	puzzle, solution, err := Generate(1, 42)
	require.NoError(t, err)
	indices := make([]int, 0, len(puzzle.Trees))
	for i, cell := range solution {
		if cell == 1 {
			indices = append(indices, i)
		}
	}
	require.True(t, Verify(puzzle, indices))
	require.False(t, Verify(puzzle, append(indices, indices[0])))
	require.False(t, Verify(puzzle, []int{0, 1, 2}))
}

func TestPuzzleRejectsMismatchedClueTotals(t *testing.T) {
	puzzle, _, err := Generate(2, 0)
	require.NoError(t, err)
	puzzle.RowClues[0]++
	require.False(t, puzzle.Valid())
}

func TestVerifyRejectsHallDeficientMatching(t *testing.T) {
	// The first two tents both touch only the first tree. The third tent is
	// adjacent to the other two trees, so every vertex has local degree at
	// least one while Hall's condition still fails for that first pair.
	puzzle := Puzzle{
		Level:    1,
		Size:     6,
		Trees:    []int{6, 3, 5, 8, 10, 27, 29},
		RowClues: []int{3, 0, 3, 0, 1, 0},
		ColClues: []int{2, 0, 2, 0, 3, 0},
	}
	placed := []int{0, 12, 2, 4, 14, 16, 28}
	require.True(t, puzzle.Valid())
	require.False(t, Verify(puzzle, placed))
}

func TestVerifyRejectsBinaryBoardsWithTooManyTents(t *testing.T) {
	puzzle, solution, err := Generate(1, 42)
	require.NoError(t, err)
	for i, value := range solution {
		if value == 0 {
			solution[i] = 1
			break
		}
	}
	require.False(t, Verify(puzzle, solution))
}
