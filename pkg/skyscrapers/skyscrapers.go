// Package skyscrapers generates and validates Skyscrapers Latin-square puzzles.
package skyscrapers

import "errors"

// Level describes one of the three supported board sizes.
type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 4}, {2, 5}, {3, 6}}

var ErrLevel = errors.New("invalid skyscrapers level")

// ErrDifficulty is kept as a compatibility alias for the other Latin-square
// puzzle packages, whose public generator parameter is called difficulty.
var ErrDifficulty = ErrLevel

// Size returns the side length for a level, or zero for an invalid level.
func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Puzzle contains the public part of a round. A zero clue is hidden. Givens
// are row-major and zero means that the square is empty.
type Puzzle struct {
	Level  int   `json:"level"`
	Size   int   `json:"size"`
	Top    []int `json:"top"`
	Bottom []int `json:"bottom"`
	Left   []int `json:"left"`
	Right  []int `json:"right"`
	Givens []int `json:"givens"`
}

// Valid checks the public dimensions, clue ranges, and fixed Latin-square
// digits. It does not require a unique completion because Skyscrapers rules
// permit a puzzle to have more than one solution.
func (p Puzzle) Valid() bool {
	n := Size(p.Level)
	if n == 0 || p.Size != n || len(p.Givens) != n*n {
		return false
	}
	for _, clues := range [][]int{p.Top, p.Bottom, p.Left, p.Right} {
		if len(clues) != n {
			return false
		}
		for _, clue := range clues {
			if clue < 0 || clue > n {
				return false
			}
		}
	}
	rows := make([]uint8, n)
	cols := make([]uint8, n)
	hasClue := false
	for _, clues := range [][]int{p.Top, p.Bottom, p.Left, p.Right} {
		for _, clue := range clues {
			hasClue = hasClue || clue != 0
		}
	}
	if !hasClue {
		return false
	}
	for i, digit := range p.Givens {
		if digit < 0 || digit > n {
			return false
		}
		if digit == 0 {
			continue
		}
		bit := uint8(1 << digit)
		row, col := i/n, i%n
		if rows[row]&bit != 0 || cols[col]&bit != 0 {
			return false
		}
		rows[row] |= bit
		cols[col] |= bit
	}
	// A fixed endpoint makes the most restrictive skyline clues immediately
	// contradictory. Reject those states before they reach a controller.
	for i := range n {
		if p.Top[i] == 1 && p.Givens[i] != 0 && p.Givens[i] != n {
			return false
		}
		if p.Bottom[i] == 1 && p.Givens[(n-1)*n+i] != 0 && p.Givens[(n-1)*n+i] != n {
			return false
		}
		if p.Left[i] == 1 && p.Givens[i*n] != 0 && p.Givens[i*n] != n {
			return false
		}
		if p.Right[i] == 1 && p.Givens[i*n+n-1] != 0 && p.Givens[i*n+n-1] != n {
			return false
		}
	}
	return true
}

// view counts the record highs seen from one end of a line.
func view(line []int) int {
	seen, tallest := 0, 0
	for _, height := range line {
		if height > tallest {
			tallest = height
			seen++
		}
	}
	return seen
}

// line copies one row or column, optionally in reverse order.
func line(grid []int, n, index int, vertical, reverse bool) []int {
	result := make([]int, n)
	for i := range n {
		at := i
		if reverse {
			at = n - 1 - i
		}
		if vertical {
			result[i] = grid[at*n+index]
		} else {
			result[i] = grid[index*n+at]
		}
	}
	return result
}

// Verify independently applies all three public rules. It never compares a
// submission with a generated witness, so another valid Latin square passes.
func Verify(p Puzzle, grid []int) bool {
	if !p.Valid() || len(grid) != p.Size*p.Size {
		return false
	}
	n := p.Size
	rows := make([]uint8, n)
	cols := make([]uint8, n)
	for i, digit := range grid {
		if digit < 1 || digit > n {
			return false
		}
		bit := uint8(1 << digit)
		row, col := i/n, i%n
		if rows[row]&bit != 0 || cols[col]&bit != 0 || (p.Givens[i] != 0 && p.Givens[i] != digit) {
			return false
		}
		rows[row] |= bit
		cols[col] |= bit
	}
	for i, clue := range p.Top {
		if clue != 0 && view(line(grid, n, i, true, false)) != clue {
			return false
		}
		if p.Bottom[i] != 0 && view(line(grid, n, i, true, true)) != p.Bottom[i] {
			return false
		}
		if p.Left[i] != 0 && view(line(grid, n, i, false, false)) != p.Left[i] {
			return false
		}
		if p.Right[i] != 0 && view(line(grid, n, i, false, true)) != p.Right[i] {
			return false
		}
	}
	return true
}

// random is the shared 32-bit LCG used by the Go and browser generators.
type random uint32

func (r *random) index(limit int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(limit) >> 32)
}

func (r *random) permutation(n int) []int {
	order := make([]int, n)
	for i := range order {
		j := r.index(i + 1)
		order[i], order[j] = order[j], i
	}
	return order
}

func (r *random) latin(n int) []int {
	rows, cols, digits := r.permutation(n), r.permutation(n), r.permutation(n)
	grid := make([]int, n*n)
	for i := range grid {
		grid[i] = 1 + digits[(rows[i/n]+cols[i%n])%n]
	}
	return grid
}

func cluesFor(grid []int, n int) (top, bottom, left, right []int) {
	top, bottom, left, right = make([]int, n), make([]int, n), make([]int, n), make([]int, n)
	for i := range n {
		top[i] = view(line(grid, n, i, true, false))
		bottom[i] = view(line(grid, n, i, true, true))
		left[i] = view(line(grid, n, i, false, false))
		right[i] = view(line(grid, n, i, false, true))
	}
	return
}

// Generate creates a deterministic Latin square and hides a level-appropriate
// subset of its perimeter clues. The witness is returned separately and is
// never needed by Verify.
func Generate(level int, seed uint32) (Puzzle, []int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	grid := rng.latin(n)
	top, bottom, left, right := cluesFor(grid, n)
	p := Puzzle{
		Level:  level,
		Size:   n,
		Top:    make([]int, n),
		Bottom: make([]int, n),
		Left:   make([]int, n),
		Right:  make([]int, n),
		Givens: make([]int, n*n),
	}

	// Keep a broad beginner view while making the advanced boards depend on
	// deduction from a mix of sides. The phase is deterministic and keeps at
	// least one visible clue on every side for every generated board.
	visible := [...]int{3, 3, 2}[level-1]
	for side := range 4 {
		order := rng.permutation(n)
		for i := 0; i < visible; i++ {
			index := order[i]
			if side == 0 {
				p.Top[index] = top[index]
			} else if side == 1 {
				p.Bottom[index] = bottom[index]
			} else if side == 2 {
				p.Left[index] = left[index]
			} else {
				p.Right[index] = right[index]
			}
		}
	}

	// Give the player a few deterministic anchors. They are distributed so no
	// row or column is completely fixed, and every anchor is a witness digit.
	anchors := [...]int{2, 3, 4}[level-1]
	for _, index := range rng.permutation(n * n)[:anchors] {
		p.Givens[index] = grid[index]
	}
	return p, grid, nil
}
