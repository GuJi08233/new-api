package yahtzee

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestScoring(t *testing.T) {
	for _, tc := range []struct {
		dice [5]int
		want [Rounds]int
	}{
		{[5]int{6, 1, 2, 6, 5}, [Rounds]int{1, 2, 0, 0, 5, 12, 0, 0, 0, 0, 0, 0, 20}},
		{[5]int{4, 3, 4, 4, 1}, [Rounds]int{1, 0, 3, 12, 0, 0, 16, 0, 0, 0, 0, 0, 16}},
		{[5]int{5, 2, 5, 2, 5}, [Rounds]int{0, 4, 0, 0, 15, 0, 19, 0, 25, 0, 0, 0, 19}},
		{[5]int{3, 3, 1, 3, 3}, [Rounds]int{1, 0, 12, 0, 0, 0, 13, 13, 0, 0, 0, 0, 13}},
		{[5]int{6, 6, 6, 6, 6}, [Rounds]int{0, 0, 0, 0, 0, 30, 30, 30, 0, 0, 0, 50, 30}},
		{[5]int{1, 2, 3, 3, 4}, [Rounds]int{1, 2, 6, 4, 0, 0, 0, 0, 0, 30, 0, 0, 13}},
		{[5]int{6, 3, 1, 5, 4}, [Rounds]int{1, 0, 3, 4, 5, 6, 0, 0, 0, 30, 0, 0, 19}},
		{[5]int{5, 2, 3, 4, 2}, [Rounds]int{0, 4, 3, 4, 5, 0, 0, 0, 0, 30, 0, 0, 16}},
		{[5]int{1, 5, 3, 4, 2}, [Rounds]int{1, 2, 3, 4, 5, 0, 0, 0, 0, 30, 40, 0, 15}},
		{[5]int{5, 6, 3, 4, 2}, [Rounds]int{0, 2, 3, 4, 5, 6, 0, 0, 0, 30, 40, 0, 20}},
	} {
		s := New([32]byte{1}, 0)
		s.Dice = tc.dice
		before := *s
		o := s.Options()
		assert.Equal(t, before, *s)
		require.Len(t, o.Candidates, Rounds)
		for i, name := range categories {
			assert.Equal(t, tc.want[i], o.Candidates[name], "%v %s", tc.dice, name)
		}
		assert.False(t, o.Joker)
		assert.Zero(t, o.Bonus)
	}
}

func TestUpperBonus(t *testing.T) {
	s := New([32]byte{1}, 0)
	s.Scores = map[string]int{"ones": 2, "twos": 6, "threes": 9, "fours": 12, "fives": 15, "sixes": 18, "chance": 24}
	for _, tc := range []struct{ ones, upper, bonus, total int }{{2, 62, 0, 86}, {3, 63, 35, 122}, {5, 65, 35, 124}} {
		s.Scores["ones"] = tc.ones
		upper, bonus, total := s.Totals()
		assert.Equal(t, tc.upper, upper)
		assert.Equal(t, tc.bonus, bonus)
		assert.Equal(t, tc.total, total)
	}
}

func TestJokerPriority(t *testing.T) {
	for _, yacht := range []int{0, 50} {
		s := New([32]byte{1}, 0)
		hand := [5]int{4, 4, 4, 4, 4}
		s.Dice, s.Scores["yahtzee"] = hand, yacht
		extra := yacht * 2
		o := s.Options()
		assert.True(t, o.Joker)
		assert.Equal(t, extra, o.Bonus)
		assert.Equal(t, map[string]int{"fours": 20}, o.Candidates)
		assert.False(t, s.Score("chance", 1))
		assert.Zero(t, s.Bonus)
		require.True(t, s.Score("fours", 1))
		assert.Equal(t, extra, s.Bonus)
		s.Dice = hand
		assert.Equal(t, map[string]int{
			"three_kind": 20, "four_kind": 20, "full_house": 25, "small_straight": 30, "large_straight": 40, "chance": 20,
		}, s.Options().Candidates)
		assert.False(t, s.Score("ones", 2))
		require.True(t, s.Score("full_house", 2))
		assert.Equal(t, 25, s.Scores["full_house"])
		assert.Equal(t, extra*2, s.Bonus)
		s.Dice = hand
		for _, name := range categories[6:] {
			if _, used := s.Scores[name]; !used {
				s.Scores[name] = 0
			}
		}
		s.Scores["chance"] = 20
		assert.Equal(t, map[string]int{"ones": 0, "twos": 0, "threes": 0, "fives": 0, "sixes": 0}, s.Options().Candidates)
		require.True(t, s.Score("ones", 3))
		assert.Equal(t, extra*3, s.Bonus)
		assert.NotContains(t, s.Options().Candidates, "ones")
	}
}

func TestJokerWithScratchedMatchingUpper(t *testing.T) {
	s := New([32]byte{1}, 0)
	s.Scores["yahtzee"], s.Scores["sixes"] = 50, 0
	s.Dice = [5]int{6, 6, 6, 6, 6}
	for _, category := range []string{"sixes", "ones", "yahtzee"} {
		assert.False(t, s.Score(category, 1))
	}
	assert.Zero(t, s.Bonus)
	require.True(t, s.Score("large_straight", 2))
	assert.Equal(t, 40, s.Scores["large_straight"])
	assert.Equal(t, 100, s.Bonus)
	// Neither the previous hand's Joker nor its bonus carries into this hand.
	s.Dice = [5]int{6, 6, 6, 6, 3}
	require.True(t, s.Score("full_house", 3))
	assert.Zero(t, s.Scores["full_house"])
	assert.Equal(t, 100, s.Bonus)
}

func TestPerfectGameAndFinality(t *testing.T) {
	s := New([32]byte{1}, 0)
	for i, name := range []string{"yahtzee", "ones", "twos", "threes", "fours", "fives", "sixes", "three_kind", "four_kind", "full_house", "small_straight", "large_straight", "chance"} {
		face := 6
		if i > 0 && i <= 6 {
			face = i
		}
		s.Dice = [5]int{face, face, face, face, face}
		require.True(t, s.Score(name, int64(i+1)), name)
		require.True(t, s.Valid())
	}
	upper, bonus, total := s.Totals()
	assert.Equal(t, 105, upper)
	assert.Equal(t, 35, bonus)
	assert.Equal(t, 1200, s.Bonus)
	assert.Equal(t, 1575, total)
	assert.Equal(t, MaxScore, total)
	assert.Equal(t, [5]int{6, 6, 6, 6, 6}, s.Dice)
	assert.Empty(t, s.Options().Candidates)
	assert.False(t, s.Roll([5]bool{}, 14))
	assert.False(t, s.Score("chance", 14))
	assert.Len(t, s.Actions, 14)
}

func TestDeterministicHoldsAndRestore(t *testing.T) {
	s := New([32]byte{1}, 10)
	assert.Equal(t, [5]int{4, 4, 5, 3, 6}, s.Dice)
	assert.False(t, s.Roll([5]bool{true, true, true, true, true}, 11))
	assert.False(t, s.Score("unknown", 11))
	require.True(t, s.Roll([5]bool{false, true, true, false, true}, 12))
	assert.Equal(t, [5]int{5, 4, 5, 3, 6}, s.Dice)
	data, err := common.Marshal(s)
	require.NoError(t, err)
	var restored State
	require.NoError(t, common.Unmarshal(data, &restored))
	for _, state := range []*State{s, &restored} {
		require.True(t, state.Roll([5]bool{true, false, false, true, false}, 13))
		assert.Equal(t, [5]int{5, 2, 5, 3, 1}, state.Dice)
		assert.False(t, state.Roll([5]bool{}, 14))
		require.True(t, state.Score("fives", 15))
		assert.Equal(t, 10, state.Scores["fives"])
		assert.False(t, state.Score("fives", 16))
		assert.Equal(t, [5]int{5, 5, 6, 4, 1}, state.Dice)
		assert.Equal(t, 1, state.Rolls)
		assert.Equal(t, []int64{10, 12, 13, 15}, state.Actions)
	}
	assert.Equal(t, *s, restored)
	restored.Rolls = 0
	assert.False(t, restored.Valid())
	assert.False(t, restored.Score("chance", 17))
}

func TestInvalidSavedHands(t *testing.T) {
	for _, scores := range []map[string]int{
		{"sevens": 0}, {"twos": 9}, {"sixes": 36}, {"full_house": 50}, {"chance": 0}, {"chance": 31}, {"yahtzee": 49},
	} {
		s := New([32]byte{1}, 0)
		s.Scores = scores
		assert.False(t, s.Valid(), "%v", scores)
	}
	s := New([32]byte{1}, 0)
	s.Dice[0] = 7
	assert.False(t, s.Valid())
	assert.Empty(t, s.Options().Candidates)
	assert.False(t, s.Score("chance", 1))
	s.Dice[0] = 1
	s.Scores["yahtzee"] = 0
	s.Bonus = 100
	assert.False(t, s.Valid())
}
