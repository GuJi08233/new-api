// Package kropki generates and checks Latin squares with full Kropki dots.
package kropki

import "errors"

const MaxSize = 6

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 4}, {2, 5}, {3, MaxSize}}
var ErrLevel = errors.New("invalid kropki level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// HDots and VDots label the right and bottom edges of each cell respectively.
// All edges are clues, including unmarked ones. There are no given digits.
type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	HDots [][]int `json:"hDots"`
	VDots [][]int `json:"vDots"`
}

func validDots(dots [][]int, rows, cols int) bool {
	if len(dots) != rows {
		return false
	}
	for _, row := range dots {
		if len(row) != cols {
			return false
		}
		for _, dot := range row {
			if dot < 0 || dot > 2 {
				return false
			}
		}
	}
	return true
}

func (p Puzzle) Valid() bool {
	n := p.Size
	return n > 0 && Size(p.Level) == n && validDots(p.HDots, n, n-1) && validDots(p.VDots, n-1, n)
}

func matches(dot, a, b int) bool {
	consecutive := a-b == 1 || b-a == 1
	double := a == 2*b || b == 2*a
	switch dot {
	case 0:
		return !consecutive && !double
	case 1:
		return consecutive
	case 2:
		return double
	}
	return false
}

// Verify needs only the public clues. Check each edge once, when both
// endpoints have passed the range check (even for hostile integer inputs).
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	var columns [MaxSize]int
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		seen := 0
		for c, d := range row {
			if d < 1 || d > n {
				return false
			}
			bit := 1 << d
			if (seen|columns[c])&bit != 0 {
				return false
			}
			seen |= bit
			columns[c] |= bit
			if c > 0 && !matches(p.HDots[r][c-1], row[c-1], d) {
				return false
			}
			if r > 0 && !matches(p.VDots[r-1][c], grid[r-1][c], d) {
				return false
			}
		}
	}
	return true
}

// The JS generator uses Math.imul for the same wrapping uint32 step.
type random uint32

func (r *random) next(n int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

func (r *random) permutation(n int) (order [MaxSize]int) {
	for i := range n {
		j := r.next(i + 1)
		order[i], order[j] = order[j], i
	}
	return order
}

func (r *random) dot(a, b int) int {
	switch {
	case a+b == 3: // Only {1,2} admits either colour.
		return 1 + r.next(2)
	case a == b+1 || b == a+1:
		return 1
	case a == b*2 || b == a*2:
		return 2
	default:
		return 0
	}
}

func matrix(rows, cols int) [][]int {
	m := make([][]int, rows)
	cells := make([]int, rows*cols)
	for i := range m {
		m[i] = cells[:cols:cols]
		cells = cells[cols:]
	}
	return m
}

// Generate permutes both axes and the symbols of the addition table mod n.
// Return the witness separately so it is never part of the stored puzzle.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	p := Puzzle{Level: level, Size: n, HDots: matrix(n, n-1), VDots: matrix(n-1, n)}
	grid := matrix(n, n)
	rng := random(seed)
	for attempt := 0; ; attempt++ {
		if attempt == 32 {
			// A known balanced candidate bounds retries for every seed.
			rng = 0
		}
		rows, cols, digits := rng.permutation(n), rng.permutation(n), rng.permutation(n)
		for r, row := range grid {
			for c := range row {
				row[c] = 1 + digits[(rows[r]+cols[c])%n]
			}
		}
		// Consume random bits in row-major order, horizontal before vertical.
		var h, v [3]int
		for r, row := range p.HDots {
			for c := range row {
				row[c] = rng.dot(grid[r][c], grid[r][c+1])
				h[row[c]]++
			}
		}
		for r, row := range p.VDots {
			for c := range row {
				row[c] = rng.dot(grid[r][c], grid[r+1][c])
				v[row[c]]++
			}
		}
		// Include each type of edge on both axes and at least n of each overall.
		allTypes := min(h[0], h[1], h[2], v[0], v[1], v[2]) > 0
		if attempt == 32 || (allTypes && min(h[0]+v[0], h[1]+v[1], h[2]+v[2]) >= n) {
			return p, grid, nil
		}
	}
}
