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

// Package dosunfuwari generates Dosun-Fuwari boards and checks any legal solution.
package dosunfuwari

import "errors"

const (
	MaxSize  = 8
	maxCells = MaxSize * MaxSize
	Balloon  = 1
	Iron     = 2
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 7}, {3, MaxSize}}
var ErrLevel = errors.New("invalid dosunfuwari level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level   int      `json:"level"`
	Size    int      `json:"size"`
	Walls   [][]bool `json:"walls"`
	Regions [][]int  `json:"regions"`
}

func square[T any](rows [][]T, n int) bool {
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

func (p Puzzle) Valid() bool { return p.regionCount() > 0 }

// Flood each label once. A second component of a seen label, a hole in
// the ID range or an isolated white cell invalidates the public board.
func (p Puzzle) regionCount() int {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || !square(p.Walls, n) || !square(p.Regions, n) {
		return 0
	}
	var seen [maxCells]bool
	var labels [maxCells / 2]bool
	var queue [maxCells]int
	count, highest := 0, -1
	for v := range n * n {
		id := p.Regions[v/n][v%n]
		if p.Walls[v/n][v%n] {
			if id != -1 {
				return 0
			}
			continue
		}
		if seen[v] {
			continue
		}
		if id < 0 || id >= n*n/2 || labels[id] {
			return 0
		}
		labels[id], seen[v] = true, true
		count++
		highest = max(highest, id)
		queue[0] = v
		end := 1
		for i := 0; i < end; i++ {
			x := queue[i]
			for _, u := range [4]int{x - n, x + 1, x + n, x - 1} {
				if u < 0 || u >= n*n || (u/n != x/n && u%n != x%n) || seen[u] || p.Regions[u/n][u%n] != id {
					continue
				}
				seen[u] = true
				queue[end] = u
				end++
			}
		}
		if end < 2 {
			return 0
		}
	}
	if highest+1 != count {
		return 0
	}
	return count
}

// Verify deliberately knows nothing about the seed, path construction or
// intended answer. Gravity crosses region boundaries but never walls.
func Verify(p Puzzle, grid [][]int) bool {
	count := p.regionCount()
	if count == 0 || !square(grid, p.Size) {
		return false
	}
	var balls [maxCells / 2][2]int
	for r, row := range grid {
		for c, value := range row {
			if value == 0 {
				continue
			}
			if p.Walls[r][c] || value < Balloon || value > Iron {
				return false
			}
			balls[p.Regions[r][c]][value-1]++
			if value == Balloon && r > 0 && !p.Walls[r-1][c] && grid[r-1][c] != Balloon {
				return false
			}
			if value == Iron && r+1 < p.Size && !p.Walls[r+1][c] && grid[r+1][c] != Iron {
				return false
			}
		}
	}
	for _, pair := range balls[:count] {
		if pair != [2]int{1, 1} {
			return false
		}
	}
	return true
}
