package survivor

import (
	"crypto/sha256"
	"encoding/hex"
	"math"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenSummary struct {
	Tick          int    `json:"tick"`
	X             int    `json:"x"`
	Y             int    `json:"y"`
	HP            int    `json:"hp"`
	MaxHP         int    `json:"max_hp"`
	XP            int    `json:"xp"`
	XPNext        int    `json:"xp_next"`
	Level         int    `json:"level"`
	Score         int    `json:"score"`
	Kills         int    `json:"kills"`
	WeaponLevels  [4]int `json:"weapon_levels"`
	PassiveLevels [4]int `json:"passive_levels"`
	Over          bool   `json:"over"`
	Won           bool   `json:"won"`
	Elite         bool   `json:"elite"`
	Boss          bool   `json:"boss"`
}

type goldenCase struct {
	Seed     uint32        `json:"seed"`
	Moves    []Move        `json:"moves"`
	Picks    []int         `json:"picks"`
	Ticks    int           `json:"ticks"`
	Trace    string        `json:"trace"`
	Expected goldenSummary `json:"expected"`
}

func TestReplaySharedGoldenVectors(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var cases []goldenCase
	require.NoError(t, common.Unmarshal(data, &cases))
	require.NotEmpty(t, cases)
	for _, tc := range cases {
		g, err := Replay(tc.Seed, tc.Moves, tc.Picks, tc.Ticks)
		require.NoError(t, err, "seed %d", tc.Seed)
		assert.Equal(t, tc.Expected.Tick, g.Tick)
		assert.Equal(t, tc.Expected.X, g.X)
		assert.Equal(t, tc.Expected.Y, g.Y)
		assert.Equal(t, tc.Expected.HP, g.HP)
		assert.Equal(t, tc.Expected.MaxHP, g.MaxHP)
		assert.Equal(t, tc.Expected.XP, g.XP)
		assert.Equal(t, tc.Expected.XPNext, g.XPNext)
		assert.Equal(t, tc.Expected.Level, g.Level)
		assert.Equal(t, tc.Expected.Score, g.Score)
		assert.Equal(t, tc.Expected.Kills, g.Kills)
		assert.Equal(t, tc.Expected.WeaponLevels, g.WeaponLevels)
		assert.Equal(t, tc.Expected.PassiveLevels, g.PassiveLevels)
		assert.Equal(t, tc.Expected.Over, g.Over)
		assert.Equal(t, tc.Expected.Won, g.Won)
		assert.Equal(t, tc.Expected.Elite, g.Elite)
		assert.Equal(t, tc.Expected.Boss, g.Boss)

		// Include every tick and choice, even state that never reaches the HUD.
		// The JS test hashes the same ordered JSON, including the RNG and timers.
		live := New(tc.Seed)
		trace := sha256.New()
		record := func() {
			data, err := common.Marshal([]any{live, live.seed, live.attackTick, live.damageTick, live.pending, live.offer, live.pickCount})
			require.NoError(t, err)
			trace.Write(data)
		}
		for _, move := range tc.Moves {
			for range move.Ticks {
				require.True(t, live.Step(move.Dir))
				record()
				if live.Pending() {
					require.Less(t, live.pickCount, len(tc.Picks))
					require.True(t, live.Choose(tc.Picks[live.pickCount]))
					record()
				}
			}
		}
		assert.Equal(t, tc.Trace, hex.EncodeToString(trace.Sum(nil)), "seed %d", tc.Seed)
		assert.Equal(t, live, g, "seed %d", tc.Seed)
	}
}

func TestReplayRejectsMalformedRunsAndPicks(t *testing.T) {
	for name, moves := range map[string][]Move{
		"empty":        nil,
		"direction":    {{Dir: 9, Ticks: 10}},
		"zero run":     {{Dir: 0, Ticks: 0}},
		"negative run": {{Dir: 0, Ticks: -1}},
		"wrong total":  {{Dir: 0, Ticks: 9}},
		"overflow":     {{Dir: 0, Ticks: 1}, {Dir: 1, Ticks: math.MaxInt}},
	} {
		_, err := Replay(1, moves, nil, 10)
		assert.ErrorIs(t, err, ErrReplay, name)
	}
	for _, ticks := range []int{-1, 0, MaxTicks + 1} {
		_, err := Replay(1, []Move{{Ticks: ticks}}, nil, ticks)
		assert.ErrorIs(t, err, ErrReplay)
	}
	for _, picks := range [][]int{nil, {-1}, {3}, {0, 1}, make([]int, MaxPicks+1)} {
		_, err := Replay(1, []Move{{Ticks: MaxTicks}}, picks, MaxTicks)
		assert.ErrorIs(t, err, ErrReplay)
	}
}

func TestReplayRequiresCardChoiceBeforeAdvancing(t *testing.T) {
	g := New(1)
	for !g.Pending() && !g.Over {
		g.Step(0)
	}
	require.True(t, g.Pending())
	assert.False(t, g.Step(0))
	assert.False(t, g.Choose(3))
	assert.True(t, g.Choose(0))
	assert.True(t, g.Step(0))
}

func TestSurvivorMaxLevelCardsAndTerminalTick(t *testing.T) {
	// Seed 2 rolls Vital first, then wraps to Blades if Vital is maxed.
	g := New(2)
	g.WeaponLevels[CardBlades] = 5
	g.PassiveLevels[CardVital-CardHaste] = 5
	g.XP = g.XPNext
	require.True(t, g.Step(0))
	require.True(t, g.Pending())
	cards := g.Offer()
	assert.NotContains(t, cards, CardBlades)
	assert.NotContains(t, cards, CardVital)
	require.True(t, g.Choose(0))

	g.Tick = MaxTicks - 1
	g.XP = g.XPNext
	require.True(t, g.Step(0))
	assert.True(t, g.Won)
	assert.False(t, g.Pending())
	assert.False(t, g.Choose(0))
	assert.False(t, g.Step(0))
}
