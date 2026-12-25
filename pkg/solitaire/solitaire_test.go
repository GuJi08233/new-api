package solitaire

import (
	"crypto/sha256"
	"fmt"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDealAndPlayThrough(t *testing.T) {
	for _, invalid := range []int{-1, 0, 3} {
		_, err := New(invalid, [32]byte{})
		require.Error(t, err)
	}
	for _, level := range []int{Classic, Challenge} {
		game, err := New(level, [32]byte{42})
		require.NoError(t, err)
		same, err := New(level, [32]byte{42})
		require.NoError(t, err)
		require.Equal(t, same, game)
		other, err := New(level, [32]byte{83})
		require.NoError(t, err)
		assert.NotEqual(t, game.View().Tableau, other.View().Tableau)

		view := game.View()
		assert.Equal(t, level, view.Difficulty)
		assert.Equal(t, 24, view.StockCount)
		assert.Empty(t, view.Waste)
		assert.Zero(t, view.Foundations)
		assert.False(t, view.CanAutoComplete)
		assert.False(t, view.CanUndo)
		for col, cards := range view.Tableau {
			require.Len(t, cards, col+1)
			assert.Equal(t, make([]Card, col), cards[:col])
			assert.Equal(t, game.Piles[col][col], cards[col])
		}
		var cards []Card
		for _, pile := range game.Piles {
			cards = append(cards, pile...)
		}
		deck := make([]Card, 52)
		for i := range deck {
			deck[i] = Card(i + 1)
		}
		require.ElementsMatch(t, deck, cards)

		// Only legal draws and moves, even on draw three. Verify the exact
		// contents of all four foundations rather than a solver flag.
		require.True(t, game.solve(), "difficulty %d", level)
		for suit := range 4 {
			assert.Equal(t, deck[suit*13:(suit+1)*13], game.Piles[Foundation+suit])
		}
		assert.True(t, game.Won())
		assert.False(t, game.View().CanUndo)
	}
}

func TestReverseDealSolution(t *testing.T) {
	for _, level := range []int{Classic, Challenge} {
		game := reverseDeal(level, shuffledDeck([32]byte{71}, 0))
		for game.View().StockCount != 0 {
			require.NoError(t, game.Draw())
		}
		// The reverse construction always permits moving directly to the
		// foundations after drawing the entire stock, without tableau moves.
		for step := range 52 {
			v := game.View()
			moved := false
			for from, pile := range append(v.Tableau[:], v.Waste) {
				if len(pile) == 0 {
					continue
				}
				if from == Columns {
					from = Waste
				}
				card := pile[len(pile)-1]
				if v.Foundations[card.Suit()]+1 == card.Rank() {
					require.NoError(t, game.Move(from, Foundation+card.Suit(), 1))
					moved = true
					break
				}
			}
			require.True(t, moved, "step %d", step)
		}
		assert.True(t, game.Won())
	}
}

func TestDrawRecycleAndUndo(t *testing.T) {
	game := Game{Difficulty: Challenge}
	game.Piles[stock] = []Card{5, 4, 3, 2, 1}
	start := game.View()
	require.NoError(t, game.Draw())
	first := game.View()
	assert.Equal(t, []Card{1, 2, 3}, first.Waste)
	assert.Equal(t, 2, first.StockCount)
	require.NoError(t, game.Draw())
	last := game.View()
	assert.Equal(t, []Card{3, 4, 5}, last.Waste)
	assert.Zero(t, last.StockCount)
	require.NoError(t, game.Draw())
	assert.Equal(t, 5, game.View().StockCount)
	assert.Empty(t, game.View().Waste)
	require.NoError(t, game.Draw())
	assert.Equal(t, first.Waste, game.View().Waste)
	require.NoError(t, game.Undo()) // undo first draw on second pass
	for _, want := range []View{last, first, start} {
		require.NoError(t, game.Undo())
		assert.Equal(t, want, game.View())
	}
	assert.ErrorIs(t, game.Undo(), ErrMove)
	game.Difficulty = Classic
	require.NoError(t, game.Draw())
	assert.Equal(t, []Card{1}, game.View().Waste)
	require.NoError(t, game.Move(Waste, Foundation, 1))
	require.NoError(t, game.Draw())
	assert.Equal(t, []Card{2}, game.View().Waste)
}

func TestTableauRunRevealsAndUndoConceals(t *testing.T) {
	game := Game{Difficulty: Classic}
	game.Piles[0] = []Card{1, 8, 20, 6} // hidden ace, black 8, red 7, black 6
	game.Hidden[0] = 1
	game.Piles[1] = []Card{22} // red 9
	game.Piles[2] = []Card{9}
	game.Piles[3] = []Card{12, 11}
	game.Piles[4] = []Card{26}
	game.Piles[Waste] = []Card{2, 14}
	before := game.View()
	for _, step := range [][3]int{
		{-1, 1, 1}, {stock, 0, 1}, {0, -1, 1}, {0, Waste, 1}, {0, 0, 1}, {0, 1, 0}, {0, 1, -1}, {0, 1, 100},
		{0, 1, 4}, {0, 2, 3}, {0, 1, 2}, {0, 5, 1}, {0, Foundation, 3}, {3, 4, 2}, {Waste, 1, 2},
		{Foundation, 1, 1}, {Waste, Foundation, 1}, {2, Foundation, 1},
	} {
		require.ErrorIs(t, game.Move(step[0], step[1], step[2]), ErrMove, "%v", step)
	}
	assert.Equal(t, before, game.View())
	require.NoError(t, game.Move(0, 1, 3))
	assert.Equal(t, []Card{1}, game.View().Tableau[0])
	assert.Equal(t, []Card{22, 8, 20, 6}, game.View().Tableau[1])
	require.NoError(t, game.Move(0, Foundation, 1))
	require.NoError(t, game.Undo())
	require.NoError(t, game.Undo())
	assert.Equal(t, before, game.View())
	require.NoError(t, game.Move(4, 5, 1))
	assert.Equal(t, []Card{26}, game.View().Tableau[5])
}

func TestHiddenRunCannotBeMovedUntilRevealed(t *testing.T) {
	game := Game{Difficulty: Classic}
	game.Piles[0] = []Card{13, 25} // K♠, Q♥ would be a movable run if both were visible.
	game.Hidden[0] = 1
	game.Piles[1] = []Card{52}
	assert.ErrorIs(t, game.Move(0, 2, 2), ErrMove)
	require.NoError(t, game.Move(0, 1, 1))
	require.NoError(t, game.Move(0, 2, 1))
	assert.Equal(t, []Card{13}, game.View().Tableau[2])
}

func TestFoundationMoves(t *testing.T) {
	game := Game{Difficulty: Classic}
	game.Piles[Waste] = []Card{2, 1}
	game.Piles[0] = []Card{16} // red 3
	require.NoError(t, game.Move(Waste, Foundation, 1))
	require.NoError(t, game.Move(Waste, Foundation, 1))
	assert.Equal(t, [4]int{2}, game.View().Foundations)
	assert.ErrorIs(t, game.Move(Foundation, 0, 2), ErrMove)
	require.NoError(t, game.Move(Foundation, 0, 1))
	assert.Equal(t, [4]int{1}, game.View().Foundations)
	assert.Equal(t, []Card{16, 2}, game.View().Tableau[0])
	require.NoError(t, game.Undo())
	assert.Equal(t, [4]int{2}, game.View().Foundations)
}

func TestAutoCompleteRequiresExhaustedDeckAndAllFaceUp(t *testing.T) {
	game := Game{Difficulty: Challenge}
	for suit := range 4 {
		for rank := 1; rank <= 11; rank++ {
			game.Piles[Foundation+suit] = append(game.Piles[Foundation+suit], Card(13*suit+rank))
		}
	}
	game.Piles[0] = []Card{13, 25}
	game.Piles[1] = []Card{26, 12}
	game.Piles[2] = []Card{39, 51}
	game.Piles[3] = []Card{52}
	game.Piles[stock] = []Card{38}
	assert.ErrorIs(t, game.AutoComplete(), ErrMove)
	require.NoError(t, game.Draw())
	assert.ErrorIs(t, game.AutoComplete(), ErrMove)
	game.Hidden[0] = 1
	require.NoError(t, game.Move(Waste, 3, 1))
	assert.ErrorIs(t, game.AutoComplete(), ErrMove)
	require.NoError(t, game.Move(0, Foundation+1, 1))
	require.True(t, game.CanAutoComplete())
	assert.ErrorIs(t, game.Draw(), ErrMove)
	require.NoError(t, game.AutoComplete())
	assert.Equal(t, 4, game.Moves)
	assert.True(t, game.Won())
	assert.Equal(t, [4]int{13, 13, 13, 13}, game.View().Foundations)
	for _, pile := range game.View().Tableau {
		assert.Empty(t, pile)
	}
	assert.False(t, game.CanAutoComplete())
	assert.ErrorIs(t, game.AutoComplete(), ErrMove)
	assert.ErrorIs(t, game.Undo(), ErrMove)
}

// Shared with the DOM-free JS tests. The checksum includes the public view
// after every action, not just the final four kings.
type replayCase struct {
	Difficulty int          `json:"difficulty"`
	Seed       [32]byte     `json:"seed"`
	Deck       []Card       `json:"deck"`
	Steps      []replayStep `json:"steps"`
	Views      string       `json:"views_sha256"`
	Targets    string       `json:"targets_sha256"`
}

type replayStep struct {
	Action string `json:"action"`
	From   int    `json:"from"`
	To     int    `json:"to"`
	Count  int    `json:"count"`
}

// Compare every highlight against actual moves on a copy of the game,
// including cards that would cross the face-down boundary.
func availableMoves(game *Game) [][3]int {
	moves := make([][3]int, 0)
	for from := 0; from <= Waste; from++ {
		limit := 1
		if from < Columns {
			limit = len(game.Piles[from])
		}
		for count := 1; count <= limit; count++ {
			for to := range Waste {
				// Move only truncates or appends to the copied slice headers.
				trial := *game
				if trial.Move(from, to, count) == nil {
					moves = append(moves, [3]int{from, count, to})
				}
			}
		}
	}
	return moves
}

func TestSolitaireReplayParity(t *testing.T) {
	data, err := os.ReadFile("testdata/replay.json")
	require.NoError(t, err)
	var cases []replayCase
	require.NoError(t, common.Unmarshal(data, &cases))
	require.Len(t, cases, 2)
	for _, tc := range cases {
		game, err := New(tc.Difficulty, tc.Seed)
		require.NoError(t, err)
		var deck []Card
		for _, pile := range game.Piles {
			deck = append(deck, pile...)
		}
		require.Equal(t, tc.Deck, deck)
		views := []View{game.View()}
		targets := [][][3]int{availableMoves(game)}
		for index, step := range tc.Steps {
			require.Zero(t, game.Score(), "before action %d", index)
			switch step.Action {
			case "draw":
				err = game.Draw()
			case "move":
				err = game.Move(step.From, step.To, step.Count)
			case "undo":
				err = game.Undo()
			case "auto_complete":
				err = game.AutoComplete()
			default:
				t.Fatalf("unexpected action %q", step.Action)
			}
			require.NoError(t, err, "step %d: %+v", index, step)
			views = append(views, game.View())
			targets = append(targets, availableMoves(game))
		}
		encoded, err := common.Marshal(views)
		require.NoError(t, err)
		assert.Equal(t, tc.Views, fmt.Sprintf("%x", sha256.Sum256(encoded)), "views at level %d", tc.Difficulty)
		encoded, err = common.Marshal(targets)
		require.NoError(t, err)
		assert.Equal(t, tc.Targets, fmt.Sprintf("%x", sha256.Sum256(encoded)), "legal targets at level %d", tc.Difficulty)
		assert.True(t, game.Won())
		assert.Equal(t, tc.Difficulty, game.Score())
	}
}
