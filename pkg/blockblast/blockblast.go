// Package blockblast implements the deterministic 8×8 placement puzzle.
// Piece IDs, orientations, draw order and scoring match the browser engine.
package blockblast

import "errors"

const (
	Size              = 8
	MaxMoves          = 8192
	MaxMovesPerSecond = 4
	MaxMultiplier     = 5
)

var ErrInvalidReplay = errors.New("invalid blockblast replay")

// The origin is the top left of the bounding box, even for a hollow corner.
// ID 0 is an empty cell or a spent slot. IDs 1–19 have fixed orientations.
var shapes = [...][]string{
	nil,
	{"#"},
	{"##"}, {"#", "#"},
	{"###"}, {"#", "#", "#"},
	{"####"}, {"#", "#", "#", "#"},
	{"#####"}, {"#", "#", "#", "#", "#"},
	{"##", "##"}, {"###", "###", "###"},
	{"#.", "##"}, {"##", ".#"}, {".#", "##"},
	{"#.", "#.", "##"}, {".#", ".#", "##"},
	{"###", ".#."}, {"##.", ".##"}, {".##", "##."},
}

type Move struct {
	Slot int `json:"slot"`
	Row  int `json:"row"`
	Col  int `json:"col"`
}

type Game struct {
	rng                         uint32
	Board                       [Size * Size]int
	Hand                        [3]int
	Score, Moves, Lines         int
	Combo, BestCombo, AllClears int
	Over                        bool
}

func New(seed uint32) *Game {
	g := &Game{rng: seed}
	g.deal()
	return g
}

// Mulberry32, including wraparound for seed 0 and the high bit.
func (g *Game) draw(n int) int {
	g.rng += 0x6D2B79F5
	t := g.rng
	t = (t ^ (t >> 15)) * (t | 1)
	t = (t + (t^(t>>7))*(t|61)) ^ t
	return int((t ^ (t >> 14)) % uint32(n))
}

func (g *Game) fits(id, row, col int) bool {
	shape := shapes[id]
	if id == 0 || row < 0 || col < 0 || row > Size-len(shape) || col > Size-len(shape[0]) {
		return false
	}
	for r, line := range shape {
		for c, cell := range line {
			if cell == '#' && g.Board[(row+r)*Size+col+c] != 0 {
				return false
			}
		}
	}
	return true
}

func (g *Game) playable(id int) bool {
	if id == 0 {
		return false
	}
	for i := range g.Board {
		if g.fits(id, i/Size, i%Size) {
			return true
		}
	}
	return false
}

func (g *Game) hasMove() bool {
	for _, id := range g.Hand {
		if g.playable(id) {
			return true
		}
	}
	return false
}

// Only rescue a fresh hand. After the first placement, unplayable leftovers
// end the game. Checking actual gaps handles fragmented boards without retries.
func (g *Game) deal() {
	for slot := range g.Hand {
		g.Hand[slot] = 1 + g.draw(len(shapes)-1)
	}
	if g.hasMove() {
		return
	}
	var legal []int
	for id := 1; id < len(shapes); id++ {
		if g.playable(id) {
			legal = append(legal, id)
		}
	}
	if len(legal) == 0 {
		g.Over = true
		return
	}
	slot := g.draw(len(g.Hand))
	g.Hand[slot] = legal[g.draw(len(legal))]
}

// Count both axes on the same board, then clear the union exactly once.
func (g *Game) clearLines() (int, bool) {
	var rows, cols [Size]int
	for i, id := range g.Board {
		if id != 0 {
			rows[i/Size]++
			cols[i%Size]++
		}
	}
	lines := 0
	for i := range Size {
		if rows[i] == Size {
			lines++
		}
		if cols[i] == Size {
			lines++
		}
	}
	if lines == 0 {
		return 0, false
	}
	empty := true
	for i, id := range g.Board {
		if rows[i/Size] == Size || cols[i%Size] == Size {
			g.Board[i] = 0
		} else if id != 0 {
			empty = false
		}
	}
	return lines, empty
}

// At most six lines (three rows and three columns) can be completed at once.
// Even 8192 maximum awards with a 5× streak fit in a signed 32-bit score.
var linePoints = [...]int{0, 100, 300, 600, 1000, 2000, 4000}

// Place rejects invalid moves without changing the board, score or RNG.
func (g *Game) Place(slot, row, col int) bool {
	if g.Over || g.Moves >= MaxMoves || slot < 0 || slot >= len(g.Hand) || !g.fits(g.Hand[slot], row, col) {
		return false
	}
	id := g.Hand[slot]
	g.Hand[slot] = 0
	g.Moves++
	for r, line := range shapes[id] {
		for c, cell := range line {
			if cell == '#' {
				g.Board[(row+r)*Size+col+c] = id
				g.Score += 10
			}
		}
	}
	lines, empty := g.clearLines()
	if lines > 0 {
		g.Lines += lines
		g.Combo++
		g.BestCombo = max(g.BestCombo, g.Combo)
		g.Score += linePoints[lines] * min(g.Combo, MaxMultiplier)
		if empty {
			g.AllClears++
			g.Score += 500
		}
	} else {
		g.Combo = 0
	}
	if g.Hand == [3]int{} {
		g.deal()
	} else {
		g.Over = !g.hasMove()
	}
	return true
}

// Replay also accepts a legal prefix when the player finishes early.
func Replay(seed uint32, moves []Move) (*Game, error) {
	if len(moves) > MaxMoves {
		return nil, ErrInvalidReplay
	}
	g := New(seed)
	for _, m := range moves {
		if !g.Place(m.Slot, m.Row, m.Col) {
			return nil, ErrInvalidReplay
		}
	}
	return g, nil
}
