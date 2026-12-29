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

package sashigane

import (
	"math"
	"math/bits"
	"math/rand/v2"
	"slices"
)

type piece struct {
	mask uint64
	bend int
}

type placements struct {
	n           int
	left, right uint64
	first       [MaxSize * MaxSize][]piece
}

// Enumerate individual legal placements, indexed by the first square they
// cover. At each step every tiling of the remaining board uses one of these.
func possiblePieces(n int) *placements {
	p := &placements{n: n}
	for i := range n * n {
		r, c := i/n, i%n
		if c == 0 {
			p.left |= 1 << i
		}
		if c == n-1 {
			p.right |= 1 << i
		}
		for _, dx := range []int{-1, 1} {
			row := uint64(1) << i
			for x := c + dx; x >= 0 && x < n; x += dx {
				row |= 1 << (r*n + x)
				for _, dy := range []int{-1, 1} {
					mask := row
					for y := r + dy; y >= 0 && y < n; y += dy {
						mask |= 1 << (y*n + c)
						k := bits.TrailingZeros64(mask)
						p.first[k] = append(p.first[k], piece{mask, i})
					}
				}
			}
		}
	}
	return p
}

var catalog = [...]*placements{nil, possiblePieces(6), possiblePieces(7), possiblePieces(8)}

// Every remaining square must see a potential bend along an unobstructed
// row or column. Propagate the two rays separately to avoid turning twice.
func (p *placements) feasible(free uint64) bool {
	h := free & ((free&^p.right)<<1 | (free&^p.left)>>1)
	v := free & (free<<p.n | free>>p.n)
	x, y := h&v, h&v
	for step := 1; step < p.n && x|y != free; step++ {
		x |= h & ((x&^p.right)<<1 | (x&^p.left)>>1)
		y |= v & (y<<p.n | y>>p.n)
	}
	return x|y == free
}

func (p *placements) tile(rng *rand.Rand, free uint64, placed []piece, budget *int) []piece {
	if free == 0 {
		return placed
	}
	choices := p.first[bits.TrailingZeros64(free)]
	if len(choices) == 0 {
		return nil
	}
	*budget--
	start := rng.IntN(len(choices))
	for k := range choices {
		if *budget <= 0 {
			return nil
		}
		part := choices[(start+k)%len(choices)]
		if free&part.mask != part.mask || !p.feasible(free^part.mask) {
			continue
		}
		if result := p.tile(rng, free^part.mask, append(placed, part), budget); result != nil {
			return result
		}
	}
	return nil
}

// Generate returns a public puzzle and one witness. Every region contributes
// a clue. Higher levels hide more bends and areas, leaving more to infer.
func Generate(level int, seed uint32) (Puzzle, Edges, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Edges{}, ErrLevel
	}
	rng := rand.New(rand.NewPCG(uint64(seed), uint64(level)))
	// Restart deep branches deterministically. The last pass is exhaustive,
	// so even an unlucky stream cannot fail to produce a cover.
	storage := make([]piece, 0, n*n/3)
	var parts []piece
	for attempt := 0; parts == nil; attempt++ {
		budget := 128
		if attempt >= 32 {
			budget = math.MaxInt
		}
		parts = catalog[level].tile(rng, uint64(1)<<(n*n)-1, storage, &budget)
	}
	rng.Shuffle(len(parts), func(i, j int) { parts[i], parts[j] = parts[j], parts[i] })
	p := Puzzle{Level: level, Size: n}
	var owner [MaxSize * MaxSize]int
	for id, part := range parts {
		for cells := part.mask; cells != 0; cells &= cells - 1 {
			owner[bits.TrailingZeros64(cells)] = id
		}
		b := part.bend
		circle := id < 2 || id != 2 && rng.IntN(10) < 10-2*level
		if circle {
			q := Clue{R: b / n, C: b % n, Type: "circle"}
			if id == 0 || id > 1 && rng.IntN(10) < 10-2*level {
				q.Number = bits.OnesCount64(part.mask)
			}
			p.Clues = append(p.Clues, q)
		}
		if circle && rng.IntN(10) >= 9-2*level {
			continue
		}
		leg := part.mask &^ (uint64(1) << b)
		for skip := rng.IntN(bits.OnesCount64(leg)); skip > 0; skip-- {
			leg &= leg - 1
		}
		i := bits.TrailingZeros64(leg)
		q := Clue{R: i / n, C: i % n, Type: "arrow"}
		switch {
		case q.R < b/n:
			q.Dir = "D"
		case q.R > b/n:
			q.Dir = "U"
		case q.C < b%n:
			q.Dir = "R"
		default:
			q.Dir = "L"
		}
		p.Clues = append(p.Clues, q)
	}
	// Row-major order reveals no grouping or search order.
	slices.SortFunc(p.Clues, func(a, b Clue) int { return (a.R-b.R)*n + a.C - b.C })
	e := Edges{HEdges: make([][]int, n-1), VEdges: make([][]int, n)}
	for r := range n {
		if r < n-1 {
			e.HEdges[r] = make([]int, n)
		}
		e.VEdges[r] = make([]int, n-1)
		for c := range n {
			i := r*n + c
			if r < n-1 && owner[i] != owner[i+n] {
				e.HEdges[r][c] = 1
			}
			if c < n-1 && owner[i] != owner[i+1] {
				e.VEdges[r][c] = 1
			}
		}
	}
	return p, e, nil
}
