// Package suika replays 仙果合成. Keep the integer operations and pair order in
// sync with web/classic/src/pages/Games/suika/engine.js.
package suika

import "errors"

const (
	Width           = 360
	Height          = 500
	Line            = 78
	Hz              = 60
	StepsPerDrop    = 48
	MaxDrops        = 2000
	Watermelon      = 10
	WatermelonBonus = 1000

	unit     = 1000 // millipixels
	maxSpeed = 16000
)

var radii = [...]int64{12000, 16000, 20000, 24000, 28000, 34000, 41000, 49000, 59000, 70000, 84000}

type Fruit struct {
	Tier         int
	X, Y, VX, VY int64
}

type Game struct {
	rng                          uint32
	Current, Next                int
	Fruits                       []Fruit
	Score, Drops, Combo, MaxTier int
	Over                         bool
}

func New(seed uint32) *Game {
	g := &Game{rng: seed}
	g.Current = g.draw()
	g.Next = g.draw()
	return g
}

func (g *Game) draw() int {
	g.rng = 1664525*g.rng + 1013904223
	return int(g.rng>>16) % 5
}

// Drop takes an integer aim coordinate, including either wall. Pausing between
// drops never advances the simulation. Only a completed turn can overflow.
func (g *Game) Drop(x int) bool {
	if g.Over || g.Drops >= MaxDrops || x < 0 || x > Width {
		return false
	}
	r := radii[g.Current]
	g.Fruits = append(g.Fruits, Fruit{
		Tier: g.Current, X: min(Width*unit-r, max(r, int64(x)*unit)), Y: 36000,
	})
	g.MaxTier = max(g.MaxTier, g.Current)
	g.Current, g.Next = g.Next, g.draw()
	g.Combo = 0
	g.Drops++
	for step := 0; step < StepsPerDrop; step++ {
		g.step()
	}
	for _, f := range g.Fruits {
		if f.Y-radii[f.Tier] < Line*unit {
			g.Over = true
			break
		}
	}
	return true
}

func Replay(seed uint32, drops []int) (*Game, error) {
	if len(drops) == 0 || len(drops) > MaxDrops {
		return nil, errors.New("invalid drop count")
	}
	game := New(seed)
	for _, x := range drops {
		if !game.Drop(x) {
			return nil, errors.New("invalid drop")
		}
	}
	return game, nil
}

func (g *Game) step() {
	for i := range g.Fruits {
		f := &g.Fruits[i]
		f.VX = f.VX * 986 / 1000
		f.VY = min(maxSpeed, f.VY+640)
		f.X += f.VX
		f.Y += f.VY
		f.constrain()
	}
	// Multiple passes propagate contact forces through a stack.
	for pass := 0; pass < 3; pass++ {
		g.contacts()
		for i := range g.Fruits {
			g.Fruits[i].constrain()
		}
	}
}

func (f *Fruit) constrain() {
	r := radii[f.Tier]
	f.VX = max(-maxSpeed, min(maxSpeed, f.VX))
	f.VY = max(-maxSpeed, min(maxSpeed, f.VY))
	if f.X < r || f.X > Width*unit-r {
		f.X = min(Width*unit-r, max(r, f.X))
		f.VX = -f.VX / 4
	}
	if f.Y > Height*unit-r {
		f.Y = Height*unit - r
		f.VY = -max(0, f.VY) / 4
		if f.VY > -500 {
			f.VY = 0
		}
	}
}

func (g *Game) contacts() {
	for i := 0; i < len(g.Fruits); i++ {
		a := &g.Fruits[i]
		for j := i + 1; j < len(g.Fruits); j++ {
			b := &g.Fruits[j]
			sum := radii[a.Tier] + radii[b.Tier]
			dx, dy := b.X-a.X, b.Y-a.Y
			d2 := dx*dx + dy*dy
			if d2 > sum*sum {
				continue
			}
			if a.Tier == b.Tier && a.Tier < Watermelon {
				a.Tier++
				a.X, a.Y = (a.X+b.X)/2, (a.Y+b.Y)/2
				a.VX, a.VY = (a.VX+b.VX)/2, (a.VY+b.VY)/2
				a.constrain()
				g.Fruits = append(g.Fruits[:j], g.Fruits[j+1:]...)
				g.MaxTier = max(g.MaxTier, a.Tier)
				g.Combo++
				// Triangular base score, then 1x / 1.5x / 2x. Bonus is flat.
				g.Score += a.Tier * (a.Tier + 1) * min(g.Combo+1, 4) / 2
				if a.Tier == Watermelon {
					g.Score += WatermelonBonus
				}
				// A larger fruit can now touch an earlier neighbour.
				i = -1
				break
			}
			if d2 == 0 {
				dx, d2 = 1, 1
			}
			// Integer Newton iteration from a known upper bound.
			d := sum
			for next := (d + d2/d) / 2; next < d; next = (d + d2/d) / 2 {
				d = next
			}
			shift := (sum - d + 1) / 2
			sx, sy := dx*shift/d, dy*shift/d
			a.X -= sx
			a.Y -= sy
			b.X += sx
			b.Y += sy
			// Equal mass normal impulse, restitution 0.2. Apply the two
			// projections separately so every intermediate fits JS's 53 bits.
			dot := (b.VX-a.VX)*dx + (b.VY-a.VY)*dy
			if dot < 0 {
				impulse := -dot * 3 / (5 * d)
				ix, iy := impulse*dx/d, impulse*dy/d
				a.VX -= ix
				a.VY -= iy
				b.VX += ix
				b.VY += iy
			}
		}
	}
}
