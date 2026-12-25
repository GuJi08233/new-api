package bubble

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenShots(t *testing.T) {
	var vectors []struct {
		Seed  uint32
		Turns []struct {
			Shot                                        int
			Board                                       string
			Seed                                        uint32
			Offset, Current, Next, Round, Combo, Misses int
			Shots, Score, Popped, Dropped, Ticks        int
			Over                                        bool
		}
	}
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	require.NoError(t, common.Unmarshal(data, &vectors))
	require.NotEmpty(t, vectors)
	for _, v := range vectors {
		g := New(v.Seed)
		var shots []int
		for _, turn := range v.Turns {
			shots = append(shots, turn.Shot)
			require.NoError(t, g.Shoot(turn.Shot))
			want := Game{seed: turn.Seed, Offset: turn.Offset, Current: turn.Current, Next: turn.Next,
				Round: turn.Round, Combo: turn.Combo, Misses: turn.Misses, Shots: turn.Shots, Score: turn.Score,
				Popped: turn.Popped, Dropped: turn.Dropped, Ticks: turn.Ticks, Over: turn.Over}
			require.Len(t, turn.Board, len(want.Board))
			for i, c := range turn.Board {
				want.Board[i] = int(c - '0')
			}
			require.Equal(t, want, *g, "seed %d, shot %d", v.Seed, len(shots))
		}
		played, err := Replay(v.Seed, shots)
		require.NoError(t, err)
		assert.Equal(t, g, played)
		if g.Over {
			_, err = Replay(v.Seed, append(shots, 90))
			assert.ErrorIs(t, err, ErrReplay)
		}
	}
}

func TestReplayRejectsInvalidShots(t *testing.T) {
	for _, shots := range [][]int{nil, {}, {0}, {14}, {-14}, {166}, {-166}, {90, -1}, make([]int, MaxShots+1)} {
		_, err := Replay(1, shots)
		assert.ErrorIs(t, err, ErrReplay)
	}
}

func TestIslandComboAndClear(t *testing.T) {
	g, err := Replay(39, []int{90, -101, 102})
	require.NoError(t, err)
	assert.Equal(t, 13, g.Popped)
	assert.Equal(t, 11, g.Dropped)
	assert.Equal(t, 30+2*(10*10+11*20), g.Score)
	assert.Equal(t, 1, g.Misses, "matches do not erase pressure")
	for _, shot := range []int{-105, 86, 75} {
		require.NoError(t, g.Shoot(shot))
	}
	assert.Equal(t, 1650, g.Score)
	assert.Equal(t, 2, g.Round)
	assert.Equal(t, 0, g.Misses)
	assert.False(t, g.Over)
}

func TestPushPreservesColumnsAndEndsAtWarningLine(t *testing.T) {
	g, err := Replay(0, []int{90, 90, 90, 90, 90})
	require.NoError(t, err)
	before := g.Board
	require.NoError(t, g.Shoot(90))
	assert.Equal(t, 0, g.Misses)
	assert.Equal(t, 1, g.Offset)
	assert.Equal(t, before[:Columns*9], g.Board[Columns:Columns*10])
	assert.NotContains(t, g.Board[:7], 0)
	assert.Zero(t, g.Board[7])
	assert.False(t, g.Over)
	require.NoError(t, g.Shoot(90))
	assert.True(t, g.Over)

	// The sixth miss fills the last safe row. The second push then
	// restores the full-width ceiling and carries that shot over the line.
	g, err = Replay(2, []int{90, 90, 90, 90, 90, 90, 60, 105, 115, 65, 75, 86})
	require.NoError(t, err)
	assert.Equal(t, 5, g.Misses)
	require.NoError(t, g.Shoot(91))
	assert.True(t, g.Over)
	assert.NotContains(t, g.Board[:Columns], 0)
	assert.Equal(t, 6, g.Board[Columns*Rows+3])
}
