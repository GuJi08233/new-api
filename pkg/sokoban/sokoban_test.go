package sokoban

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDailyPuzzlesCoverAllTemplatesWithoutWrapAndAreSolvable(t *testing.T) {
	seenTemplates := make(map[string]bool)
	base := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	for offset := 0; offset < 96; offset++ {
		day := base.AddDate(0, 0, offset).Format("2006-01-02")
		game, err := New(day)
		require.NoError(t, err, day)
		require.False(t, game.Solved(), day)
		assert.Equal(t, 8, game.Width)
		assert.Equal(t, 8, game.Height)
		assert.Len(t, game.Goals, 3)
		assert.Len(t, game.Boxes, 3)
		assert.True(t, game.floor(game.Player), day)
		seenTemplates[fmt.Sprint(game.Walls, game.Goals)] = true
		solved, err := game.Replay(game.solution)
		require.NoError(t, err, day)
		assert.True(t, solved.Solved(), day)
	}
	assert.Len(t, seenTemplates, len(sokobanTemplates), "all 8 templates should appear across daily hashes")

	// 横向反向拉箱时不会跨越行边界把另一行末尾的箱子拉过来。
	wrap := &Game{Width: 4, Height: 4, Walls: nil, Goals: []int{3}, Boxes: []int{3}, Player: 4}
	next, ok := wrap.step(wrap.Player, 'R')
	require.True(t, ok)
	assert.Equal(t, 5, next)
	_, backOk := wrap.step(wrap.Player, oppositeDirection('R'))
	assert.False(t, backOk, "left step from col 0 must not wrap to previous row")
}

func TestDailyPuzzlesAreStableUnsolvedAndSolvable(t *testing.T) {
	for _, day := range []string{"2026-09-28", "2026-09-29", "2027-01-01", "2028-02-29"} {
		game, err := New(day)
		require.NoError(t, err)
		require.False(t, game.Solved())
		again, err := New(day)
		require.NoError(t, err)
		assert.Equal(t, game, again)
		solved, err := game.Replay(game.solution)
		require.NoError(t, err, day)
		assert.True(t, solved.Solved(), day)
		assert.False(t, game.Solved(), "验证走法不能改变开局地图")
		assert.False(t, slices.Contains(game.Walls, game.Player))
	}
	_, err := New("not-a-date")
	assert.Error(t, err)
}

func TestReplayRejectsBlockedPushesAndInvalidRecords(t *testing.T) {
	game := &Game{Width: 5, Height: 4, Walls: []int{0, 1, 2, 3, 4, 5, 9, 10, 14, 15, 16, 17, 18, 19}, Player: 6, Boxes: []int{7}, Goals: []int{8}}
	won, err := game.Replay("R")
	require.NoError(t, err)
	assert.True(t, won.Solved())
	assert.Equal(t, 1, won.Pushes)
	assert.Equal(t, []int{7}, game.Boxes)
	for _, moves := range []string{"", "U", "RR", "X", strings.Repeat("LR", MaxMoves)} {
		_, err := game.Replay(moves)
		assert.ErrorIs(t, err, ErrMove, moves[:min(len(moves), 10)])
	}
	game.Boxes = []int{7, 8}
	_, err = game.Replay("R")
	assert.ErrorIs(t, err, ErrMove, "不能一次推动两只箱子")
}
