package spellingbee

import (
	"slices"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCuratedPuzzlesMeetContentContract(t *testing.T) {
	ps := Puzzles()
	require.GreaterOrEqual(t, len(ps), 24)
	seen := make(map[string]bool, len(ps))
	for i, puzzle := range ps {
		require.Equal(t, i, puzzle.ID)
		require.Len(t, puzzle.Outer, OuterCount)
		letters := append(slices.Clone(puzzle.Outer), puzzle.Center)
		for _, letter := range letters {
			require.Regexp(t, "^[a-z]$", letter)
		}
		slices.Sort(letters)
		require.Len(t, slices.Compact(letters), LetterCount)
		key := strings.Join(letters, "")
		require.False(t, seen[key], "repeated hive %s", key)
		seen[key] = true

		game, err := NewPuzzle(i)
		require.NoError(t, err)
		words := make(map[string]bool)
		pangrams, total := 0, 0
		// Validate every answer on an empty board, even those past the Genius threshold.
		for _, word := range puzzle.Words {
			require.False(t, words[word], "puzzle %d repeats %s", i, word)
			words[word] = true
			found, err := game.Validate(word)
			require.NoError(t, err, "puzzle %d: %s", i, word)
			assert.Equal(t, word, found.Word)
			lettersUsed := []byte(word)
			slices.Sort(lettersUsed)
			pangram := string(slices.Compact(lettersUsed)) == key
			score := len(word)
			if score == 4 {
				score = 1
			}
			if pangram {
				pangrams++
				score += 7
			}
			assert.Equal(t, pangram, found.Pangram, word)
			assert.Equal(t, score, found.Score, word)
			total += score
		}
		assert.GreaterOrEqual(t, len(words), 20, i)
		assert.GreaterOrEqual(t, pangrams, 1, i)
		assert.Equal(t, total, game.State.MaxScore)
	}
}

func TestGuessScoringAndValidation(t *testing.T) {
	game, err := NewPuzzle(0)
	require.NoError(t, err)
	require.NoError(t, game.Guess(" ACRE "))
	assert.Equal(t, FoundWord{Word: "acre", Score: 1}, game.Last)
	assert.ErrorIs(t, game.Guess("acre"), ErrDuplicate)
	assert.ErrorIs(t, game.Guess("ace"), ErrTooShort)
	assert.ErrorIs(t, game.Guess("aaaa"), ErrMissingCenter)
	assert.ErrorIs(t, game.Guess("beef"), ErrInvalidLetter)
	assert.ErrorIs(t, game.Guess("eeee"), ErrNotInWordList)
	assert.ErrorIs(t, game.Guess("acr!"), ErrInvalidLetter)
	require.NoError(t, game.Guess("cream"))
	assert.Equal(t, FoundWord{Word: "cream", Score: 5}, game.Last)
	require.NoError(t, game.Guess("campers"))
	assert.Equal(t, FoundWord{Word: "campers", Score: 14, Pangram: true}, game.Last)
	assert.Equal(t, 20, game.State.Score)
	assert.Len(t, game.FoundWords(), 3)
	assert.Empty(t, game.MissingPangrams())

	game, err = NewPuzzle(2)
	require.NoError(t, err)
	assert.ErrorIs(t, game.Guess("baKer"), ErrInvalidLetter)
}

func TestRankBoundariesAndGenius(t *testing.T) {
	game := Game{State: State{MaxScore: 101}}
	for _, tc := range []struct {
		score int
		rank  string
	}{
		{0, "Beginner"}, {10, "Beginner"}, {11, "Good Start"},
		{25, "Good Start"}, {26, "Solid"}, {45, "Solid"}, {46, "Great"},
		{65, "Great"}, {66, "Amazing"}, {80, "Amazing"}, {81, "Genius"},
	} {
		game.State.Score = tc.score
		assert.Equal(t, tc.rank, game.Rank().Name, tc.score)
		assert.Equal(t, tc.rank == "Genius", game.Genius(), tc.score)
	}
}

func TestRestoreRejectsTamperedState(t *testing.T) {
	game, err := NewPuzzle(0)
	require.NoError(t, err)
	require.NoError(t, game.Guess("acre"))
	state := game.State
	state.Score++
	_, err = Restore(state)
	assert.ErrorIs(t, err, ErrInvalidPuzzle)

	state.Found = []FoundWord{{Word: "acre", Score: 2}}
	_, err = Restore(state)
	assert.ErrorIs(t, err, ErrInvalidPuzzle)

	state.Found = []FoundWord{game.Last, game.Last}
	_, err = Restore(state)
	assert.ErrorIs(t, err, ErrInvalidPuzzle)
}
