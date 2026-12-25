// Package slitherlink implements the dot-grid loop puzzle 数回.
package slitherlink

import "errors"

var ErrDifficulty = errors.New("invalid slitherlink difficulty")

// Clues are row-major. A blank cell (-1) imposes no constraint.
type Puzzle struct {
	Difficulty int   `json:"difficulty"`
	Size       int   `json:"size"`
	Clues      []int `json:"clues"`
}

// Both edge grids are row-major, (size+1)×size and size×(size+1).
type Solution struct {
	HEdges []bool `json:"h_edges"`
	VEdges []bool `json:"v_edges"`
}

func Size(difficulty int) int {
	if difficulty < 1 || difficulty > 3 {
		return 0
	}
	return 3 + 2*difficulty
}

// Valid checks the public puzzle independently of the submitted edges.
func (p Puzzle) Valid() bool {
	if p.Size == 0 || p.Size != Size(p.Difficulty) || len(p.Clues) != p.Size*p.Size {
		return false
	}
	for _, clue := range p.Clues {
		if clue < -1 || clue > 3 {
			return false
		}
	}
	return true
}

func cellCount(n, cell int, h, v []bool) int {
	left := cell + cell/n
	count := 0
	for _, on := range [...]bool{h[cell], h[cell+n], v[left], v[left+1]} {
		if on {
			count++
		}
	}
	return count
}

// Generate grows a connected region from the center. A new cell must meet
// the boundary along one continuous arc, with no other shared vertices.
// Replacing that arc by the cell's other sides preserves a simple cycle.
func Generate(difficulty int, seed uint32) (Puzzle, Solution, error) {
	n := Size(difficulty)
	if n == 0 {
		return Puzzle{}, Solution{}, ErrDifficulty
	}
	// The JS engine uses Math.imul and the same unsigned 32-bit recurrence.
	pick := func(limit int) int {
		seed = seed*1664525 + 1013904223
		return int(uint64(seed) * uint64(limit) >> 32)
	}
	h, v := make([]bool, n*(n+1)), make([]bool, n*(n+1))
	inside := make([]bool, n*n)
	used := make([]bool, (n+1)*(n+1))
	candidates := []int{n * n / 2}
	for area := 0; area < n*n*3/5 && len(candidates) > 0; area++ {
		cell := candidates[pick(len(candidates))]
		inside[cell] = true
		left := cell + cell/n
		h[cell], h[cell+n] = !h[cell], !h[cell+n]
		v[left], v[left+1] = !v[left], !v[left+1]
		used[left], used[left+1], used[left+n+1], used[left+n+2] = true, true, true, true

		candidates = candidates[:0]
		for i, filled := range inside {
			if filled {
				continue
			}
			shared := cellCount(n, i, h, v)
			if shared != 1 && shared != 2 {
				continue
			}
			a := i + i/n
			corners := 0
			for _, vertex := range [...]int{a, a + 1, a + n + 1, a + n + 2} {
				if used[vertex] {
					corners++
				}
			}
			if corners == shared+1 {
				candidates = append(candidates, i)
			}
		}
	}

	clues, order := make([]int, n*n), make([]int, n*n)
	for cell := range clues {
		clues[cell] = cellCount(n, cell, h, v)
		order[cell] = cell
	}
	// Hide 20%, 30%, or 40% of the clues without replacement.
	for i := 0; i < n*n*(difficulty+1)/10; i++ {
		j := i + pick(len(order)-i)
		order[i], order[j] = order[j], order[i]
		clues[order[i]] = -1
	}
	return Puzzle{Difficulty: difficulty, Size: n, Clues: clues}, Solution{HEdges: h, VEdges: v}, nil
}

// Verify accepts any single nonempty simple loop satisfying the visible clues.
func Verify(puzzle Puzzle, hEdges, vEdges []bool) bool {
	n := puzzle.Size
	if !puzzle.Valid() || len(hEdges) != n*(n+1) || len(vEdges) != n*(n+1) {
		return false
	}
	for i, clue := range puzzle.Clues {
		if clue != -1 && cellCount(n, i, hEdges, vEdges) != clue {
			return false
		}
	}

	neighbors := make([][]int, (n+1)*(n+1))
	connect := func(a, b int) {
		neighbors[a] = append(neighbors[a], b)
		neighbors[b] = append(neighbors[b], a)
	}
	for i, on := range hEdges {
		if on {
			a := i + i/n
			connect(a, a+1)
		}
		if vEdges[i] {
			connect(i, i+n+1)
		}
	}
	start, active := -1, 0
	for vertex, adjacent := range neighbors {
		if len(adjacent) == 0 {
			continue
		}
		if len(adjacent) != 2 {
			return false
		}
		start = vertex
		active++
	}
	if active == 0 {
		return false
	}
	// Every component is now a cycle. Walking one must cover all active vertices.
	previous, current := -1, start
	for {
		next := neighbors[current][0]
		if next == previous {
			next = neighbors[current][1]
		}
		active--
		previous, current = current, next
		if current == start {
			return active == 0
		}
	}
}
