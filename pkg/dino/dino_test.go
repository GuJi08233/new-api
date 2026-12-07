package dino

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenGame struct {
	Name      string     `json:"name"`
	Seed      uint32     `json:"seed"`
	Ticks     int        `json:"ticks"`
	Events    []int      `json:"events"`
	Score     int        `json:"score"`
	Distance  int        `json:"distance"`
	Speed     int        `json:"speed"`
	Jumps     int        `json:"jumps"`
	Over      bool       `json:"over"`
	Y         int        `json:"y"`
	VY        int        `json:"vy"`
	OnGround  bool       `json:"onGround"`
	Ducking   bool       `json:"ducking"`
	Obstacles []Obstacle `json:"obstacles"`
}

type goldenRules struct {
	TicksPerSecond    int `json:"ticksPerSecond"`
	MaxTicks          int `json:"maxTicks"`
	Scale             int `json:"scale"`
	ScreenWidth       int `json:"screenWidth"`
	ScreenHeight      int `json:"screenHeight"`
	GroundY           int `json:"groundY"`
	DinoX             int `json:"dinoX"`
	DinoWidth         int `json:"dinoWidth"`
	DinoHeight        int `json:"dinoHeight"`
	DinoDuckWidth     int `json:"dinoDuckWidth"`
	DinoDuckHeight    int `json:"dinoDuckHeight"`
	Gravity           int `json:"gravity"`
	FastFallGravity   int `json:"fastFallGravity"`
	JumpVelocity      int `json:"jumpVelocity"`
	MaxFallSpeed      int `json:"maxFallSpeed"`
	BaseSpeed         int `json:"baseSpeed"`
	MaxSpeed          int `json:"maxSpeed"`
	SpeedStepTicks    int `json:"speedStepTicks"`
	ScoreDistanceDiv  int `json:"scoreDistanceDiv"`
	FirstObstacleX    int `json:"firstObstacleX"`
	BirdsUnlockTicks  int `json:"birdsUnlockTicks"`
	ActionWindowTicks int `json:"actionWindowTicks"`
	HumanPressLimit   int `json:"humanPressLimit"`
}

type golden struct {
	Rules goldenRules  `json:"rules"`
	Games []goldenGame `json:"games"`
}

func loadGolden(t *testing.T) golden {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("testdata", "golden.json"))
	require.NoError(t, err)
	var record golden
	require.NoError(t, common.Unmarshal(data, &record))
	require.Len(t, record.Games, 3)
	return record
}

func replayGolden(t *testing.T, want goldenGame) *Game {
	t.Helper()
	events, err := DecodeEvents(want.Events)
	require.NoError(t, err, want.Name)
	game, err := Replay(want.Seed, want.Ticks, events)
	require.NoError(t, err, want.Name)
	return game
}

func TestReplayMatchesBrowserEngine(t *testing.T) {
	for _, want := range loadGolden(t).Games {
		game := replayGolden(t, want)

		assert.Equal(t, want.Score, game.Score, want.Name)
		assert.Equal(t, want.Distance, game.Distance, want.Name)
		assert.Equal(t, want.Speed, game.Speed, want.Name)
		assert.Equal(t, want.Ticks, game.Ticks, want.Name)
		assert.Equal(t, want.Jumps, game.Jumps, want.Name)
		assert.Equal(t, want.Over, game.Over, want.Name)
		assert.Equal(t, want.Y, game.Y, want.Name)
		assert.Equal(t, want.VY, game.VY, want.Name)
		assert.Equal(t, want.OnGround, game.OnGround, want.Name)
		assert.Equal(t, want.Ducking, game.Ducking, want.Name)
		assert.Equal(t, want.Obstacles, game.obstacles, want.Name)
	}
}

func TestRulesMatchBrowserEngine(t *testing.T) {
	assert.Equal(t, goldenRules{
		TicksPerSecond:    TicksPerSecond,
		MaxTicks:          MaxTicks,
		Scale:             Scale,
		ScreenWidth:       ScreenWidth,
		ScreenHeight:      ScreenHeight,
		GroundY:           GroundY,
		DinoX:             DinoX,
		DinoWidth:         DinoWidth,
		DinoHeight:        DinoHeight,
		DinoDuckWidth:     DinoDuckWidth,
		DinoDuckHeight:    DinoDuckHeight,
		Gravity:           Gravity,
		FastFallGravity:   FastFallGravity,
		JumpVelocity:      JumpVelocity,
		MaxFallSpeed:      MaxFallSpeed,
		BaseSpeed:         BaseSpeed,
		MaxSpeed:          MaxSpeed,
		SpeedStepTicks:    SpeedStepTicks,
		ScoreDistanceDiv:  ScoreDistanceDiv,
		FirstObstacleX:    FirstObstacleX,
		BirdsUnlockTicks:  BirdsUnlockTicks,
		ActionWindowTicks: ActionWindowTicks,
		HumanPressLimit:   HumanPressLimit,
	}, loadGolden(t).Rules)
}

func TestDinoWaitsForFirstJumpAndFastFalls(t *testing.T) {
	g := New(7)
	for range 20 {
		g.Tick(InputNone)
	}
	assert.Equal(t, 0, g.Ticks)
	assert.True(t, g.OnGround)

	// 第一次起跳：开始推进帧并离地。
	g.Tick(InputJump)
	assert.Equal(t, 1, g.Ticks)
	assert.False(t, g.OnGround)
	assert.Equal(t, 1, g.Jumps)

	// 比较普通下落与按住下蹲的快速下落。
	normal := New(7)
	fast := New(7)
	normal.Tick(InputJump)
	fast.Tick(InputJump)
	for range 5 {
		normal.Tick(InputNone)
		fast.Tick(InputDuck)
	}
	assert.Greater(t, fast.VY, normal.VY, "空中按住下蹲必须加速下落")
	assert.Greater(t, fast.Y, normal.Y)
}

func TestReplayMeasuresPeakPressRate(t *testing.T) {
	for _, want := range loadGolden(t).Games {
		game := replayGolden(t, want)
		if want.Name == "script" {
			assert.Greater(t, game.PeakPresses, HumanPressLimit, want.Name)
		} else {
			assert.LessOrEqual(t, game.PeakPresses, HumanPressLimit, want.Name)
		}
	}

	assert.Equal(t, 0, peakPresses(nil))
	assert.Equal(t, 1, peakPresses([]int{0, 60}))
	assert.Equal(t, 2, peakPresses([]int{0, 59}))
}

func TestReplayRejectsMalformedRecords(t *testing.T) {
	idle, err := Replay(1, 0, nil)
	require.NoError(t, err)
	assert.Equal(t, 0, idle.Score)
	assert.Equal(t, 0, idle.Ticks)

	cases := map[string]struct {
		ticks  int
		events []Event
	}{
		"negative ticks":            {ticks: -1},
		"longer than an hour":       {ticks: MaxTicks + 1},
		"ticks without events":      {ticks: 10},
		"first event after tick 0":  {ticks: 10, events: []Event{{Tick: 1, Mask: InputJump}}},
		"first event without jump":  {ticks: 10, events: []Event{{Tick: 0, Mask: InputDuck}}},
		"event on unplayed tick":    {ticks: 10, events: []Event{{Tick: 0, Mask: InputJump}, {Tick: 10, Mask: InputNone}}},
		"duplicate tick":            {ticks: 10, events: []Event{{Tick: 0, Mask: InputJump}, {Tick: 3, Mask: InputNone}, {Tick: 3, Mask: InputDuck}}},
		"out of order":              {ticks: 10, events: []Event{{Tick: 0, Mask: InputJump}, {Tick: 5, Mask: InputNone}, {Tick: 4, Mask: InputDuck}}},
		"invalid mask":              {ticks: 10, events: []Event{{Tick: 0, Mask: InputJump}, {Tick: 2, Mask: 4}}},
		"events without ticks":      {ticks: 0, events: []Event{{Tick: 0, Mask: InputJump}}},
	}
	for name, c := range cases {
		_, err := Replay(1, c.ticks, c.events)
		assert.ErrorIs(t, err, ErrInvalidReplay, name)
	}

	for name, encoded := range map[string][]int{
		"odd length":     {0},
		"negative delta": {0, InputJump, -1, InputNone},
		"bad mask":       {0, 9},
		"beyond hour":    {MaxTicks + 1, InputJump},
	} {
		_, err := DecodeEvents(encoded)
		assert.ErrorIs(t, err, ErrInvalidReplay, name)
	}
}
