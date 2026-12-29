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

// Package killer generates Killer Sudoku and verifies any legal completion.
package killer

import "errors"

const MaxSize = 6

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 4}, {2, 6}, {3, 6}}
var ErrLevel = errors.New("invalid killer level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Cells are zero-based row-major indices, in arbitrary order.
type Cage struct {
	Cells  []int `json:"cells"`
	Target int   `json:"target"`
}

type Puzzle struct {
	Level   int     `json:"level"`
	Size    int     `json:"size"`
	BoxRows int     `json:"box_rows"`
	BoxCols int     `json:"box_cols"`
	Clues   [][]int `json:"clues"`
	Cages   []Cage  `json:"cages"`
}

func adjacent(a, b, n int) bool {
	return a/n == b/n && (a-b == 1 || b-a == 1) || a-b == n || b-a == n
}

func (c Cage) connected(n int) bool {
	reached := uint64(1) << c.Cells[0]
	for {
		before := reached
		for _, a := range c.Cells {
			if reached&(1<<a) == 0 {
				continue
			}
			for _, b := range c.Cells {
				if adjacent(a, b, n) {
					reached |= 1 << b
				}
			}
		}
		if reached == before {
			break
		}
	}
	for _, cell := range c.Cells {
		if reached&(1<<cell) == 0 {
			return false
		}
	}
	return true
}

// Valid checks the public geometry and the local consistency of givens.
// An empty clue matrix (all zero digits) is legal.
func (p Puzzle) Valid() bool {
	n := p.Size
	if n == 0 || n != Size(p.Level) || p.BoxRows != 2 || p.BoxCols != n/2 || len(p.Cages) > n*n {
		return false
	}
	var covered uint64
	for _, cage := range p.Cages {
		if len(cage.Cells) == 0 || len(cage.Cells) > n {
			return false
		}
		for _, cell := range cage.Cells {
			if cell < 0 || cell >= n*n || covered&(1<<cell) != 0 {
				return false
			}
			covered |= 1 << cell
		}
		if !cage.connected(n) {
			return false
		}
	}
	return covered == (uint64(1)<<(n*n))-1 && p.consistent(p.Clues, true)
}

func (p Puzzle) consistent(grid [][]int, partial bool) bool {
	n := p.Size
	if len(grid) != n {
		return false
	}
	var rows, cols, boxes [MaxSize]int
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, digit := range row {
			if partial && digit == 0 {
				continue
			}
			if digit < 1 || digit > n || (p.Clues[r][c] != 0 && p.Clues[r][c] != digit) {
				return false
			}
			box := r/p.BoxRows*(n/p.BoxCols) + c/p.BoxCols
			bit := 1 << digit
			if (rows[r]|cols[c]|boxes[box])&bit != 0 {
				return false
			}
			rows[r] |= bit
			cols[c] |= bit
			boxes[box] |= bit
		}
	}
	for _, cage := range p.Cages {
		used, sum, missing := 0, 0, 0
		for _, cell := range cage.Cells {
			d := grid[cell/n][cell%n]
			if d == 0 {
				missing++
				continue
			}
			if used&(1<<d) != 0 {
				return false
			}
			used |= 1 << d
			sum += d
		}
		if !possibleSum(n, used, missing, cage.Target-sum) {
			return false
		}
	}
	return true
}

// Enumerate combinations of unused digits, at most 2^6 subsets.
func possibleSum(maxDigit, used, count, sum int) bool {
	if count == 0 {
		return sum == 0
	}
	for d := maxDigit; d >= count; d-- {
		if used&(1<<d) == 0 && possibleSum(d-1, used, count-1, sum-d) {
			return true
		}
	}
	return false
}

// Verify relies only on the published puzzle. It never regenerates a witness.
func Verify(p Puzzle, grid [][]int) bool {
	return p.Valid() && p.consistent(grid, false)
}
