package pegball

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestReplaySharedVectors(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var vectors []struct {
		Seed   uint32
		Angles []int
		Shots  []struct {
			Shot
			Score, Balls, Oranges, Cleared int
			Over                           bool
		}
	}
	require.NoError(t, common.Unmarshal(data, &vectors))
	require.NotEmpty(t, vectors)
	for _, v := range vectors {
		require.Len(t, v.Shots, len(v.Angles))
		g := New(v.Seed)
		ticks, caught := 0, 0
		for i, angle := range v.Angles {
			require.NoError(t, g.Shoot(angle))
			want := v.Shots[i]
			ticks += want.Ticks
			caught += want.Caught
			require.Equal(t, want.Shot, g.Last, "seed %d shot %d", v.Seed, i+1)
			assert.Equal(t, want.Score, g.Score)
			assert.Equal(t, want.Balls, g.Balls)
			assert.Equal(t, want.Oranges, g.Oranges)
			assert.Equal(t, want.Cleared, g.Cleared)
			assert.Equal(t, want.Over, g.Over)
			assert.Equal(t, ticks, g.Ticks)
			assert.Equal(t, caught, g.Caught)
		}
		full, err := Replay(v.Seed, v.Angles)
		require.NoError(t, err)
		assert.Equal(t, g, full)
		if g.Over {
			_, err = Replay(v.Seed, append(v.Angles, 0))
			assert.ErrorIs(t, err, ErrReplay)
		}
	}
}

func TestReplayRejectsInvalidShots(t *testing.T) {
	for _, angles := range [][]int{nil, {}, {-76}, {0, 76}, make([]int, MaxShots+1)} {
		_, err := Replay(42, angles)
		assert.ErrorIs(t, err, ErrReplay)
	}
}

func TestLastBallAdvancesChartBeforeCheckingForLoss(t *testing.T) {
	g := &Game{Balls: 1, Oranges: 1, Pegs: []Peg{{width / 2, 9400, Orange}}}
	require.NoError(t, g.Shoot(0))
	assert.Equal(t, 1000, g.Score)
	assert.Equal(t, 1, g.Cleared)
	assert.Equal(t, 5+g.Last.Caught, g.Balls)
	assert.Equal(t, 7, g.Oranges)
	assert.False(t, g.Over)
}

func TestPurpleDoublesShotAndGreenSplitsOnce(t *testing.T) {
	g := &Game{Balls: 10, Oranges: 5, Pegs: []Peg{
		{width / 2, 9400, Purple}, {width / 2, 22000, Blue}, {width / 2, 36000, Green},
	}}
	require.NoError(t, g.Shoot(0))
	assert.Equal(t, []int{0, 1, 2}, g.Last.Hits)
	assert.Equal(t, 2*(10+10+250), g.Score)
	assert.Len(t, g.Last.Landings, 2)
	assert.Equal(t, 9+g.Last.Caught, g.Balls)
	g.Pegs[0].Kind = Blue
	require.NoError(t, g.Shoot(0))
	assert.Equal(t, 550, g.Score)
}

func TestCupEdgesAndSafetyRecall(t *testing.T) {
	// A straight flight on an empty board takes 193 ticks. At tick 345
	// the cup's left lip is exactly at the center of the board.
	for _, tc := range []struct{ start, caught int }{{152, 1}, {153, 0}} {
		g := &Game{Balls: 1, Oranges: 1, Ticks: tc.start}
		require.NoError(t, g.Shoot(0))
		assert.Equal(t, []int{21000}, g.Last.Landings)
		assert.Equal(t, tc.caught, g.Balls)
		assert.Equal(t, tc.caught == 0, g.Over)
	}
	g, err := Replay(42, []int{-34})
	require.NoError(t, err)
	assert.Equal(t, MaxShotTicks, g.Ticks)
	assert.True(t, slices.Contains(g.Last.Landings, -1))
	assert.Zero(t, g.Caught)
}

func TestGrazingContacts(t *testing.T) {
	pegs := []Peg{{21000, 9400, Blue}}
	// Both sampled endpoints miss. At the midpoint the ball is one unit
	// inside the collision disk, exactly tangent, or one unit outside.
	for _, tc := range []struct {
		offset, hit int
		want        ball
	}{
		{1749, 0, ball{21100, 11159, 200, 13}},
		{1750, 0, ball{21100, 11150, 200, 0}},
		{1751, -1, ball{21100, 11151, 200, 0}},
	} {
		b := ball{20900, 9400 + tc.offset, 200, -1}
		assert.Equal(t, tc.hit, b.step(pegs))
		assert.Equal(t, tc.want, b)
	}
}
