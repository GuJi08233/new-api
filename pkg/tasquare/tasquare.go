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

// Package tasquare generates Tasquare boards and checks any legal solution.
package tasquare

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
var ErrLevel = errors.New("invalid tasquare level")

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
	count, largest := 0, 0
	for _, row := range p.Clues {
		for _, clue := range row {
			if clue < 0 {
				return false
			}
			if clue > 0 {
				count++
				largest = max(largest, clue)
			}
		}
	}
	return count > 0 && largest <= n*n-count
}

// Verify labels the submitted cells directly. No seed, generation constraints
// or reference solution participate in settlement.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || !square(grid, n) {
		return false
	}
	var ids, areas, queue [maxCells]int
	components, whites := 0, 0
	for v := range n * n {
		if ids[v] != 0 {
			continue
		}
		r, c := v/n, v%n
		color := grid[r][c]
		if color != 0 && color != 1 {
			return false
		}
		components++
		if color == 0 {
			whites++
			if whites > 1 {
				return false
			}
		}
		top, bottom, left, right := r, r, c, c
		queue[0], ids[v] = v, components
		end := 1
		for i := 0; i < end; i++ {
			x := queue[i]
			y, z := x/n, x%n
			top, bottom, left, right = min(top, y), max(bottom, y), min(left, z), max(right, z)
			for _, u := range [4]int{x - n, x + 1, x + n, x - 1} {
				if u < 0 || u >= n*n || (u/n != y && u%n != z) || ids[u] != 0 || grid[u/n][u%n] != color {
					continue
				}
				queue[end], ids[u] = u, components
				end++
			}
		}
		if color == 1 {
			side := bottom - top + 1
			if right-left+1 != side || side*side != end {
				return false
			}
			areas[components-1] = end
		}
	}
	if whites != 1 || components < 2 {
		return false
	}
	for r, row := range p.Clues {
		for c, clue := range row {
			if clue == 0 {
				continue
			}
			if grid[r][c] != 0 {
				return false
			}
			v, sum := r*n+c, 0
			var seen uint64
			for _, u := range [4]int{v - n, v + 1, v + n, v - 1} {
				if u < 0 || u >= n*n || (u/n != r && u%n != c) {
					continue
				}
				id := ids[u] - 1
				bit := uint64(1) << id
				if seen&bit == 0 {
					seen |= bit
					sum += areas[id]
				}
			}
			if sum != clue {
				return false
			}
		}
	}
	return true
}
