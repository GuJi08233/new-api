/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package lookair

import "math/bits"

// The client uses the same unsigned arithmetic and shuffle order.
type random uint32

func (rng *random) pick(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

func (rng *random) shuffle(order []int) {
	for i := len(order) - 1; i > 0; i-- {
		j := rng.pick(i + 1)
		order[i], order[j] = order[j], order[i]
	}
}

// A 7x7 board fits in a word. Each window includes the numbered cell.
type window struct {
	mask uint64
	clue int
}

type puzzleBuilder struct {
	n       int
	windows [maxCells]window
}

func (b *puzzleBuilder) layout(rng *random, order []int) uint64 {
	// Try larger squares first. Reserve a clear 2x2 corner for a zero.
	n := b.n
	corner := (rng.pick(2)*(n-1))*n + rng.pick(2)*(n-1)
	reserved := b.windows[corner].mask
	first := 2
	if n > 5 && rng.pick(4) == 0 {
		first = 3
	}
	sizes := []int{first}
	if n >= 6 && rng.pick(3) != 0 {
		sizes = append(sizes, 2)
	}
	target := n - 2 + rng.pick(3)
	for len(sizes) < target {
		sizes = append(sizes, 1)
	}
	var black uint64
	for _, side := range sizes {
		rng.shuffle(order)
		placed := false
		for _, i := range order {
			if i/n+side > n || i%n+side > n {
				continue
			}
			var square uint64
			for j := 0; j < side; j++ {
				square |= (uint64(1)<<side - 1) << (i + j*n)
			}
			// With no overlap, an edge contact would give the union
			// an incomplete row or column, rejected by legalSquares.
			if square&(black|reserved) != 0 || !legalSquares(black|square, n) {
				continue
			}
			black |= square
			placed = true
			break
		}
		if !placed && side == 1 {
			break
		}
	}
	return black
}

// Propagate saturated windows, then try both colors of an undecided cell.
// Stop at two solutions. Exhausting the search budget also keeps the clue:
// time limits must never change the generated board for a given seed.
func (b *puzzleBuilder) solutions(black, unknown uint64, budget *int) int {
	for {
		before := unknown
		for _, w := range b.windows[:b.n*b.n] {
			if w.clue < 0 {
				continue
			}
			free := w.mask & unknown
			need := w.clue - bits.OnesCount64(w.mask&black)
			count := bits.OnesCount64(free)
			switch {
			case need < 0 || need > count:
				return 0
			case need == 0:
				unknown &^= free
			case need == count:
				black |= free
				unknown &^= free
			}
		}
		if unknown == before {
			break
		}
	}
	if unknown == 0 {
		if legalSquares(black, b.n) {
			return 1
		}
		return 0
	}
	if *budget == 0 {
		return 2
	}
	*budget--
	cell := unknown & -unknown
	unknown &^= cell
	white := b.solutions(black, unknown, budget)
	if white >= 2 {
		return 2
	}
	return min(2, white+b.solutions(black|cell, unknown, budget))
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)

	b := puzzleBuilder{n: n}
	order := make([]int, n*n)
	for i := range order {
		order[i] = i
		r, c := i/n, i%n
		for y := max(0, r-1); y <= min(n-1, r+1); y++ {
			for x := max(0, c-1); x <= min(n-1, c+1); x++ {
				b.windows[i].mask |= uint64(1) << (y*n + x)
			}
		}
	}
	// Mix the low seed bits before choosing a corner. Retry dense puzzles
	// (including ambiguous full clue sets) with a fresh layout.
	rng.shuffle(order)
	var black uint64
	for attempt := 0; ; attempt++ {
		if attempt < 5 {
			black = b.layout(&rng, order)
		} else {
			// A corner 2x2 is determined by a 4 and surrounding zeros.
			black = 3 | 3<<n
		}
		zeros := 0
		for i := range order {
			w := &b.windows[i]
			w.clue = bits.OnesCount64(w.mask & black)
			if w.clue == 0 {
				zeros++
			}
		}
		// Thin in random order while preserving a zero, a positive clue
		// and a proof that no other coloring satisfies the remaining clues.
		rng.shuffle(order)
		positive := n*n - zeros
		for _, i := range order {
			w := &b.windows[i]
			count := &positive
			if w.clue == 0 {
				count = &zeros
			}
			if *count == 1 {
				continue
			}
			saved := w.clue
			w.clue = -1
			budget := 12
			if b.solutions(0, 1<<(n*n)-1, &budget) == 1 {
				*count--
			} else {
				w.clue = saved
			}
		}
		if positive+zeros <= n*n*2/3 || attempt == 5 {
			break
		}
	}
	p := Puzzle{Level: level, Size: n, Clues: make([][]int, n)}
	grid := make([][]int, n)
	for r := range n {
		p.Clues[r], grid[r] = make([]int, n), make([]int, n)
		for c := range n {
			i := r*n + c
			p.Clues[r][c] = b.windows[i].clue
			grid[r][c] = int(black >> i & 1)
		}
	}
	return p, grid, nil
}
