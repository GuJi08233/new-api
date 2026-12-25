// Package futoshiki generates and validates inequality Latin squares.
package futoshiki

import (
	"errors"
	"math/bits"
	"slices"
)

type Level struct {
	Difficulty int `json:"difficulty"`
	Size       int `json:"size"`
}

var Levels = []Level{{1, 4}, {2, 5}, {3, 6}}

var ErrDifficulty = errors.New("invalid futoshiki difficulty")

func Size(difficulty int) int {
	if difficulty < 1 || difficulty > len(Levels) {
		return 0
	}
	return Levels[difficulty-1].Size
}

// Cell is the zero-based left or upper cell in row-major order. The point
// faces the smaller digit, so ^ means the upper digit is smaller.
type Inequality struct {
	Cell int    `json:"cell"`
	Op   string `json:"op"`
}

// Puzzle contains only public clues. Zero denotes a blank.
type Puzzle struct {
	Difficulty   int          `json:"difficulty"`
	Size         int          `json:"size"`
	Givens       []int        `json:"givens"`
	Inequalities []Inequality `json:"inequalities"`
}

// The JS generator takes the same high bits after each uint32 step.
type random uint32

func (r *random) permutation(n int) []int {
	order := make([]int, n)
	for i := range order {
		*r = *r*1664525 + 1013904223
		j := int(uint64(*r) * uint64(i+1) >> 32)
		order[i], order[j] = order[j], i
	}
	return order
}

// Generate returns the witness separately so it cannot be serialized with
// the puzzle. Keep generation bounded even for an unlucky random stream.
func Generate(difficulty int, seed uint32) (Puzzle, []int, error) {
	n := Size(difficulty)
	if n == 0 {
		return Puzzle{}, nil, ErrDifficulty
	}
	rng := random(seed)
	for range 32 {
		p, solution := rng.candidate(difficulty, n)
		if p.balanced(solution) {
			return p, solution, nil
		}
	}
	// Seed zero is a checked golden board for every level.
	rng = 0
	p, solution := rng.candidate(difficulty, n)
	return p, solution, nil
}

// Permuting the rows, columns and symbols of the addition table modulo n
// preserves exactly one occurrence of every digit on each line.
func (rng *random) candidate(difficulty, n int) (Puzzle, []int) {
	rows, cols, digits := rng.permutation(n), rng.permutation(n), rng.permutation(n)
	solution := make([]int, n*n)
	for i := range solution {
		solution[i] = 1 + digits[(rows[i/n]+cols[i%n])%n]
	}
	p := Puzzle{Difficulty: difficulty, Size: n, Givens: slices.Clone(solution)}
	// Sample 3, 5 or 7 distinct edges per axis. Transpose the horizontal
	// edge coordinates for the vertical pass to avoid wrapping a row.
	perAxis := 2*n - 5
	var candidates [2][]Inequality
	for axis, step := range []int{1, n} {
		for _, edge := range rng.permutation(n * (n - 1)) {
			row, col := edge/(n-1), edge%(n-1)
			less, greater := "<", ">"
			if step == n {
				row, col = col, row
				less, greater = "^", "v"
			}
			i := row*n + col
			op := less
			if solution[i] > solution[i+step] {
				op = greater
			}
			candidates[axis] = append(candidates[axis], Inequality{i, op})
		}
		p.Inequalities = append(p.Inequalities, candidates[axis][:perAxis]...)
	}
	// Keep at least n starting digits. Every removal must still allow a
	// solve by deduction alone. There is no search or unbounded retry.
	remaining := n * n
	for _, i := range rng.permutation(n * n) {
		p.Givens[i] = 0
		if !p.deducible() {
			p.Givens[i] = solution[i]
			continue
		}
		remaining--
		if remaining == n {
			break
		}
	}
	// Replace comparisons between two fixed digits with the next unused
	// edges on the same axis. This preserves every useful deduction.
	p.Inequalities = p.Inequalities[:0]
	for _, axis := range candidates {
		useful := slices.DeleteFunc(axis, func(edge Inequality) bool {
			a, b := edge.endpoints(n)
			return p.Givens[a] != 0 && p.Givens[b] != 0
		})
		p.Inequalities = append(p.Inequalities, useful[:min(perAxis, len(useful))]...)
	}
	return p, solution
}

// balanced is a generation policy, never a restriction on submitted solutions.
func (p Puzzle) balanced(solution []int) bool {
	n := p.Size
	rows, cols := make([]int, n), make([]int, n)
	fixed := 0
	for i, d := range p.Givens {
		if d != 0 {
			rows[i/n]++
			cols[i%n]++
			fixed++
		}
	}
	perAxis := 2*n - 5
	if fixed > n*n/3 || len(p.Inequalities) != 2*perAxis {
		return false
	}
	emptyRows, emptyCols := 0, 0
	for i := range n {
		if rows[i] == n || cols[i] == n {
			return false
		}
		if rows[i] == 0 {
			emptyRows++
		}
		if cols[i] == 0 {
			emptyCols++
		}
	}
	// Above beginner level, single-candidate elimination must need both
	// directions. Each candidate lists horizontal edges first.
	if n > 4 {
		horizontal, vertical := p, p
		horizontal.Inequalities = p.Inequalities[:perAxis]
		vertical.Inequalities = p.Inequalities[perAxis:]
		if horizontal.deducible() || vertical.deducible() {
			return false
		}
	}
	// Prove the signs actually matter: without them another Latin square
	// fits the givens. Swap two empty lines or flip a blank a,b / b,a
	// rectangle to b,a / a,b. Neither operation changes any line's digits.
	if emptyRows >= 2 || emptyCols >= 2 {
		return true
	}
	for i, a := range solution {
		if p.Givens[i] != 0 {
			continue
		}
		for j, b := range solution[:i] {
			if a != b || p.Givens[j] != 0 {
				continue
			}
			x, y := i/n*n+j%n, j/n*n+i%n
			if p.Givens[x] == 0 && p.Givens[y] == 0 && solution[x] == solution[y] {
				return true
			}
		}
	}
	return false
}

// endpoints returns the smaller cell first. Invalid edges have no endpoints.
func (e Inequality) endpoints(n int) (int, int) {
	i := e.Cell
	if i < 0 || i >= n*n {
		return -1, -1
	}
	switch e.Op {
	case "<", ">":
		if i%n == n-1 {
			return -1, -1
		}
		if e.Op == "<" {
			return i, i + 1
		}
		return i + 1, i
	case "^", "v":
		if i+n >= n*n {
			return -1, -1
		}
		if e.Op == "^" {
			return i, i + n
		}
		return i + n, i
	}
	return -1, -1
}

// deducible is used only during generation. Each bit is a possible digit.
// The witness always remains possible, so no candidate set can become empty.
func (p Puzzle) deducible() bool {
	n := p.Size
	var masks [6 * 6]uint
	for i, digit := range p.Givens {
		masks[i] = 1<<n - 1
		if digit != 0 {
			masks[i] = 1 << (digit - 1)
		}
	}
	for {
		before := masks
		for _, e := range p.Inequalities {
			lo, hi := e.endpoints(n)
			// Keep digits below the largest possible upper bound and above
			// the smallest possible lower bound, respectively.
			masks[lo] &= 1<<(bits.Len(masks[hi])-1) - 1
			masks[hi] &^= 1<<(bits.TrailingZeros(masks[lo])+1) - 1
		}
		complete := true
		for i := range p.Givens {
			m := masks[i]
			if m&(m-1) != 0 {
				complete = false
				continue
			}
			for k := range n {
				if k != i%n {
					masks[i/n*n+k] &^= m
				}
				if k != i/n {
					masks[k*n+i%n] &^= m
				}
			}
		}
		if complete || before == masks {
			return complete
		}
	}
}

// A complete line of n distinct digits in [1,n] is a permutation of 1..n.
func validLines(n int, grid []int, allowBlanks bool) bool {
	if len(grid) != n*n {
		return false
	}
	rows, cols := make([]int, n), make([]int, n)
	for i, d := range grid {
		if allowBlanks && d == 0 {
			continue
		}
		if d < 1 || d > n {
			return false
		}
		bit := 1 << d
		if (rows[i/n]|cols[i%n])&bit != 0 {
			return false
		}
		rows[i/n] |= bit
		cols[i%n] |= bit
	}
	return true
}

// Valid checks the stored public layout, including both ends of each edge.
func (p Puzzle) Valid() bool {
	n := p.Size
	if n == 0 || n != Size(p.Difficulty) || !validLines(n, p.Givens, true) {
		return false
	}
	if len(p.Inequalities) == 0 || len(p.Inequalities) > 2*n*(n-1) {
		return false
	}
	seen := make(map[[2]int]bool, len(p.Inequalities))
	for _, e := range p.Inequalities {
		a, b := e.endpoints(n)
		key := [2]int{min(a, b), max(a, b)}
		if a < 0 || seen[key] {
			return false
		}
		lo, hi := p.Givens[a], p.Givens[b]
		if lo == n || hi == 1 || (hi != 0 && lo >= hi) {
			return false
		}
		seen[key] = true
	}
	return slices.Contains(p.Givens, 0)
}

// Verify accepts any completion of the public clues, independent of the seed
// and of the generator's deduction strategy.
func Verify(p Puzzle, grid []int) bool {
	n := p.Size
	if !p.Valid() || !validLines(n, grid, false) {
		return false
	}
	for i, given := range p.Givens {
		if given != 0 && grid[i] != given {
			return false
		}
	}
	for _, e := range p.Inequalities {
		lo, hi := e.endpoints(n)
		if grid[lo] >= grid[hi] {
			return false
		}
	}
	return true
}
