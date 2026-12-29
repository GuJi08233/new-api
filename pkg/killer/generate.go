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

package killer

import "slices"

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

// Permuting bands (or stacks) and then the lines inside each preserves boxes.
func (rng *random) lines(n, group int) []int {
	bands := make([]int, n/group)
	for i := range bands {
		bands[i] = i
	}
	rng.shuffle(bands)
	order := make([]int, n)
	for i, band := range bands {
		lines := order[i*group : (i+1)*group]
		for j := range lines {
			lines[j] = band*group + j
		}
		rng.shuffle(lines)
	}
	return order
}

// Generate returns a witness for tests. Only the puzzle is stored in a round.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	p := Puzzle{Level: level, Size: n, BoxRows: 2, BoxCols: n / 2, Clues: make([][]int, n)}
	rows, cols, digits := rng.lines(n, 2), rng.lines(n, n/2), rng.lines(n, n)
	grid := make([][]int, n)
	for r, y := range rows {
		p.Clues[r], grid[r] = make([]int, n), make([]int, n)
		for c, x := range cols {
			grid[r][c] = 1 + digits[(y%2*p.BoxCols+y/2+x)%n]
		}
	}
	// Grow disjoint cages from the remaining cells. A blocked frontier
	// simply closes a cage early, so generation has no retry loop.
	order := make([]int, n*n)
	for i := range order {
		order[i] = i
	}
	rng.shuffle(order)
	var taken [MaxSize * MaxSize]bool
	var choices [MaxSize * MaxSize]int
	var hints []int
	for _, first := range order {
		if taken[first] {
			continue
		}
		limit := 2 + rng.pick(level+1)
		if level == 3 && len(p.Cages) == 0 {
			limit = 5
		}
		cage := Cage{}
		used, next := 0, first
		for {
			d := grid[next/n][next%n]
			cage.Target += d
			cage.Cells = append(cage.Cells, next)
			taken[next] = true
			used |= 1 << d
			if len(cage.Cells) == limit {
				break
			}
			count := 0
			for v := 0; v < n*n; v++ {
				if taken[v] || used&(1<<grid[v/n][v%n]) != 0 {
					continue
				}
				for _, cell := range cage.Cells {
					if adjacent(cell, v, n) {
						choices[count] = v
						count++
						break
					}
				}
			}
			if count == 0 {
				break
			}
			next = choices[rng.pick(count)]
		}
		// Reserve one unknown per cage. Singleton targets already reveal a digit.
		hints = append(hints, cage.Cells[1:]...)
		slices.Sort(cage.Cells)
		p.Cages = append(p.Cages, cage)
	}
	rng.shuffle(hints)
	wanted := [...]int{0, 4, 6, 2}[level]
	for _, v := range hints[:min(wanted, len(hints))] {
		p.Clues[v/n][v%n] = grid[v/n][v%n]
	}
	return p, grid, nil
}
