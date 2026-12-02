// Package sokoban 生成每日推箱子关卡，并重放玩家走法。关卡由已完成局面反向拉箱生成，因此一定可解。
package sokoban

import (
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"math/rand/v2"
	"slices"
	"time"
)

const MaxMoves = 4096
const MaxMovesPerSecond = 12

var ErrMove = errors.New("invalid sokoban move")

type Game struct {
	Day    string `json:"day"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
	Walls  []int  `json:"walls"`
	Goals  []int  `json:"goals"`
	Boxes  []int  `json:"boxes"`
	Player int    `json:"player"`
	Pushes int    `json:"pushes"`
	// 生成时的可解证据，不序列化到对局或浏览器；测试用正向规则验证。
	solution string
}

type sokobanTemplate struct {
	walls          []int
	goals          []int
	player         int
	fallbackBoxes  []int
	fallbackPlayer int
	fallbackMove   byte
}

var sokobanTemplates = []sokobanTemplate{
	{walls: []int{27, 28}, goals: []int{18, 21, 43}, player: 35, fallbackBoxes: []int{26, 21, 43}, fallbackPlayer: 34, fallbackMove: 'U'},
	{walls: []int{34, 37}, goals: []int{18, 21, 43}, player: 35, fallbackBoxes: []int{19, 21, 43}, fallbackPlayer: 20, fallbackMove: 'L'},
	{walls: []int{19, 27, 38}, goals: []int{10, 29, 43}, player: 28, fallbackBoxes: []int{11, 29, 43}, fallbackPlayer: 12, fallbackMove: 'L'},
	{walls: []int{12, 20, 35, 36}, goals: []int{18, 29, 42}, player: 27, fallbackBoxes: []int{26, 29, 42}, fallbackPlayer: 34, fallbackMove: 'U'},
	{walls: []int{18, 28, 35, 45}, goals: []int{11, 26, 44}, player: 27, fallbackBoxes: []int{19, 26, 44}, fallbackPlayer: 27, fallbackMove: 'U'},
	{walls: []int{26, 27, 37}, goals: []int{10, 30, 44}, player: 28, fallbackBoxes: []int{11, 30, 44}, fallbackPlayer: 12, fallbackMove: 'L'},
	{walls: []int{20, 28, 42, 43}, goals: []int{18, 22, 45}, player: 29, fallbackBoxes: []int{26, 22, 45}, fallbackPlayer: 34, fallbackMove: 'U'},
	{walls: []int{11, 34, 44}, goals: []int{18, 29, 42}, player: 27, fallbackBoxes: []int{19, 29, 42}, fallbackPlayer: 20, fallbackMove: 'L'},
}

func oppositeDirection(direction byte) byte {
	switch direction {
	case 'U':
		return 'D'
	case 'D':
		return 'U'
	case 'L':
		return 'R'
	case 'R':
		return 'L'
	}
	return 0
}

func New(day string) (*Game, error) {
	if _, err := time.Parse("2006-01-02", day); err != nil {
		return nil, err
	}
	hash := sha256.Sum256([]byte("new-api/sokoban/v1/" + day))
	rng := rand.New(rand.NewPCG(binary.BigEndian.Uint64(hash[:8]), binary.BigEndian.Uint64(hash[8:16])))
	tmpl := sokobanTemplates[int(hash[16])%len(sokobanTemplates)]
	g := &Game{
		Day:    day,
		Width:  8,
		Height: 8,
		Goals:  slices.Clone(tmpl.goals),
		Boxes:  slices.Clone(tmpl.goals),
		Player: tmpl.player,
	}
	for row := 0; row < 8; row++ {
		for col := 0; col < 8; col++ {
			if row == 0 || row == 7 || col == 0 || col == 7 {
				g.Walls = append(g.Walls, row*8+col)
			}
		}
	}
	// 8 种可反向拉出的迷宫通道模板，保证目标与备用局面都在连通内部地面上。
	g.Walls = append(g.Walls, tmpl.walls...)
	var reverse []byte
	for range 700 {
		direction := "UDLR"[rng.IntN(4)]
		next, ok := g.step(g.Player, direction)
		if !ok || !g.floor(next) || slices.Contains(g.Boxes, next) {
			continue
		}
		if back, ok := g.step(g.Player, oppositeDirection(direction)); ok {
			if index := slices.Index(g.Boxes, back); index >= 0 {
				g.Boxes[index] = g.Player
			}
		}
		g.Player = next
		reverse = append(reverse, oppositeDirection(direction))
	}
	if g.Solved() {
		// 每个模板自带固定的 1 步可解备用局面，保证不会发出已经完成的关卡。
		g.Boxes = slices.Clone(tmpl.fallbackBoxes)
		g.Player = tmpl.fallbackPlayer
		reverse = []byte{tmpl.fallbackMove}
	}
	slices.Reverse(reverse)
	g.solution = string(reverse)
	return g, nil
}

func (g *Game) delta(direction byte) int {
	switch direction {
	case 'U':
		return -g.Width
	case 'D':
		return g.Width
	case 'L':
		return -1
	case 'R':
		return 1
	}
	return 0
}

func (g *Game) step(pos int, direction byte) (int, bool) {
	delta := g.delta(direction)
	next := pos + delta
	if delta == 0 || next < 0 || next >= g.Width*g.Height {
		return 0, false
	}
	if (delta == 1 || delta == -1) && next/g.Width != pos/g.Width {
		return 0, false
	}
	return next, true
}

func (g *Game) floor(position int) bool {
	return position >= 0 && position < g.Width*g.Height && !slices.Contains(g.Walls, position)
}

func (g *Game) Move(direction byte) error {
	delta := g.delta(direction)
	next := g.Player + delta
	if delta == 0 || !g.floor(next) || (delta == 1 || delta == -1) && next/g.Width != g.Player/g.Width {
		return ErrMove
	}
	if index := slices.Index(g.Boxes, next); index >= 0 {
		after := next + delta
		if !g.floor(after) || slices.Contains(g.Boxes, after) || (delta == 1 || delta == -1) && after/g.Width != next/g.Width {
			return ErrMove
		}
		g.Boxes[index] = after
		g.Pushes++
	}
	g.Player = next
	return nil
}

func (g *Game) Solved() bool {
	if len(g.Boxes) == 0 || len(g.Boxes) != len(g.Goals) {
		return false
	}
	for _, box := range g.Boxes {
		if !slices.Contains(g.Goals, box) {
			return false
		}
	}
	return true
}

func (g *Game) Replay(moves string) (*Game, error) {
	if len(moves) == 0 || len(moves) > MaxMoves {
		return nil, ErrMove
	}
	result := *g
	result.Boxes = slices.Clone(g.Boxes)
	for i := range moves {
		if err := result.Move(moves[i]); err != nil {
			return nil, err
		}
	}
	return &result, nil
}
