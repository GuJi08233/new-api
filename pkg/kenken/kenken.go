// Package kenken generates and checks arithmetic Latin-square puzzles.
// Cells are numbered from zero in row-major order.
package kenken

import (
	"errors"
	"slices"
)

type Level struct {
	Difficulty int `json:"difficulty"`
	Size       int `json:"size"`
}

var Levels = []Level{{1, 4}, {2, 5}, {3, 6}}

var ErrDifficulty = errors.New("invalid kenken difficulty")

type Cage struct {
	Cells  []int  `json:"cells"`
	Op     string `json:"op"`
	Target int    `json:"target"`
}

type Puzzle struct {
	Difficulty int    `json:"difficulty"`
	Size       int    `json:"size"`
	Cages      []Cage `json:"cages"`
	Solution   []int  `json:"-"`
}

// Use the high bits of the same 32-bit generator as the JS engine.
type random uint32

func (r *random) index(n int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

func (r *random) permutation(n int) []int {
	p := make([]int, n)
	for i := range p {
		j := r.index(i + 1)
		p[i], p[j] = p[j], i
	}
	return p
}

func Generate(difficulty int, seed uint32) (*Puzzle, error) {
	if difficulty < 1 || difficulty > len(Levels) {
		return nil, ErrDifficulty
	}
	n := Levels[difficulty-1].Size
	rng := random(seed)
	rows, cols, digits := rng.permutation(n), rng.permutation(n), rng.permutation(n)
	grid := make([]int, n*n)
	for i := range grid {
		grid[i] = digits[(rows[i/n]+cols[i%n])%n] + 1
	}

	p := &Puzzle{Difficulty: difficulty, Size: n, Solution: grid}
	// Retry overly revealing layouts, with bounded work for every seed.
	for attempt := 0; attempt < 8; attempt++ {
		p.Cages = rng.partition(n, grid)
		p.refineClues()
		singles := 0
		for _, cage := range p.Cages {
			if len(cage.Cells) == 1 {
				singles++
			}
		}
		if singles < n {
			break
		}
	}
	for _, cage := range p.Cages {
		slices.Sort(cage.Cells)
	}
	slices.SortFunc(p.Cages, func(a, b Cage) int { return a.Cells[0] - b.Cells[0] })
	return p, nil
}

func (rng *random) partition(n int, grid []int) []Cage {
	var cages []Cage
	used := make([]bool, n*n)
	for first := range grid {
		if used[first] {
			continue
		}
		cells := []int{first}
		used[first] = true
		limit := 2 + rng.index(min(3, n-2))
		for len(cells) < limit {
			var frontier []int
			for _, cell := range cells {
				for _, next := range []int{cell - n, cell - 1, cell + 1, cell + n} {
					if next >= 0 && next < n*n && !used[next] && adjacent(cell, next, n) && !slices.Contains(frontier, next) {
						frontier = append(frontier, next)
					}
				}
			}
			if len(frontier) == 0 {
				break
			}
			next := frontier[rng.index(len(frontier))]
			cells = append(cells, next)
			used[next] = true
		}
		op := ""
		if len(cells) > 1 {
			ops := []string{"+", "×"}
			if len(cells) == 2 {
				ops = append(ops, "−")
				a, b := grid[cells[0]], grid[cells[1]]
				if max(a, b)%min(a, b) == 0 {
					ops = append(ops, "÷")
				}
			}
			op = ops[rng.index(len(ops))]
		}
		cages = append(cages, Cage{cells, op, value(op, cells, grid)})
	}
	return cages
}

func adjacent(a, b, n int) bool {
	d := max(a, b) - min(a, b)
	return d == n || (d == 1 && a/n == b/n)
}

// All valid targets are positive. In particular, division must be exact.
func value(op string, cells, grid []int) int {
	switch op {
	case "":
		if len(cells) == 1 {
			return grid[cells[0]]
		}
	case "+", "×":
		if len(cells) < 2 {
			return 0
		}
		result := grid[cells[0]]
		for _, i := range cells[1:] {
			if op == "+" {
				result += grid[i]
			} else {
				result *= grid[i]
			}
		}
		return result
	case "−", "÷":
		if len(cells) != 2 {
			return 0
		}
		a, b := grid[cells[0]], grid[cells[1]]
		if op == "−" {
			return max(a, b) - min(a, b)
		}
		if max(a, b)%min(a, b) == 0 {
			return max(a, b) / min(a, b)
		}
	}
	return 0
}

// ValidLayout checks the public puzzle before it is restored or scored.
// A valid cage is a single orthogonally connected group, even when its
// serialized cell order does not follow a path.
func (p *Puzzle) ValidLayout() bool {
	if p == nil || p.Size < 4 || p.Size > 6 {
		return false
	}
	seen := make([]bool, p.Size*p.Size)
	for _, cage := range p.Cages {
		count := len(cage.Cells)
		if count < 1 || count > 4 || cage.Target <= 0 {
			return false
		}
		switch cage.Op {
		case "":
			if count != 1 || cage.Target > p.Size {
				return false
			}
		case "+", "×":
			if count < 2 {
				return false
			}
		case "−", "÷":
			if count != 2 {
				return false
			}
		default:
			return false
		}
		for _, cell := range cage.Cells {
			if cell < 0 || cell >= len(seen) || seen[cell] {
				return false
			}
			seen[cell] = true
		}
		connected := []int{cage.Cells[0]}
		for i := 0; i < len(connected); i++ {
			for _, cell := range cage.Cells {
				if adjacent(connected[i], cell, p.Size) && !slices.Contains(connected, cell) {
					connected = append(connected, cell)
				}
			}
		}
		if len(connected) != count {
			return false
		}
	}
	return !slices.Contains(seen, false)
}

// Verify checks the submitted square and every public clue, independently of
// the generating solution. Reject incomplete or overlapping cage partitions.
func Verify(p *Puzzle, grid []int) bool {
	if !p.ValidLayout() || len(grid) != p.Size*p.Size {
		return false
	}
	n := p.Size
	rows, cols := make([]int, n), make([]int, n)
	for i, digit := range grid {
		if digit < 1 || digit > n {
			return false
		}
		bit := 1 << digit
		if (rows[i/n]|cols[i%n])&bit != 0 {
			return false
		}
		rows[i/n] |= bit
		cols[i%n] |= bit
	}
	for _, cage := range p.Cages {
		if value(cage.Op, cage.Cells, grid) != cage.Target {
			return false
		}
	}
	return true
}
