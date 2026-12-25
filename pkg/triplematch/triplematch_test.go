package triplematch

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDealHasLegalSolutionWithoutTools(t *testing.T) {
	for _, tc := range []struct{ difficulty, layers, tiles, kinds int }{
		{1, 3, 42, 7}, {2, 5, 72, 10}, {3, 7, 108, 12},
	} {
		for _, seed := range []uint32{0, 42, 0xffffffff} {
			game, solution, err := deal(tc.difficulty, seed)
			require.NoError(t, err)
			require.Len(t, game.Tiles, tc.tiles)
			require.Len(t, solution, tc.tiles)
			kinds, layers := map[int]int{}, map[int]int{}
			for i, tile := range game.Tiles {
				assert.Equal(t, i+1, tile.ID)
				kinds[tile.Kind]++
				layers[tile.Layer]++
				for _, other := range game.Tiles[:i] {
					if tile.Layer == other.Layer {
						require.False(t, abs(tile.X-other.X) < 2 && abs(tile.Y-other.Y) < 2, "overlapping tiles %d and %d", other.ID, tile.ID)
					}
				}
			}
			assert.Len(t, layers, tc.layers)
			assert.Len(t, kinds, tc.kinds)
			for kind, count := range kinds {
				assert.Zero(t, count%3, "kind %d", kind)
			}
			actions := make([]Action, len(solution))
			for i, id := range solution {
				actions[i] = Action{Type: "pick", TileID: id}
			}
			won, err := Replay(tc.difficulty, seed, actions)
			require.NoError(t, err)
			assert.True(t, won.Won())
			assert.Empty(t, won.Tray)
			assert.Equal(t, tc.tiles/3, won.Matches)
			assert.ErrorIs(t, won.Apply(Action{Type: "shuffle"}), ErrAction)
		}
	}
	for _, d := range []int{0, 4} {
		_, err := Replay(d, 42, nil)
		assert.ErrorIs(t, err, ErrDifficulty)
	}
}

func TestHalfCellOcclusionAndUndo(t *testing.T) {
	game := &Game{Tiles: []Tile{
		{ID: 1, X: 1, Y: 1}, {ID: 2, X: 2, Y: 2, Layer: 3}, {ID: 3, X: 4, Y: 2, Layer: 4},
	}}
	assert.ErrorIs(t, game.Apply(Action{"pick", 1}), ErrAction)
	require.NoError(t, game.Apply(Action{"pick", 2}), "touching an edge doesn't cover the tile")
	require.NoError(t, game.Apply(Action{Type: "undo"}))
	assert.ErrorIs(t, game.Apply(Action{"pick", 1}), ErrAction)
	require.NoError(t, game.Apply(Action{"pick", 2}))
	require.NoError(t, game.Apply(Action{"pick", 1}))
	require.NoError(t, game.Apply(Action{"pick", 3}))
	assert.True(t, game.Won())
}

func TestGroupedTrayUndoStashAndShuffle(t *testing.T) {
	// 4 and 35 are clouds, 8 is a bell and 9 is a pendant.
	g, err := Replay(1, 42, []Action{{"pick", 4}, {"pick", 8}, {"pick", 35}})
	require.NoError(t, err)
	require.Equal(t, []int{4, 35, 8}, g.Tray)
	require.NoError(t, g.Apply(Action{Type: "undo"}))
	assert.Equal(t, []int{4, 8}, g.Tray)
	assert.ErrorIs(t, g.Apply(Action{Type: "undo"}), ErrAction)
	require.NoError(t, g.Apply(Action{"pick", 35}))
	require.NoError(t, g.Apply(Action{"pick", 9}))
	require.NoError(t, g.Apply(Action{Type: "stash"}))
	assert.Equal(t, []int{4, 35, 8}, g.Stash)
	assert.Equal(t, []int{9}, g.Tray)
	require.NoError(t, g.Apply(Action{Type: "shuffle"}))
	assert.Equal(t, 1, g.Tiles[34].Kind)
	assert.Equal(t, 3, g.Tiles[8].Kind)
	for _, id := range []int{35, 4, 8} {
		require.NoError(t, g.Apply(Action{"pick", id}))
	}
	assert.Empty(t, g.Stash)
	assert.Equal(t, []int{9, 35, 4, 8}, g.Tray)
	assert.ErrorIs(t, g.Apply(Action{Type: "stash"}), ErrAction)
	assert.ErrorIs(t, g.Apply(Action{Type: "shuffle"}), ErrAction)

	restored, err := Replay(1, 42, []Action{{"pick", 4}, {"pick", 8}, {"pick", 35}, {"stash", 0}, {"pick", 35}, {"undo", 0}})
	require.NoError(t, err)
	assert.Equal(t, []int{4, 35, 8}, restored.Stash)
	assert.Empty(t, restored.Tray)
}

func TestSeventhSlotClearsBeforeLoss(t *testing.T) {
	six := []Action{{"pick", 4}, {"pick", 8}, {"pick", 9}, {"pick", 10}, {"pick", 15}, {"pick", 16}}
	lost, err := Replay(1, 42, append(six, Action{"pick", 35}))
	require.NoError(t, err)
	assert.True(t, lost.Over())
	assert.False(t, lost.Won())
	assert.ErrorIs(t, lost.Apply(Action{Type: "undo"}), ErrAction)

	g, err := Replay(1, 42, append(six, Action{"pick", 14}))
	require.NoError(t, err)
	assert.False(t, g.Over())
	assert.Equal(t, []int{4, 9, 15, 16}, g.Tray)
	assert.Equal(t, 100, g.Score)
	require.NoError(t, g.Apply(Action{"pick", 20}))
	assert.Equal(t, 2, g.Combo)
	assert.Equal(t, 300, g.Score)
	require.NoError(t, g.Apply(Action{Type: "undo"}))
	assert.Equal(t, []int{4}, g.Tray, "skip cleared tiles when undoing")
	for _, id := range []int{9, 37, 38} {
		require.NoError(t, g.Apply(Action{"pick", id}))
	}
	assert.Zero(t, g.Combo)
}

func TestReplayRejectsInvalidActions(t *testing.T) {
	for _, actions := range [][]Action{
		{{"pick", 0}}, {{"pick", -1}}, {{"pick", 43}}, {{"pick", 1}}, {{"pick", 4}, {"pick", 4}},
		{{"undo", 0}}, {{"pick", 4}, {"stash", 0}}, {{"shuffle", 1}}, {{"clear", 0}},
		{{"pick", 8}, {"pick", 10}, {"pick", 14}, {"pick", 8}},
	} {
		_, err := Replay(1, 42, actions)
		assert.ErrorIs(t, err, ErrAction, "%v", actions)
	}
}
