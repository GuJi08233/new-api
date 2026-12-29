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

// Package lookair generates Look-Air boards and checks any legal solution.
package lookair

import "errors"

const (
	MaxSize  = 7
	maxCells = MaxSize * MaxSize
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, MaxSize}}
var ErrLevel = errors.New("invalid lookair level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Clues [][]int `json:"clues"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || len(p.Clues) != n {
		return false
	}
	for r, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for c, clue := range row {
			height := min(r+2, n) - max(r-1, 0)
			width := min(c+2, n) - max(c-1, 0)
			if clue < -1 || clue > height*width {
				return false
			}
		}
	}
	return true
}

// Verify uses only the public clues and the submitted binary grid. In
// particular, a numbered cell can itself be black and counts in its window.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	var black uint64
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, cell := range row {
			if cell != 0 && cell != 1 {
				return false
			}
			black |= uint64(cell) << (r*n + c)
		}
	}
	if !legalSquares(black, n) {
		return false
	}
	for r, row := range p.Clues {
		for c, clue := range row {
			if clue < 0 {
				continue
			}
			count := 0
			for y := max(0, r-1); y <= min(n-1, r+1); y++ {
				for x := max(0, c-1); x <= min(n-1, c+1); x++ {
					count += grid[y][x]
				}
			}
			if count != clue {
				return false
			}
		}
	}
	return true
}

// The first cell in a new horizontal run fixes the side of its square.
// Every subsequent row must contain exactly that same run until the
// square ends. A further touching row would extend the component.
func legalSquares(black uint64, n int) bool {
	if black == 0 {
		return false
	}
	var sides [maxCells]int
	for i := 0; i < n*n; i++ {
		if sides[i] != 0 || black>>i&1 == 0 {
			continue
		}
		row, col := i/n, i%n
		k := 1
		for col+k < n && black>>(i+k)&1 != 0 {
			k++
		}
		if row+k > n {
			return false
		}
		run := (uint64(1)<<k - 1) << i
		for y := 0; y < k; y++ {
			start := i + y*n
			if black&run != run ||
				(col > 0 && black>>(start-1)&1 != 0) ||
				(col+k < n && black>>(start+k)&1 != 0) {
				return false
			}
			for j := start; j < start+k; j++ {
				sides[j] = k
			}
			run <<= n
		}
		if black&run != 0 {
			return false
		}
	}
	// Only consecutive runs can see one another. Scan every shared line
	// independently: a blocker on one line need not block the others.
	var above [MaxSize]int
	for r := 0; r < n; r++ {
		left := 0
		for c := 0; c < n; c++ {
			i := r*n + c
			k := sides[i]
			if k == 0 {
				continue
			}
			if (c > 0 && sides[i-1] == 0 && left == k) ||
				(r > 0 && sides[i-n] == 0 && above[c] == k) {
				return false
			}
			left, above[c] = k, k
		}
	}
	return true
}
