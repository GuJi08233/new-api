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

package tasquare

import (
	"errors"
	"math/bits"
)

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

// One bit per cell, row-major. The border contains only side neighbors.
type block struct {
	cells, border uint64
	area          int
}

type geometry struct {
	n                int
	all, left, right uint64
	anchored         [maxCells][]block
	touching         [maxCells][]block
}

func (g *geometry) neighbors(m uint64) uint64 {
	return (m<<g.n | m>>g.n | (m&^g.left)>>1 | (m&^g.right)<<1) & g.all
}

func (g *geometry) connected(black uint64) bool {
	white := g.all &^ black
	seen := white & -white
	for {
		next := seen | g.neighbors(seen)&white
		if next == seen {
			return seen != 0 && seen == white
		}
		seen = next
	}
}

func newGeometry(n int) *geometry {
	g := &geometry{n: n, all: 1<<(n*n) - 1}
	for r := range n {
		g.left |= 1 << (r * n)
	}
	g.right = g.left << (n - 1)
	for v := range n * n {
		for side := 1; side <= n-max(v/n, v%n); side++ {
			var m uint64
			for i := range side {
				m |= (1<<side - 1) << (v + i*n)
			}
			b := block{m, g.neighbors(m) &^ m, side * side}
			g.anchored[v] = append(g.anchored[v], b)
			for adj := b.border; adj != 0; adj &= adj - 1 {
				u := bits.TrailingZeros64(adj)
				g.touching[u] = append(g.touching[u], b)
			}
		}
	}
	return g
}

var boards = [...]*geometry{newGeometry(5), newGeometry(6), newGeometry(7)}

type search struct {
	*geometry
	clues  [maxCells]int
	order  []int
	chosen [maxCells]block
	budget int
}

// Enumerate whole squares, completing one clue at a time. Once it is
// exact, forbid any further square touching it. A budget overrun counts
// as ambiguous, so it can never justify removing a clue.
func (s *search) solutions(i, first, depth int, black, blocked uint64) int {
	s.budget--
	if s.budget < 0 {
		return 2
	}
	for i < len(s.order) {
		v := s.order[i]
		need := s.clues[v]
		if need > 0 {
			bit := uint64(1) << v
			for _, b := range s.chosen[:depth] {
				if b.border&bit != 0 {
					need -= b.area
				}
			}
			if need < 0 {
				return 0
			}
			if need > 0 {
				count := 0
				options := s.touching[v]
				for j := first; j < len(options); j++ {
					b := options[j]
					if b.area > need || b.cells&blocked != 0 {
						continue
					}
					s.chosen[depth] = b
					count += s.solutions(i, j+1, depth+1, black|b.cells, blocked|b.cells|b.border)
					if count >= 2 {
						return 2
					}
				}
				return count
			}
			blocked |= s.neighbors(bit)
		}
		i++
		first = 0
	}
	// Squares with no neighboring clue are legal too. Branch on the
	// first remaining cell being white or the top left of such a square.
	if blocked == s.all {
		if s.connected(black) {
			return 1
		}
		return 0
	}
	v := bits.TrailingZeros64(s.all &^ blocked)
	count := s.solutions(i, 0, depth, black, blocked|1<<v)
	for _, b := range s.anchored[v] {
		if count >= 2 {
			return 2
		}
		if b.cells&blocked == 0 {
			count += s.solutions(i, 0, depth, black|b.cells, blocked|b.cells|b.border)
		}
	}
	return min(count, 2)
}

func (s *search) unique(numbers uint64) bool {
	s.budget = 1200
	return s.solutions(0, 0, 0, 0, numbers) == 1
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	g := boards[level-1]
	order := make([]int, n*n)
	for v := range order {
		order[v] = v
	}
	// If all bounded attempts are ambiguous, retain the last complete
	// clue set. The independent verifier below still guarantees a solution.
	var black, numbers uint64
	var s search
	for attempt := 0; attempt < 8; attempt++ {
		s = search{geometry: g}
		black, numbers = 0, 0
		sides := []int{2}
		if level > 1 {
			if level == 3 || rng.pick(2) == 1 {
				sides[0] = 3
			}
			sides = append(sides, 2)
		}
		if level == 3 && rng.pick(2) == 1 {
			sides = append(sides, 2)
		}
		target := n + level - 1
		for len(sides) < target {
			sides = append(sides, 1)
		}
		for _, side := range sides {
			rng.shuffle(order)
			placed := false
			for _, v := range order {
				if len(g.anchored[v]) < side {
					continue
				}
				b := g.anchored[v][side-1]
				if (b.cells|b.border)&black != 0 || !g.connected(black|b.cells) {
					continue
				}
				black |= b.cells
				numbers |= b.border
				for m := b.border; m != 0; m &= m - 1 {
					s.clues[bits.TrailingZeros64(m)] += b.area
				}
				placed = true
				break
			}
			if !placed && side == 1 {
				break
			}
		}
		for m := numbers; m != 0; m &= m - 1 {
			s.order = append(s.order, bits.TrailingZeros64(m))
		}
		// Start with every positive hint, then strip redundant ones.
		// If even the full board is ambiguous, try a new layout.
		if !s.unique(numbers) {
			continue
		}
		rng.shuffle(order)
		for _, v := range order {
			// Keep at least six clues, with decreasing density on larger boards.
			if bits.OnesCount64(numbers) <= 6 {
				break
			}
			clue := s.clues[v]
			if clue == 0 {
				continue
			}
			s.clues[v] = 0
			candidate := numbers &^ (1 << v)
			if s.unique(candidate) {
				numbers = candidate
			} else {
				s.clues[v] = clue
			}
		}
		break
	}
	p := Puzzle{Level: level, Size: n, Clues: make([][]int, n)}
	grid := make([][]int, n)
	for r := range n {
		p.Clues[r] = append([]int(nil), s.clues[r*n:(r+1)*n]...)
		grid[r] = make([]int, n)
		for c := range n {
			grid[r][c] = int((black >> (r*n + c)) & 1)
		}
	}
	if !Verify(p, grid) {
		return Puzzle{}, nil, errors.New("invalid generated tasquare board")
	}
	return p, grid, nil
}
