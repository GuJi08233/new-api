package golf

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
		Seed        uint32   `json:"seed"`
		Opening     []int    `json:"opening"`
		Actions     []Action `json:"actions"`
		WantPoints  int      `json:"points"`
		WantBest    int      `json:"best_streak"`
		StockLeft   int      `json:"stock_left"`
		FinalWaste  int      `json:"final_waste"`
		WantPerfect bool     `json:"perfect"`
	}
	require.NoError(t, common.Unmarshal(data, &rounds))
	levels := []int{1, 2, 3, 1, 2, 3, 1, 2, 3, 3}
	require.Len(t, rounds, len(levels))
	for i, r := range rounds {
		require.Equal(t, levels[i], r.Difficulty)
		g, err := New(r.Seed, r.Difficulty)
		require.NoError(t, err)
		assert.Equal(t, r.Board, g.Board)
		assert.Equal(t, r.Stock, g.Stock)
		assert.Equal(t, r.Waste, g.Waste)
		var opening []int
		for col := range g.Board {
			if g.CanPlay(col) {
				opening = append(opening, col)
			}
		}
		assert.Equal(t, r.Opening, opening)
		require.Equal(t, r.Actions, g.Solution())
		end, err := Replay(r.Seed, r.Difficulty, r.Actions)
		require.NoError(t, err)
		assert.True(t, end.Won())
		assert.Equal(t, r.WantPerfect, end.Perfect())
		assert.Equal(t, r.WantPoints, end.Points)
		assert.Equal(t, r.WantBest, end.BestStreak)
		assert.Equal(t, r.FinalWaste, end.Waste)
		assert.Equal(t, r.Stock[len(r.Stock)-r.StockLeft:], end.Stock)
		assert.False(t, end.Apply(Action{Type: "draw"}))
	}
}

func TestSolvableDistinctDeals(t *testing.T) {
	// Consecutive seeds expose overlapping retry windows. Ignore suits when
	// comparing boards so a cosmetic permutation cannot pass this check.
	for _, tc := range []struct{ difficulty, rows, stock int }{{1, 4, 23}, {2, 5, 16}, {3, 5, 16}} {
		boards, paths := make(map[string]bool), make(map[string]bool)
		for seed := range 1024 {
			g, err := New(uint32(seed), tc.difficulty)
			require.NoError(t, err)
			require.Len(t, g.Stock, tc.stock)
			deck := slices.Concat(g.Stock, []int{g.Waste})
			var ranks, route []byte
			for _, column := range g.Board {
				require.Len(t, column, tc.rows)
				deck = append(deck, column...)
				for _, card := range column {
					ranks = append(ranks, byte((card-1)%13))
				}
			}
			slices.Sort(deck)
			for i, card := range deck {
				require.Equal(t, i+1, card)
			}
			actions := g.Solution()
			require.NotEmpty(t, actions)
			require.Equal(t, "play", actions[0].Type)
			for _, action := range actions {
				require.True(t, g.Apply(action), "difficulty %d seed %d", tc.difficulty, seed)
				if action.Type == "draw" {
					route = append(route, 'D')
				} else {
					route = append(route, byte(*action.Col))
				}
			}
			require.True(t, g.Won())
			require.False(t, boards[string(ranks)], "repeated rank layout at seed %d", seed)
			require.False(t, paths[string(route)], "repeated solution at seed %d", seed)
			boards[string(ranks)], paths[string(route)] = true, true
		}
	}
}

func TestGuaranteedDeals(t *testing.T) {
	// Force the fallback even at levels where the bounded search rarely
	// misses. Draw locations and suits must not mask a fixed solution.
	for _, level := range Levels {
		orders, walks := map[string]bool{}, map[string]bool{}
		played, openings, draws := map[int]bool{}, map[int]bool{}, map[int]bool{}
		for i := range 96 {
			seed := uint32(i) * 0x9e3779b9
			var deck [52]int
			for j := range deck {
				deck[j] = j + 1
			}
			g := guaranteedDeal(deck[:], level, seed)
			size := Columns * level.Rows
			require.Len(t, g.Stock, 51-size)
			cards := slices.Concat(g.Stock, []int{g.Waste})
			for _, column := range g.Board {
				require.Len(t, column, level.Rows)
				cards = append(cards, column...)
				for _, card := range column {
					played[card] = true
				}
			}
			slices.Sort(cards)
			require.Len(t, cards, 52)
			for j, card := range cards {
				require.Equal(t, j+1, card)
			}
			actions := g.Solution()
			require.NotEmpty(t, actions)
			require.Equal(t, "play", actions[0].Type)
			openings[*actions[0].Col] = true
			draws[len(actions)-size] = true
			var order, ranks []byte
			for _, action := range actions {
				before := (g.Waste - 1) % 13
				require.True(t, g.Apply(action), "difficulty %d seed %d", level.Difficulty, seed)
				if action.Type == "play" {
					after := (g.Waste - 1) % 13
					delta := max(before, after) - min(before, after)
					require.True(t, delta == 1 || level.Difficulty != 3 && delta == 12)
					order = append(order, byte(*action.Col))
					ranks = append(ranks, byte(after))
				}
			}
			require.True(t, g.Won())
			assert.Equal(t, len(actions) == size, g.Perfect())
			if g.Perfect() {
				assert.Equal(t, []int{975, 940, 940}[level.Difficulty-1], g.Points)
			}
			require.NotContains(t, orders, string(order))
			require.NotContains(t, walks, string(ranks))
			orders[string(order)], walks[string(ranks)] = true, true
		}
		assert.Len(t, played, 52, "no card should always be reserved for stock")
		assert.Len(t, openings, Columns)
		assert.Contains(t, draws, 0)
		assert.Greater(t, len(draws), 1)
	}
}

func TestBottomCardAndRankBoundaries(t *testing.T) {
	for _, d := range []int{1, 2, 3} {
		g := Game{Difficulty: d, Waste: 1, Board: [Columns][]int{{2, 5}, {26}, {15}, {14}, {3}}, Stock: []int{4}}
		assert.False(t, g.CanPlay(0)) // The two is covered.
		assert.Equal(t, d != 3, g.CanPlay(1))
		assert.True(t, g.CanPlay(2))
		assert.False(t, g.CanPlay(3))
		assert.False(t, g.CanPlay(4))
		g.Waste = 39
		g.Board[0] = []int{12}
		assert.True(t, g.CanPlay(0))
		assert.False(t, g.CanPlay(1))
		assert.Equal(t, d != 3, g.CanPlay(3))
	}
}

func TestDrawStreakAndClearBonuses(t *testing.T) {
	g := Game{Difficulty: 2, Waste: 13, Board: [Columns][]int{{2, 14}, {6, 5}}, Stock: []int{4, 10, 11}}
	play := func(col int) bool { return g.Apply(Action{Type: "play", Col: &col}) }
	assert.False(t, g.Apply(Action{Type: "draw"}))
	require.True(t, play(0))
	require.True(t, play(0))
	assert.Equal(t, 25, g.Points)
	assert.False(t, play(0))
	assert.False(t, play(1))
	assert.False(t, g.Apply(Action{Type: "draw", Col: new(0)}))
	require.True(t, g.Apply(Action{Type: "draw"}))
	assert.Zero(t, g.Streak)
	assert.Equal(t, 2, g.BestStreak)
	assert.Equal(t, 4, g.Waste)
	require.True(t, play(1))
	require.True(t, play(1))
	assert.True(t, g.Won())
	assert.False(t, g.Perfect())
	assert.Equal(t, 85, g.Points) // 4 cards, one extra link in the record, 2 unused draws.
	assert.False(t, g.Apply(Action{Type: "draw"}))
}

func TestReplayRequiresLegalClear(t *testing.T) {
	for _, d := range []int{-1, 0, 4} {
		_, err := New(0, d)
		require.ErrorIs(t, err, ErrDifficulty)
	}
	g, err := New(0, 3)
	require.NoError(t, err)
	actions := g.Solution()
	// Two ways to play J-Q-J-Q-J before drawing from the same stock.
	for i, col := range []int{5, 4, 5, 2, 0} {
		actions[i].Col = new(col)
	}
	end, err := Replay(0, 3, actions)
	require.NoError(t, err)
	assert.True(t, end.Won())
	for _, bad := range [][]Action{nil, actions[:len(actions)-1], append(slices.Clone(actions), Action{Type: "draw"}), make([]Action, 52)} {
		_, err = Replay(0, 3, bad)
		assert.ErrorIs(t, err, ErrReplay)
	}
	for _, a := range []Action{{}, {Type: "undo"}, {Type: "draw"}, {Type: "play"}, {Type: "play", Col: new(-1)}, {Type: "play", Col: new(7)}, {Type: "play", Col: new(1)}} {
		actions[0] = a
		_, err = Replay(0, 3, actions)
		assert.ErrorIs(t, err, ErrReplay)
	}
	g, err = New(7, 1)
	require.NoError(t, err)
	actions = g.Solution()
	require.Len(t, actions, 51)
	for _, a := range actions[:50] {
		require.True(t, g.Apply(a))
	}
	require.Empty(t, g.Stock)
	assert.False(t, g.Won())
	assert.False(t, g.Apply(Action{Type: "draw"}))
	require.True(t, g.Apply(actions[50]))
	assert.True(t, g.Won())
}

func TestStrictActionJSON(t *testing.T) {
	for _, bad := range []string{
		`null`, `0`, `[]`, `{}`, `{"type":"undo"}`, `{"type":"play"}`, `{"type":"play","col":null}`,
		`{"type":"play","col":false}`, `{"type":"play","col":"0"}`, `{"type":"play","col":0.1}`,
		`{"type":"play","col":7}`, `{"type":"play","col":-1}`, `{"type":"play","Col":0}`,
		`{"type":"play","col":0,"extra":1}`, `{"type":"draw","col":null}`, `{"type":"draw","col":1}`,
		`{"type":"draw","type":"play","col":0}`, `{"type":"play","col":null,"c\u006fl":0}`,
	} {
		var action Action
		require.ErrorIs(t, common.UnmarshalJsonStr(bad, &action), ErrReplay, bad)
	}
}
