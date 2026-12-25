package ballz

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Both runtimes consume these full boards, including a 32-ball volley and
// a loss after 44 turns. Check the endpoints as well as the total score.
func TestReplaySharedVectors(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var cases []struct {
		Seed   uint32
		Angles []int
		Game
	}
	require.NoError(t, common.Unmarshal(data, &cases))
	require.NotEmpty(t, cases)
	for _, tc := range cases {
		g, err := Replay(tc.Seed, tc.Angles)
		require.NoError(t, err)
		assert.Equal(t, tc.Board, g.Board)
		assert.Equal(t, tc.LaunchX, g.LaunchX)
		assert.Equal(t, tc.Turn, g.Turn)
		assert.Equal(t, tc.Balls, g.Balls)
		assert.Equal(t, tc.Score, g.Score)
		assert.Equal(t, tc.Broken, g.Broken)
		assert.Equal(t, tc.Over, g.Over)
		assert.Equal(t, tc.Ticks, g.Ticks)
		assert.Equal(t, len(tc.Angles)+2*g.Broken, g.Score)
		if g.Over {
			_, err = Replay(tc.Seed, append(tc.Angles, 0))
			assert.ErrorIs(t, err, ErrReplay)
		}
	}
}

func TestReplayRejectsInvalidVolleys(t *testing.T) {
	for _, angles := range [][]int{nil, {}, {-79}, {0, 79}, make([]int, MaxTurns+1)} {
		_, err := Replay(1, angles)
		assert.ErrorIs(t, err, ErrReplay)
	}
}

func TestRowsGrowWithOneOrbAndOccasionalDoubleHP(t *testing.T) {
	g := New(42)
	assert.Equal(t, []int{0, -1, 4, 2, 0, 2, 0}, g.Board[:Columns])
	for _, turn := range []int{2, 3, 30, 60, MaxTurns} {
		g.Turn = turn
		g.spawn()
		orbs, bricks := 0, 0
		base := 1 + (turn+1)/2
		for _, hp := range g.Board[:Columns] {
			switch hp {
			case orb:
				orbs++
			case 0:
			default:
				bricks++
				assert.Contains(t, []int{base, 2 * base}, hp)
			}
		}
		assert.Equal(t, 1, orbs)
		assert.Positive(t, bricks)
	}
}

func TestSweptFacesAndWalls(t *testing.T) {
	for _, tc := range []struct {
		name        string
		start, want ball
		brick       int
	}{
		{"left", ball{6000, 180000, -3000, -5196}, ball{7000, 174804, 3000, -5196}, -1},
		{"right and ceiling", ball{414000, 6000, 3000, -5196}, ball{413000, 9196, -3000, 5196}, -1},
		{"horizontal face", ball{90000, 62000, 0, -6000}, ball{90000, 64000, 0, 6000}, 1},
		{"vertical face", ball{57000, 90000, 3000, -5196}, ball{60000, 84804, -3000, -5196}, 8},
		{"Y before X", ball{57000, 61000, 4243, -4243}, ball{61243, 63243, 4243, 4243}, 0},
		{"X before Y", ball{59000, 63000, 4243, -4243}, ball{56757, 58757, -4243, -4243}, 8},
		{"corner tie", ball{58000, 62000, 4243, -4243}, ball{57757, 57757, -4243, -4243}, 8},
	} {
		t.Run(tc.name, func(t *testing.T) {
			g := &Game{}
			if tc.brick >= 0 {
				g.Board[tc.brick] = 2
			}
			b := tc.start
			g.step(&b)
			assert.Equal(t, tc.want, b)
			if tc.brick >= 0 {
				assert.Equal(t, 1, g.Board[tc.brick])
				g.step(&b)
				assert.Equal(t, 1, g.Board[tc.brick], "no repeated hit while moving away")
			}
		})
	}
}

func TestVolleyDefersPickupsAndShiftsAfterLastLanding(t *testing.T) {
	g := &Game{Turn: 1, LaunchX: 210000, Balls: 2}
	g.Board[6*Columns+3] = orb
	g.Board[5*Columns+3] = 3
	require.NoError(t, g.Shoot(0))
	// Both fly 175 px each way, staggered by seven ticks. The new ball
	// cannot join this volley to deliver a third hit.
	assert.Equal(t, 66, g.Ticks)
	assert.Equal(t, 3, g.Balls)
	assert.Equal(t, 1, g.Board[6*Columns+3])
	assert.Zero(t, g.Board[7*Columns+3])
	clear(g.Board[:Columns]) // Isolate the surviving brick from the new row.
	assert.Equal(t, 1, g.Score)
	require.NoError(t, g.Shoot(0))
	assert.Equal(t, 1, g.Broken)
	assert.Equal(t, 4, g.Score)
}

func TestGrazingOrbBetweenTicks(t *testing.T) {
	// The vertical path passes the orb at y=30000 between ticks. The ball
	// crosses it again on the way down, but each orb pays out only once.
	for _, tc := range []struct{ x, balls, cell int }{
		{48999, 2, 0}, {49000, 2, 0}, {49001, 1, orb},
	} {
		g := &Game{Turn: 1, LaunchX: tc.x, Balls: 1}
		g.Board[0] = orb
		require.NoError(t, g.Shoot(0))
		assert.Equal(t, tc.balls, g.Balls, "x=%d", tc.x)
		assert.Equal(t, tc.cell, g.Board[Columns], "x=%d", tc.x)
	}
}

func TestFirstLandingAndSafetyRecall(t *testing.T) {
	g := &Game{Turn: 1, LaunchX: 210000, Balls: 2}
	g.Board[7*Columns+4] = 1
	require.NoError(t, g.Shoot(45))
	// The first ball bounces off the brick, the second passes through.
	assert.Equal(t, 320000, g.LaunchX)
	assert.Equal(t, 1, g.Broken)

	trapped := &Game{Turn: 1, LaunchX: 210000, Balls: 1}
	for col := 0; col < Columns; col++ {
		if col != 3 {
			trapped.Board[7*Columns+col] = 100
		}
	}
	require.NoError(t, trapped.Shoot(18))
	assert.Equal(t, 2400, trapped.Ticks)
	assert.Equal(t, 210000, trapped.LaunchX)
	assert.True(t, trapped.Over)
	assert.ErrorIs(t, trapped.Shoot(0), ErrReplay)
}
