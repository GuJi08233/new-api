package tetris

import (
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenGame struct {
	Name   string   `json:"name"`
	Seed   uint32   `json:"seed"`
	Ticks  int      `json:"ticks"`
	Inputs []int    `json:"inputs"`
	Score  int      `json:"score"`
	Lines  int      `json:"lines"`
	Level  int      `json:"level"`
	Pieces int      `json:"pieces"`
	Over   bool     `json:"over"`
	Board  []string `json:"board"`
}

type goldenRules struct {
	PieceBoxes    []int     `json:"pieceBoxes"`
	SpawnCells    [][]int   `json:"spawnCells"`
	JlstzKicks    [][][]int `json:"jlstzKicks"`
	IKicks        [][][]int `json:"iKicks"`
	Gravity       []int     `json:"gravity"`
	LineScores    []int     `json:"lineScores"`
	LockDelay     int       `json:"lockDelay"`
	MaxLockResets int       `json:"maxLockResets"`
	LinesPerLevel int       `json:"linesPerLevel"`
	PreviewSize   int       `json:"previewSize"`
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

func flattenPairs(pairs [][2]int) []int {
	flat := make([]int, 0, 2*len(pairs))
	for _, pair := range pairs {
		flat = append(flat, pair[0], pair[1])
	}
	return flat
}

func boardRows(g *Game) []string {
	rows := make([]string, 0, Height)
	for _, row := range g.board {
		var builder strings.Builder
		for _, cell := range row {
			builder.WriteByte('0' + cell)
		}
		rows = append(rows, builder.String())
	}
	return rows
}

// golden.json 是浏览器端引擎打出来的整局记录(见 testdata/generate_golden.mjs)：一局消到 150 行、
// 升到 16 级后顶出，一局乱按到中途主动结束，一局是一帧摆好一块的脚本。服务端从同一个种子重放，
// 分数、消行、等级、方块数、帧数和最终盘面都必须与浏览器一致，否则玩家看到的成绩和发下去的奖励就对不上。
func TestReplayMatchesBrowserEngine(t *testing.T) {
	for _, want := range loadGolden(t).Games {
		inputs, err := DecodeInputs(want.Inputs)
		require.NoError(t, err, want.Name)
		game, err := Replay(want.Seed, want.Ticks, inputs)
		require.NoError(t, err, want.Name)

		assert.Equal(t, want.Score, game.Score, want.Name)
		assert.Equal(t, want.Lines, game.Lines, want.Name)
		assert.Equal(t, want.Level, game.Level, want.Name)
		assert.Equal(t, want.Pieces, game.Pieces, want.Name)
		assert.Equal(t, want.Ticks, game.Ticks, want.Name)
		assert.Equal(t, want.Over, game.Over, want.Name)
		assert.Equal(t, want.Board, boardRows(game), want.Name)
	}
}

// 规则表必须与浏览器引擎一字不差。踢墙表里很少用到的位置，整局对照未必覆盖得到。
func TestRuleTablesMatchBrowserEngine(t *testing.T) {
	rules := loadGolden(t).Rules
	assert.Equal(t, pieceBoxes[:], rules.PieceBoxes)
	require.Len(t, rules.SpawnCells, len(spawnCells))
	for piece, cells := range spawnCells {
		assert.Equal(t, flattenPairs(cells[:]), rules.SpawnCells[piece], "spawn cells of piece %d", piece)
	}
	for name, tables := range map[string]struct {
		server  *[4][2][5][2]int
		browser [][][]int
	}{"JLSTZ": {&jlstzKicks, rules.JlstzKicks}, "I": {&iKicks, rules.IKicks}} {
		require.Len(t, tables.browser, 4, name)
		for from := range tables.server {
			require.Len(t, tables.browser[from], 2, name)
			for direction := range tables.server[from] {
				assert.Equal(t, flattenPairs(tables.server[from][direction][:]), tables.browser[from][direction], "%s kicks from %d direction %d", name, from, direction)
			}
		}
	}
	assert.Equal(t, gravityTable[:], rules.Gravity)
	assert.Equal(t, lineScores[:], rules.LineScores)
	assert.Equal(t, lockDelay, rules.LockDelay)
	assert.Equal(t, maxLockResets, rules.MaxLockResets)
	assert.Equal(t, linesPerLevel, rules.LinesPerLevel)
	assert.Equal(t, previewSize, rules.PreviewSize)
}

// 顶出之后再多报帧数、多塞操作都不会改变成绩。
func TestReplayIgnoresInputsAfterTopOut(t *testing.T) {
	topOut := loadGolden(t).Games[0]
	require.True(t, topOut.Over)
	inputs, err := DecodeInputs(topOut.Inputs)
	require.NoError(t, err)

	padded := append(inputs, Input{Tick: topOut.Ticks + 5, Action: ActionHardDrop}, Input{Tick: topOut.Ticks + 6, Action: ActionHold})
	game, err := Replay(topOut.Seed, topOut.Ticks+100, padded)
	require.NoError(t, err)
	assert.Equal(t, topOut.Score, game.Score)
	assert.Equal(t, topOut.Lines, game.Lines)
	assert.Equal(t, topOut.Ticks, game.Ticks)
}

// 速度检查看任意 10 秒内锁定了多少块：golden 里按人的节奏打的两局都在人类极限以内，一帧摆好一块的脚本
// 远远超出。窗口按帧计算，相隔不到 10 秒的两次锁定算在同一个窗口里，恰好相隔 10 秒就不算。
func TestReplayMeasuresPeakSpeed(t *testing.T) {
	for _, want := range loadGolden(t).Games {
		inputs, err := DecodeInputs(want.Inputs)
		require.NoError(t, err, want.Name)
		game, err := Replay(want.Seed, want.Ticks, inputs)
		require.NoError(t, err, want.Name)
		if want.Name == "fast-bot" {
			assert.Greater(t, game.PeakPieces, HumanPieceLimit, want.Name)
		} else {
			assert.LessOrEqual(t, game.PeakPieces, HumanPieceLimit, want.Name)
		}
	}

	for name, c := range map[string]struct {
		secondDrop int
		want       int
	}{
		"within ten seconds": {secondDrop: SpeedWindowTicks - 1, want: 2},
		"ten seconds apart":  {secondDrop: SpeedWindowTicks, want: 1},
	} {
		// 第二块在空盘上靠重力落不到底，只会在硬降的那一帧锁定。
		game, err := Replay(1, c.secondDrop+1, []Input{{Tick: 0, Action: ActionHardDrop}, {Tick: c.secondDrop, Action: ActionHardDrop}})
		require.NoError(t, err, name)
		require.Equal(t, 2, game.Pieces, name)
		assert.Equal(t, c.want, game.PeakPieces, name)
	}
}

// 方块按 7 个一袋发放：每一袋恰好是 7 种方块各一个，任何种子都不会长时间缺某一种。
func TestPiecesComeInSevenBags(t *testing.T) {
	for _, seed := range []uint32{0, 1, 2718281828, math.MaxUint32} {
		game := New(seed)
		sequence := []int{game.piece}
		for len(sequence) < 70 {
			sequence = append(sequence, game.takeNext())
		}
		for start := 0; start < len(sequence); start += 7 {
			seen := map[int]bool{}
			for _, piece := range sequence[start : start+7] {
				seen[piece] = true
			}
			assert.Len(t, seen, 7, "seed %d bag %d", seed, start/7)
		}
	}
}

// 操作记录来自浏览器，结构不对、越界或不是人能按出来的记录一律拒绝，不做部分重放。
func TestReplayRejectsMalformedRecords(t *testing.T) {
	_, err := Replay(1, 10, []Input{{Tick: 0, Action: ActionLeft}, {Tick: 9, Action: ActionHardDrop}})
	require.NoError(t, err)

	burst := make([]Input, 2*10+9)
	for i := range burst {
		burst[i] = Input{Tick: 0, Action: ActionLeft}
	}
	cases := map[string]struct {
		ticks  int
		inputs []Input
	}{
		"no ticks":               {ticks: 0},
		"longer than an hour":    {ticks: MaxTicks + 1},
		"input on unplayed tick": {ticks: 10, inputs: []Input{{Tick: 10, Action: ActionLeft}}},
		"inputs out of order":    {ticks: 10, inputs: []Input{{Tick: 5, Action: ActionLeft}, {Tick: 4, Action: ActionLeft}}},
		"unknown action zero":    {ticks: 10, inputs: []Input{{Tick: 1, Action: 0}}},
		"unknown action eight":   {ticks: 10, inputs: []Input{{Tick: 1, Action: ActionHold + 1}}},
		"too many inputs":        {ticks: 10, inputs: burst},
	}
	for name, c := range cases {
		_, err := Replay(1, c.ticks, c.inputs)
		assert.ErrorIs(t, err, ErrInvalidReplay, name)
	}

	for name, encoded := range map[string][]int{
		"odd length":             {0, 1, 3},
		"negative delta":         {-1, 1},
		"beyond an hour of play": {MaxTicks, 1, 1, 1},
	} {
		_, err := DecodeInputs(encoded)
		assert.ErrorIs(t, err, ErrInvalidReplay, name)
	}
}

// 落地锁定计时与贴地移动重置：
// 1. 方块落地后在 lockDelay 帧内不会锁定，满 lockDelay 帧时锁定。
// 2. 落地期间左右移动或旋转成功会重置锁定计时，延缓判定，但同一高度最多重置 maxLockResets 次，防止无限拖延。
// 3. 降到更低的行（包含向下踢墙）会清空 lockResets 与 lockTimer。
func TestLockDelayAndMoveReset(t *testing.T) {
	// 1. 纯等待落地锁定：把出生方块软降到底后，经过 lockDelay-1 帧仍未锁定，第 lockDelay 帧锁定。
	g := New(42)
	for g.fits(g.x, g.y+1, g.rotation) {
		g.Tick([]Action{ActionSoftDrop})
	}
	// 最后一次软降落地时，那一帧末尾已经将 lockTimer 递增为 1。
	require.Equal(t, 1, g.lockTimer)
	require.Equal(t, 0, g.Pieces)
	for i := 0; i < lockDelay-2; i++ {
		g.Tick(nil)
		assert.Equal(t, 0, g.Pieces, "should not lock before lockDelay tick %d", i)
	}
	g.Tick(nil)
	assert.Equal(t, 1, g.Pieces, "should lock exactly at lockDelay")

	// 2. 落地后左右来回操作会延缓锁定，直到达到 maxLockResets 上限。
	g2 := New(42)
	for g2.fits(g2.x, g2.y+1, g2.rotation) {
		g2.Tick([]Action{ActionSoftDrop})
	}
	require.Equal(t, 1, g2.lockTimer)
	for reset := 0; reset < maxLockResets; reset++ {
		for i := 0; i < lockDelay-2; i++ {
			g2.Tick(nil)
		}
		dir := ActionLeft
		if reset%2 == 1 {
			dir = ActionRight
		}
		g2.Tick([]Action{dir})
		assert.Equal(t, 0, g2.Pieces, "move reset #%d should delay lock", reset+1)
		assert.Equal(t, reset+1, g2.lockResets)
		assert.Equal(t, 1, g2.lockTimer)
	}
	// 用完 maxLockResets 次后，即使继续左右移动也不会再重置 lockTimer，满 lockDelay 帧后照常锁定。
	for i := 0; i < lockDelay-1; i++ {
		dir := ActionLeft
		if i%2 == 1 {
			dir = ActionRight
		}
		g2.Tick([]Action{dir})
	}
	assert.Equal(t, 1, g2.Pieces, "piece must lock once maxLockResets is exhausted")
}
