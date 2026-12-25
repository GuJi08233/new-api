package klotski

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// solveBFS 用广度优先搜索(按棋子形状归一化去重)求出从开局到曹操抵达 (1,3) 的最短单格滑动解法。
func solveBFS(t *testing.T, game *Game) string {
	t.Helper()

	type node struct {
		pieces []Piece
		moves  string
	}
	// 归一化编码：相同形状的棋子(4 个 1x2 竖将、4 个 1x1 小卒)互换视为同一局面，大幅压缩状态空间。
	canonical := func(pieces []Piece) [Height * Width]byte {
		var key [Height * Width]byte
		for _, p := range pieces {
			var code byte
			switch {
			case p.W == 2 && p.H == 2:
				code = 'C'
			case p.W == 2 && p.H == 1:
				code = 'H'
			case p.W == 1 && p.H == 2:
				code = 'V'
			default:
				code = 'S'
			}
			for dy := range p.H {
				for dx := range p.W {
					key[(p.Y+dy)*Width+(p.X+dx)] = code
				}
			}
		}
		return key
	}

	start := ClonePieces(game.Pieces)
	visited := map[[Height * Width]byte]bool{canonical(start): true}
	queue := []node{{pieces: start}}
	dirs := [4]byte{'U', 'D', 'L', 'R'}

	for len(queue) > 0 {
		cur := queue[0]
		queue = queue[1:]
		if Solved(cur.pieces) {
			return cur.moves
		}
		grid, ok := BuildGrid(cur.pieces)
		require.True(t, ok)
		for id := range PieceCount {
			for _, dir := range dirs {
				next := ClonePieces(cur.pieces)
				gcopy := grid
				if err := Step(next, &gcopy, id, dir); err != nil {
					continue
				}
				k := canonical(next)
				if visited[k] {
					continue
				}
				visited[k] = true
				queue = append(queue, node{
					pieces: next,
					moves:  cur.moves + string([]byte{byte('0' + id), dir}),
				})
			}
		}
	}
	t.Fatalf("formation %s is unsolvable", game.Formation)
	return ""
}

func TestAllFormationsAreValidAndSolvableAtPar(t *testing.T) {
	for _, level := range Levels {
		game, err := New(level.Difficulty, 0)
		require.NoError(t, err, level.Key)
		assert.Equal(t, level.Difficulty, game.Difficulty)
		assert.Equal(t, level.Key, game.Formation)
		assert.Len(t, game.Pieces, PieceCount)
		assert.False(t, Solved(game.Pieces))

		grid, ok := BuildGrid(game.Pieces)
		require.True(t, ok, "formation %s must have no overlaps", level.Key)
		empty := 0
		for y := range Height {
			for x := range Width {
				if grid[y][x] == -1 {
					empty++
				}
			}
		}
		assert.Equal(t, 2, empty, "formation %s must leave exactly 2 empty cells", level.Key)

		solution := solveBFS(t, game)
		steps := MoveCount(solution)
		t.Logf("formation %s (%s): optimal single-cell steps = %d (configured par = %d)", level.Key, level.Name, steps, level.Par)
		assert.Equal(t, level.Par, steps, "configured par for %s should match exact BFS shortest path", level.Key)

		finalPieces, err := game.Replay(solution)
		require.NoError(t, err, level.Key)
		assert.True(t, Solved(finalPieces), level.Key)
	}
}

func TestReplayRejectsInvalidMoves(t *testing.T) {
	game, err := New(3, 0)
	require.NoError(t, err)

	cases := map[string]string{
		"empty":             "",
		"odd length":        "8",
		"bad piece id":      "AU",
		"bad direction":     "8X",
		"blocked piece":     "0D", // 曹操被关羽挡住
		"off board":         "8D", // 左下角小卒不能向下出界
		"exceeds max moves": strings.Repeat("8R8L", MaxMoves/2+1),
	}
	for name, moves := range cases {
		_, err := game.Replay(moves)
		assert.ErrorIs(t, err, ErrInvalidMove, name)
	}
}

func TestReplayDragAndReverse(t *testing.T) {
	for _, tc := range []struct {
		difficulty int
		id         int
		out, back  string
		x, y       int
	}{
		{3, 8, "8R", "8L", 1, 4},
		{1, 2, "2U", "2D", 0, 0},
	} {
		game, err := New(tc.difficulty, 0)
		require.NoError(t, err)
		initial := ClonePieces(game.Pieces)
		want := ClonePieces(initial)
		want[tc.id].X, want[tc.id].Y = tc.x, tc.y

		moved, err := game.Replay(tc.out)
		require.NoError(t, err)
		assert.Equal(t, 1, MoveCount(tc.out))
		assert.Equal(t, want, moved)

		resumed := *game
		resumed.Pieces = moved
		after, err := resumed.Replay(tc.back)
		require.NoError(t, err)
		whole, err := game.Replay(tc.out + tc.back)
		require.NoError(t, err)
		assert.Equal(t, 2, MoveCount(tc.out+tc.back))
		assert.Equal(t, initial, whole)
		assert.Equal(t, whole, after)
		assert.False(t, Solved(whole))
	}
}

func TestInvalidDifficulty(t *testing.T) {
	for _, diff := range []int{0, -1, 4} {
		_, err := New(diff, 0)
		assert.ErrorIs(t, err, ErrInvalidDifficulty)
	}
}
