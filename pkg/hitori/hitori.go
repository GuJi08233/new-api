// Package hitori generates number grids and checks Hitori's three rules.
package hitori

import (
	"errors"
	"slices"
)

type Level struct {
	Difficulty int `json:"difficulty"`
	Size       int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, 7}}

var ErrDifficulty = errors.New("invalid hitori difficulty")

func Size(difficulty int) int {
	if difficulty < 1 || difficulty > len(Levels) {
		return 0
	}
	return Levels[difficulty-1].Size
}

// Puzzle contains only the public numbers in row-major order.
type Puzzle struct {
	Difficulty int   `json:"difficulty"`
	Size       int   `json:"size"`
	Grid       []int `json:"grid"`
}

func (p Puzzle) Valid() bool {
	if p.Size == 0 || p.Size != Size(p.Difficulty) || len(p.Grid) != p.Size*p.Size {
		return false
	}
	for _, d := range p.Grid {
		if d < 1 || d > p.Size {
			return false
		}
	}
	return true
}

// Take the high bits after each uint32 step, identically in Go and JS.
type random uint32

func (r *random) index(n int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

func (r *random) permutation(n int) []int {
	order := make([]int, n)
	for i := range order {
		j := r.index(i + 1)
		order[i], order[j] = order[j], i
	}
	return order
}

func touchesBlack(cells []int, n, i int) bool {
	return i >= n && cells[i-n] == 1 ||
		i+n < len(cells) && cells[i+n] == 1 ||
		i%n > 0 && cells[i-1] == 1 ||
		i%n < n-1 && cells[i+1] == 1
}

// Flood from one white cell. Diagonal contact never joins components.
func whiteConnected(cells []int, n int) bool {
	start := slices.Index(cells, 0)
	if start < 0 {
		return false
	}
	seen := make([]bool, len(cells))
	seen[start] = true
	queue := make([]int, 1, len(cells))
	queue[0] = start
	for head := 0; head < len(queue); head++ {
		i := queue[head]
		for _, j := range [...]int{i - n, i + n, i - 1, i + 1} {
			if j < 0 || j >= len(cells) || (j/n != i/n && j%n != i%n) || seen[j] || cells[j] == 1 {
				continue
			}
			seen[j] = true
			queue = append(queue, j)
		}
	}
	for i, v := range cells {
		if v == 0 && !seen[i] {
			return false
		}
	}
	return true
}

// Generate returns a separate witness. A Latin square remains duplicate-free
// on its white cells regardless of which positions are shaded.
func Generate(difficulty int, seed uint32) (Puzzle, []int, error) {
	n := Size(difficulty)
	if n == 0 {
		return Puzzle{}, nil, ErrDifficulty
	}
	rng := random(seed)
	rows, cols, digits := rng.permutation(n), rng.permutation(n), rng.permutation(n)
	p := Puzzle{Difficulty: difficulty, Size: n, Grid: make([]int, n*n)}
	for i := range p.Grid {
		p.Grid[i] = 1 + digits[(rows[i/n]+cols[i%n])%n]
	}

	mask := make([]int, n*n)
	order := rng.permutation(n * n)
	target, count := n*n/4, 0
	for _, i := range order {
		if touchesBlack(mask, n, i) {
			continue
		}
		mask[i] = 1
		if !whiteConnected(mask, n) {
			mask[i] = 0
			continue
		}
		count++
		if count == target {
			break
		}
	}
	if count < target {
		// A maximal greedy placement might be too sparse. Even/even cells
		// always suffice, leaving all odd rows and columns as white paths.
		clear(mask)
		count = 0
		for _, i := range order {
			if (i/n)%2 == 0 && (i%n)%2 == 0 {
				mask[i] = 1
				count++
				if count == target {
					break
				}
			}
		}
	}

	// Every black cell has at least one white neighbor. Draw only from
	// permanent white cells, so every copied number has a surviving twin.
	var rowRepeat, colRepeat bool
	for i, black := range mask {
		if black == 0 {
			continue
		}
		choices := make([]int, 0, 2*n)
		for k := range n {
			for _, j := range [...]int{i/n*n + k, k*n + i%n} {
				if mask[j] == 0 {
					choices = append(choices, j)
				}
			}
		}
		p.Grid[i] = p.Grid[choices[rng.index(len(choices))]]
		for _, j := range choices {
			if p.Grid[j] == p.Grid[i] {
				rowRepeat = rowRepeat || i/n == j/n
				colRepeat = colRepeat || i%n == j%n
			}
		}
	}
	// If all copies repeated on just one axis, switch one to the other.
	// Its orthogonal neighbor is white, and the remaining copies still
	// repeat on the original axis.
	if !rowRepeat || !colRepeat {
		i := slices.Index(mask, 1)
		step := 1
		if !colRepeat {
			step = n
		}
		if i/step%n == n-1 {
			step = -step
		}
		p.Grid[i] = p.Grid[i+step]
	}
	return p, mask, nil
}

// Verify accepts any legal shading. Neither a black-cell count nor a match
// with the generator's witness is part of the rules.
func Verify(p Puzzle, cells []int) bool {
	if !p.Valid() || len(cells) != len(p.Grid) {
		return false
	}
	n := p.Size
	rows, cols := make([]int, n), make([]int, n)
	for i, v := range cells {
		switch v {
		case 0:
			bit := 1 << p.Grid[i]
			if (rows[i/n]|cols[i%n])&bit != 0 {
				return false
			}
			rows[i/n] |= bit
			cols[i%n] |= bit
		case 1:
			if touchesBlack(cells, n, i) {
				return false
			}
		default:
			return false
		}
	}
	return whiteConnected(cells, n)
}
