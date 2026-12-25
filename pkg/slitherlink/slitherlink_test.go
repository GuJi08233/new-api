package slitherlink

import (
	"fmt"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGolden(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var vectors struct {
		Boards []struct {
			Seed     uint32
			Puzzle   Puzzle
			Solution Solution
		}
		Checks []struct {
			Name     string
			Puzzle   Puzzle
			Solution Solution
			Valid    bool
		}
	}
	require.NoError(t, common.Unmarshal(data, &vectors))
	require.NotEmpty(t, vectors.Boards)
	require.NotEmpty(t, vectors.Checks)
	for _, board := range vectors.Boards {
		t.Run(fmt.Sprintf("seed-%d", board.Seed), func(t *testing.T) {
			p, s, err := Generate(board.Puzzle.Difficulty, board.Seed)
			require.NoError(t, err)
			assert.Equal(t, board.Puzzle, p)
			assert.Equal(t, board.Solution, s)
			assert.True(t, Verify(p, s.HEdges, s.VEdges))
		})
	}
	for _, check := range vectors.Checks {
		t.Run(check.Name, func(t *testing.T) {
			assert.Equal(t, check.Valid, Verify(check.Puzzle, check.Solution.HEdges, check.Solution.VEdges))
		})
	}
}

func TestPuzzleDimensionsAndClues(t *testing.T) {
	for _, d := range []int{-1, 0, 4} {
		_, _, err := Generate(d, 1)
		assert.ErrorIs(t, err, ErrDifficulty)
	}
	for _, test := range []struct{ level, size, blanks int }{{1, 5, 5}, {2, 7, 14}, {3, 9, 32}} {
		p, s, err := Generate(test.level, 42)
		require.NoError(t, err)
		assert.Equal(t, test.size, p.Size)
		require.Len(t, p.Clues, test.size*test.size)
		blanks := 0
		for _, clue := range p.Clues {
			assert.GreaterOrEqual(t, clue, -1)
			assert.LessOrEqual(t, clue, 3)
			if clue == -1 {
				blanks++
			}
		}
		assert.Equal(t, test.blanks, blanks)
		assert.True(t, Verify(p, s.HEdges, s.VEdges))
		assert.False(t, Verify(p, s.HEdges[1:], s.VEdges))
		assert.False(t, Verify(p, s.HEdges, append(s.VEdges, false)))
		p.Clues[0] = 4
		assert.False(t, Verify(p, s.HEdges, s.VEdges))
		p.Clues = p.Clues[1:]
		assert.False(t, Verify(p, s.HEdges, s.VEdges))
	}
}
