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

// Package antiknight generates and verifies Anti-Knight Sudoku puzzles.
// The 5×5 introductory board is a Latin square without boxes.
package antiknight

import "errors"

const MaxSize = 9

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, MaxSize}}
var ErrLevel = errors.New("invalid antiknight level")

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

// Visit each knight edge once, looking back at already checked rows.
var previous = [4][2]int{{-2, -1}, {-2, 1}, {-1, -2}, {-1, 2}}

func (p Puzzle) Valid() bool {
	return p.Size > 0 && p.Size == Size(p.Level) && p.check(p.Clues, false)
}

// Verify checks the submitted grid against the public puzzle alone.
func Verify(p Puzzle, grid [][]int) bool {
	return p.Valid() && p.check(grid, true)
}

func (p Puzzle) check(grid [][]int, complete bool) bool {
	n := p.Size
	if len(grid) != n {
		return false
	}
	var columns, boxes [MaxSize]uint16
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		var used uint16
		for c, d := range row {
			if !complete && d == 0 {
				continue
			}
			if d < 1 || d > n || (p.Clues[r][c] != 0 && p.Clues[r][c] != d) {
				return false
			}
			bit := uint16(1) << d
			if (used|columns[c])&bit != 0 {
				return false
			}
			used |= bit
			columns[c] |= bit
			if n != 5 {
				box := r/(n/3)*(n/3) + c/3
				if boxes[box]&bit != 0 {
					return false
				}
				boxes[box] |= bit
			}
			for _, step := range previous {
				y, x := r+step[0], c+step[1]
				if y >= 0 && x >= 0 && x < n && grid[y][x] == d {
					return false
				}
			}
		}
	}
	return true
}
