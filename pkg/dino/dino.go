// Package dino 是游戏中心恐龙快跑的规则引擎。
//
// 逻辑画布 600×200，地面上沿在 y = 172，每秒 60 帧。坐标与速度全部是整数，精度放大 100 倍(1 像素 = 100 单位)。
// 恐龙左沿固定在 x = 56：站立碰撞盒 34×42，下蹲碰撞盒 46×24，底沿紧贴地面；开局静止站立，直到第 0 帧第一次跳跃才起跑。
// 在地上按跳以 -1260 单位/帧起跳，空中每帧重力加 68 单位，按住下蹲触发快速下落(每帧加 220 单位)，最大下落速度 1600 单位；
// 落地后按住下蹲可低身躲避中空翼龙。跑动速度从 520 单位/帧随帧数平滑加快到 1160 单位/帧，成绩为累计跑动距离除以 5000。
// 前 15 秒(900 帧)只出现仙人掌，之后加入低/中/高三档翼龙。
//
// 玩家在浏览器里玩的是同一套规则的 JavaScript 版本(web/classic/src/pages/Games/dino/engine.js)。开局时服务端给出
// 随机种子，浏览器按帧记下每次按键状态变化，结束时整份上传；服务端用这里的引擎从同一个种子重放整局，成绩和奖励都以重放为准。
// 引擎只用整数运算，随机数是 mulberry32，两种语言逐位一致。
package dino

import "errors"

const (
	TicksPerSecond = 60
	// MaxTicks 是一局的游戏内时长上限(1 小时)，同时限定服务端重放一局的开销。
	MaxTicks = 60 * 60 * TicksPerSecond

	Scale        = 100
	ScreenWidth  = 600
	ScreenHeight = 200
	GroundY      = 172

	DinoX          = 56
	DinoWidth      = 34
	DinoHeight     = 42
	DinoDuckWidth  = 46
	DinoDuckHeight = 24

	Gravity         = 68    // 单位/帧²
	FastFallGravity = 220   // 空中按住下蹲时的快速下落加速度，单位/帧²
	JumpVelocity    = -1260 // 单位/帧
	MaxFallSpeed    = 1600  // 单位/帧

	BaseSpeed        = 520  // 初始速度，单位/帧
	MaxSpeed         = 1160 // 最高速度，单位/帧
	SpeedStepTicks   = 15   // 每 15 帧速度 +1 单位/帧
	ScoreDistanceDiv = 5000 // 每跑 5000 单位(50 像素)得 1 分

	FirstObstacleX   = 660
	BirdsUnlockTicks = 900 // 15 秒后开始出现翼龙

	// InputMask 位标志。
	InputNone = 0
	InputJump = 1
	InputDuck = 2
	InputBoth = 3

	// ActionWindowTicks 与 HumanPressLimit 划出人类操作极限：任意 1 秒内按键按下超过 12 次判定为脚本。
	ActionWindowTicks = TicksPerSecond
	HumanPressLimit   = 12
)

var ErrInvalidReplay = errors.New("invalid dino replay")

type obstacleSpec struct {
	Width  int
	Height int
	Y      int // 像素坐标，上沿
}

// obstacleSpecs 定义 7 种障碍物：0~3 为仙人掌，4~6 为低/中/高三档翼龙。
var obstacleSpecs = [7]obstacleSpec{
	{Width: 20, Height: 36, Y: GroundY - 36},      // 0: 小单株仙人掌
	{Width: 24, Height: 50, Y: GroundY - 50},      // 1: 高单株仙人掌
	{Width: 40, Height: 38, Y: GroundY - 38},      // 2: 双株仙人掌
	{Width: 54, Height: 42, Y: GroundY - 42},      // 3: 三株仙人掌
	{Width: 38, Height: 24, Y: GroundY - 14 - 24}, // 4: 低空翼龙(必须跳)
	{Width: 38, Height: 24, Y: GroundY - 30 - 24}, // 5: 中空翼龙(可蹲可跳)
	{Width: 38, Height: 24, Y: GroundY - 52 - 24}, // 6: 高空翼龙(可直跑或蹲)
}

// mulberry32 是一个 32 位伪随机数发生器，JavaScript 用 Math.imul 可以得到逐位相同的序列。
type mulberry32 struct {
	state uint32
}

func (r *mulberry32) next() uint32 {
	r.state += 0x6D2B79F5
	t := r.state
	t = (t ^ (t >> 15)) * (t | 1)
	t = (t + (t^(t>>7))*(t|61)) ^ t
	return t ^ (t >> 14)
}

// Obstacle 是场上的一个障碍物：X、Y、Width、Height 单位都是像素 × Scale。
type Obstacle struct {
	Kind   int `json:"kind"`
	X      int `json:"x"`
	Y      int `json:"y"`
	Width  int `json:"width"`
	Height int `json:"height"`
}

// Event 是一次按键状态变化：从 Tick 帧起输入掩码变为 Mask。
type Event struct {
	Tick int
	Mask int
}

// Game 是一局恐龙快跑的完整状态。导出字段只读。
type Game struct {
	rng       mulberry32
	obstacles []Obstacle

	Y        int  // 恐龙上沿(单位)
	VY       int  // 垂直速度(单位/帧，向下为正)
	OnGround bool // 是否站在地面上
	Ducking  bool // 是否处于下蹲姿态

	Speed    int // 当前跑动速度(单位/帧)
	Distance int // 累计跑动距离(单位)
	Score    int // Distance / ScoreDistanceDiv
	Ticks    int // 已推进的帧数，从第一次起跳算起，包括结束那一帧
	Jumps    int // 成功起跳次数
	Over     bool

	// PeakPresses 是任意连续 ActionWindowTicks 帧内按键按下的最多次数，只由 Replay 统计。
	PeakPresses int
}

func New(seed uint32) *Game {
	g := &Game{
		rng:      mulberry32{state: seed},
		Y:        (GroundY - DinoHeight) * Scale,
		OnGround: true,
		Speed:    BaseSpeed,
	}
	g.addObstacle(FirstObstacleX * Scale)
	return g
}

func (g *Game) addObstacle(x int) {
	var kind int
	if g.Ticks < BirdsUnlockTicks {
		kind = int(g.rng.next() % 4)
	} else {
		if g.rng.next()%10 < 7 {
			kind = int(g.rng.next() % 4)
		} else {
			kind = 4 + int(g.rng.next()%3)
		}
	}
	spec := obstacleSpecs[kind]
	g.obstacles = append(g.obstacles, Obstacle{
		Kind:   kind,
		X:      x,
		Y:      spec.Y * Scale,
		Width:  spec.Width * Scale,
		Height: spec.Height * Scale,
	})
}

func (g *Game) nextGapPixels() int {
	minGap := 210 + (g.Speed-BaseSpeed)/4
	return minGap + int(g.rng.next()%151)
}

// Tick 推进一帧，mask 为本帧的按键掩码(InputJump | InputDuck)。
// 第 0 帧必须按下跳跃才会起跑；之后每帧依次更新速度、恐龙运动与姿态、障碍物移动与生成、计分、碰撞。
func (g *Game) Tick(mask int) {
	jump := (mask & InputJump) != 0
	duck := (mask & InputDuck) != 0
	if g.Over || (g.Ticks == 0 && !jump) {
		return
	}
	g.Ticks++
	g.Speed = min(BaseSpeed+g.Ticks/SpeedStepTicks, MaxSpeed)

	if g.OnGround {
		if duck {
			g.Ducking = true
			g.Y = (GroundY - DinoDuckHeight) * Scale
			g.VY = 0
		} else if jump {
			g.Ducking = false
			g.OnGround = false
			g.Y = (GroundY - DinoHeight) * Scale
			g.VY = JumpVelocity
			g.Jumps++
		} else {
			g.Ducking = false
			g.Y = (GroundY - DinoHeight) * Scale
			g.VY = 0
		}
	}

	if !g.OnGround {
		grav := Gravity
		if duck {
			grav = FastFallGravity
		}
		g.VY = min(g.VY+grav, MaxFallSpeed)
		g.Y += g.VY
		standY := (GroundY - DinoHeight) * Scale
		if g.Y >= standY {
			g.OnGround = true
			g.VY = 0
			if duck {
				g.Ducking = true
				g.Y = (GroundY - DinoDuckHeight) * Scale
			} else {
				g.Ducking = false
				g.Y = standY
			}
		}
	}

	g.Distance += g.Speed
	g.Score = g.Distance / ScoreDistanceDiv

	for i := range g.obstacles {
		g.obstacles[i].X -= g.Speed
	}
	for len(g.obstacles) > 0 && g.obstacles[0].X+g.obstacles[0].Width < 0 {
		g.obstacles = g.obstacles[1:]
	}
	if last := g.obstacles[len(g.obstacles)-1]; last.X < ScreenWidth*Scale {
		gap := g.nextGapPixels()
		g.addObstacle(last.X + last.Width + gap*Scale)
	}

	dinoW := DinoWidth * Scale
	dinoH := DinoHeight * Scale
	if g.Ducking {
		dinoW = DinoDuckWidth * Scale
		dinoH = DinoDuckHeight * Scale
	}
	dinoLeft := DinoX * Scale
	dinoRight := dinoLeft + dinoW
	dinoTop := g.Y
	dinoBottom := g.Y + dinoH

	for _, obs := range g.obstacles {
		if dinoLeft < obs.X+obs.Width && dinoRight > obs.X && dinoTop < obs.Y+obs.Height && dinoBottom > obs.Y {
			g.Over = true
			return
		}
	}
}

// DecodeEvents 解析浏览器上传的扁平事件数组 [delta0, mask0, delta1, mask1, ...]。
// 每个 delta 是距上一次事件的帧数，第一次从第 0 帧算起。
func DecodeEvents(encoded []int) ([]Event, error) {
	if len(encoded)%2 != 0 {
		return nil, ErrInvalidReplay
	}
	events := make([]Event, 0, len(encoded)/2)
	tick := 0
	for i := 0; i < len(encoded); i += 2 {
		delta := encoded[i]
		mask := encoded[i+1]
		if delta < 0 || delta > MaxTicks || mask < InputNone || mask > InputBoth {
			return nil, ErrInvalidReplay
		}
		tick += delta
		if tick > MaxTicks {
			return nil, ErrInvalidReplay
		}
		events = append(events, Event{Tick: tick, Mask: mask})
	}
	return events, nil
}

// Replay 从种子开始重放一局。ticks 是浏览器推进过的帧数(从第一次起跳算起)，events 按帧号严格递增；
// 推进过帧的一局第 0 帧一定按下了跳跃。撞上之后，之后的帧和事件不再生效。
// 重放时统计 PeakPresses，由调用方与 HumanPressLimit 比较，判断是否为脚本。
func Replay(seed uint32, ticks int, events []Event) (*Game, error) {
	if ticks < 0 || ticks > MaxTicks || len(events) > ticks {
		return nil, ErrInvalidReplay
	}
	if ticks == 0 {
		if len(events) != 0 {
			return nil, ErrInvalidReplay
		}
		return New(seed), nil
	}
	if len(events) == 0 || events[0].Tick != 0 || (events[0].Mask&InputJump) == 0 {
		return nil, ErrInvalidReplay
	}
	for i, ev := range events {
		if ev.Tick < 0 || ev.Tick >= ticks || ev.Mask < InputNone || ev.Mask > InputBoth {
			return nil, ErrInvalidReplay
		}
		if i > 0 && ev.Tick <= events[i-1].Tick {
			return nil, ErrInvalidReplay
		}
	}

	g := New(seed)
	next := 0
	mask := InputNone
	var presses []int
	for tick := 0; tick < ticks && !g.Over; tick++ {
		if next < len(events) && events[next].Tick == tick {
			newMask := events[next].Mask
			if (mask&InputJump) == 0 && (newMask&InputJump) != 0 {
				presses = append(presses, tick)
			}
			if (mask&InputDuck) == 0 && (newMask&InputDuck) != 0 {
				presses = append(presses, tick)
			}
			mask = newMask
			next++
		}
		g.Tick(mask)
	}
	g.PeakPresses = peakPresses(presses)
	return g, nil
}

// peakPresses 返回任意连续 ActionWindowTicks 帧内按键按下的最多次数。
func peakPresses(presses []int) int {
	peak, start := 0, 0
	for end, tick := range presses {
		for presses[start] <= tick-ActionWindowTicks {
			start++
		}
		peak = max(peak, end-start+1)
	}
	return peak
}
