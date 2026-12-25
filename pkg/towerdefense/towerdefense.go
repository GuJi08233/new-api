// Package towerdefense replays Elemental Array. Keep the tick order and
// integer arithmetic in sync with pages/Games/towerdefense/engine.js.
package towerdefense

import "errors"

const (
	Columns    = 12
	Rows       = 8
	Hz         = 20
	Waves      = 15
	MaxActions = 512
	// Even a permanently slowed boss crosses every map in < 1600 ticks.
	// Allow another 600 per wave for spawns and the preparation window.
	MaxTicks     = Waves * 2200
	unit         = 1000
	prepTicks    = 8 * Hz
	slowTicks    = 32
	splashRadius = 1350
	chainRadius  = 2250
)

var ErrReplay = errors.New("invalid tower defense replay")

type point struct{ x, y int }

// Cell centers. Expand each orthogonal leg once so movement has no
// rounding at corners, even when the step straddles two legs.
var routes = [][]point{
	{{0, 1}, {9, 1}, {9, 3}, {2, 3}, {2, 6}, {11, 6}},
	{{1, 0}, {1, 6}, {4, 6}, {4, 1}, {7, 1}, {7, 6}, {10, 6}, {10, 0}},
	{{0, 6}, {3, 6}, {3, 1}, {8, 1}, {8, 3}, {5, 3}, {5, 6}, {10, 6}, {10, 1}, {11, 1}},
}

type towerSpec struct {
	cost, power, cooldown [3]int
	reach                 int
}

var specs = map[string]towerSpec{
	"sword":   {[3]int{65, 80, 125}, [3]int{16, 32, 62}, [3]int{6, 5, 4}, 2200},
	"frost":   {[3]int{80, 85, 130}, [3]int{9, 20, 42}, [3]int{24, 22, 20}, 1850},
	"thunder": {[3]int{100, 110, 160}, [3]int{26, 54, 108}, [3]int{16, 14, 12}, 2450},
	"cannon":  {[3]int{115, 120, 175}, [3]int{64, 134, 275}, [3]int{34, 31, 28}, 3050},
}

type Action struct {
	Tick int    `json:"tick"`
	Op   string `json:"op"`
	X    int    `json:"x"`
	Y    int    `json:"y"`
	Kind string `json:"kind,omitempty"`
}

type tower struct {
	point
	kind                   string
	level, cooldown, spent int
}

type enemy struct {
	point
	hp, speed, distance, slow, bounty, points, leak int
}

type Game struct {
	Map, Tick, Wave, Lives, Gold, Kills, Score int
	Over, Won                                  bool
	path                                       []point
	road                                       [Rows][Columns]bool
	towers                                     []tower
	enemies                                    []enemy
	wait, spawned, nextSpawn                   int
}

func New(seed uint32) *Game {
	g := &Game{Map: int(seed%3) + 1, Lives: 20, Gold: 180}
	corners := routes[g.Map-1]
	p := corners[0]
	for _, end := range corners {
		for p != end {
			g.road[p.y][p.x] = true
			g.path = append(g.path, p)
			p.x += max(-1, min(1, end.x-p.x))
			p.y += max(-1, min(1, end.y-p.y))
		}
	}
	g.road[p.y][p.x] = true
	g.path = append(g.path, p)
	return g
}

// Actions at tick N are ordered as submitted, after N completed ticks.
// The first wave waits for explicit input. Pauses never advance the clock.
func Replay(seed uint32, actions []Action, ticks int) (*Game, error) {
	if ticks < 1 || ticks > MaxTicks || len(actions) == 0 || len(actions) > MaxActions {
		return nil, ErrReplay
	}
	g := New(seed)
	for _, a := range actions {
		if a.Tick < g.Tick || a.Tick > ticks {
			return nil, ErrReplay
		}
		for g.Tick < a.Tick {
			if !g.step() {
				return nil, ErrReplay
			}
		}
		if !g.apply(a) {
			return nil, ErrReplay
		}
	}
	for g.Tick < ticks {
		if !g.step() {
			return nil, ErrReplay
		}
	}
	return g, nil
}

func (g *Game) callWave() {
	g.Score += g.wait / 2
	g.Wave++
	g.wait, g.spawned, g.nextSpawn = 0, 0, 0
}

func (g *Game) apply(a Action) bool {
	if g.Over || a.Tick != g.Tick || a.Op != "build" && a.Kind != "" {
		return false
	}
	if a.Op == "call_wave" {
		if a.X != 0 || a.Y != 0 || g.Wave > 0 && g.wait == 0 {
			return false
		}
		g.callWave()
		return true
	}
	if a.X < 0 || a.X >= Columns || a.Y < 0 || a.Y >= Rows || g.road[a.Y][a.X] {
		return false
	}
	pos := point{a.X * unit, a.Y * unit}
	for i := range g.towers {
		t := &g.towers[i]
		if t.point != pos {
			continue
		}
		switch a.Op {
		case "upgrade":
			if t.level == 3 {
				return false
			}
			cost := specs[t.kind].cost[t.level]
			if g.Gold < cost {
				return false
			}
			g.Gold -= cost
			t.spent += cost
			t.level++
		case "sell":
			g.Gold += t.spent * 7 / 10
			g.towers = append(g.towers[:i], g.towers[i+1:]...)
		default:
			return false
		}
		return true
	}
	spec, ok := specs[a.Kind]
	if a.Op != "build" || !ok || g.Gold < spec.cost[0] {
		return false
	}
	g.Gold -= spec.cost[0]
	g.towers = append(g.towers, tower{point: pos, kind: a.Kind, level: 1, spent: spec.cost[0]})
	return true
}

func (g *Game) spawn() {
	w := g.Wave
	hp := 55 + 14*w + 5*w*w + 45*max(0, w-8)
	e := enemy{hp: hp, speed: 70, bounty: 6, points: 10, leak: 1}
	switch {
	case w%5 == 0 && g.spawned == 7+w-1:
		e.hp, e.speed, e.bounty, e.points, e.leak = hp*8, 45, 70, 250, 3
	case w >= 3 && g.spawned%4 == 3:
		e.hp, e.speed, e.bounty, e.points = hp*2, 50, 10, 25
	case w >= 2 && g.spawned%3 == 1:
		e.hp, e.speed, e.bounty, e.points = hp*7/10, 115, 7, 15
	}
	g.enemies = append(g.enemies, e)
	g.spawned++
	g.nextSpawn = 17 - w/2
}

func (p point) near(q point, radius int) bool {
	dx, dy := p.x-q.x, p.y-q.y
	return dx*dx+dy*dy <= radius*radius
}

// Prefer the enemy closest to the exit, breaking ties by spawn order.
// A chain cannot hit the same enemy twice.
func (g *Game) target(from point, radius int, skip1, skip2 *enemy) *enemy {
	var first *enemy
	for i := range g.enemies {
		e := &g.enemies[i]
		if e.hp > 0 && e != skip1 && e != skip2 && (first == nil || e.distance > first.distance) && from.near(e.point, radius) {
			first = e
		}
	}
	return first
}

func (g *Game) attack(t *tower) {
	if t.cooldown > 0 {
		t.cooldown--
	}
	if t.cooldown > 0 {
		return
	}
	spec := specs[t.kind]
	radius := spec.reach + (t.level-1)*250
	first := g.target(t.point, radius, nil, nil)
	if first == nil {
		return
	}
	t.cooldown = spec.cooldown[t.level-1]
	damage := spec.power[t.level-1]
	switch t.kind {
	case "sword":
		first.hp -= damage
	case "thunder":
		first.hp -= damage
		second := g.target(first.point, chainRadius, first, nil)
		if second == nil {
			return
		}
		second.hp -= damage
		if third := g.target(second.point, chainRadius, first, second); third != nil {
			third.hp -= damage
		}
	case "frost", "cannon":
		center := t.point
		if t.kind == "cannon" {
			center, radius = first.point, splashRadius
		}
		for i := range g.enemies {
			e := &g.enemies[i]
			if e.hp > 0 && center.near(e.point, radius) {
				e.hp -= damage
				if t.kind == "frost" {
					e.slow = slowTicks
				}
			}
		}
	}
}

// Spawn, move (including leaks), fire in build order, then pay bounties.
// Compact the enemy list in place without changing tie-breaking order.
func (g *Game) step() bool {
	if g.Over || g.Wave == 0 {
		return false
	}
	g.Tick++
	if g.wait > 0 {
		g.wait--
		if g.wait == 0 {
			g.callWave()
		}
		return true
	}
	if g.spawned < 7+g.Wave {
		if g.nextSpawn == 0 {
			g.spawn()
		}
		g.nextSpawn--
	}
	for i := range g.enemies {
		e := &g.enemies[i]
		speed := e.speed
		if e.slow > 0 {
			speed = speed * 3 / 5
			e.slow--
		}
		e.distance += speed
		k, offset := e.distance/unit, e.distance%unit
		if k >= len(g.path)-1 {
			g.Lives = max(0, g.Lives-e.leak)
			e.hp, e.points, e.bounty = 0, 0, 0
			if g.Lives == 0 {
				g.Over = true
				return true
			}
			continue
		}
		a, b := g.path[k], g.path[k+1]
		e.x = a.x*unit + (b.x-a.x)*offset
		e.y = a.y*unit + (b.y-a.y)*offset
	}
	for i := range g.towers {
		g.attack(&g.towers[i])
	}
	alive := g.enemies[:0]
	for _, e := range g.enemies {
		if e.hp > 0 {
			alive = append(alive, e)
		} else if e.bounty > 0 {
			g.Gold += e.bounty
			g.Score += e.points
			g.Kills++
		}
	}
	g.enemies = alive
	if len(alive) == 0 && g.spawned == 7+g.Wave {
		g.Gold += 40 + g.Wave
		g.Score += 50 * g.Wave
		if g.Wave == Waves {
			g.Over, g.Won = true, true
			g.Score += 100 * g.Lives
		} else {
			g.wait = prepTicks
			for i := range g.towers {
				g.towers[i].cooldown = 0
			}
		}
	}
	return true
}
