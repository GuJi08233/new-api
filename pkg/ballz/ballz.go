// Package ballz replays volleys using only a 32-bit seed and signed angles.
// Keep the millipixel simulation in sync with Games/ballz/engine.js.
package ballz

import "errors"

const (
	Columns      = 7
	Rows         = 9
	Cell         = 60000
	Width        = Columns * Cell
	Height       = Rows * Cell
	Radius       = 5000
	floorY       = Height - Radius
	orb          = -1
	pickupRadius = 19000

	MaxAngle       = 78 // Signed degrees from vertical, positive to the right.
	MaxTurns       = 200
	TicksPerSecond = 180
	launchGap      = 7
	maxTurnTicks   = 2400
	initialBalls   = 5
)

var ErrReplay = errors.New("invalid ballz replay")

// round(6000 * sin(degrees)), mirrored for cosine. No runtime trigonometry.
var sine = [...]int{
	0, 105, 209, 314, 419, 523, 627, 731, 835, 939,
	1042, 1145, 1247, 1350, 1452, 1553, 1654, 1754, 1854, 1953,
	2052, 2150, 2248, 2344, 2440, 2536, 2630, 2724, 2817, 2909,
	3000, 3090, 3180, 3268, 3355, 3441, 3527, 3611, 3694, 3776,
	3857, 3936, 4015, 4092, 4168, 4243, 4316, 4388, 4459, 4528,
	4596, 4663, 4728, 4792, 4854, 4915, 4974, 5032, 5088, 5143,
	5196, 5248, 5298, 5346, 5393, 5438, 5481, 5523, 5563, 5601,
	5638, 5673, 5706, 5738, 5768, 5796, 5822, 5846, 5869, 5890,
	5909, 5926, 5942, 5955, 5967, 5977, 5985, 5992, 5996, 5999,
	6000,
}

type Game struct {
	Board                [Rows * Columns]int // zero = empty, -1 = orb, positive = remaining HP
	Turn, Balls, LaunchX int
	Broken, Score, Ticks int
	Over                 bool
	seed                 uint32
}

type ball struct{ x, y, vx, vy int }

func New(seed uint32) *Game {
	g := &Game{seed: seed, Turn: 1, Balls: initialBalls, LaunchX: Width / 2}
	g.spawn()
	return g
}

func (g *Game) random(n int) int {
	g.seed = g.seed*1664525 + 1013904223
	return int(g.seed>>8) % n
}

func (g *Game) spawn() {
	row := g.Board[:Columns]
	clear(row)
	row[0] = orb
	count := 2 + min(2, g.Turn/30) + g.random(2)
	for i := 1; i <= count; i++ {
		row[i] = 1 + (g.Turn+1)/2
		if g.random(8) == 0 {
			row[i] *= 2
		}
	}
	for i := Columns - 1; i > 0; i-- {
		j := g.random(i + 1)
		row[i], row[j] = row[j], row[i]
	}
}

// A point exactly on a face belongs to the cell it is moving into.
func grid(pos, velocity int) int {
	if velocity < 0 {
		pos--
	}
	return pos / Cell
}

func (g *Game) hit(index int) bool {
	if g.Board[index] <= 0 {
		return false
	}
	g.Board[index]--
	if g.Board[index] == 0 {
		g.Broken++
		g.Score += 2
	}
	return true
}

// Bricks are inset by one radius, so their expanded AABBs exactly tile the
// grid. A tick crosses at most one face per axis. Compare entry times by
// cross multiplication (X wins ties), reflecting the unused displacement.
func (g *Game) step(b *ball) (landed, collected bool) {
	x, y := b.x+b.vx, b.y+b.vy
	if y >= floorY {
		x = b.x + b.vx*(floorY-b.y)/b.vy
	}
	if x < Radius {
		x = 2*Radius - x
		b.vx = -b.vx
	} else if x > Width-Radius {
		x = 2*(Width-Radius) - x
		b.vx = -b.vx
	}
	if y >= floorY {
		b.x, b.y = x, floorY
		return true, false
	}
	if y < Radius {
		y = 2*Radius - y
		b.vy = -b.vy
	}
	col, row := grid(b.x, b.vx), grid(b.y, b.vy)
	nx, ny := grid(x, b.vx), grid(y, b.vy)
	dx, dy := nx-col, (ny-row)*Columns
	index := row*Columns + col
	edgeX, edgeY := max(col, nx)*Cell, max(row, ny)*Cell
	for dx != 0 || dy != 0 {
		if dx != 0 && (dy == 0 || abs((edgeX-b.x)*b.vy) <= abs((edgeY-b.y)*b.vx)) {
			if g.hit(index + dx) {
				x, b.vx = 2*edgeX-x, -b.vx
			} else {
				index += dx
			}
			dx = 0
		} else {
			if g.hit(index + dy) {
				y, b.vy = 2*edgeY-y, -b.vy
			} else {
				index += dy
			}
			dy = 0
		}
	}
	b.x, b.y = x, y
	if g.Board[index] == orb {
		ox, oy := x%Cell-Cell/2, y%Cell-Cell/2
		// A glancing shot can cross the orb between two outside endpoints.
		// Project back from the endpoint, without rounding a contact time.
		// Bounding both factors by speed² keeps the JS products below 2^53.
		excess := int64(ox*ox + oy*oy - pickupRadius*pickupRadius)
		speedSq := int64(b.vx*b.vx + b.vy*b.vy)
		projection := int64(ox*b.vx + oy*b.vy)
		if excess <= 0 || (projection > 0 && projection <= speedSq &&
			excess <= speedSq && excess*speedSq <= projection*projection) {
			g.Board[index] = 0
			return false, true
		}
	}
	return false, false
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

// Shoot runs one entire volley. All balls have the same vertical speed,
// so the lowest one at the start of a tick lands first (launch order on ties).
func (g *Game) Shoot(angleIdx int) error {
	if g.Over || angleIdx < -MaxAngle || angleIdx > MaxAngle {
		return ErrReplay
	}
	vx, vy := sine[abs(angleIdx)], -sine[90-abs(angleIdx)]
	if angleIdx < 0 {
		vx = -vx
	}
	var flight [initialBalls + MaxTurns]ball
	remaining, active, bonus := g.Balls, 0, 0
	nextX := g.LaunchX
	landed := false
	// Safety recall keeps the old launcher if every ball is still trapped.
	for tick := 0; tick < maxTurnTicks && (remaining > 0 || active > 0); tick++ {
		g.Ticks++
		if remaining > 0 && tick%launchGap == 0 {
			flight[active] = ball{g.LaunchX, floorY, vx, vy}
			active++
			remaining--
		}
		kept, lowest := 0, 0
		for i := 0; i < active; i++ {
			b := &flight[i]
			oldY := b.y
			down, picked := g.step(b)
			if down {
				if !landed && oldY > lowest {
					nextX, lowest = b.x, oldY
				}
				continue
			}
			if picked {
				bonus++
			}
			flight[kept] = *b
			kept++
		}
		active = kept
		landed = landed || lowest > 0
	}
	g.LaunchX = nextX
	g.Balls += bonus
	g.Score++
	copy(g.Board[Columns:], g.Board[:])
	clear(g.Board[:Columns])
	for _, hp := range g.Board[(Rows-1)*Columns:] {
		if hp > 0 {
			g.Over = true
			break
		}
	}
	if g.Turn == MaxTurns {
		g.Over = true
	}
	if !g.Over {
		g.Turn++
		g.spawn()
	}
	return nil
}

func Replay(seed uint32, angles []int) (*Game, error) {
	if len(angles) == 0 || len(angles) > MaxTurns {
		return nil, ErrReplay
	}
	g := New(seed)
	for _, angle := range angles {
		if err := g.Shoot(angle); err != nil {
			return nil, err
		}
	}
	return g, nil
}
