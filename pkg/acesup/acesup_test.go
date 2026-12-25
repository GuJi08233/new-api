package acesup

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenClears(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var rounds []struct {
		Game
		Seed    uint32   `json:"seed"`
		Opening []int    `json:"opening"`
		Actions []Action `json:"actions"`
		Final   [4][]int `json:"final"`
	}
	require.NoError(t, common.Unmarshal(data, &rounds))
	require.Len(t, rounds, 12)
	for i, r := range rounds {
		require.Equal(t, i%3+1, r.Difficulty)
		g, err := New(r.Seed, r.Difficulty)
		require.NoError(t, err)
		assert.Equal(t, r.Board, g.Board)
		assert.Equal(t, r.Stock, g.Stock)
		var opening []int
		for pile := range g.Board {
			if g.CanDiscard(pile) {
				opening = append(opening, pile)
			}
		}
		assert.Equal(t, r.Opening, opening)
		require.Equal(t, r.Actions, g.Solution())
		end, err := Replay(r.Seed, r.Difficulty, r.Actions)
		require.NoError(t, err)
		assert.Empty(t, end.Stock)
		assert.Equal(t, r.Final, end.Board)
		assert.True(t, end.Won())
	}
}

// Compare ranks, suits and the actual sequence of pile choices independently.
// Force the construction too: consecutive seeds rarely exhaust the search.
func TestSolvableDistinctDeals(t *testing.T) {
	for _, level := range []struct{ difficulty, low, stock int }{{1, 7, 28}, {2, 4, 40}, {3, 2, 48}} {
		var expected []int
		for suit := range 4 {
			expected = append(expected, 13*suit+1)
			for r := level.low; r <= 13; r++ {
				expected = append(expected, 13*suit+r)
			}
		}
		for _, fallback := range []bool{false, true} {
			ranks, suits, paths := map[string]bool{}, map[string]bool{}, map[string]bool{}
			openers, aces := map[int]bool{}, map[[4]int]bool{}
			// A different whole deck can still conceal a fixed suit in a
			// particular round or column, or the same route up to relabeling.
			suitsAt := make([]byte, len(expected))
			patterns := map[string]bool{}
			for seed := range 1024 {
				var g *Game
				if fallback {
					g = guaranteedDeal(slices.Clone(expected), level.difficulty, uint32(seed)*0x9e3779b9)
				} else {
					var err error
					g, err = New(uint32(seed), level.difficulty)
					require.NoError(t, err)
				}
				require.Len(t, g.Stock, level.stock)
				var cards []int
				for _, pile := range g.Board {
					require.Len(t, pile, 1)
					cards = append(cards, pile[0])
				}
				cards = append(cards, g.Stock...)
				var rankOrder, suitOrder, route []byte
				var suitLabels [4]byte
				var nextLabel byte
				var pattern []byte
				for pos, c := range cards {
					s := (c - 1) / 13
					suitsAt[pos] |= 1 << s
					if suitLabels[s] == 0 {
						nextLabel++
						suitLabels[s] = nextLabel
					}
					pattern = append(pattern, suitLabels[s])
					rankOrder = append(rankOrder, byte((c-1)%13))
					suitOrder = append(suitOrder, byte(s))
				}
				patterns[string(pattern)] = true
				slices.Sort(cards)
				require.Equal(t, expected, cards)
				actions := g.Solution()
				require.LessOrEqual(t, len(actions), MaxActions)
				require.NotEmpty(t, actions)
				require.Equal(t, "discard", actions[0].Type)
				openers[*actions[0].Pile] = true
				for i, a := range actions {
					require.True(t, g.Apply(a), "difficulty %d fallback %t seed %d step %d", level.difficulty, fallback, seed, i)
					switch a.Type {
					case "discard":
						route = append(route, byte(*a.Pile))
					case "move":
						route = append(route, byte(4+*a.From*4+*a.To))
					case "deal":
						route = append(route, 'D')
					}
				}
				require.True(t, g.Won())
				var final [4]int
				for i, pile := range g.Board {
					final[i] = pile[0]
				}
				aces[final] = true
				ranks[string(rankOrder)], suits[string(suitOrder)], paths[string(route)] = true, true, true
			}
			assert.Len(t, ranks, 1024)
			assert.Len(t, suits, 1024)
			assert.Len(t, paths, 1024)
			assert.Len(t, patterns, 1024)
			for pos, mask := range suitsAt {
				assert.EqualValues(t, 15, mask, "difficulty %d fallback %t card %d", level.difficulty, fallback, pos)
			}
			assert.Len(t, openers, 4)
			assert.Len(t, aces, 24)
		}
	}
}

func TestOnlyExposedCardsAndEmptyTargets(t *testing.T) {
	g := Game{Board: [4][]int{{1, 13}, {2}, {14}, {}}, Stock: []int{5, 6, 8, 9}}
	for _, i := range []int{-1, 0, 2, 3, 4} {
		assert.False(t, g.CanDiscard(i))
	}
	assert.True(t, g.CanDiscard(1))
	// An ace of another suit and a covered ace cannot eliminate this king.
	assert.False(t, g.Apply(Action{Type: "discard", Pile: new(0)}))
	for _, m := range [][2]int{{0, 1}, {0, 0}, {3, 3}, {-1, 3}, {0, 4}} {
		assert.False(t, g.Apply(Action{Type: "move", From: new(m[0]), To: new(m[1])}))
	}
	require.True(t, g.Apply(Action{Type: "move", From: new(0), To: new(3)}))
	assert.True(t, g.CanDiscard(3))
	assert.False(t, g.CanDiscard(0))
	require.True(t, g.Apply(Action{Type: "discard", Pile: new(3)}))
	assert.False(t, g.Apply(Action{Type: "discard", Pile: new(3)}))
	// Even when discards are available the player can choose to deal.
	require.True(t, g.Apply(Action{Type: "deal"}))
	assert.Equal(t, [4][]int{{1, 5}, {2, 6}, {14, 8}, {9}}, g.Board)
	assert.False(t, g.Apply(Action{Type: "deal"}))
	assert.False(t, g.Won())
	for _, board := range [][4][]int{
		{{1}, {14}, {27}, {39}}, {{1, 14}, {}, {27}, {40}}, {{1}, {14}, {27}, {27}}, {{1}, {14}, {27}, {2, 40}},
	} {
		g.Board = board
		assert.False(t, g.Won())
	}
	g.Board = [4][]int{{40}, {14}, {27}, {1}}
	assert.True(t, g.Won())
	g.Stock = []int{2, 3, 4, 5}
	assert.False(t, g.Won())
}

func TestReplayRequiresEveryStepAndFourAces(t *testing.T) {
	for _, d := range []int{-1, 0, 4} {
		_, err := New(1, d)
		assert.ErrorIs(t, err, ErrDifficulty)
	}
	g, err := New(0, 1)
	require.NoError(t, err)
	actions := g.Solution()
	// Both lower diamonds can be removed first.
	actions[0], actions[1] = actions[1], actions[0]
	_, err = Replay(0, 1, actions)
	require.NoError(t, err)
	for _, bad := range [][]Action{nil, actions[:len(actions)-1], append(slices.Clone(actions), Action{Type: "deal"}), make([]Action, MaxActions+1)} {
		_, err = Replay(0, 1, bad)
		assert.ErrorIs(t, err, ErrReplay)
	}
	for _, bad := range []Action{
		{}, {Type: "undo"}, {Type: "discard"}, {Type: "discard", Pile: new(-1)}, {Type: "discard", Pile: new(4)},
		{Type: "discard", Pile: new(1)}, {Type: "discard", Pile: new(3), To: new(1)},
		{Type: "deal", Pile: new(0)}, {Type: "move", From: new(0)}, {Type: "move", From: new(0), To: new(1)},
	} {
		actions[0] = bad
		_, err = Replay(0, 1, actions)
		assert.ErrorIs(t, err, ErrReplay)
	}
	// This prefix of reversible moves is legal but cannot bypass the cap.
	actions = g.Solution()
	prefix := []Action{actions[0]}
	for len(prefix)+len(actions)-1 <= MaxActions {
		prefix = append(prefix, Action{Type: "move", From: new(1), To: new(0)}, Action{Type: "move", From: new(0), To: new(1)})
	}
	long := append(prefix, actions[1:]...)
	_, err = Replay(0, 1, long)
	assert.ErrorIs(t, err, ErrReplay)
	_, err = Replay(0, 1, append(long[:1:1], long[3:]...))
	assert.NoError(t, err)
}

func TestStrictActionJSON(t *testing.T) {
	for _, bad := range []string{
		`null`, `0`, `[]`, `{}`, `{"type":"undo"}`, `{"type":"deal","pile":null}`, `{"type":"deal","type":"deal"}`,
		`{"type":"discard"}`, `{"type":"discard","pile":null}`, `{"type":"discard","Pile":1}`, `{"type":"discard","pile":"1"}`,
		`{"type":"discard","pile":4}`, `{"type":"discard","pile":-1}`, `{"type":"discard","pile":0,"p\u0069le":0}`,
		`{"type":"move","from":0}`, `{"type":"move","from":null,"to":1}`, `{"type":"move","from":2,"to":2}`,
		`{"type":"move","from":1,"to":false}`, `{"type":"move","from":1.5,"to":2}`,
		`{"type":"move","from":0,"to":3,"extra":1}`, `{"type":"move","from":0,"to":2,"to":3}`, `{"type":"deal"}{}`,
	} {
		var action Action
		require.Error(t, common.UnmarshalJsonStr(bad, &action), bad)
	}
}
