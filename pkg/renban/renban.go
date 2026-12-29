/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

// Package renban generates and verifies Renban Sudoku puzzles.
// The witness returned by Generate is deliberately kept
// separate from Puzzle, which contains only public clues.
package renban

import (
	"errors"
	"slices"
)

type Level struct {
	Difficulty int `json:"difficulty"`
	Size       int `json:"size"`
}

var Levels = []Level{{1, 4}, {2, 5}, {3, 6}}

var ErrDifficulty = errors.New("invalid renban difficulty")

func Size(difficulty int) int {
	if difficulty < 1 || difficulty > len(Levels) {
		return 0
	}
	return Levels[difficulty-1].Size
}

// Cage is a connected set of row-major cell indexes. Digits in it are an
// unordered consecutive set whose cardinality is len(Cells).
type Cage struct {
	Cells []int `json:"cells"`
}

type Puzzle struct {
	Difficulty int    `json:"difficulty"`
	Size       int    `json:"size"`
	Givens     []int  `json:"givens"`
	Cages      []Cage `json:"cages"`
}

// The 5×5 board uses five connected jigsaw boxes. Even sizes have
// rectangular boxes two rows high and n/2 columns wide.
var jigsaw = [...]int{
	0, 0, 0, 1, 1,
	0, 0, 2, 1, 1,
	3, 2, 2, 2, 1,
	3, 3, 2, 4, 4,
	3, 3, 4, 4, 4,
}

func box(cell, n int) int {
	if n == 5 {
		return jigsaw[cell]
	}
	return cell/n/2*2 + cell%n/(n/2)
}

func adjacent(a, b, n int) bool {
	ar, ac := a/n, a%n
	br, bc := b/n, b%n
	return (ar == br && abs(ac-bc) == 1) || (ac == bc && abs(ar-br) == 1)
}

func abs(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n == 0 || Size(p.Difficulty) != n || len(p.Givens) != n*n || len(p.Cages) == 0 {
		return false
	}
	seen := make([]bool, n*n)
	for _, digit := range p.Givens {
		if digit < 0 || digit > n {
			return false
		}
	}
	for _, cage := range p.Cages {
		if len(cage.Cells) < 1 || len(cage.Cells) > 4 {
			return false
		}
		for _, cell := range cage.Cells {
			if cell < 0 || cell >= n*n || seen[cell] {
				return false
			}
			seen[cell] = true
		}
		// Connectivity is independent of the serialization order.
		reached := []int{cage.Cells[0]}
		for i := 0; i < len(reached); i++ {
			for _, cell := range cage.Cells {
				if adjacent(reached[i], cell, n) && !slices.Contains(reached, cell) {
					reached = append(reached, cell)
				}
			}
		}
		if len(reached) != len(cage.Cells) {
			return false
		}
	}
	for _, ok := range seen {
		if !ok {
			return false
		}
	}
	return p.consistent(p.Givens, true)
}

func (p Puzzle) consistent(grid []int, partial bool) bool {
	n := p.Size
	if len(grid) != n*n {
		return false
	}
	for i, digit := range grid {
		if digit < 0 || digit > n || (!partial && digit == 0) {
			return false
		}
		if p.Givens[i] != 0 && digit != p.Givens[i] {
			return false
		}
	}
	rows, cols, boxes := make([]int, n), make([]int, n), make([]int, n)
	for i, digit := range grid {
		if digit == 0 {
			continue
		}
		r, c, b := i/n, i%n, box(i, n)
		bit := 1 << digit
		if (rows[r]|cols[c]|boxes[b])&bit != 0 {
			return false
		}
		rows[r] |= bit
		cols[c] |= bit
		boxes[b] |= bit
	}
	for _, cage := range p.Cages {
		values := make([]int, 0, len(cage.Cells))
		seen := make(map[int]bool, len(cage.Cells))
		for _, cell := range cage.Cells {
			digit := grid[cell]
			if digit == 0 {
				if partial {
					continue
				}
				return false
			}
			if seen[digit] {
				return false
			}
			seen[digit] = true
			values = append(values, digit)
		}
		if len(values) == 0 {
			continue
		}
		slices.Sort(values)
		if partial {
			// Missing intermediate digits can still be supplied by empty cells.
			if values[len(values)-1]-values[0] >= len(cage.Cells) {
				return false
			}
			continue
		}
		for i := 1; i < len(values); i++ {
			if values[i] != values[i-1]+1 {
				return false
			}
		}
	}
	return true
}

func Verify(p Puzzle, grid []int) bool {
	if !p.Valid() {
		return false
	}
	return p.consistent(grid, false)
}
