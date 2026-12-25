// Package survivor contains the deterministic simulation for 星海割草.
//
// The browser engine in pages/Games/survivor/engine.js intentionally mirrors
// this file.  Positions, velocities and radii are integer millipixels and the
// simulation advances at exactly 20 Hz.  Rendering and wall-clock time never
// enter the game state.
package survivor

import "errors"

const (
	Hz           = 20
	Duration     = 120
	MaxTicks     = Duration * Hz
	MaxMoves     = MaxTicks // Even a change of direction every tick must be replayable.
	MaxPicks     = 64
	MaxCardLevel = 5
	ArenaW       = 12000
	ArenaH       = 8000
	PlayerRad    = 180
	Unit         = 1000
)

var ErrReplay = errors.New("invalid survivor replay")

// Directions are still, then clockwise compass points.  The diagonal entries
// use the same integer projection as the browser, so diagonal movement cannot
// accidentally become faster on one side of the replay.
var direction = [9][2]int{
	{0, 0},
	{0, -1000},
	{707, -707},
	{1000, 0},
	{707, 707},
	{0, 1000},
	{-707, 707},
	{-1000, 0},
	{-707, -707},
}

// Move is one run in the compact movement recording. Dir is 0..8 and Ticks
// must be positive.  A recording is accepted only when its runs cover the
// submitted simulation duration exactly.
type Move struct {
	Dir   int `json:"dir"`
	Ticks int `json:"ticks"`
}

// Enemy is exported so parity tests and the replay detail can inspect the
// integer state without depending on implementation-specific helpers.
type Enemy struct {
	Kind   int `json:"kind"` // 0 shade, 1 runner, 2 brute, 3 elite, 4 lord
	X      int `json:"x"`
	Y      int `json:"y"`
	HP     int `json:"hp"`
	MaxHP  int `json:"max_hp"`
	Speed  int `json:"speed"`
	Radius int `json:"radius"`
	Value  int `json:"value"`
}

// Orb is an experience pickup on the arena floor.
type Orb struct {
	X     int `json:"x"`
	Y     int `json:"y"`
	Value int `json:"value"`
}

// Game is the complete deterministic state.  WeaponLevels are ordered
// blades, bolts, boomerang and nova. PassiveLevels are haste, magnet, fury and
// vital. Each of the eight cards can reach level five.
type Game struct {
	Tick          int     `json:"tick"`
	X             int     `json:"x"`
	Y             int     `json:"y"`
	HP            int     `json:"hp"`
	MaxHP         int     `json:"max_hp"`
	XP            int     `json:"xp"`
	XPNext        int     `json:"xp_next"`
	Level         int     `json:"level"`
	Score         int     `json:"score"`
	Kills         int     `json:"kills"`
	WeaponLevels  [4]int  `json:"weapon_levels"`
	PassiveLevels [4]int  `json:"passive_levels"`
	Over          bool    `json:"over"`
	Won           bool    `json:"won"`
	Elite         bool    `json:"elite"`
	Boss          bool    `json:"boss"`
	Enemies       []Enemy `json:"enemies"`
	Orbs          []Orb   `json:"orbs"`

	seed       uint32
	attackTick [4]int
	damageTick int
	pending    bool
	offer      [3]int
	pickCount  int
}

// Card IDs are stable across the Go and JavaScript implementations.
const (
	CardBlades = iota
	CardBolts
	CardBoomerang
	CardNova
	CardHaste
	CardMagnet
	CardFury
	CardVital
)

// New creates a fresh arena from a server-issued uint32 seed.
func New(seed uint32) *Game {
	g := &Game{
		X: ArenaW / 2, Y: ArenaH / 2,
		HP: 100, MaxHP: 100, XPNext: 8, Level: 1,
		WeaponLevels: [4]int{1, 0, 0, 0},
		Enemies:      []Enemy{},
		Orbs:         []Orb{},
		seed:         seed,
	}
	return g
}

func (g *Game) random(n uint32) uint32 {
	g.seed = g.seed*1664525 + 1013904223
	if n == 0 {
		return 0
	}
	return (g.seed >> 8) % n
}

func clamp(n, low, high int) int {
	if n < low {
		return low
	}
	if n > high {
		return high
	}
	return n
}

func distanceSq(ax, ay, bx, by int) int64 {
	dx, dy := int64(ax-bx), int64(ay-by)
	return dx*dx + dy*dy
}

func (g *Game) spawn(kind int) {
	var x, y int
	side := int(g.random(4))
	switch side {
	case 0:
		x, y = int(g.random(ArenaW)), -300
	case 1:
		x, y = ArenaW+300, int(g.random(ArenaH))
	case 2:
		x, y = int(g.random(ArenaW)), ArenaH+300
	default:
		x, y = -300, int(g.random(ArenaH))
	}
	e := Enemy{Kind: kind, X: x, Y: y, Radius: 180}
	switch kind {
	case 0:
		e.HP, e.Speed, e.Value = 16+g.Tick/160, 36, 10
	case 1:
		e.HP, e.Speed, e.Value = 10+g.Tick/200, 58, 12
	case 2:
		e.HP, e.Speed, e.Value = 42+g.Tick/100, 23, 24
	case 3:
		e.HP, e.Speed, e.Value, e.Radius = 900+g.Tick/3, 17, 220, 320
		g.Elite = true
	case 4:
		e.HP, e.Speed, e.Value, e.Radius = 2400, 13, 900, 450
		g.Boss = true
	}
	e.MaxHP = e.HP
	g.Enemies = append(g.Enemies, e)
}

func (g *Game) spawnSchedule() {
	if g.Tick == 1200 {
		g.spawn(3)
	}
	if g.Tick == 2380 {
		g.spawn(4)
	}
	period := 22 - g.Tick/500
	if period < 8 {
		period = 8
	}
	if g.Tick%period != 0 {
		return
	}
	count := 1
	if g.Tick >= 700 {
		count++
	}
	if g.Tick >= 1500 {
		count++
	}
	for i := 0; i < count; i++ {
		kind := 0
		if g.Tick >= 400 && g.random(5) == 0 {
			kind = 1
		}
		if g.Tick >= 900 && g.random(9) == 0 {
			kind = 2
		}
		g.spawn(kind)
	}
}

func (g *Game) movePlayer(dir int) {
	d := direction[dir]
	speed := 145 + g.PassiveLevels[0]*14
	g.X = clamp(g.X+d[0]*speed/Unit, PlayerRad, ArenaW-PlayerRad)
	g.Y = clamp(g.Y+d[1]*speed/Unit, PlayerRad, ArenaH-PlayerRad)
}

func (g *Game) hitEnemy(index, damage int) {
	if index < 0 || index >= len(g.Enemies) || g.Enemies[index].HP <= 0 {
		return
	}
	g.Enemies[index].HP -= damage
}

func (g *Game) nearest(radius int) int {
	best, bestDist := -1, int64(radius)*int64(radius)
	for i := range g.Enemies {
		e := &g.Enemies[i]
		if e.HP <= 0 {
			continue
		}
		d := distanceSq(g.X, g.Y, e.X, e.Y)
		if d <= bestDist {
			best, bestDist = i, d
		}
	}
	return best
}

func (g *Game) attack() {
	fury := g.PassiveLevels[CardFury-CardHaste]
	for weapon := 0; weapon < len(g.WeaponLevels); weapon++ {
		level := g.WeaponLevels[weapon]
		if level == 0 {
			continue
		}
		cooldown := [...]int{12, 10, 20, 40}[weapon] - fury*2
		if cooldown < 4 {
			cooldown = 4
		}
		g.attackTick[weapon]++
		if g.attackTick[weapon] < cooldown {
			continue
		}
		g.attackTick[weapon] = 0
		damage := [...]int{25, 14, 20, 42}[weapon] + level*6
		radius := [...]int{1800, 5200, 4300, ArenaW + ArenaH}[weapon]
		if weapon == CardNova {
			for i := range g.Enemies {
				if g.Enemies[i].HP > 0 {
					g.hitEnemy(i, damage)
				}
			}
			continue
		}
		if weapon == CardBlades {
			for i := range g.Enemies {
				if g.Enemies[i].HP > 0 && distanceSq(g.X, g.Y, g.Enemies[i].X, g.Enemies[i].Y) <= int64(radius)*int64(radius) {
					g.hitEnemy(i, damage)
				}
			}
			continue
		}
		if i := g.nearest(radius); i >= 0 {
			g.hitEnemy(i, damage)
			if weapon == CardBoomerang {
				// The return pass is deliberately integer-only and can hit a second
				// target, which gives this weapon its characteristic arcane sweep.
				if second := g.nearest(radius / 2); second >= 0 && second != i {
					g.hitEnemy(second, damage/2)
				}
			}
		}
	}
}

func (g *Game) moveEnemies() {
	if g.damageTick > 0 {
		g.damageTick--
	}
	for i := range g.Enemies {
		e := &g.Enemies[i]
		if e.HP <= 0 {
			continue
		}
		dx, dy := g.X-e.X, g.Y-e.Y
		if dx != 0 {
			e.X += clamp(dx, -e.Speed, e.Speed)
		}
		if dy != 0 {
			e.Y += clamp(dy, -e.Speed, e.Speed)
		}
		if distanceSq(g.X, g.Y, e.X, e.Y) <= int64(PlayerRad+e.Radius)*int64(PlayerRad+e.Radius) && g.damageTick == 0 {
			damage := 2 + e.Kind
			if e.Kind == 4 {
				damage = 8
			}
			g.HP = max(0, g.HP-damage)
			g.damageTick = 50
		}
	}
}

func (g *Game) collectAndScore() {
	kept := g.Enemies[:0]
	for _, e := range g.Enemies {
		if e.HP > 0 {
			kept = append(kept, e)
			continue
		}
		g.Kills++
		g.Score += e.Value
		g.Orbs = append(g.Orbs, Orb{X: e.X, Y: e.Y, Value: max(1, e.Value/10)})
	}
	g.Enemies = kept
	magnet := 500 + g.PassiveLevels[CardMagnet-CardHaste]*260
	keptOrbs := g.Orbs[:0]
	for _, orb := range g.Orbs {
		if distanceSq(g.X, g.Y, orb.X, orb.Y) <= int64(magnet)*int64(magnet) {
			g.XP += orb.Value
		} else {
			keptOrbs = append(keptOrbs, orb)
		}
	}
	g.Orbs = keptOrbs
}

func (g *Game) offerCards() {
	// Skip maxed cards and duplicates without consuming extra random numbers.
	var unavailable [8]bool
	available := len(unavailable)
	for i := range unavailable {
		if i < CardHaste {
			unavailable[i] = g.WeaponLevels[i] >= MaxCardLevel
		} else {
			unavailable[i] = g.PassiveLevels[i-CardHaste] >= MaxCardLevel
		}
		if unavailable[i] {
			available--
		}
	}
	if available < len(g.offer) {
		return
	}
	for i := range g.offer {
		card := int(g.random(uint32(len(unavailable))))
		for unavailable[card] {
			card = (card + 1) % len(unavailable)
		}
		g.offer[i] = card
		unavailable[card] = true
	}
	g.pending = true
}

// Choose applies one of the three currently offered cards. It is legal only
// while the simulation is paused at a level-up.
func (g *Game) Choose(index int) bool {
	if !g.pending || index < 0 || index > 2 {
		return false
	}
	card := g.offer[index]
	if card < CardHaste {
		g.WeaponLevels[card]++
	} else {
		g.PassiveLevels[card-CardHaste]++
		if card == CardVital {
			g.MaxHP += 18
			g.HP = min(g.MaxHP, g.HP+18)
		}
	}
	g.Level++
	g.XP -= g.XPNext
	g.XPNext = 8 + g.Level*5
	g.pending = false
	g.pickCount++
	return true
}

// Pending returns whether an upgrade card must be chosen before another tick.
func (g *Game) Pending() bool { return g.pending }

// Offer returns the current three card IDs. The returned array is a copy.
func (g *Game) Offer() [3]int { return g.offer }

// Step advances exactly one simulation tick. dir must be 0..8. If a level-up
// happened on the preceding tick, callers must call Choose before Step again.
func (g *Game) Step(dir int) bool {
	if g.Over || g.pending || dir < 0 || dir > 8 {
		return false
	}
	g.Tick++
	g.movePlayer(dir)
	g.spawnSchedule()
	g.moveEnemies()
	g.attack()
	g.collectAndScore()
	if g.HP <= 0 {
		g.HP = 0
		g.Over = true
	} else if g.Tick >= MaxTicks {
		g.Over = true
		g.Won = true
		g.Score += g.HP * 2
	} else if g.XP >= g.XPNext {
		g.offerCards()
	}
	return true
}

// Replay validates and replays a compact RLE movement recording. Picks are
// consumed only by actual level-ups, so appending arbitrary choices or omitting
// a choice is rejected.
func Replay(seed uint32, moves []Move, picks []int, ticks int) (*Game, error) {
	if len(picks) > MaxPicks {
		return nil, ErrReplay
	}
	dirs, err := ExpandMoves(moves, ticks)
	if err != nil {
		return nil, err
	}
	g := New(seed)
	pick := 0
	for _, dir := range dirs {
		if !g.Step(dir) {
			return nil, ErrReplay
		}
		if g.Pending() {
			if pick >= len(picks) || !g.Choose(picks[pick]) {
				return nil, ErrReplay
			}
			pick++
		}
	}
	if pick != len(picks) {
		return nil, ErrReplay
	}
	return g, nil
}

// ExpandMoves turns the compact recording into one direction per tick. It is
// useful to clients that need to inspect a replay without mutating a Game.
func ExpandMoves(moves []Move, ticks int) ([]int, error) {
	if ticks < 1 || ticks > MaxTicks || len(moves) == 0 || len(moves) > MaxMoves {
		return nil, ErrReplay
	}
	dirs := make([]int, 0, ticks)
	for _, move := range moves {
		if move.Dir < 0 || move.Dir > 8 || move.Ticks < 1 || len(dirs) > ticks-move.Ticks {
			return nil, ErrReplay
		}
		for i := 0; i < move.Ticks; i++ {
			dirs = append(dirs, move.Dir)
		}
	}
	if len(dirs) != ticks {
		return nil, ErrReplay
	}
	return dirs, nil
}
