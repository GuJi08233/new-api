// Package hex2048 replays the six-direction puzzle played in web/classic/src/pages/Games/hex2048.
package hex2048

import (
	"errors"
	"slices"
)

const (
	Radius = 2
	Cells  = 1 + 3*Radius*(Radius+1)

	MaxMoves          = 50000
	MaxMovesPerSecond = 12
)

// Direction values are part of the replay format. Opposite directions sum to 5.
type Direction int

const (
	UpLeft Direction = iota
	UpRight
	Left
	Right
	DownLeft
	DownRight
)

var ErrInvalidReplay = errors.New("invalid hex2048 replay")

// Indices run left to right within each row, from the top row down.
// At fixed q, q+r or r this order starts at the up-left, up-right or left edge.
var lines = buildLines()

func buildLines() [6][2*Radius + 1][]int {
	var result [6][2*Radius + 1][]int
	index := 0
	for r := -Radius; r <= Radius; r++ {
		for q := max(-Radius, -Radius-r); q <= min(Radius, Radius-r); q++ {
			for dir, axis := range [...]int{q, q + r, r} {
				line := &result[dir][axis+Radius]
				*line = append(*line, index)
			}
			index++
		}
	}
	for dir := UpLeft; dir <= Left; dir++ {
		for i, line := range result[dir] {
			back := slices.Clone(line)
			slices.Reverse(back)
			result[5-dir][i] = back
		}
	}
	return result
}

type Game struct {
	Board [Cells]int // zero is empty
	Score int
	Moves int // effective moves only
	Over  bool
	rng   uint32
}

func New(seed uint32) *Game {
	g := &Game{rng: seed}
	g.spawn()
	g.spawn()
	return g
}

// Mulberry32, with the same unsigned wraparound as the browser's Math.imul.
func (g *Game) random() uint32 {
	g.rng += 0x6D2B79F5
	t := g.rng
	t = (t ^ (t >> 15)) * (t | 1)
	t ^= t + (t^(t>>7))*(t|61)
	return t ^ (t >> 14)
}

func (g *Game) spawn() {
	var empty [Cells]int
	n := 0
	for i, tile := range g.Board {
		if tile == 0 {
			empty[n] = i
			n++
		}
	}
	// A slide that changed the board always leaves at least one free cell.
	index := empty[g.random()%uint32(n)]
	g.Board[index] = 2
	if g.random()%10 == 0 {
		g.Board[index] = 4
	}
}

func (g *Game) Move(dir Direction) bool {
	if g.Over || g.Moves >= MaxMoves || dir < UpLeft || dir > DownRight {
		return false
	}
	var next [Cells]int
	gained := 0
	for _, line := range lines[dir] {
		// Only the last unmerged output tile can match the next input.
		target, pending := 0, 0
		for _, index := range line {
			value := g.Board[index]
			if value == 0 {
				continue
			}
			if pending == value {
				next[line[target-1]] = value * 2
				gained += value * 2
				pending = 0
				continue
			}
			next[line[target]] = value
			pending = value
			target++
		}
	}
	if g.Board == next {
		return false
	}
	g.Board = next
	g.Score += gained
	g.Moves++
	g.spawn()
	g.Over = !g.canMove()
	return true
}

func (g *Game) canMove() bool {
	if slices.Contains(g.Board[:], 0) {
		return true
	}
	for _, axis := range lines[:3] {
		for _, line := range axis {
			for i := 1; i < len(line); i++ {
				if g.Board[line[i-1]] == g.Board[line[i]] {
					return true
				}
			}
		}
	}
	return false
}

func (g *Game) MaxTile() int {
	return slices.Max(g.Board[:])
}

// Replay accepts one ASCII digit per direction. Ineffective swipes consume
// neither randomness nor play time. A finished game has no further inputs.
func Replay(seed uint32, moves string) (*Game, error) {
	if len(moves) > MaxMoves {
		return nil, ErrInvalidReplay
	}
	g := New(seed)
	for i := 0; i < len(moves); i++ {
		if g.Over || moves[i] < '0' || moves[i] > '5' {
			return nil, ErrInvalidReplay
		}
		g.Move(Direction(moves[i] - '0'))
	}
	return g, nil
}
