package shisen

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/pairlink"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenDealsAndPaths(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var rounds []struct {
		Board
		Seed    uint32             `json:"seed"`
		Opening []Pair             `json:"opening"`
		Pairs   []Pair             `json:"pairs"`
		Paths   [][]pairlink.Point `json:"paths"`
	}
	require.NoError(t, common.Unmarshal(data, &rounds))
	require.Len(t, rounds, 3)
	for i, round := range rounds {
		board, err := New(round.Seed, i+1)
		require.NoError(t, err)
		require.Equal(t, []Level{{1, 10, 6}, {2, 12, 6}, {3, 14, 8}}[i], board.Level)
		require.Equal(t, round.Level, board.Level)
		require.Equal(t, round.Tiles, board.Tiles)
		require.Len(t, round.Pairs, board.Rows*board.Cols/2)
		require.Equal(t, round.Pairs, board.Solution())
		require.Len(t, round.Paths, len(round.Pairs))

		counts := map[int]int{}
		for _, face := range board.Tiles {
			require.True(t, face >= 1 && face <= 34)
			counts[face]++
		}
		assert.Len(t, counts, min(34, len(round.Pairs)))
		for face, n := range counts {
			assert.Contains(t, []int{2, 4}, n, "face %d", face)
		}
		// Verify the entire opening, including alternatives and blocked twins.
		var opening []Pair
		for a := range board.Tiles {
			for b := a + 1; b < len(board.Tiles); b++ {
				if FindPath(board, a, b) != nil {
					opening = append(opening, Pair{a, b})
				}
			}
		}
		require.NotEmpty(t, opening)
		require.Equal(t, round.Opening, opening)
		for j, pair := range round.Pairs {
			a, b := pair[0], pair[1]
			path := FindPath(board, a, b)
			require.NotEmpty(t, path, "difficulty %d, pair %d", i+1, j)
			require.Equal(t, round.Paths[j], path)
			board.Tiles[a], board.Tiles[b] = 0, 0
		}
		cleared, err := Replay(round.Seed, i+1, round.Pairs)
		require.NoError(t, err)
		assert.Equal(t, make([]int, board.Rows*board.Cols), cleared.Tiles)
	}
}

func TestFindPathTurnsAndBorder(t *testing.T) {
	board := &Board{Level: Level{Cols: 4, Rows: 3}, Tiles: []int{
		1, 2, 2, 1,
		2, 1, 0, 0,
		1, 0, 2, 1,
	}}
	for _, tc := range []struct {
		a, b int
		path []pairlink.Point
	}{
		{1, 2, []pairlink.Point{{Row: 1, Col: 2}, {Row: 1, Col: 3}}},
		{5, 8, []pairlink.Point{{Row: 2, Col: 2}, {Row: 3, Col: 2}, {Row: 3, Col: 1}}},
		{0, 3, []pairlink.Point{{Row: 1, Col: 1}, {Row: 0, Col: 1}, {Row: 0, Col: 4}, {Row: 1, Col: 4}}},
		{0, 8, []pairlink.Point{{Row: 1, Col: 1}, {Row: 1, Col: 0}, {Row: 3, Col: 0}, {Row: 3, Col: 1}}},
		{0, 11, nil}, // opposite corners require at least three turns
		{0, 5, nil},  // boxed in
		{0, 1, nil}, {0, 0, nil}, {6, 7, nil}, {-1, 2, nil}, {1, 12, nil},
	} {
		assert.Equal(t, tc.path, FindPath(board, tc.a, tc.b), "%d to %d", tc.a, tc.b)
	}
}

func TestFindPathRequiresValidTilesAndDimensions(t *testing.T) {
	for _, board := range []*Board{
		nil,
		{Level: Level{Cols: 2, Rows: 2}, Tiles: []int{1, 1}},
		{Level: Level{Cols: 2, Rows: 1}, Tiles: []int{35, 35}},
		{Level: Level{Cols: 2, Rows: 1}, Tiles: []int{-1, -1}},
	} {
		assert.Nil(t, FindPath(board, 0, 1))
	}
}

func TestReplayRequiresCompleteLegalMatches(t *testing.T) {
	_, err := New(1, 0)
	require.ErrorIs(t, err, ErrDifficulty)
	_, err = Replay(1, 4, nil)
	require.ErrorIs(t, err, ErrDifficulty)
	board, err := New(42, 1)
	require.NoError(t, err)
	pairs := board.Solution()
	// Both initial matches are open and can be taken in either order.
	pairs[0], pairs[1] = pairs[1], pairs[0]
	_, err = Replay(42, 1, pairs)
	require.NoError(t, err)
	for _, invalid := range [][]Pair{nil, pairs[1:], append(pairs, pairs[0]), append([]Pair{pairs[1]}, pairs[1:]...)} {
		_, err = Replay(42, 1, invalid)
		assert.ErrorIs(t, err, ErrReplay)
	}
}
