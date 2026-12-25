// Package pegball replays a whole game from the server seed and one signed
// degree per launch. Positions and velocities are in hundredths of a pixel.
// Keep the integer rules in sync with Games/pegball/engine.js.
package pegball

import "errors"

const (
	MaxAngle       = 75
	MaxShots       = 60
	TicksPerSecond = 240
	MaxShotTicks   = 8 * TicksPerSecond
	Levels         = 3
	initialBalls   = 10
	clearBonus     = 5
	width          = 42000
	launchY        = 3200
	floorY         = 50800
	ballRadius     = 700
	contact        = ballRadius + 1050
	cupHalf        = 4700
)

var ErrReplay = errors.New("invalid pegball replay")

// round(150 * sin(degrees)), also used in reverse for cosine.
var sine = [...]int{
	0, 3, 5, 8, 10, 13, 16, 18, 21, 23,
	26, 29, 31, 34, 36, 39, 41, 44, 46, 49,
	51, 54, 56, 59, 61, 63, 66, 68, 70, 73,
	75, 77, 79, 82, 84, 86, 88, 90, 92, 94,
	96, 98, 100, 102, 104, 106, 108, 110, 111, 113,
	115, 117, 118, 120, 121, 123, 124, 126, 127, 129,
	130, 131, 132, 134, 135, 136, 137, 138, 139, 140,
	141, 142, 143, 143, 144, 145, 146, 146, 147, 147,
	148, 148, 149, 149, 149, 149, 150, 150, 150, 150,
	150,
}

// North star, twin moons and a spiral galaxy. A cell spans 36 pixels,
// leaving even adjacent pegs' expanded collision circles disjoint.
var charts = [Levels][11]string{
	{
		"..#.....#..",
		"....#.#....",
		".#...#...#.",
		"...#.#.#...",
		"..#..#..#..",
		"#..##.##..#",
		"..#..#..#..",
		"...#.#.#...",
		".#...#...#.",
		"....#.#....",
		"..#.....#..",
	},
	{
		"...##.##...",
		"..#.....#..",
		".#.#...#.#.",
		"#.#..#..#.#",
		"#..##.##..#",
		"#.#..#..#.#",
		"#..##.##..#",
		"#.#..#..#.#",
		".#.#...#.#.",
		"..#.....#..",
		"...##.##...",
	},
	{
		"..##..###..",
		".#..##...#.",
		"#..#...#..#",
		"#.#.###.#.#",
		"..##...#..#",
		".#.#.#.#.#.",
		"#..#...##..",
		"#.#.###.#.#",
		"#..#...#..#",
		".#...##..#.",
		"..###..##..",
	},
}

type Kind int

const (
	Gone Kind = iota
	Blue
	Orange
	Purple
	Green
)

type Peg struct {
	X, Y int
	Kind Kind
}

type ball struct{ x, y, vx, vy int }

// A shot records peg indices in impact order and landing positions in
// arrival order. -1 indicates a ball recalled by the safety limit.
type Shot struct {
	Hits     []int `json:"hits"`
	Landings []int `json:"landings"`
	Caught   int   `json:"caught"`
	Ticks    int   `json:"ticks"`
}

type Game struct {
	Pegs                        []Peg
	Balls, Oranges, Cleared     int
	Shots, Score, Ticks, Caught int
	Over                        bool
	Last                        Shot
	seed                        uint32
}

func New(seed uint32) *Game {
	g := &Game{seed: seed, Balls: initialBalls}
	g.loadChart()
	return g
}

func (g *Game) loadChart() {
	g.Pegs = nil
	g.Oranges = 5 + 2*g.Cleared
	for row, line := range charts[g.Cleared] {
		for col, cell := range line {
			if cell == '#' {
				g.Pegs = append(g.Pegs, Peg{3000 + col*3600, 9400 + row*3600, Blue})
			}
		}
	}
	for i := range g.Oranges {
		g.Pegs[i].Kind = Orange
	}
	g.Pegs[g.Oranges].Kind = Green
	g.Pegs[g.Oranges+1].Kind = Purple
	g.Pegs[g.Oranges+2].Kind = Purple
	for i := len(g.Pegs) - 1; i > 0; i-- {
		g.seed = g.seed*1664525 + 1013904223
		j := int(g.seed>>8) % (i + 1)
		g.Pegs[i].Kind, g.Pegs[j].Kind = g.Pegs[j].Kind, g.Pegs[i].Kind
	}
}

// The cup moves only during flight, so waiting cannot change a replay.
func cupX(ticks int) int {
	phase := ticks * 60 % 64000
	return 5000 + min(phase, 64000-phase)
}

func multiplier(oranges int) int {
	if oranges > 4 {
		return 1
	}
	return [...]int{10, 10, 5, 3, 2}[oranges]
}

// graze handles a segment that has already passed its closest point to a
// peg. Even if both endpoints are outside, a short chord can cross the disk.
// Measure time backwards from the endpoint in units of 1/speed². The inbound
// intersection is at dot + sqrt(dot² - speed² * excess). The corresponding
// radial velocity has projection -sqrt(...), zero for exact tangency.
func (b *ball) graze(dx, dy int, dot, excess int64) bool {
	speed2 := int64(b.vx*b.vx + b.vy*b.vy)
	if dot >= speed2 {
		return false
	}
	disc := dot*dot - speed2*excess
	if disc < 0 {
		return false
	}
	// The ball started outside. Bound the integer root to this tick.
	root, hi := int64(0), speed2-dot
	for root < hi {
		mid := (root + hi + 1) / 2
		if mid*mid <= disc {
			root = mid
		} else {
			hi = mid - 1
		}
	}
	back := dot + root
	nx := int64(dx) - int64(b.vx)*back/speed2
	ny := int64(dy) - int64(b.vy)*back/speed2
	dvx := 2 * root * nx / (contact * contact)
	dvy := 2 * root * ny / (contact * contact)
	b.x += int(dvx * back / speed2)
	b.y += int(dvy * back / speed2)
	b.vx += int(dvx)
	b.vy += int(dvy)
	return true
}

// step returns a peg index or -1. Interpolate the floor crossing before
// mirroring at the side rails. All division truncates toward zero.
func (b *ball) step(pegs []Peg) int {
	b.vy++
	if b.y+b.vy >= floorY {
		b.x += b.vx * (floorY - b.y) / b.vy
		b.y = floorY
	} else {
		b.x += b.vx
		b.y += b.vy
	}
	if b.x < ballRadius {
		b.x, b.vx = 2*ballRadius-b.x, -b.vx
	} else if b.x > width-ballRadius {
		b.x, b.vx = 2*(width-ballRadius)-b.x, -b.vx
	}
	if b.y < ballRadius {
		b.y, b.vy = 2*ballRadius-b.y, -b.vy
	}
	reachX := contact + max(b.vx, -b.vx)
	reachY := contact + max(b.vy, -b.vy)
	for i, p := range pegs {
		if p.Kind == Gone {
			continue
		}
		dx, dy := b.x-p.X, b.y-p.Y
		if dx < -reachX || dx > reachX || dy < -reachY || dy > reachY {
			continue
		}
		dist := dx*dx + dy*dy
		dot := int64(b.vx*dx + b.vy*dy)
		if dot > 0 {
			if b.graze(dx, dy, dot, int64(dist-contact*contact)) {
				return i
			}
			continue
		}
		if dist > contact*contact {
			continue
		}
		// Reflect v about the radial normal without a square root.
		if dot < 0 {
			b.vx -= int(2 * dot * int64(dx) / int64(dist))
			b.vy -= int(2 * dot * int64(dy) / int64(dist))
		}
		return i
	}
	return -1
}

// Shoot consumes one ball. The original ball moves first on every tick.
// The single green peg spawns a perpendicular twin starting next tick.
func (g *Game) Shoot(angle int) error {
	if g.Over || angle < -MaxAngle || angle > MaxAngle {
		return ErrReplay
	}
	g.Shots++
	g.Balls--
	g.Last = Shot{Hits: []int{}}
	s := &g.Last
	a := max(angle, -angle)
	vx := sine[a]
	if angle < 0 {
		vx = -vx
	}
	flight := []ball{{width / 2, launchY, vx, sine[90-a]}}
	boost := 1
	for len(flight) > 0 && s.Ticks < MaxShotTicks {
		s.Ticks++
		g.Ticks++
		active := flight[:0]
		for _, b := range flight {
			i := b.step(g.Pegs)
			if b.y == floorY {
				s.Landings = append(s.Landings, b.x)
				if dx := b.x - cupX(g.Ticks); dx >= -cupHalf && dx <= cupHalf {
					s.Caught++
					g.Caught++
					g.Balls++
				}
				continue
			}
			active = append(active, b)
			if i < 0 {
				continue
			}
			kind := g.Pegs[i].Kind
			g.Pegs[i].Kind = Gone
			mult := multiplier(g.Oranges) * (1 + len(s.Hits)/4)
			s.Hits = append(s.Hits, i)
			points := 10
			switch kind {
			case Orange:
				points = 100
				g.Oranges--
			case Purple:
				boost = 2
			case Green:
				points = 250
				active = append(active, ball{b.x, b.y, -b.vy, b.vx})
			}
			g.Score += points * mult * boost
		}
		flight = active
	}
	for range flight {
		s.Landings = append(s.Landings, -1)
	}
	if g.Oranges == 0 {
		g.Cleared++
		if g.Cleared < Levels && g.Shots < MaxShots {
			g.Balls += clearBonus
			g.loadChart()
		}
	}
	g.Over = g.Balls == 0 || g.Cleared == Levels || g.Shots == MaxShots
	return nil
}

func Replay(seed uint32, angles []int) (*Game, error) {
	if len(angles) == 0 || len(angles) > MaxShots {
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
