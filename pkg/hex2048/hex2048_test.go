package hex2048

import (
	"os"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenReplays(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var cases []struct {
		Name  string
		Seed  uint32
		Moves string
		Steps []struct {
			Board   []int
			Score   int
			MaxTile int
			Moves   int
			Over    bool
		}
	}
	require.NoError(t, common.Unmarshal(data, &cases))
	require.NotEmpty(t, cases)
	for _, tc := range cases {
		t.Run(tc.Name, func(t *testing.T) {
			require.Len(t, tc.Steps, len(tc.Moves)+1)
			game := New(tc.Seed)
			for i, step := range tc.Steps {
				if i > 0 {
					changed := game.Move(Direction(tc.Moves[i-1] - '0'))
					require.Equal(t, step.Moves != tc.Steps[i-1].Moves, changed, "step %d", i)
				}
				require.Equal(t, step.Board, game.Board[:], "step %d", i)
				assert.Equal(t, step.Score, game.Score, "step %d", i)
				assert.Equal(t, step.MaxTile, game.MaxTile(), "step %d", i)
				assert.Equal(t, step.Moves, game.Moves, "step %d", i)
				assert.Equal(t, step.Over, game.Over, "step %d", i)
			}
			replayed, err := Replay(tc.Seed, tc.Moves)
			require.NoError(t, err)
			assert.Equal(t, game, replayed)
			if game.Over {
				_, err = Replay(tc.Seed, tc.Moves+"0")
				assert.ErrorIs(t, err, ErrInvalidReplay)
			}
		})
	}
}

func TestSixDirectionsFromCenter(t *testing.T) {
	for dir, corner := range []int{0, 2, 7, 11, 16, 18} {
		g := &Game{}
		g.Board[9] = 16
		require.True(t, g.Move(Direction(dir)))
		assert.Equal(t, 16, g.Board[corner], "direction %d", dir)
		assert.Zero(t, g.Score)
		var spawned []int
		for i, tile := range g.Board {
			if i != corner && tile != 0 {
				spawned = append(spawned, tile)
			}
		}
		require.Len(t, spawned, 1)
		assert.Contains(t, []int{2, 4}, spawned[0])
	}
}

// Known center lines in leading-edge order, independent of buildLines.
// 8 + 8 produces a 16 that must not merge again with the following 16.
func TestSingleMergeAlongEachAxis(t *testing.T) {
	for dir, line := range [][5]int{
		{0, 4, 9, 14, 18}, {2, 5, 9, 13, 16},
		{7, 8, 9, 10, 11}, {11, 10, 9, 8, 7},
		{16, 13, 9, 5, 2}, {18, 14, 9, 4, 0},
	} {
		g := &Game{}
		for i, tile := range []int{8, 0, 8, 16, 8} {
			g.Board[line[i]] = tile
		}
		require.True(t, g.Move(Direction(dir)))
		assert.Equal(t, 16, g.Score, "direction %d", dir)
		assert.Equal(t, 16, g.MaxTile(), "direction %d", dir)
		assert.Equal(t, []int{16, 16, 8}, []int{g.Board[line[0]], g.Board[line[1]], g.Board[line[2]]}, "direction %d", dir)
	}
}

func TestMergeOrderAndSingleUse(t *testing.T) {
	for _, tc := range []struct {
		dir   Direction
		row   [5]int
		start int
		want  []int
		score int
	}{
		{Left, [5]int{2, 0, 2, 4, 4}, 7, []int{4, 8}, 12},
		{Left, [5]int{2, 2, 2, 2, 4}, 7, []int{4, 4, 4}, 8},
		{Right, [5]int{2, 2, 2, 4, 4}, 9, []int{2, 4, 8}, 12},
		{Left, [5]int{2, 2, 2, 4, 4}, 7, []int{4, 2, 8}, 12},
	} {
		g := &Game{}
		copy(g.Board[7:12], tc.row[:])
		require.True(t, g.Move(tc.dir))
		assert.Equal(t, tc.want, g.Board[tc.start:tc.start+len(tc.want)])
		assert.Equal(t, tc.score, g.Score)
	}
}

func TestFullBoardWithOnlyOnePair(t *testing.T) {
	for _, neighbor := range []int{4, 5, 8} {
		g := &Game{}
		for i := range g.Board {
			g.Board[i] = 2 << i
		}
		assert.False(t, g.canMove())
		g.Board[neighbor] = g.Board[9]
		assert.True(t, g.canMove(), "neighbor %d", neighbor)
	}
}

func TestInvalidAndBlockedMoves(t *testing.T) {
	game, err := Replay(42, "0")
	require.NoError(t, err)
	before := *game
	for _, dir := range []Direction{UpLeft, -1, 6} {
		assert.False(t, game.Move(dir))
		assert.Equal(t, before, *game)
	}
	for _, moves := range []string{"6", "05x", " 1", "０", strings.Repeat("0", MaxMoves+1)} {
		_, err := Replay(42, moves)
		assert.ErrorIs(t, err, ErrInvalidReplay)
	}
}
