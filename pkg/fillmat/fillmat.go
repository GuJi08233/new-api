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

// Package fillmat generates Fillmat boards and checks any legal solution.
package fillmat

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
var ErrLevel = errors.New("invalid fillmat level")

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

func square(rows [][]int, n int) bool {
	if len(rows) != n {
		return false
	}
	for _, row := range rows {
		if len(row) != n {
			return false
		}
	}
	return true
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || !square(p.Clues, n) {
		return false
	}
	givens := 0
	for _, row := range p.Clues {
		for _, v := range row {
			if v < 0 || v > 4 {
				return false
			}
			if v != 0 {
				givens++
			}
		}
	}
	return givens > 0 && givens < n*n
}

// Verify checks the submitted grid alone against the public clues. Equal
// rectangles may touch diagonally. Sharing an edge merges them into a single
// orthogonal component, which must be solid and have exactly its digit's area.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || !square(grid, n) {
		return false
	}
	var seen [maxCells]bool
	var queue [maxCells]int
	for r, row := range grid {
		for c, digit := range row {
			if digit < 1 || digit > 4 || (p.Clues[r][c] != 0 && p.Clues[r][c] != digit) {
				return false
			}
			start := r*n + c
			if seen[start] {
				continue
			}
			top, bottom, left, right := r, r, c, c
			seen[start], queue[0] = true, start
			count := 1
			for i := 0; i < count; i++ {
				y, x := queue[i]/n, queue[i]%n
				top, bottom = min(top, y), max(bottom, y)
				left, right = min(left, x), max(right, x)
				for _, d := range [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}} {
					ny, nx := y+d[0], x+d[1]
					if ny < 0 || nx < 0 || ny >= n || nx >= n || grid[ny][nx] != digit {
						continue
					}
					next := ny*n + nx
					if !seen[next] {
						seen[next], queue[count] = true, next
						count++
					}
				}
			}
			if count != digit || (bottom-top+1)*(right-left+1) != count {
				return false
			}
		}
	}
	return true
}
