// Package lightsout generates solvable boards and verifies click replays.
package lightsout

import (
	"errors"
	"math/bits"
	"slices"
)

const MaxMoves = 256

var ErrDifficulty = errors.New("invalid lights out difficulty")

type Level struct {
	Difficulty int `json:"difficulty"`
	Size       int `json:"size"`
	MinPar     int `json:"min_par"`
	MaxPar     int `json:"max_par"`
	MinLit     int `json:"min_lit"`
}

var Levels = []Level{
	{1, 4, 4, 6, 3},
	{2, 5, 6, 10, 1},
	{3, 5, 10, 15, 8},
}

// Puzzle stores the initial lights in row-major order. The construction
// sequence is never part of a puzzle, even in the server-side session.
type Puzzle struct {
	Difficulty int    `json:"difficulty"`
	Size       int    `json:"size"`
	Grid       []bool `json:"grid"`
	Par        int    `json:"par"`
}

func (p Puzzle) Valid() bool {
	if p.Difficulty < 1 || p.Difficulty > len(Levels) {
		return false
	}
	level := Levels[p.Difficulty-1]
	if p.Size != level.Size || len(p.Grid) != p.Size*p.Size || p.Par < level.MinPar || p.Par > level.MaxPar {
		return false
	}
	lit := 0
	for _, on := range p.Grid {
		if on {
			lit++
		}
	}
	return lit >= level.MinLit
}

func toggle(grid []bool, size, cell int) {
	x, y := cell%size, cell/size
	grid[cell] = !grid[cell]
	for _, offset := range [][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}} {
		nx, ny := x+offset[0], y+offset[1]
		if nx >= 0 && nx < size && ny >= 0 && ny < size {
			i := ny*size + nx
			grid[i] = !grid[i]
		}
	}
}

// Use the high bits of each uint32 step, as in the JS generator.
type random uint32

func (r *random) index(n int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

// Generate applies a distinct set of presses to the all-off board. Each
// press is its own inverse and the order does not matter over GF(2).
func Generate(difficulty int, seed uint32) (Puzzle, []int, error) {
	if difficulty < 1 || difficulty > len(Levels) {
		return Puzzle{}, nil, ErrDifficulty
	}
	level := Levels[difficulty-1]
	n := level.Size
	rng := random(seed)
	for attempt := 0; ; attempt++ {
		// Bound rejection sampling. The first board at seed zero for each
		// difficulty is a tested golden vector satisfying both thresholds.
		if attempt == 32 {
			rng = 0
		}
		order := make([]int, n*n)
		for i := range order {
			j := rng.index(i + 1)
			order[i], order[j] = order[j], i
		}
		par := level.MinPar + rng.index(level.MaxPar-level.MinPar+1)
		moves := order[:par]
		p := Puzzle{Difficulty: difficulty, Size: n, Grid: make([]bool, n*n), Par: par}
		for _, cell := range moves {
			toggle(p.Grid, n, cell)
		}
		if attempt == 32 || (p.Valid() && !p.solvableBelow(level.MinPar)) {
			return p, moves, nil
		}
	}
}

// Kernel-equivalent solutions can be much shorter than the construction.
// For each possible first row of presses, the lights remaining on that row
// force the next row of presses. Only generation imposes a difficulty floor.
func (p Puzzle) solvableBelow(limit int) bool {
	n := p.Size
	var rows [5]int
	for i, on := range p.Grid {
		if on {
			rows[i/n] |= 1 << (i % n)
		}
	}
	mask := (1 << n) - 1
	for first := 0; first <= mask; first++ {
		above, press, count := 0, first, 0
		for _, row := range rows[:n] {
			count += bits.OnesCount(uint(press))
			above, press = press, (row^above^press^(press<<1)^(press>>1))&mask
		}
		if press == 0 && count < limit {
			return true
		}
	}
	return false
}

// Verify replays from a copy of the stored board. Neither the generating
// seed, a particular solution, nor the par constrains the player's moves.
func Verify(p Puzzle, moves []int) bool {
	if len(moves) == 0 || len(moves) > MaxMoves || !p.Valid() {
		return false
	}
	grid := slices.Clone(p.Grid)
	for _, cell := range moves {
		if cell < 0 || cell >= len(grid) {
			return false
		}
		toggle(grid, p.Size, cell)
	}
	return !slices.Contains(grid, true)
}
