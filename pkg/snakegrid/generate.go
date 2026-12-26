// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

package snakegrid

type random uint32

// draw is intentionally the same unsigned LCG and scaled multiply used by
// the browser engine. The product is exact in JavaScript's Number for all
// limits used by this package.
func (rng *random) draw(limit int) int {
	*rng = *rng*1664525 + 1013904223
	if limit <= 1 {
		return 0
	}
	return int(uint64(*rng) * uint64(limit) >> 32)
}

func shuffle(rng *random, values []int) {
	for i := len(values) - 1; i > 0; i-- {
		j := rng.draw(i + 1)
		values[i], values[j] = values[j], values[i]
	}
}

// Generate returns a deterministic puzzle and one valid answer. A short
// randomized self-avoiding growth is restarted from the same PRNG stream
// until the requested density and bend count are reached. The bounded board
// makes this considerably cheaper than a general-purpose solver.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	low := (n*n*35 + 99) / 100
	high := n * n * 55 / 100
	var best []int
	bestBends := -1
	for restart := 0; restart < 1024; restart++ {
		target := low + rng.draw(high-low+1)
		head := rng.draw(n * n)
		path := []int{head}
		occupied := make([]bool, n*n)
		occupied[head] = true
		directionsTaken := make([]int, 0, target-1)
		for len(path) < target {
			current := path[len(path)-1]
			r, c := current/n, current%n
			candidates := [4]int{}
			candidateCount := 0
			for direction, delta := range directions {
				rr, cc := r+delta[0], c+delta[1]
				if rr < 0 || rr >= n || cc < 0 || cc >= n {
					continue
				}
				next := rr*n + cc
				if occupied[next] || hasOtherOrthogonalNeighbor(occupied, n, rr, cc, current) {
					continue
				}
				occupied[next] = true
				if checkerboardTouch(occupied, n, rr, cc) {
					occupied[next] = false
					continue
				}
				occupied[next] = false
				candidates[candidateCount] = direction
				candidateCount++
			}
			if candidateCount == 0 {
				break
			}
			order := candidates[:candidateCount]
			shuffle(&rng, order)
			direction := order[0]
			rr, cc := r+directions[direction][0], c+directions[direction][1]
			next := rr*n + cc
			occupied[next] = true
			path = append(path, next)
			directionsTaken = append(directionsTaken, direction)
		}
		bends := 0
		for i := 1; i < len(directionsTaken); i++ {
			if directionsTaken[i] != directionsTaken[i-1] {
				bends++
			}
		}
		if len(path) > len(best) || len(path) == len(best) && bends > bestBends {
			best = append(best[:0], path...)
			bestBends = bends
		}
		if len(path) >= low && bends >= n-1 {
			return puzzleFromPath(level, n, path), pathGrid(n, path), nil
		}
	}
	// This fallback is defensive. The fixed PRNG/restart budget has ample
	// margin for all supported sizes, but returning a valid lower-density path
	// is preferable to exposing an uninitialized puzzle if a future size is
	// added without tuning the budget.
	if len(best) >= 2 {
		return puzzleFromPath(level, n, best), pathGrid(n, best), nil
	}
	return Puzzle{}, nil, ErrLevel
}

func hasOtherOrthogonalNeighbor(occupied []bool, n, r, c, current int) bool {
	for _, delta := range directions {
		rr, cc := r+delta[0], c+delta[1]
		if rr >= 0 && rr < n && cc >= 0 && cc < n && occupied[rr*n+cc] && rr*n+cc != current {
			return true
		}
	}
	return false
}

func checkerboardTouch(occupied []bool, n, r, c int) bool {
	for rr := maxInt(0, r-1); rr <= minInt(n-2, r); rr++ {
		for cc := maxInt(0, c-1); cc <= minInt(n-2, c); cc++ {
			a := occupied[rr*n+cc]
			b := occupied[rr*n+cc+1]
			c1 := occupied[(rr+1)*n+cc]
			d := occupied[(rr+1)*n+cc+1]
			if a && d && !b && !c1 || b && c1 && !a && !d {
				return true
			}
		}
	}
	return false
}

func puzzleFromPath(level, n int, path []int) Puzzle {
	rows := make([]int, n)
	cols := make([]int, n)
	for _, cell := range path {
		rows[cell/n]++
		cols[cell%n]++
	}
	return Puzzle{
		Level:     level,
		Size:      n,
		RowClues:  rows,
		ColClues:  cols,
		Head:      Point{Row: path[0] / n, Col: path[0] % n},
		Tail:      Point{Row: path[len(path)-1] / n, Col: path[len(path)-1] % n},
		Obstacles: []Point{},
	}
}

func pathGrid(n int, path []int) [][]int {
	cells := make([]int, n*n)
	for _, cell := range path {
		cells[cell] = Black
	}
	grid := make([][]int, n)
	for r := range grid {
		grid[r] = cells[r*n : (r+1)*n : (r+1)*n]
	}
	return grid
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}
