package blockblast

import (
	"math"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Shared with the browser. Check every deal and cumulative score, including
// the rescue draw, crossed lines and a streak spanning more than one hand.
func TestReplayGolden(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var cases []struct {
		Name                                      string
		Seed                                      uint32
		Moves                                     []Move
		Scores                                    []int
		Deals                                     [][3]int
		Board                                     [Size * Size]int
		Hand                                      [3]int
		Score, Lines, BestCombo, AllClears, Combo int
		Over                                      bool
	}
	require.NoError(t, common.Unmarshal(data, &cases))
	require.NotEmpty(t, cases)
	for _, tc := range cases {
		t.Run(tc.Name, func(t *testing.T) {
			game := New(tc.Seed)
			deals := [][3]int{game.Hand}
			var scores []int
			for i, m := range tc.Moves {
				require.True(t, game.Place(m.Slot, m.Row, m.Col), "move %d", i)
				scores = append(scores, game.Score)
				if game.Moves%3 == 0 {
					deals = append(deals, game.Hand)
				}
			}
			assert.Equal(t, tc.Scores, scores)
			assert.Equal(t, tc.Deals, deals)
			assert.Equal(t, tc.Board, game.Board)
			assert.Equal(t, tc.Hand, game.Hand)
			assert.Equal(t, tc.Score, game.Score)
			assert.Equal(t, len(tc.Moves), game.Moves)
			assert.Equal(t, tc.Lines, game.Lines)
			assert.Equal(t, tc.BestCombo, game.BestCombo)
			assert.Equal(t, tc.Combo, game.Combo)
			assert.Equal(t, tc.AllClears, game.AllClears)
			assert.Equal(t, tc.Over, game.Over)
			replayed, err := Replay(tc.Seed, tc.Moves)
			require.NoError(t, err)
			assert.Equal(t, game, replayed)
			if tc.Over {
				_, err = Replay(tc.Seed, append(tc.Moves, Move{}))
				assert.ErrorIs(t, err, ErrInvalidReplay)
			}
		})
	}
}

func TestSimultaneousLines(t *testing.T) {
	// Leave the top-left 3×3 empty. A single square finishes the specified
	// rows and columns. Filling 3×3 also clears the entire board at once.
	for _, tc := range []struct{ rows, cols, bonus int }{
		{1, 0, 100}, {1, 1, 300}, {2, 1, 600}, {2, 2, 1000}, {3, 2, 2000 + 500}, {3, 3, 4000 + 500},
	} {
		game := &Game{Hand: [3]int{11, 1, 1}}
		for i := range game.Board {
			r, c := i/Size, i%Size
			if r < tc.rows && c >= 3 || c < tc.cols && r >= 3 {
				game.Board[i] = 1
			}
		}
		require.True(t, game.Place(0, 0, 0))
		assert.Equal(t, tc.rows+tc.cols, game.Lines)
		assert.Equal(t, 90+tc.bonus, game.Score)
		for i, id := range game.Board {
			r, c := i/Size, i%Size
			assert.Equal(t, r >= tc.rows && r < 3 && c >= tc.cols && c < 3, id != 0, "cell %d", i)
		}
	}
}

func TestStreakAndAllClear(t *testing.T) {
	game := &Game{Hand: [3]int{1, 1, 1}, Combo: 4, BestCombo: 4}
	for i := 0; i < 16; i++ {
		if i%Size != 0 {
			game.Board[i] = 2
		}
	}
	require.True(t, game.Place(0, 0, 0))
	assert.Equal(t, 510, game.Score)
	require.True(t, game.Place(1, 1, 0))
	assert.Equal(t, 510+510+500, game.Score)
	assert.Equal(t, 1, game.AllClears)
	require.True(t, game.Place(2, 7, 7))
	assert.Equal(t, 1530, game.Score)
	assert.Zero(t, game.Combo)
	assert.Equal(t, 6, game.BestCombo)
	assert.False(t, game.Over)
}

func TestRescueOnlyOnNewHand(t *testing.T) {
	game := &Game{}
	for i := range game.Board {
		if (i/Size+i%Size)%2 == 0 {
			game.Board[i] = 1
		}
	}
	// Seed 0 normally deals three bars. Only a single cell can fit here.
	game.deal()
	require.Contains(t, game.Hand, 1)
	for slot, id := range game.Hand {
		if id == 1 {
			require.True(t, game.Place(slot, 0, 1))
			break
		}
	}
	assert.True(t, game.Over)
	assert.False(t, game.Place(0, 0, 3))
}

func TestRejectInvalidReplay(t *testing.T) {
	// Seed 0 starts with horizontal 3, vertical 4, horizontal 2.
	for _, moves := range [][]Move{
		{{-1, 0, 0}}, {{3, 0, 0}}, {{0, -1, 0}}, {{0, 8, 0}}, {{0, 0, -1}}, {{0, 0, 8}},
		{{0, 0, 6}}, {{1, 5, 0}}, {{0, math.MaxInt, math.MaxInt}},
		{{0, 0, 0}, {0, 1, 0}}, {{0, 0, 0}, {1, 0, 2}}, make([]Move, MaxMoves+1),
	} {
		game, err := Replay(0, moves)
		assert.ErrorIs(t, err, ErrInvalidReplay)
		assert.Nil(t, game)
	}
	game := New(0)
	game.Moves = MaxMoves - 1
	require.True(t, game.Place(0, 0, 5))
	before := *game
	assert.False(t, game.Place(1, 0, 0))
	assert.Equal(t, before, *game)
}
