// Package klotski 是游戏中心三国华容道(4×5 曹操华容道)的规则引擎。
//
// 棋盘宽 4 格、高 5 格，共 10 枚棋子(占 18 格，留 2 个空格)：
//   - 0 号：曹操(2×2)，目标滑到底部正中 (x=1, y=3) 逃出华容道；
//   - 1 号：关羽(2×1)；
//   - 2~5 号：张飞、赵云、马超、黄忠(各 1×2)；
//   - 6~9 号：四名小卒(各 1×1)。
//
// 按难度提供三局经典名阵：1 将拥曹营、2 指挥若定、3 横刀立马。
// 每一步编码为两个字符：<棋子编号 '0'..'9'><方向 'U'|'D'|'L'|'R'>，表示该棋子向指定方向滑动 1 格。
// 浏览器在本地畅玩并记录每一步，通关后一次性上传步骤串，服务端从开局阵型确定性重放校验。
package klotski

import (
	"errors"
	"slices"
)

const (
	Width      = 4
	Height     = 5
	PieceCount = 10

	// GoalX 与 GoalY 是曹操(0 号 2×2 棋子)左上角到达底部出口时的坐标。
	GoalX = 1
	GoalY = 3

	// MaxMoves 是单局允许上传的最大步数(每步 2 个字符，即最多 4000 字符)。
	MaxMoves = 2000
	// MaxMovesPerSecond 限制步数速率，超过人类手速极限的提交拒绝结算。
	MaxMovesPerSecond = 15
)

var (
	ErrInvalidDifficulty = errors.New("invalid klotski difficulty")
	ErrInvalidMove       = errors.New("invalid klotski move")
)

// Piece 表示棋盘上的一枚棋子。
type Piece struct {
	Id   int    `json:"id"`
	Role string `json:"role"` // "cao" | "guan" | "general" | "soldier"
	Name string `json:"name"`
	X    int    `json:"x"`
	Y    int    `json:"y"`
	W    int    `json:"w"`
	H    int    `json:"h"`
}

// Level 描述一个难度的经典阵型信息。
type Level struct {
	Difficulty int    `json:"difficulty"`
	Key        string `json:"key"`
	Name       string `json:"name"`
	Par        int    `json:"par"` // 单格滑动(step)下的最优参考步数
}

// Levels 是三个难度对应的经典名阵，按难度递增排列。
var Levels = []Level{
	{Difficulty: 1, Key: "jiangyong", Name: "将拥曹营", Par: 90},
	{Difficulty: 2, Key: "zhihui", Name: "指挥若定", Par: 100},
	{Difficulty: 3, Key: "hengdao", Name: "横刀立马", Par: 116},
}

// LevelOf 返回指定难度的配置。
func LevelOf(difficulty int) (Level, bool) {
	for _, level := range Levels {
		if level.Difficulty == difficulty {
			return level, true
		}
	}
	return Level{}, false
}

// Game 是一局华容道的开局状态(可序列化存入 session.State)。
type Game struct {
	Difficulty int     `json:"difficulty"`
	Formation  string  `json:"formation"`
	Par        int     `json:"par"`
	Pieces     []Piece `json:"pieces"`
}

func basePieces(coords [PieceCount][2]int) []Piece {
	specs := [PieceCount]struct {
		role string
		name string
		w, h int
	}{
		{"cao", "曹操", 2, 2},
		{"guan", "关羽", 2, 1},
		{"general", "张飞", 1, 2},
		{"general", "赵云", 1, 2},
		{"general", "马超", 1, 2},
		{"general", "黄忠", 1, 2},
		{"soldier", "卒", 1, 1},
		{"soldier", "卒", 1, 1},
		{"soldier", "卒", 1, 1},
		{"soldier", "卒", 1, 1},
	}
	pieces := make([]Piece, PieceCount)
	for i, s := range specs {
		pieces[i] = Piece{
			Id:   i,
			Role: s.role,
			Name: s.name,
			X:    coords[i][0],
			Y:    coords[i][1],
			W:    s.w,
			H:    s.h,
		}
	}
	return pieces
}

var formationCoords = map[int][PieceCount][2]int{
	// 1: 将拥曹营 (经典名阵)
	1: {
		{1, 0}, // 0 曹操 2x2
		{1, 4}, // 1 关羽 2x1
		{0, 1}, // 2 张飞 1x2
		{3, 1}, // 3 赵云 1x2
		{1, 2}, // 4 马超 1x2
		{2, 2}, // 5 黄忠 1x2
		{0, 3}, // 6 卒
		{3, 3}, // 7 卒
		{0, 4}, // 8 卒
		{3, 4}, // 9 卒
	},
	// 2: 指挥若定 (经典名阵)
	2: {
		{1, 0}, // 0 曹操 2x2
		{1, 2}, // 1 关羽 2x1
		{0, 0}, // 2 张飞 1x2
		{3, 0}, // 3 赵云 1x2
		{0, 3}, // 4 马超 1x2
		{3, 3}, // 5 黄忠 1x2
		{0, 2}, // 6 卒
		{3, 2}, // 7 卒
		{1, 3}, // 8 卒
		{2, 3}, // 9 卒
	},
	// 3: 横刀立马 (最负盛名的经典名阵)
	3: {
		{1, 0}, // 0 曹操 2x2
		{1, 2}, // 1 关羽 2x1
		{0, 0}, // 2 张飞 1x2
		{3, 0}, // 3 赵云 1x2
		{0, 2}, // 4 马超 1x2
		{3, 2}, // 5 黄忠 1x2
		{1, 3}, // 6 卒
		{2, 3}, // 7 卒
		{0, 4}, // 8 卒
		{3, 4}, // 9 卒
	},
}

// New 根据难度构造一局新的华容道。
func New(difficulty int, _ uint64) (*Game, error) {
	level, ok := LevelOf(difficulty)
	if !ok {
		return nil, ErrInvalidDifficulty
	}
	coords := formationCoords[difficulty]
	return &Game{
		Difficulty: level.Difficulty,
		Formation:  level.Key,
		Par:        level.Par,
		Pieces:     basePieces(coords),
	}, nil
}

// ClonePieces 返回棋子列表的深拷贝。
func ClonePieces(pieces []Piece) []Piece {
	return slices.Clone(pieces)
}

// BuildGrid 返回 4×5 棋盘的占位表：空格为 -1，其余为棋子编号 0..9。
// 若发现棋子越界或重叠，返回 false。
func BuildGrid(pieces []Piece) ([Height][Width]int, bool) {
	var grid [Height][Width]int
	for y := range Height {
		for x := range Width {
			grid[y][x] = -1
		}
	}
	for _, p := range pieces {
		if p.Id < 0 || p.Id >= PieceCount || p.W <= 0 || p.H <= 0 {
			return grid, false
		}
		if p.X < 0 || p.Y < 0 || p.X+p.W > Width || p.Y+p.H > Height {
			return grid, false
		}
		for dy := range p.H {
			for dx := range p.W {
				if grid[p.Y+dy][p.X+dx] != -1 {
					return grid, false
				}
				grid[p.Y+dy][p.X+dx] = p.Id
			}
		}
	}
	return grid, true
}

// Solved 判断曹操(0 号棋子)是否已到达底部出口 (1, 3)。
func Solved(pieces []Piece) bool {
	if len(pieces) == 0 {
		return false
	}
	cao := pieces[0]
	return cao.Id == 0 && cao.X == GoalX && cao.Y == GoalY
}

// Step 尝试把 id 号棋子向 dir('U'/'D'/'L'/'R') 滑动 1 格，原地更新 pieces 和 grid。
func Step(pieces []Piece, grid *[Height][Width]int, id int, dir byte) error {
	if id < 0 || id >= len(pieces) {
		return ErrInvalidMove
	}
	dx, dy := 0, 0
	switch dir {
	case 'U':
		dy = -1
	case 'D':
		dy = 1
	case 'L':
		dx = -1
	case 'R':
		dx = 1
	default:
		return ErrInvalidMove
	}
	p := &pieces[id]
	nx, ny := p.X+dx, p.Y+dy
	if nx < 0 || ny < 0 || nx+p.W > Width || ny+p.H > Height {
		return ErrInvalidMove
	}
	for oy := range p.H {
		for ox := range p.W {
			cell := grid[ny+oy][nx+ox]
			if cell != -1 && cell != id {
				return ErrInvalidMove
			}
		}
	}
	for oy := range p.H {
		for ox := range p.W {
			grid[p.Y+oy][p.X+ox] = -1
		}
	}
	p.X = nx
	p.Y = ny
	for oy := range p.H {
		for ox := range p.W {
			grid[p.Y+oy][p.X+ox] = id
		}
	}
	return nil
}

// MoveCount 返回合法编码步骤串对应的步数；若长度为奇数或超出上限则返回 -1。
func MoveCount(moves string) int {
	if len(moves)%2 != 0 || len(moves)/2 > MaxMoves {
		return -1
	}
	return len(moves) / 2
}

// Replay 从当前开局阵型重放步骤串 moves("<id><dir>..."), 返回终局棋子状态。
// 任意一步非法(越界、撞子、格式错误、超出步数上限)立即返回 ErrInvalidMove。
func (g *Game) Replay(moves string) ([]Piece, error) {
	if len(moves) == 0 || len(moves)%2 != 0 || len(moves)/2 > MaxMoves {
		return nil, ErrInvalidMove
	}
	pieces := ClonePieces(g.Pieces)
	grid, ok := BuildGrid(pieces)
	if !ok {
		return nil, ErrInvalidMove
	}
	for i := 0; i < len(moves); i += 2 {
		ch := moves[i]
		if ch < '0' || ch > '9' {
			return nil, ErrInvalidMove
		}
		if err := Step(pieces, &grid, int(ch-'0'), moves[i+1]); err != nil {
			return nil, err
		}
	}
	return pieces, nil
}
