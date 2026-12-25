package tripeaks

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
		Seed       uint32   `json:"seed"`
		Opening    []int    `json:"opening"`
		Actions    []Action `json:"actions"`
		WantPoints int      `json:"points"`
		WantBest   int      `json:"best_streak"`
		FinalWaste int      `json:"final_waste"`
	}
	require.NoError(t, common.Unmarshal(data, &rounds))
	require.Len(t, rounds, 9)
	for i, r := range rounds {
		require.Equal(t, i%3+1, r.Difficulty)
		g, err := New(r.Seed, r.Difficulty)
		require.NoError(t, err)
		require.Equal(t, r.Board, g.Board)
		require.Equal(t, r.Stock, g.Stock)
		require.Equal(t, r.Waste, g.Waste)
		require.Len(t, g.Stock, 23)
		deck := slices.Concat(g.Board[:], g.Stock, []int{g.Waste})
		slices.Sort(deck)
		for i, card := range deck {
			require.Equal(t, i+1, card)
		}
		var opening []int
		for pos := range g.Board {
			if g.CanPlay(pos) {
				opening = append(opening, pos)
			}
		}
		assert.Equal(t, r.Opening, opening)
		require.Equal(t, r.Actions, g.Solution())
		draws := len(r.Actions) - 28
		assert.GreaterOrEqual(t, draws, []int{0, 13, 18}[i%3])
		assert.LessOrEqual(t, draws, []int{12, 17, 23}[i%3])
		end, err := Replay(r.Seed, r.Difficulty, r.Actions)
		require.NoError(t, err)
		assert.True(t, end.Won())
		assert.Equal(t, 3, end.Peaks)
		assert.Equal(t, r.WantPoints, end.Points)
		assert.Equal(t, r.WantBest, end.BestStreak)
		assert.Equal(t, r.FinalWaste, end.Waste)
		assert.Equal(t, g.Stock[draws:], end.Stock)
		assert.False(t, end.Apply(Action{Type: "draw"}))
	}
}

func TestDistinctSeededDealsAndClears(t *testing.T) {
	// These include previously overlapping retry windows and three seeds
	// which used to fall back to the same easy deal as seed 3.
	for _, level := range Levels {
		boards := make(map[[BoardSize]int]bool)
		paths := make(map[string]bool)
		for _, seed := range []uint32{0, 3, 179, 319, 355, 0x9e3779b9, 0x3c6ef372, 0xffffffff} {
			game, err := New(seed, level.Difficulty)
			require.NoError(t, err)
			assert.False(t, boards[game.Board], "repeated board for seed %d", seed)
			boards[game.Board] = true
			actions := game.Solution()
			path, err := common.Marshal(actions)
			require.NoError(t, err)
			assert.False(t, paths[string(path)], "repeated path for seed %d", seed)
			paths[string(path)] = true
			end, err := Replay(seed, level.Difficulty, actions)
			require.NoError(t, err)
			assert.True(t, end.Won())
			assert.GreaterOrEqual(t, len(actions)-BoardSize, level.MinDraws)
			assert.LessOrEqual(t, len(actions)-BoardSize, level.MaxDraws)
		}
	}
}

func TestEveryBackupClearsInItsDifficultyBand(t *testing.T) {
	for _, level := range Levels {
		paths := make(map[string]bool)
		// Exhaust the normal search budget up front to verify every backup,
		// including high-bit suit permutations, without relying on rare misses.
		for variant := range 13 {
			game, err := deal(0xffffffff-uint32(variant), level.Difficulty, 0)
			require.NoError(t, err)
			deck := slices.Concat(game.Board[:], game.Stock, []int{game.Waste})
			slices.Sort(deck)
			require.Len(t, deck, 52)
			for i, card := range deck {
				require.Equal(t, i+1, card)
			}
			actions := game.Solution()
			path, err := common.Marshal(actions)
			require.NoError(t, err)
			require.False(t, paths[string(path)])
			paths[string(path)] = true
			for _, action := range actions {
				require.True(t, game.Apply(action))
			}
			assert.True(t, game.Won())
			assert.GreaterOrEqual(t, len(actions)-BoardSize, level.MinDraws)
			assert.LessOrEqual(t, len(actions)-BoardSize, level.MaxDraws)
		}
	}
}

func TestLastStockCardUnlocksFinalPeak(t *testing.T) {
	game, err := New(18, 3)
	require.NoError(t, err)
	actions := game.Solution()
	require.Len(t, actions, 51)
	for _, action := range actions[:50] {
		require.True(t, game.Apply(action))
	}
	assert.False(t, game.Won())
	assert.Empty(t, game.Stock)
	assert.False(t, game.Apply(Action{Type: "draw"}))
	require.True(t, game.Apply(actions[50]))
	assert.True(t, game.Won())
	assert.Equal(t, 101, game.Points)
}

func TestExposedCardRequiresAdjacentRank(t *testing.T) {
	g := Game{Waste: 6}
	for _, tc := range []struct {
		card    int
		canPlay bool
	}{{18, true}, {20, true}, {19, false}, {17, false}, {21, false}, {39, false}} {
		g.Board[18] = tc.card
		assert.Equal(t, tc.canPlay, g.CanPlay(18), "card %d", tc.card)
	}
}

func TestBothChildrenMustBeGone(t *testing.T) {
	// With all ranks playable, test each supporting edge independently,
	// including the cards shared by adjacent peaks.
	g := Game{Waste: 1}
	for i := range g.Board {
		g.Board[i] = 2
	}
	children := [][2]int{
		{3, 4}, {5, 6}, {7, 8},
		{9, 10}, {10, 11}, {12, 13}, {13, 14}, {15, 16}, {16, 17},
		{18, 19}, {19, 20}, {20, 21}, {21, 22}, {22, 23}, {23, 24}, {24, 25}, {25, 26}, {26, 27},
	}
	for pos := range g.Board {
		g.Removed = 0
		assert.Equal(t, pos >= 18, g.CanPlay(pos))
		if pos < 18 {
			left, right := children[pos][0], children[pos][1]
			g.Removed = 1 << left
			assert.False(t, g.CanPlay(pos))
			g.Removed = 1 << right
			assert.False(t, g.CanPlay(pos))
			g.Removed |= 1 << left
			assert.True(t, g.CanPlay(pos))
		}
	}
}

func TestWrapStreakAndPeakBonus(t *testing.T) {
	g := Game{Waste: 13, Stock: []int{5}, Removed: allRemoved &^ 7}
	g.Board[0], g.Board[1], g.Board[2] = 14, 39, 6 // Ace, King, Six
	play := func(pos int) bool { return g.Apply(Action{Type: "play", Pos: &pos}) }
	assert.False(t, g.Apply(Action{Type: "draw"}))
	require.True(t, play(0))
	assert.Equal(t, 11, g.Points)
	require.True(t, play(1))
	assert.Equal(t, 23, g.Points)
	assert.Equal(t, 2, g.Streak)
	assert.False(t, play(0))
	assert.False(t, play(2))
	require.True(t, g.Apply(Action{Type: "draw"}))
	assert.Zero(t, g.Streak)
	assert.Equal(t, 5, g.Waste)
	assert.Empty(t, g.Stock)
	assert.False(t, g.Won())
	require.True(t, play(2))
	assert.True(t, g.Won())
	assert.Equal(t, 34, g.Points)
	assert.Equal(t, 2, g.BestStreak)
	assert.Equal(t, 3, g.Peaks)
}

func TestReplayRequiresLegalClear(t *testing.T) {
	for _, d := range []int{0, 4} {
		_, err := New(0, d)
		require.ErrorIs(t, err, ErrDifficulty)
	}
	g, err := New(3, 1)
	require.NoError(t, err)
	actions := g.Solution()
	// Both exposed threes work on either side of the four.
	actions[1], actions[3] = actions[3], actions[1]
	_, err = Replay(3, 1, actions)
	require.NoError(t, err)
	for _, bad := range [][]Action{nil, actions[:len(actions)-1], append(slices.Clone(actions), Action{Type: "draw"}), make([]Action, 52)} {
		_, err = Replay(3, 1, bad)
		assert.ErrorIs(t, err, ErrReplay)
	}
	pos := 20
	for _, bad := range []Action{{Type: "undo"}, {Type: "play"}, {Type: "draw", Pos: &pos}, {Type: "draw"}} {
		assert.False(t, g.Apply(bad))
	}
	for _, p := range []int{-1, 0, 18, 28} {
		assert.False(t, g.Apply(Action{Type: "play", Pos: &p}))
	}
	require.True(t, g.Apply(actions[0]))
	assert.False(t, g.Apply(actions[0]))
	blocked := Game{Waste: 1}
	blocked.Board[18] = 5
	assert.False(t, blocked.Apply(Action{Type: "draw"}))
}
