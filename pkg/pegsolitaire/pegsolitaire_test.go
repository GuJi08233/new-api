package pegsolitaire

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenSolutions(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var rounds []struct {
		Board
		Opening []Jump `json:"opening"`
		Jumps   []Jump `json:"jumps"`
		Last    int    `json:"last"`
	}
	require.NoError(t, common.Unmarshal(data, &rounds))
	require.Len(t, rounds, 3)
	for i, round := range rounds {
		level := i + 1
		holes := []int{33, 37, 41}[i]
		board, err := New(level)
		require.NoError(t, err)
		require.Equal(t, round.Board, *board)
		require.Equal(t, holes-1, board.Remaining())
		require.Len(t, round.Jumps, holes-2)
		assert.False(t, board.CenterFinish())
		var opening []Jump
		for from := range board.Cells {
			for to := range board.Cells {
				if board.CanJump(from, to) {
					opening = append(opening, Jump{from, to})
				}
			}
		}
		require.Equal(t, round.Opening, opening)
		for step, jump := range round.Jumps {
			require.True(t, board.Apply(jump), "level %d, jump %d: %v", level, step+1, jump)
			require.Equal(t, holes-2-step, board.Remaining())
		}
		final, err := Replay(level, round.Jumps)
		require.NoError(t, err)
		require.Equal(t, board, final)
		assert.Equal(t, 1, final.Remaining())
		assert.Equal(t, Peg, final.Cells[round.Last])
		assert.Equal(t, level == 1, final.CenterFinish())

		// Reflect the whole solution about the vertical axis. No single
		// prescribed ordering or final position is required.
		mirror := slices.Clone(round.Jumps)
		for j, jump := range mirror {
			for k, pos := range jump {
				mirror[j][k] = pos + board.Size - 1 - 2*(pos%board.Size)
			}
		}
		_, err = Replay(level, mirror)
		require.NoError(t, err)
		for _, invalid := range [][]Jump{round.Jumps[1:], append(slices.Clone(round.Jumps), round.Jumps[0])} {
			_, err = Replay(level, invalid)
			assert.ErrorIs(t, err, ErrReplay)
		}
		mirror[len(mirror)-1] = mirror[0]
		_, err = Replay(level, mirror)
		assert.ErrorIs(t, err, ErrReplay)
	}
}

func TestIllegalJumpsLeaveBoardUntouched(t *testing.T) {
	_, err := New(0)
	require.ErrorIs(t, err, ErrDifficulty)
	_, err = Replay(4, nil)
	require.ErrorIs(t, err, ErrDifficulty)
	assert.False(t, (&Board{}).CenterFinish())
	truncated := &Board{Size: 3, Cells: []int{Peg, Peg, Empty}}
	assert.False(t, truncated.CanJump(0, 2))
	for _, tc := range []struct {
		name  string
		empty int
		jump  Jump
	}{
		{"negative source", 24, Jump{-1, 24}},
		{"outside square", 24, Jump{10, 49}},
		{"outside cross", 24, Jump{2, 0}},
		{"wrapped row", 22, Jump{20, 22}},
		{"diagonal", 24, Jump{16, 24}},
		{"too far", 24, Jump{3, 24}},
		{"adjacent", 24, Jump{23, 24}},
		{"source empty", 22, Jump{22, 24}},
		{"middle empty", 23, Jump{22, 24}},
		{"occupied destination", 24, Jump{2, 16}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			board, err := New(1)
			require.NoError(t, err)
			board.Cells[tc.empty] = Empty
			before := slices.Clone(board.Cells)
			assert.False(t, board.Apply(tc.jump))
			assert.Equal(t, before, board.Cells)
		})
	}
	outside, err := New(1)
	require.NoError(t, err)
	outside.Cells[0], outside.Cells[1], outside.Cells[2] = Empty, Peg, Peg
	assert.False(t, outside.CanJump(2, 0), "external cells are never legal holes")
}
