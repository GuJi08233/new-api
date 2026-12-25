package hanoi

import (
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenReplays(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var rounds []struct {
		Difficulty int   `json:"difficulty"`
		Disks      int   `json:"disks"`
		Minimum    int   `json:"minimum_moves"`
		Moves      Moves `json:"moves"`
		MovedDisks []int `json:"moved_disks"`
		Optimal    bool  `json:"optimal"`
	}
	require.NoError(t, common.Unmarshal(data, &rounds))
	require.Len(t, rounds, 6)
	for i, r := range rounds {
		require.Equal(t, i/2+1, r.Difficulty)
		game, err := New(r.Difficulty)
		require.NoError(t, err)
		assert.Equal(t, 4+i/2, game.Disks)
		assert.Equal(t, r.Disks, game.Disks)
		assert.Equal(t, []int{15, 31, 63}[i/2], game.MinimumMoves())
		assert.Equal(t, r.Minimum, game.MinimumMoves())
		assert.False(t, game.Optimal())
		opening := slices.Clone(game.Towers[0])
		require.Len(t, r.MovedDisks, len(r.Moves))
		for step, pair := range r.Moves {
			require.NoError(t, game.Move(pair[0], pair[1]), "level %d step %d", r.Difficulty, step+1)
			destination := game.Towers[pair[1]]
			assert.Equal(t, r.MovedDisks[step], destination[len(destination)-1])
		}
		replay, err := Replay(r.Difficulty, r.Moves)
		require.NoError(t, err)
		assert.Equal(t, game, replay)
		assert.Equal(t, [3][]int{{}, {}, opening}, replay.Towers)
		assert.Equal(t, len(r.Moves), replay.Moves)
		assert.Equal(t, i%2 == 0, replay.Optimal())
		assert.Equal(t, r.Optimal, replay.Optimal())

		// A complete tower on the middle peg is still unfinished.
		middle := slices.Clone(r.Moves)
		for j, pair := range middle {
			middle[j] = Move{(3 - pair[0]) % 3, (3 - pair[1]) % 3}
		}
		for _, invalid := range []Moves{
			middle, r.Moves[:len(r.Moves)-1],
			append(slices.Clone(r.Moves), Move{2, 0}, Move{0, 2}),
			append(Moves{{0, 1}, {0, 1}}, r.Moves...),
		} {
			_, err = Replay(r.Difficulty, invalid)
			assert.ErrorIs(t, err, ErrMove)
		}
	}
	// A three-step loop changes parity, so a legal solution can hit 512 exactly.
	moves := append(Moves{{0, 1}, {1, 2}, {2, 0}}, slices.Repeat(Moves{{0, 1}, {1, 0}}, 247)...)
	moves = append(moves, rounds[0].Moves...)
	require.Len(t, moves, 512)
	_, err = Replay(1, moves)
	require.NoError(t, err)
	_, err = Replay(1, append(Moves{{0, 1}, {1, 0}}, moves...))
	assert.ErrorIs(t, err, ErrMove)
}

func TestIllegalMovesDoNotChangeTowers(t *testing.T) {
	for _, d := range []int{-1, 0, 4} {
		_, err := New(d)
		assert.ErrorIs(t, err, ErrMove)
	}
	game, err := New(2)
	require.NoError(t, err)
	require.NoError(t, game.Move(0, 1))
	for _, pair := range []Move{{-1, 0}, {3, 2}, {1, -1}, {0, 3}, {0, 0}, {2, 1}, {0, 1}} {
		assert.ErrorIs(t, game.Move(pair[0], pair[1]), ErrMove)
		assert.Equal(t, [3][]int{{5, 4, 3, 2}, {1}, {}}, game.Towers)
		assert.Equal(t, 1, game.Moves)
	}
}

func TestMovesRequireExactIntegerPairs(t *testing.T) {
	var moves Moves
	for _, raw := range []string{
		"null", "[]", "[null]", "[[0]]", "[[0,1,2]]", "[[null,2]]", "[[1,null]]",
		"[[0,1.5]]", "[[0,1e0]]", "[[-1,2]]", "[[0,3]]", "[[2,2]]",
		`[["0",2]]`, "[[false,2]]", "[0,2]", `[{"from":0,"to":1}]`,
		"[[0,9223372036854775808]]", "[[" + strings.Repeat("0,", 4096) + "2]]",
		"[[0,2]] []", "[[0,2]", "[" + strings.Repeat("[0,1],", 512) + "[0,1]]",
	} {
		assert.Error(t, common.UnmarshalJsonStr(raw, &moves), raw)
	}
	require.NoError(t, common.UnmarshalJsonStr("[[0,2],[2,1]]", &moves))
	assert.Equal(t, Moves{{0, 2}, {2, 1}}, moves)
}
