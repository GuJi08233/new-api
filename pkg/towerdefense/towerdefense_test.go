package towerdefense

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Match the JS test's rolling checksum of all mutable state after each
// simulation tick, including the order of towers and enemies.
func trace(g *Game, sum uint32) uint32 {
	add := func(values ...int) {
		for _, v := range values {
			sum = sum*31 + uint32(v)
		}
	}
	add(g.Tick, g.Wave, g.Lives, g.Gold, g.Kills, g.Score, g.wait, g.spawned, g.nextSpawn, len(g.towers), len(g.enemies))
	for _, t := range g.towers {
		add(t.x, t.y, int(t.kind[0]), t.level, t.spent, t.cooldown)
	}
	for _, e := range g.enemies {
		add(e.x, e.y, e.hp, e.speed, e.distance, e.slow, e.bounty, e.points, e.leak)
	}
	return sum
}

func TestReplaySharedVectors(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var cases []struct {
		Seed     uint32
		Actions  []Action
		Ticks    int
		Trace    uint32
		Expected Game
	}
	require.NoError(t, common.Unmarshal(data, &cases))
	require.NotEmpty(t, cases)
	for _, tc := range cases {
		g, err := Replay(tc.Seed, tc.Actions, tc.Ticks)
		require.NoError(t, err)
		want := tc.Expected
		assert.Equal(t, want.Map, g.Map)
		assert.Equal(t, want.Wave, g.Wave)
		assert.Equal(t, want.Lives, g.Lives)
		assert.Equal(t, want.Gold, g.Gold)
		assert.Equal(t, want.Score, g.Score)
		assert.Equal(t, want.Kills, g.Kills)
		assert.Equal(t, want.Over, g.Over)
		assert.Equal(t, want.Won, g.Won)
		live := New(tc.Seed)
		var sum uint32
		actions := tc.Actions
		for live.Tick < tc.Ticks {
			for len(actions) > 0 && actions[0].Tick == live.Tick {
				require.True(t, live.apply(actions[0]))
				actions = actions[1:]
			}
			require.True(t, live.step())
			sum = trace(live, sum)
		}
		assert.Equal(t, tc.Trace, sum, "seed %d", tc.Seed)
		assert.Equal(t, live, g)
		if want.Over {
			_, err = Replay(tc.Seed, tc.Actions, tc.Ticks+1)
			assert.ErrorIs(t, err, ErrReplay)
		}
	}
}

func TestReplayRejectsIllegalCommands(t *testing.T) {
	build := Action{Op: "build", Kind: "sword"}
	call := Action{Op: "call_wave"}
	for name, actions := range map[string][]Action{
		"empty":         nil,
		"no wave":       {build},
		"negative":      {{Tick: -1, Op: "call_wave"}},
		"late":          {call, {Tick: 2, Op: "sell"}},
		"unordered":     {call, {Tick: 1, Op: "build", Kind: "sword"}, build},
		"occupied":      {build, build, call},
		"road":          {{Op: "build", Y: 1, Kind: "sword"}, call},
		"off map":       {{Op: "build", X: Columns, Kind: "sword"}, call},
		"unknown kind":  {{Op: "build", Kind: "air"}, call},
		"missing tower": {{Op: "upgrade"}, call},
		"insufficient":  {build, {Op: "upgrade"}, {Op: "upgrade"}, call},
		"double wave":   {call, call},
		"too long":      make([]Action, MaxActions+1),
	} {
		_, err := Replay(0, actions, 1)
		assert.ErrorIs(t, err, ErrReplay, name)
	}
}

func TestSaleAndEarlyWave(t *testing.T) {
	g := New(0)
	require.True(t, g.apply(Action{Op: "build", Kind: "sword"}))
	require.True(t, g.apply(Action{Op: "upgrade"}))
	require.True(t, g.apply(Action{Op: "sell"}))
	assert.Equal(t, 180-145+101, g.Gold)
	require.True(t, g.apply(Action{Op: "call_wave"}))
	for g.wait == 0 {
		require.True(t, g.step())
	}
	assert.Equal(t, 12, g.Lives)
	assert.Equal(t, 50, g.Score)
	require.True(t, g.step())
	require.True(t, g.apply(Action{Op: "call_wave", Tick: g.Tick}))
	assert.Equal(t, 129, g.Score)
	assert.Equal(t, 2, g.Wave)
}

func TestFrostAndChain(t *testing.T) {
	// Four targets within pulse range, with the front two tied.
	g := New(0)
	g.enemies = []enemy{{hp: 100, distance: 800}, {hp: 100, distance: 800}, {hp: 100, distance: 700}, {hp: 100, distance: 400}}
	g.attack(&tower{kind: "thunder", level: 1})
	for i, hp := range []int{74, 74, 74, 100} {
		assert.Equal(t, hp, g.enemies[i].hp)
	}
	g.attack(&tower{kind: "frost", level: 1})
	for i, hp := range []int{65, 65, 65, 91} {
		assert.Equal(t, hp, g.enemies[i].hp)
	}
	g.Wave = 1
	g.spawned = 8
	g.enemies[0].speed = 70
	for range 32 {
		require.True(t, g.step())
	}
	assert.Equal(t, 800+32*42, g.enemies[0].distance)
	require.True(t, g.step())
	assert.Equal(t, 800+32*42+70, g.enemies[0].distance)
}
