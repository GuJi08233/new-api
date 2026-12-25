package pyramid

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenData struct {
	Deals []struct {
		Seed       uint32   `json:"seed"`
		Difficulty int      `json:"difficulty"`
		Actions    []Action `json:"actions"`
		Moves      int      `json:"moves"`
		Final      Position `json:"final"`
	} `json:"deals"`
	Positions []struct {
		Seed       uint32 `json:"seed"`
		Difficulty int    `json:"difficulty"`
		Position
		Won bool `json:"won"`
	} `json:"positions"`
}

func TestGoldenDealsReplayToWin(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden goldenData
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Len(t, golden.Deals, 6)
	require.Len(t, golden.Positions, len(golden.Deals))
	for i, deal := range golden.Deals {
		start := golden.Positions[i]
		require.Equal(t, start.Seed, deal.Seed)
		require.Equal(t, start.Difficulty, deal.Difficulty)
		g, err := New(deal.Seed, deal.Difficulty)
		require.NoError(t, err)
		assert.Equal(t, start.Position, g.Position)
		assert.Equal(t, start.Won, g.Won())
		g, err = Replay(deal.Seed, deal.Difficulty, deal.Actions)
		require.NoError(t, err, "difficulty %d seed %d", deal.Difficulty, deal.Seed)
		assert.True(t, g.Won())
		assert.Equal(t, deal.Final, g.Position)
		assert.Equal(t, deal.Moves, g.Moves)
		assert.Equal(t, PyramidCards, g.Removed())
		assert.Equal(t, len(deal.Actions), g.Actions)
	}
}

func TestAllDifficultiesHaveCertifiedSolutions(t *testing.T) {
	for difficulty := Easy; difficulty <= Hard; difficulty++ {
		for seed := uint32(0); seed < 128; seed++ {
			g, err := New(seed, difficulty)
			require.NoError(t, err)
			require.Len(t, g.Stock, StockCards)
			deck := append(slices.Clone(g.Pyramid[:]), g.Stock...)
			slices.Sort(deck)
			for i, card := range deck {
				require.Equal(t, i+1, card)
			}
			won, err := Replay(seed, difficulty, g.Solution())
			require.NoError(t, err, "difficulty %d seed %d", difficulty, seed)
			assert.True(t, won.Won())
			assert.Zero(t, won.Recycles)
		}
	}
}

func TestPyramidPairRequiresTwoExposedCardsTotalingThirteen(t *testing.T) {
	// 15 is covered by 21 and 22. 16 is covered by 22 and 23.
	g := &Game{}
	g.Pyramid[15], g.Pyramid[16] = 13, 12
	g.Pyramid[21], g.Pyramid[22], g.Pyramid[23] = 26, 6, 7
	g.Pyramid[24], g.Pyramid[25] = 1, 5
	for _, action := range []Action{
		RemoveKingAction(15), PairAction(16, 24), PairAction(24, 16),
		PairAction(22, 22), PairAction(23, 25), PairAction(21, 24),
		RemoveKingAction(22), PairAction(-3, 22), PairAction(28, 22),
		PairAction(StockSource, 22), RemoveKingAction(WasteSource), RecycleAction(),
	} {
		before := *g
		assert.ErrorIs(t, g.Apply(action), ErrInvalidReplay, action)
		assert.Equal(t, before, *g)
	}
	require.NoError(t, g.Apply(RemoveKingAction(21)))
	assert.False(t, g.Exposed(15))
	assert.ErrorIs(t, g.Apply(RemoveKingAction(15)), ErrInvalidReplay)
	assert.ErrorIs(t, g.Apply(RemoveKingAction(21)), ErrInvalidReplay)
	require.NoError(t, g.Apply(PairAction(22, 23)))
	require.NoError(t, g.Apply(RemoveKingAction(15)))
	require.NoError(t, g.Apply(PairAction(24, 16)))
	assert.False(t, g.Won())
}

func TestPyramidStockAndWasteOnlyExposeTheirTops(t *testing.T) {
	g := &Game{Position: Position{Stock: []int{13, 5, 8, 26}}}
	g.Pyramid[0] = 1
	require.NoError(t, g.Apply(DrawAction()))
	assert.ErrorIs(t, g.Apply(RemoveKingAction(StockSource)), ErrInvalidReplay)
	require.NoError(t, g.Apply(DrawAction()))
	assert.ErrorIs(t, g.Apply(RemoveKingAction(WasteSource)), ErrInvalidReplay)
	require.NoError(t, g.Apply(PairAction(StockSource, WasteSource)))
	require.NoError(t, g.Apply(RemoveKingAction(WasteSource)))
	require.NoError(t, g.Apply(RemoveKingAction(StockSource)))
	assert.Empty(t, g.Stock)
	assert.Empty(t, g.Waste)
	assert.ErrorIs(t, g.Apply(DrawAction()), ErrInvalidReplay)
}

func TestPyramidRecycleLimitsAndOrder(t *testing.T) {
	for difficulty := Easy; difficulty <= Hard; difficulty++ {
		limit := Hard - difficulty
		g, err := New(7, difficulty)
		require.NoError(t, err)
		original := slices.Clone(g.Stock)
		for pass := 0; pass <= limit; pass++ {
			assert.ErrorIs(t, g.Apply(RecycleAction()), ErrInvalidReplay)
			assert.Equal(t, original, g.Stock)
			assert.Empty(t, g.Waste)
			for range StockCards {
				require.NoError(t, g.Apply(DrawAction()))
			}
			assert.ErrorIs(t, g.Apply(DrawAction()), ErrInvalidReplay)
			if pass < limit {
				require.NoError(t, g.Apply(RecycleAction()))
			}
		}
		assert.ErrorIs(t, g.Apply(RecycleAction()), ErrInvalidReplay)
		assert.Equal(t, limit, g.Recycles)
	}
}

func TestPyramidRejectsInvalidReplays(t *testing.T) {
	for _, difficulty := range []int{-1, 0, 4} {
		_, err := New(0, difficulty)
		assert.ErrorIs(t, err, ErrInvalidDifficulty)
	}
	g, err := New(42, Standard)
	require.NoError(t, err)
	for _, actions := range [][]Action{
		nil, {}, make([]Action, MaxActions+1), {{Type: "undo"}}, {{Type: "draw", A: 1}},
		append(g.Solution(), DrawAction()),
	} {
		_, err = Replay(42, Standard, actions)
		assert.ErrorIs(t, err, ErrInvalidReplay)
	}
	_, err = Replay(43, Standard, g.Solution())
	assert.ErrorIs(t, err, ErrInvalidReplay)
}
