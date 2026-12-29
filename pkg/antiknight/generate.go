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

package antiknight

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

// Each row is a cyclic shift of one permutation. Within a band, offsets
// differ by multiples of three, covering every digit in each box. Across
// all bands consecutive shifts never differ by ±2 (mod n), and shifts two
// rows apart never differ by ±1. Reflections preserve both properties.
var offsets = [][]int{
	{0, 1, 2, 3, 4},
	{0, 3, 2, 5, 4, 1},
	{0, 3, 6, 1, 4, 7, 2, 5, 8},
	{0, 3, 6, 1, 4, 7, 8, 2, 5},
	{0, 3, 6, 5, 2, 8, 4, 1, 7},
	{0, 3, 6, 7, 1, 4, 5, 2, 8},
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	shifts := offsets[level-1]
	if n == 9 {
		shifts = offsets[2+rng.pick(len(offsets)-2)]
	}
	flipRows, flipCols := rng.pick(2) == 1, rng.pick(2) == 1
	digits := make([]int, n)
	for i := range digits {
		digits[i] = i + 1
	}
	rng.shuffle(digits)
	grid := make([][]int, n)
	p := Puzzle{Level: level, Size: n, Clues: make([][]int, n)}
	for r := range n {
		y := r
		if flipRows {
			y = n - 1 - r
		}
		grid[r] = make([]int, n)
		for c := range n {
			x := c
			if flipCols {
				x = n - 1 - c
			}
			grid[r][c] = digits[(shifts[y]+x)%n]
		}
		p.Clues[r] = make([]int, n)
	}

	// Remove a digit only when its peers still exclude every alternative.
	// Reversing the removals gives a solution by singles in bounded time.
	order := make([]int, n*n)
	// A shuffled order can stall with fewer than half the cells empty.
	// Try a second shuffle for variety, then fall back to row-major order,
	// which reaches the target for all shift patterns and reflections.
	for attempt := 0; attempt < 3; attempt++ {
		for r := range n {
			copy(p.Clues[r], grid[r])
		}
		for i := range order {
			order[i] = i
		}
		if attempt < 2 {
			rng.shuffle(order)
		}
		if removeClues(p, order) >= n*n/2 {
			break
		}
	}
	return p, grid, nil
}

func removeClues(p Puzzle, order []int) int {
	n := p.Size
	remaining := n * n
	target := [...]int{12, 14, 29}[p.Level-1]
	for _, cell := range order {
		r, c := cell/n, cell%n
		var blocked uint16
		for y, row := range p.Clues {
			for x, d := range row {
				if d == 0 || (r == y && c == x) {
					continue
				}
				dr, dc := r-y, c-x
				if r == y || c == x || dr*dr+dc*dc == 5 ||
					(n != 5 && r/(n/3) == y/(n/3) && c/3 == x/3) {
					blocked |= 1 << d
				}
			}
		}
		if bits.OnesCount16(blocked) == n-1 {
			p.Clues[r][c] = 0
			remaining--
			if remaining == target {
				break
			}
		}
	}
	return n*n - remaining
}
