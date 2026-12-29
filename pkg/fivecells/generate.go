// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU Affero General Public License for more details.

package fivecells

import (
	"cmp"
	"errors"
	"math/bits"
	"math/rand/v2"
	"slices"
)

// A board fits in one word. Each cell in a pentomino has at least one
// neighbour, so two bit planes encode all its boundary counts (0..3).
type piece struct {
	cells, low, high uint64
}

type layout struct {
	full      uint64
	neighbors []uint64
	byFirst   [][]piece
}

// Enumerate all fixed orientations by growing connected sets, including
// pieces with holes in a row. Sorting removes any dependence on map order.
func enumerate(l Level) layout {
	n := l.Rows * l.Cols
	b := layout{1<<n - 1, make([]uint64, n), make([][]piece, n)}
	sets := make(map[uint64]bool, n)
	for i := range n {
		bit := uint64(1) << i
		sets[bit] = true
		adj := bit<<l.Cols | bit>>l.Cols
		if i%l.Cols > 0 {
			adj |= bit >> 1
		}
		if i%l.Cols < l.Cols-1 {
			adj |= bit << 1
		}
		b.neighbors[i] = adj & b.full
	}
	for size := 1; size < Area; size++ {
		next := make(map[uint64]bool)
		for cells := range sets {
			var fringe uint64
			for rest := cells; rest != 0; rest &= rest - 1 {
				fringe |= b.neighbors[bits.TrailingZeros64(rest)]
			}
			for fringe &^= cells; fringe != 0; fringe &= fringe - 1 {
				next[cells|(fringe&-fringe)] = true
			}
		}
		sets = next
	}
	for cells := range sets {
		p := piece{cells: cells}
		for rest := cells; rest != 0; rest &= rest - 1 {
			i := bits.TrailingZeros64(rest)
			count := 4 - bits.OnesCount64(cells&b.neighbors[i])
			p.low |= uint64(count&1) << i
			p.high |= uint64(count>>1) << i
		}
		first := bits.TrailingZeros64(cells)
		b.byFirst[first] = append(b.byFirst[first], p)
	}
	for _, placements := range b.byFirst {
		slices.SortFunc(placements, func(a, b piece) int { return cmp.Compare(a.cells, b.cells) })
	}
	return b
}

var boards = []layout{enumerate(Levels[0]), enumerate(Levels[1]), enumerate(Levels[2])}

func (b *layout) divisible(empty uint64) bool {
	for empty != 0 {
		group := empty & -empty
		for frontier := group; frontier != 0; {
			var adj uint64
			for ; frontier != 0; frontier &= frontier - 1 {
				adj |= b.neighbors[bits.TrailingZeros64(frontier)]
			}
			frontier = (adj & empty) &^ group
			group |= frontier
		}
		if bits.OnesCount64(group)%Area != 0 {
			return false
		}
		empty &^= group
	}
	return true
}

type search struct {
	*layout
	rng    *rand.Rand
	pieces [MaxCols]piece
	nodes  int
	dead   map[uint64]bool
	// When set, look for a second tiling matching the given clues.
	target           *[MaxCols]piece
	shown, low, high uint64
}

// Always cover the first free square. Each partition thus has exactly one
// search path. During generation rotate the candidate list randomly at
// every node. During clue selection prune mismatches before recursing.
func (s *search) cover(empty uint64, depth int, different bool) bool {
	if empty == 0 {
		return s.target == nil || different
	}
	// A failed remainder stays impossible as more clues are revealed.
	if different && s.dead[empty] {
		return false
	}
	s.nodes--
	if s.nodes < 0 {
		return false
	}
	options := s.byFirst[bits.TrailingZeros64(empty)]
	start := 0
	if s.target == nil {
		start = s.rng.IntN(len(options))
	}
	for j := range options {
		p := options[(start+j)%len(options)]
		if p.cells&empty != p.cells {
			continue
		}
		if s.target != nil && ((p.low^s.low)|(p.high^s.high))&p.cells&s.shown != 0 {
			continue
		}
		left := empty ^ p.cells
		if !s.divisible(left) {
			continue
		}
		s.pieces[depth] = p
		if s.cover(left, depth+1, different || (s.target != nil && p != s.target[depth])) {
			return true
		}
		if s.nodes < 0 {
			break
		}
	}
	if different && s.nodes >= 0 {
		s.dead[empty] = true
	}
	return false
}

func randomCell(rng *rand.Rand, cells uint64) uint64 {
	for i := rng.IntN(bits.OnesCount64(cells)); i > 0; i-- {
		cells &= cells - 1
	}
	return cells & -cells
}

func Generate(level int, seed uint32) (Puzzle, Edges, error) {
	rows, cols := Size(level)
	if rows == 0 {
		return Puzzle{}, Edges{}, ErrLevel
	}
	rng := rand.New(rand.NewPCG(uint64(seed), uint64(level)))
	for range 32 {
		s := search{layout: &boards[level-1], rng: rng, nodes: 2000}
		if !s.cover(s.full, 0, false) {
			continue
		}
		answer := s.pieces
		s.target = &answer
		// Spread clues across every piece, with more hints on smaller boards.
		for _, p := range answer[:rows*cols/Area] {
			s.low |= p.low
			s.high |= p.high
			s.shown |= randomCell(rng, p.cells)
			s.shown |= randomCell(rng, p.cells&^s.shown)
		}
		for bits.OnesCount64(s.shown) < []int{15, 14, 16}[level-1] {
			s.shown |= randomCell(rng, s.full&^s.shown)
		}
		// Reveal a distinguishing clue for each counterexample. If even
		// the full counts coincide, discard this board and deal another.
		s.nodes = 5000
		s.dead = make(map[uint64]bool)
		for s.cover(s.full, 0, false) {
			var diff uint64
			for _, p := range s.pieces[:rows*cols/Area] {
				diff |= ((p.low ^ s.low) | (p.high ^ s.high)) & p.cells
			}
			if diff == 0 {
				s.nodes = -1
				break
			}
			s.shown |= randomCell(rng, diff)
		}
		if s.nodes < 0 || bits.OnesCount64(s.shown) > rows*cols*2/3 {
			continue
		}
		p := Puzzle{level, rows, cols, make([][]int, rows)}
		e := Edges{make([][]int, rows-1), make([][]int, rows)}
		for r := range rows {
			p.Clues[r] = make([]int, cols)
			if r < rows-1 {
				e.HEdges[r] = make([]int, cols)
			}
			e.VEdges[r] = make([]int, cols-1)
			for c := range cols {
				i := r*cols + c
				p.Clues[r][c] = NoClue
				if s.shown>>i&1 != 0 {
					p.Clues[r][c] = int(s.low>>i&1) + 2*int(s.high>>i&1)
				}
			}
		}
		for _, tile := range answer[:rows*cols/Area] {
			for rest := tile.cells; rest != 0; rest &= rest - 1 {
				i := bits.TrailingZeros64(rest)
				r, c := i/cols, i%cols
				if r < rows-1 && tile.cells>>(i+cols)&1 == 0 {
					e.HEdges[r][c] = 1
				}
				if c < cols-1 && tile.cells>>(i+1)&1 == 0 {
					e.VEdges[r][c] = 1
				}
			}
		}
		return p, e, nil
	}
	return Puzzle{}, Edges{}, errors.New("fivecells: no distinct partition within search budget")
}
