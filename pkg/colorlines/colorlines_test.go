package colorlines

import (
	"fmt"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenCase struct {
	Name      string   `json:"name"`
	Seed      uint32   `json:"seed"`
	Moves     [][2]int `json:"moves"`
	Scores    []int    `json:"scores"`
	Board     []int    `json:"board"`
	Next      []int    `json:"next"`
	Score     int      `json:"score"`
	MoveCount int      `json:"moves_count"`
	Combo     int      `json:"combo"`
	BestCombo int      `json:"best_combo"`
	Lines     int      `json:"lines"`
	Over      bool     `json:"over"`
}

func TestGoldenReplayMatchesProtocol(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var cases []goldenCase
	require.NoError(t, common.Unmarshal(data, &cases))
	require.NotEmpty(t, cases)
	for _, tc := range cases {
		t.Run(tc.Name, func(t *testing.T) {
			game := New(tc.Seed)
			scores := make([]int, 0, len(tc.Moves))
			for _, move := range tc.Moves {
				require.True(t, game.Place(move[0], move[1]))
				scores = append(scores, game.Score)
			}
			assert.Equal(t, tc.Scores, scores)
			assert.Equal(t, tc.Board, game.Board[:])
			assert.Equal(t, tc.Next, game.Next[:])
			assert.Equal(t, tc.Score, game.Score)
			assert.Equal(t, tc.MoveCount, game.Moves)
			assert.Equal(t, tc.Combo, game.Combo)
			assert.Equal(t, tc.BestCombo, game.BestCombo)
			assert.Equal(t, tc.Lines, game.Lines)
			assert.Equal(t, tc.Over, game.Over)
			replayed, replayErr := Replay(tc.Seed, func() []Move {
				moves := make([]Move, len(tc.Moves))
				for i, move := range tc.Moves {
					moves[i] = Move{From: move[0], To: move[1]}
				}
				return moves
			}())
			require.NoError(t, replayErr)
			assert.Equal(t, game, replayed)
		})
	}
}

func TestReachabilityAndLineScoring(t *testing.T) {
	var board [Size * Size]int
	for i := 0; i < 5; i++ {
		board[i] = 1
	}
	board[8] = 1
	board[1+Size] = 2
	assert.True(t, Reachable(board, 8, 5))
	blocked := board
	blocked[7], blocked[17] = 2, 2
	assert.False(t, Reachable(blocked, 8, 6), "both exits around the source are blocked")
	game := &Game{Board: board, Next: [PreviewBalls]int{2, 3, 4}}
	require.True(t, game.Place(8, 5))
	assert.Equal(t, 18, game.Score)
	assert.Equal(t, 6, len(game.Last.Cleared))
	assert.Equal(t, 1, game.Lines)
	assert.Equal(t, 1, game.Combo)
	assert.Empty(t, game.Last.Spawned, "a clear skips the preview drop")
	assert.Equal(t, [PreviewBalls]int{2, 3, 4}, game.Next)
}

func TestLineDirectionsClearWithoutSpawning(t *testing.T) {
	for _, direction := range [][2]int{{0, 1}, {1, 0}, {1, 1}, {1, -1}} {
		t.Run(fmt.Sprintf("%d,%d", direction[0], direction[1]), func(t *testing.T) {
			var board [Size * Size]int
			for offset := -2; offset <= 2; offset++ {
				row := 4 + direction[0]*offset
				col := 4 + direction[1]*offset
				board[row*Size+col] = 1
			}
			board[4*Size+4] = 0
			board[8] = 1
			game := &Game{Board: board, Next: [PreviewBalls]int{2, 3, 4}}
			require.True(t, game.Place(8, 4*Size+4))
			assert.Equal(t, 10, game.Score)
			assert.Equal(t, 1, game.Lines)
			assert.Len(t, game.Last.Cleared, 5)
			assert.Empty(t, game.Last.Spawned)
			assert.Equal(t, [PreviewBalls]int{2, 3, 4}, game.Next)
		})
	}
}

func TestInvalidMoveLeavesGameUntouched(t *testing.T) {
	game := New(42)
	before := *game
	assert.False(t, game.Place(-1, 0))
	assert.Equal(t, before, *game)
	assert.False(t, game.Place(0, 0))
	assert.Equal(t, before, *game)
	assert.ErrorIs(t, func() error {
		_, err := Replay(42, []Move{{From: -1, To: 0}})
		return err
	}(), ErrInvalidReplay)
}
