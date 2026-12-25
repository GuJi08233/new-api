// Package bubble replays shots on an offset hex grid. A shot is an angle in
// degrees from the right wall's direction (90 = up), negated to swap first.
// Keep all integer operations in sync with Games/bubble/engine.js.
package bubble

import "errors"

const (
	Columns        = 8
	Rows           = 11 // Safe rows. Keep one extra row for the losing shot or push.
	cells          = (Rows + 1) * Columns
	diameter       = 1000
	radius         = diameter / 2
	pitch          = 866
	width          = Columns * diameter
	launchY        = 11200
	MinAngle       = 15
	MaxAngle       = 165
	MaxShots       = 1000
	TicksPerSecond = 240
	minShotTicks   = 48
	MissLimit      = 6
	ClearBonus     = 500
)

var ErrReplay = errors.New("invalid bubble replay")

// round(100 * sin(degrees)). Mirror the first quadrant for all 151 angles.
var sine = [...]int{
	0, 2, 3, 5, 7, 9, 10, 12, 14, 16, 17, 19, 21, 22, 24, 26,
	28, 29, 31, 33, 34, 36, 37, 39, 41, 42, 44, 45, 47, 48, 50, 52,
	53, 54, 56, 57, 59, 60, 62, 63, 64, 66, 67, 68, 69, 71, 72, 73,
	74, 75, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 87, 88, 89,
	90, 91, 91, 92, 93, 93, 94, 95, 95, 96, 96, 97, 97, 97, 98, 98,
	98, 99, 99, 99, 99, 100, 100, 100, 100, 100, 100,
}

type Game struct {
	Board                                [cells]int // 0 empty, 1..6 colors. Short rows leave column 7 empty.
	Offset, Current, Next                int
	Round, Combo, Misses                 int
	Shots, Score, Popped, Dropped, Ticks int
	Over                                 bool
	seed                                 uint32
}

func New(seed uint32) *Game {
	g := &Game{seed: seed}
	g.newRound()
	return g
}

func (g *Game) random(n int) int {
	g.seed = g.seed*1664525 + 1013904223
	return int(g.seed>>8) % n
}

func (g *Game) fillRow(row int) {
	start := row * Columns
	for i := start; i < start+Columns-((row+g.Offset)&1); i++ {
		// Seed small runs so even six-color boards have opening matches.
		if i > start && g.random(4) == 0 {
			g.Board[i] = g.Board[i-1]
		} else {
			g.Board[i] = 1 + g.random(6)
		}
	}
}

func (g *Game) newRound() {
	g.Round++
	g.Offset, g.Misses = 0, 0
	for row := 0; row < min(6, 4+(g.Round-1)/2); row++ {
		g.fillRow(row)
	}
	g.reload()
}

// Keep the preview unless that color disappeared from the board.
func (g *Game) reload() {
	var present [7]bool
	for _, color := range g.Board {
		present[color] = true
	}
	var colors [6]int
	count := 0
	for c := 1; c <= 6; c++ {
		if present[c] {
			colors[count] = c
			count++
		}
	}
	g.Current = g.Next
	if g.Current == 0 || !present[g.Current] {
		g.Current = colors[g.random(count)]
	}
	g.Next = colors[g.random(count)]
}

// Precompute the two possible staggerings. A push flips the top row's
// parity, preserving the horizontal position of every existing bubble.
type hex struct {
	x, y      int
	neighbors []int
}

var grids [2][cells]hex

func init() {
	for offset := range grids {
		for i := 0; i < cells; i++ {
			row, col := i/Columns, i%Columns
			shift := (row + offset) & 1
			if col >= Columns-shift {
				continue
			}
			h := &grids[offset][i]
			h.x, h.y = radius+col*diameter+shift*radius, radius+row*pitch
			for r := max(0, row-1); r <= min(Rows, row+1); r++ {
				for c := max(0, col-1); c <= min(Columns-1-((r+offset)&1), col+1); c++ {
					if r == row && c != col || r != row && (c == col || c == col+2*shift-1) {
						h.neighbors = append(h.neighbors, r*Columns+c)
					}
				}
			}
		}
	}
}

// Stop at first contact (slightly inset for glancing shots). Reflection
// preserves the unused part of a step. Even at 15° y decreases by 26/tick.
func (g *Game) trace(angle int) (cell, ticks int) {
	grid := &grids[g.Offset]
	x, y := width/2, launchY
	a := min(angle, 180-angle)
	dx, dy := sine[90-a], sine[a]
	if angle > 90 {
		dx = -dx
	}
	for y > radius {
		ticks++
		x, y = x+dx, y-dy
		if x < radius {
			x, dx = 2*radius-x, -dx
		} else if x > width-radius {
			x, dx = 2*(width-radius)-x, -dx
		}
		hit := false
		first := max(0, (y-radius-diameter)/pitch) * Columns
		end := min(Rows, (y-radius+diameter)/pitch+1) * Columns
		for i := first; i < end; i++ {
			if g.Board[i] == 0 {
				continue
			}
			ox, oy := x-grid[i].x, y-grid[i].y
			if ox*ox+oy*oy <= 900*900 {
				hit = true
				break
			}
		}
		if hit {
			break
		}
	}
	// Closest free ceiling or anchored cell. Row-major order breaks ties.
	best := width*width + launchY*launchY
	for i, h := range grid {
		if h.x == 0 || g.Board[i] != 0 {
			continue
		}
		ox, oy := x-h.x, y-h.y
		d := ox*ox + oy*oy
		if d >= best {
			continue
		}
		if i < Columns {
			best, cell = d, i
			continue
		}
		for _, n := range h.neighbors {
			if g.Board[n] != 0 {
				best, cell = d, i
				break
			}
		}
	}
	return cell, max(ticks, minShotTicks)
}

// A single source floods its own color. For island detection, seed every
// occupied ceiling cell and traverse all colors.
func (g *Game) flood(start int) (seen [cells]bool, count int) {
	var queue [cells]int
	color := 0
	if start >= 0 {
		color = g.Board[start]
		queue[0], seen[start], count = start, true, 1
	} else {
		for i := 0; i < Columns; i++ {
			if g.Board[i] != 0 {
				queue[count], seen[i] = i, true
				count++
			}
		}
	}
	for head := 0; head < count; head++ {
		for _, n := range grids[g.Offset][queue[head]].neighbors {
			if !seen[n] && g.Board[n] != 0 && (color == 0 || g.Board[n] == color) {
				queue[count], seen[n] = n, true
				count++
			}
		}
	}
	return seen, count
}

func (g *Game) Shoot(shot int) error {
	if g.Over || shot < -MaxAngle || shot > MaxAngle || (shot > -MinAngle && shot < MinAngle) {
		return ErrReplay
	}
	if shot < 0 {
		shot = -shot
		g.Current, g.Next = g.Next, g.Current
	}
	cell, ticks := g.trace(shot)
	g.Shots++
	g.Ticks += ticks
	g.Board[cell] = g.Current
	g.Over = g.Shots == MaxShots || cell >= Rows*Columns
	if cell >= Rows*Columns {
		return nil
	}

	group, popped := g.flood(cell)
	if popped >= 3 {
		for i, match := range group {
			if match {
				g.Board[i] = 0
			}
		}
		anchored, left := g.flood(-1)
		dropped := 0
		for i, color := range g.Board {
			if color != 0 && !anchored[i] {
				g.Board[i] = 0
				dropped++
			}
		}
		g.Combo = min(g.Combo+1, 5)
		g.Popped += popped
		g.Dropped += dropped
		g.Score += (10*popped + 20*dropped) * g.Combo
		if left == 0 {
			g.Score += ClearBonus
			g.newRound()
			return nil
		}
	} else {
		g.Combo = 0
		g.Misses++
		if g.Misses == MissLimit {
			g.Misses = 0
			g.Offset ^= 1
			copy(g.Board[Columns:], g.Board[:])
			clear(g.Board[:Columns])
			g.fillRow(0)
			for _, color := range g.Board[Rows*Columns:] {
				if color != 0 {
					g.Over = true
					return nil
				}
			}
		}
	}
	g.reload()
	return nil
}

func Replay(seed uint32, shots []int) (*Game, error) {
	if len(shots) == 0 || len(shots) > MaxShots {
		return nil, ErrReplay
	}
	g := New(seed)
	for _, shot := range shots {
		if err := g.Shoot(shot); err != nil {
			return nil, err
		}
	}
	return g, nil
}
