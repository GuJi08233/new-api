package wordle

import (
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDictionaries(t *testing.T) {
	require.GreaterOrEqual(t, len(classicWords), 400)
	require.Greater(t, len(targetWords), len(classicWords))
	require.GreaterOrEqual(t, len(allowedWords), 1500)
	for _, words := range [][]string{classicWords, targetWords, allowedWords} {
		for i, w := range words {
			require.Len(t, w, 5)
			for _, ch := range w {
				require.True(t, ch >= 'a' && ch <= 'z', w)
			}
			if i > 0 {
				require.Less(t, words[i-1], w)
			}
			assert.True(t, IsAllowed(w), w)
		}
	}
	for _, w := range classicWords {
		_, ok := slices.BinarySearch(targetWords, w)
		assert.True(t, ok, w)
	}
	for _, d := range []int{0, 4} {
		_, err := New(d, 0)
		assert.ErrorIs(t, err, ErrDifficulty)
	}
	for _, d := range []int{Classic, Advanced, Hard} {
		g, err := New(d, 42)
		require.NoError(t, err)
		pool := targetWords
		if d == Classic {
			pool = classicWords
		}
		assert.Contains(t, pool, g.State.Answer)
		require.NoError(t, g.Guess(g.State.Answer))
		assert.Equal(t, Won, g.Status)
	}
}

func TestDuplicateFeedback(t *testing.T) {
	for _, tc := range []struct {
		answer, word string
		want         [5]int
	}{
		{"apple", "alley", [5]int{2, 1, 0, 1, 0}},
		{"apple", "paper", [5]int{1, 1, 2, 1, 0}},
		{"green", "eerie", [5]int{1, 1, 1, 0, 0}},
		{"sheep", "speed", [5]int{2, 1, 2, 2, 0}},
		{"banal", "aaaaa", [5]int{0, 2, 0, 2, 0}},
		{"cigar", "aroma", [5]int{1, 1, 0, 0, 0}},
		{"eagle", "eerie", [5]int{2, 0, 0, 0, 2}},
		{"level", "level", [5]int{2, 2, 2, 2, 2}},
	} {
		assert.Equal(t, tc.want, score(tc.answer, tc.word), tc.answer+"/"+tc.word)
	}
}

func TestKeyboardAndRoundTrip(t *testing.T) {
	g, err := Restore(State{Difficulty: Classic, Answer: "apple"})
	require.NoError(t, err)
	for _, w := range []string{"", "appl", " apple", "apple ", "appl3", "苹果", "a-b-c", "zzzzz"} {
		assert.ErrorIs(t, g.Guess(w), ErrWord, w)
	}
	assert.Empty(t, g.Guesses)
	require.NoError(t, g.Guess("ALLEY"))
	assert.Equal(t, map[string]int{"a": 2, "l": 1, "e": 1, "y": 0}, g.Keyboard)
	require.NoError(t, g.Guess("eagle"))
	require.NoError(t, g.Guess("train"))
	assert.Equal(t, Correct, g.Keyboard["a"])
	assert.Equal(t, Correct, g.Keyboard["e"])
	assert.Equal(t, Correct, g.Keyboard["l"])
	restored, err := Restore(g.State)
	require.NoError(t, err)
	assert.Equal(t, g, restored)
}

func TestHardModeUsesAllRevealedHints(t *testing.T) {
	g, err := Restore(State{Difficulty: Hard, Answer: "apple", Words: []string{"alley"}})
	require.NoError(t, err)
	assert.ErrorIs(t, g.Guess("eagle"), ErrGreen)
	assert.ErrorIs(t, g.Guess("actor"), ErrPresent)
	assert.Len(t, g.Guesses, 1)
	require.NoError(t, g.Guess("angle"))
	require.NoError(t, g.Guess("apple"))
	assert.Equal(t, Won, g.Status)
	// paper 对 apple 揭示了两个 p，其中一个原位、一个错位。
	g, err = Restore(State{Difficulty: Hard, Answer: "apple", Words: []string{"paper"}})
	require.NoError(t, err)
	assert.ErrorIs(t, g.Guess("maple"), ErrPresent)
	require.NoError(t, g.Guess("apple"))
	_, err = Restore(State{Difficulty: Hard, Answer: "apple", Words: []string{"apple", "angle"}})
	assert.ErrorIs(t, err, ErrOver)
}

func TestLastTurn(t *testing.T) {
	for word, status := range map[string]string{"apple": Won, "crane": Lost} {
		g, err := Restore(State{Difficulty: Advanced, Answer: "apple", Words: []string{"crane", "crane", "crane", "crane", "crane"}})
		require.NoError(t, err)
		assert.Equal(t, Playing, g.Status)
		require.NoError(t, g.Guess(word))
		assert.Equal(t, status, g.Status)
		assert.ErrorIs(t, g.Guess("apple"), ErrOver)
		assert.Len(t, g.Guesses, 6)
	}
}
