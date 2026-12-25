package mahjong

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenRound struct {
	Seed        uint32   `json:"seed"`
	Difficulty  int      `json:"difficulty"`
	Tiles       []Tile   `json:"tiles"`
	Free        []int    `json:"free"`
	ShuffleSeed uint32   `json:"shuffle_seed"`
	Actions     []Action `json:"actions"`
	Score       int      `json:"win_score"`
	Shuffled    [][]int  `json:"shuffled"`
}

func TestGoldenDealAndReplay(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var rounds []goldenRound
	require.NoError(t, common.Unmarshal(data, &rounds))
	require.Len(t, rounds, 3)
	for i, round := range rounds {
		require.Equal(t, i+1, round.Difficulty)
		game, err := New(round.Difficulty, round.Seed)
		require.NoError(t, err)
		assert.Equal(t, round.Tiles, game.Tiles)
		assert.Equal(t, round.Free, game.FreeTileIDs())
		assert.Equal(t, round.ShuffleSeed, game.ShuffleSeed())
		require.Equal(t, round.Actions, Solution(game))
		won, err := Replay(round.Difficulty, round.Seed, round.Actions)
		require.NoError(t, err)
		assert.True(t, won.Won())
		assert.Zero(t, won.Remaining())
		assert.Equal(t, round.Score, won.Score)
		assert.Equal(t, len(round.Tiles)/2, won.Matches)
		assert.ErrorIs(t, won.Apply(Action{Type: "undo"}), ErrAction)

		require.NoError(t, game.Apply(round.Actions[0]))
		require.NoError(t, game.Apply(round.Actions[1]))
		require.NoError(t, game.Apply(Action{Type: "undo"}))
		assert.Equal(t, 1, game.Matches)
		assert.Equal(t, 1, game.Combo)
		assert.Equal(t, 100, game.Score)
		require.Len(t, round.Shuffled, 2)
		for _, expected := range round.Shuffled {
			require.NoError(t, game.Apply(Action{Type: "shuffle"}))
			kinds := make([]int, len(game.Tiles))
			for i, tile := range game.Tiles {
				kinds[i] = tile.Kind
			}
			assert.Equal(t, expected, kinds)
			assert.False(t, game.Deadlocked())
		}
		assert.ErrorIs(t, game.Apply(Action{Type: "shuffle"}), ErrAction)
		assert.Equal(t, 5, game.Actions)
	}
}

func TestSolvableLayeredDeals(t *testing.T) {
	for _, tc := range []struct{ difficulty, count, layers int }{{1, 48, 3}, {2, 72, 4}, {3, 108, 5}} {
		for _, seed := range []uint32{0, 1, 0x80000000, 0xffffffff} {
			game, err := New(tc.difficulty, seed)
			require.NoError(t, err)
			require.Len(t, game.Tiles, tc.count)
			layers, kinds := map[int]int{}, map[int]int{}
			for _, tile := range game.Tiles {
				layers[tile.Layer]++
				kinds[tile.Kind]++
			}
			assert.Len(t, layers, tc.layers)
			for _, count := range kinds {
				assert.Equal(t, 4, count)
			}
			require.Len(t, Solution(game), tc.count/2)
			for _, action := range Solution(game) {
				require.True(t, game.Free(action.First) && game.Free(action.Second))
				require.NoError(t, game.Apply(action))
			}
			assert.True(t, game.Won())
			assert.Zero(t, game.Remaining())
		}
	}
}

func TestFreeTilesRequireAnOpenSideAndNoCover(t *testing.T) {
	game := &Game{Tiles: []Tile{
		{ID: 1, X: -2}, {ID: 2}, {ID: 3, X: 2, Y: 1},
		{ID: 4, X: 3, Y: 2, Layer: 2}, {ID: 5, X: -2, Y: 2, Layer: 1},
	}}
	// The middle tile is pinned on both sides, the right tile has a
	// diagonal cover, and an upper tile just touching the left edge is safe.
	assert.Equal(t, []int{1, 4, 5}, game.FreeTileIDs())
	for _, id := range []int{0, 2, 3, 6} {
		assert.ErrorIs(t, game.Apply(Action{Type: "match", First: 1, Second: id}), ErrAction)
	}
	assert.Zero(t, game.Actions)
	require.NoError(t, game.Apply(Action{Type: "match", First: 1, Second: 4}))
	assert.Equal(t, []int{2, 3, 5}, game.FreeTileIDs())
	require.NoError(t, game.Apply(Action{Type: "undo"}))
	assert.Equal(t, []int{1, 4, 5}, game.FreeTileIDs())
}

func TestShuffleRescuesDeadlockWithDifferentSeasons(t *testing.T) {
	game := &Game{Tiles: []Tile{
		{ID: 1, X: 0, Kind: 1}, {ID: 2, X: 2, Kind: 1},
		{ID: 3, X: 4, Kind: 14}, {ID: 4, X: 6, Kind: 15},
	}}
	require.True(t, game.Deadlocked())
	require.NoError(t, game.Apply(Action{Type: "shuffle"}))
	assert.Equal(t, []int{14, 1, 1, 15}, []int{game.Tiles[0].Kind, game.Tiles[1].Kind, game.Tiles[2].Kind, game.Tiles[3].Kind})
	require.NoError(t, game.Apply(Action{Type: "match", First: 1, Second: 4}))
	assert.True(t, CanPair(18, 21))
	assert.False(t, CanPair(17, 18))
	stack := &Game{Tiles: []Tile{{ID: 1}, {ID: 2, Layer: 1}}}
	assert.ErrorIs(t, stack.Apply(Action{Type: "shuffle"}), ErrAction)
	assert.Zero(t, stack.Shuffles)
}

func TestInvalidPairsAreRejected(t *testing.T) {
	game, err := New(1, 42)
	require.NoError(t, err)
	first, second, ok := game.Hint()
	require.True(t, ok)
	for _, action := range []Action{
		{Type: "match", First: first, Second: first},
		{Type: "match", First: 0, Second: second},
		{Type: "match", First: first, Second: second, TileID: first},
		{Type: "match", First: 1, Second: 8},
		{Type: "undo"}, {Type: "shuffle", First: 1}, {Type: "bogus"},
	} {
		assert.ErrorIs(t, game.Apply(action), ErrAction)
	}
	assert.Zero(t, game.Actions)
	require.NoError(t, game.Apply(Action{Type: "match", First: first, Second: second}))
	assert.ErrorIs(t, game.Apply(Action{Type: "match", First: first, Second: second}), ErrAction)
	assert.Equal(t, 1, game.Actions)
}

func TestActionLimitEndsAnUnclearedBoard(t *testing.T) {
	game, err := New(1, 42)
	require.NoError(t, err)
	game.Actions = MaxActions - 1
	require.False(t, game.Over())
	require.NoError(t, game.Apply(Solution(game)[0]))
	assert.True(t, game.Over())
	assert.False(t, game.Won())
	assert.False(t, game.Deadlocked())
	assert.ErrorIs(t, game.Apply(Action{Type: "undo"}), ErrAction)
	assert.Equal(t, 1, game.Matches)
}
