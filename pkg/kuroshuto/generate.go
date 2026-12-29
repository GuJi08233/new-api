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

package kuroshuto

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

// A 7×7 board fits in one row-major mask.
type geometry struct {
	n                int
	all, left, right uint64
	jumps            [maxCells][MaxSize]uint64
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
		for d := 1; d < n; d++ {
			g.jumps[v][d] = landings(v, n, d)
		}
	}
	return g
}

var boards = [...]*geometry{newGeometry(5), newGeometry(6), newGeometry(7)}

// forced starts with only the numbered whites. A sole remaining target
// must be black. Its neighbors and every other target of a satisfied
// clue must be white. If this determines every cell the solution is unique.
// Inconclusive deductions never disqualify a player's answer.
func (g *geometry) forced(clues []int, numbers uint64) bool {
	black, white := uint64(0), numbers
	for {
		known := black | white
		for m := numbers; m != 0; m &= m - 1 {
			v := bits.TrailingZeros64(m)
			targets := g.jumps[v][clues[v]] &^ white
			if targets&black != 0 {
				white |= targets &^ black
			} else if targets != 0 && targets&(targets-1) == 0 {
				black |= targets
				white |= g.neighbors(targets)
			}
		}
		if black|white == g.all {
			return true
		}
		if black|white == known {
			return false
		}
	}
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	g := boards[level-1]
	order := make([]int, n*n)
	for i := range order {
		order[i] = i
	}
	clues := make([]int, n*n)
	var black uint64
	// Keep the last complete clue set if the bounded search is inconclusive.
	for attempt := 0; attempt < 16; attempt++ {
		rng.shuffle(order)
		black = 0
		for _, v := range order {
			next := black | 1<<v
			if g.jumps[v][1]&black != 0 || !g.connected(next) {
				continue
			}
			black = next
			if bits.OnesCount64(black) == n+2*(level-1) {
				break
			}
		}
		clear(clues)
		var numbers, covered uint64
		// Prefer a landing that hasn't been clued yet. A random starting
		// distance keeps short and long jumps in the mix.
		for _, v := range order {
			if black&(1<<v) != 0 {
				continue
			}
			start := rng.pick(n - 1)
			for i := range n - 1 {
				d := 1 + (start+i)%(n-1)
				hit := g.jumps[v][d] & black
				if hit == 0 || hit&(hit-1) != 0 {
					continue
				}
				clues[v] = d
				numbers |= 1 << v
				if hit&covered == 0 {
					covered |= hit
					break
				}
			}
		}
		if !g.forced(clues, numbers) {
			continue
		}
		rng.shuffle(order)
		for _, v := range order {
			if bits.OnesCount64(numbers) <= n+2 {
				break
			}
			if clues[v] == 0 {
				continue
			}
			fewer := numbers &^ (1 << v)
			if g.forced(clues, fewer) {
				clues[v] = 0
				numbers = fewer
			}
		}
		break
	}
	p := Puzzle{Level: level, Size: n, Clues: make([][]int, n)}
	grid := make([][]int, n)
	for r := range n {
		p.Clues[r] = clues[r*n : (r+1)*n : (r+1)*n]
		grid[r] = make([]int, n)
		for c := range n {
			grid[r][c] = int(black >> (r*n + c) & 1)
		}
	}
	if !Verify(p, grid) {
		return Puzzle{}, nil, errors.New("invalid generated kuroshuto board")
	}
	return p, grid, nil
}
