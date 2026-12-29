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

package fillmat

import "errors"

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

// Cover the first empty cell with a randomly ordered legal rectangle. This
// cell must be its top left corner, even when earlier tiles extend downwards.
var shapes = [...][2]int{{1, 1}, {1, 2}, {2, 1}, {1, 3}, {3, 1}, {1, 4}, {4, 1}, {2, 2}}

type tiling struct {
	n, budget int
	grid      [][]int
	rng       random
}

func (b *tiling) fits(r, c, h, w int) bool {
	if r+h > b.n || c+w > b.n {
		return false
	}
	area := h * w
	for y := r; y < r+h; y++ {
		if (c > 0 && b.grid[y][c-1] == area) || (c+w < b.n && b.grid[y][c+w] == area) {
			return false
		}
		for x := c; x < c+w; x++ {
			if b.grid[y][x] != 0 {
				return false
			}
		}
	}
	for x := c; x < c+w; x++ {
		if (r > 0 && b.grid[r-1][x] == area) || (r+h < b.n && b.grid[r+h][x] == area) {
			return false
		}
	}
	return true
}

func (b *tiling) cover(pos, digits int) bool {
	for pos < b.n*b.n && b.grid[pos/b.n][pos%b.n] != 0 {
		pos++
	}
	if pos == b.n*b.n {
		return digits == 0b11110
	}
	if b.budget <= 0 {
		return false
	}
	b.budget--
	r, c := pos/b.n, pos%b.n
	order := [...]int{0, 1, 2, 3, 4, 5, 6, 7}
	b.rng.shuffle(order[:])
	for _, i := range order {
		h, w := shapes[i][0], shapes[i][1]
		if !b.fits(r, c, h, w) {
			continue
		}
		for y := r; y < r+h; y++ {
			for x := c; x < c+w; x++ {
				b.grid[y][x] = h * w
			}
		}
		if b.cover(pos+1, digits|(1<<(h*w))) {
			return true
		}
		for y := r; y < r+h; y++ {
			clear(b.grid[y][c : c+w])
		}
	}
	return false
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	b := tiling{n: n, rng: random(seed), grid: make([][]int, n)}
	p := Puzzle{Level: level, Size: n, Clues: make([][]int, n)}
	for r := range n {
		b.grid[r] = make([]int, n)
		p.Clues[r] = make([]int, n)
	}
	// Bound backtracking for every seed. Alternating unequal bands also
	// cover all four digits, with no equal tiles sharing an edge.
	covered := false
	for range 3 {
		b.budget = 256
		if b.cover(0, 0) {
			covered = true
			break
		}
	}
	if !covered {
		bands := [3][2]string{{"44441", "22333"}, {"444422", "221333"}, {"1444422", "3331333"}}
		for r, row := range b.grid {
			for c := range row {
				row[c] = int(bands[level-1][r%2][c] - '0')
			}
		}
	}
	// Dig in shuffled order, keeping at least one clue for each digit.
	var remaining [5]int
	order := make([]int, n*n)
	for i := range order {
		order[i] = i
		d := b.grid[i/n][i%n]
		p.Clues[i/n][i%n] = d
		remaining[d]++
	}
	b.rng.shuffle(order)
	holes := [...]int{12, 20, 30}
	left := holes[level-1]
	for _, i := range order {
		d := p.Clues[i/n][i%n]
		if remaining[d] > 1 {
			p.Clues[i/n][i%n] = 0
			remaining[d]--
			left--
			if left == 0 {
				break
			}
		}
	}
	if left != 0 || !Verify(p, b.grid) {
		return Puzzle{}, nil, errors.New("invalid fillmat tiling")
	}
	return p, b.grid, nil
}
