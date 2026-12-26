// Package easyasabc generates and verifies Easy As ABC (End View) puzzles.
package easyasabc

import "errors"

const MaxSize = 7

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, MaxSize}}
var ErrLevel = errors.New("invalid easyasabc level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Zero hides a clue or leaves a given editable. On a submitted grid it
// denotes a blank. The alphabet always consists of the first Size-2 letters.
type Puzzle struct {
	Level  int     `json:"level"`
	Size   int     `json:"size"`
	Top    []int   `json:"top"`
	Bottom []int   `json:"bottom"`
	Left   []int   `json:"left"`
	Right  []int   `json:"right"`
	Givens [][]int `json:"givens,omitempty"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n == 0 || Size(p.Level) != n {
		return false
	}
	for _, side := range [][]int{p.Top, p.Bottom, p.Left, p.Right} {
		if len(side) != n {
			return false
		}
		for _, d := range side {
			if d < 0 || d > n-2 {
				return false
			}
		}
	}
	if p.Givens == nil {
		return true
	}
	if len(p.Givens) != n {
		return false
	}
	var columns [MaxSize]int
	for _, row := range p.Givens {
		if len(row) != n {
			return false
		}
		seen := 0
		for c, d := range row {
			if d == 0 {
				continue
			}
			if d < 1 || d > n-2 || (seen|columns[c])&(1<<d) != 0 {
				return false
			}
			seen |= 1 << d
			columns[c] |= 1 << d
		}
	}
	return true
}

// A line contains each letter exactly once iff all K bits are set and
// exactly two cells are blank. Remember the two endpoints while scanning.
type line struct {
	mask, blanks, first, last int
}

func (l *line) add(d int) {
	if d == 0 {
		l.blanks++
		return
	}
	if l.first == 0 {
		l.first = d
	}
	l.last = d
	l.mask |= 1 << (d - 1)
}

func (l line) matches(k, near, far int) bool {
	return l.blanks == 2 && l.mask == (1<<k)-1 &&
		(near == 0 || near == l.first) && (far == 0 || far == l.last)
}

// Verify only uses the supplied clues. No seed or generated witness is needed.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	var columns [MaxSize]line
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		var horizontal line
		for c, d := range row {
			if d < 0 || d > n-2 || (p.Givens != nil && p.Givens[r][c] != 0 && d != p.Givens[r][c]) {
				return false
			}
			horizontal.add(d)
			columns[c].add(d)
		}
		if !horizontal.matches(n-2, p.Left[r], p.Right[r]) {
			return false
		}
	}
	for c := range n {
		if !columns[c].matches(n-2, p.Top[c], p.Bottom[c]) {
			return false
		}
	}
	return true
}

// Use the high bits of the same 32-bit LCG as engine.js.
type random uint32

func (r *random) index(limit int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(limit) >> 32)
}

func (r *random) permutation(n int) (order [MaxSize]int) {
	for i := range n {
		j := r.index(i + 1)
		order[i], order[j] = order[j], i
	}
	return
}

// Hide disjoint sets on opposite sides so every line has at least one
// clue. Keep 4/5, 9/12 and 5/7 respectively, balanced to within one clue.
func (r *random) thin(a, b []int) {
	n := len(a)
	order := r.permutation(n)
	hidden := n - 3
	if n == 6 && r.index(2) == 1 {
		a, b = b, a
	}
	for i := range hidden {
		if i%2 == 0 {
			a[order[i]] = 0
		} else {
			b[order[i]] = 0
		}
	}
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	rows, cols, symbols := rng.permutation(n), rng.permutation(n), rng.permutation(n)
	grid := make([][]int, n)
	cells := make([]int, n*n)
	p := Puzzle{Level: level, Size: n, Top: make([]int, n), Bottom: make([]int, n), Left: make([]int, n), Right: make([]int, n)}
	for r := range n {
		grid[r] = cells[r*n : (r+1)*n : (r+1)*n]
		for c := range n {
			d := 1 + symbols[(rows[r]+cols[c])%n]
			if d > n-2 {
				continue
			}
			grid[r][c] = d
			if p.Top[c] == 0 {
				p.Top[c] = d
			}
			if p.Left[r] == 0 {
				p.Left[r] = d
			}
			p.Bottom[c], p.Right[r] = d, d
		}
	}
	rng.thin(p.Top, p.Bottom)
	rng.thin(p.Right, p.Left)
	return p, grid, nil
}
