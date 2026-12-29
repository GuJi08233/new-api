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

package sandwich

// The fixture generator in the client uses the same unsigned arithmetic.
type random uint32

func (rng *random) permutation(n int) []int {
	order := make([]int, n)
	for i := range order {
		order[i] = i
	}
	for i := n - 1; i > 0; i-- {
		*rng = *rng*1664525 + 1013904223
		j := int(uint64(*rng) * uint64(i+1) >> 32)
		order[i], order[j] = order[j], order[i]
	}
	return order
}

// In the cyclic square, 1 and N occupy consecutive residues. Each pair of
// consecutive residues placed side by side creates one zero clue on the
// opposite axis. Keep a mix of zero and positive sums, with bounded retries.
func (rng *random) axis(n int) []int {
	for range 8 {
		order := rng.permutation(n)
		zeros := 0
		for i, a := range order[1:] {
			d := (a - order[i] + n) % n
			if d == 1 || d == n-1 {
				zeros++
			}
		}
		if zeros > 0 && zeros <= n/2 {
			return order
		}
	}
	return []int{0, 1, 3, 2, 4, 5}[:n]
}

// Generate returns a witness for tests only. The session stores just Puzzle.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	rows, cols := rng.axis(n), rng.axis(n)
	symbols := []int{1, n}
	for _, v := range rng.permutation(n - 2) {
		symbols = append(symbols, v+2)
	}
	p := Puzzle{Level: level, Size: n, Clues: make([][]int, n), RowClues: make([]int, n), ColClues: make([]int, n)}
	grid := make([][]int, n)
	for r := range grid {
		p.Clues[r] = make([]int, n)
		grid[r] = make([]int, n)
		for c := range grid[r] {
			grid[r][c] = symbols[(rows[r]+cols[c])%n]
		}
		p.RowClues[r] = sandwichSum(grid[r])
	}
	column := make([]int, n)
	for c := range column {
		for r := range grid {
			column[r] = grid[r][c]
		}
		p.ColClues[c] = sandwichSum(column)
	}
	// On hard, hide one positive clue per axis. At least two remain.
	if level == 3 {
		for _, clues := range [][]int{p.RowClues, p.ColClues} {
			for _, i := range rng.permutation(n) {
				if clues[i] > 0 {
					clues[i] = -1
					break
				}
			}
		}
	}
	// Cover every row and column, with one extra given per size increase.
	givens := rng.permutation(n)
	for r, c := range givens {
		p.Clues[r][c] = grid[r][c]
	}
	for _, r := range rng.permutation(n)[:level-1] {
		c := givens[(r+1)%n]
		p.Clues[r][c] = grid[r][c]
	}
	return p, grid, nil
}
