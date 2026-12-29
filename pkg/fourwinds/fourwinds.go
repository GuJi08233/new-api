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

// Package fourwinds generates and verifies Four Winds puzzles.
package fourwinds

import (
	"errors"
)

const MaxSize = 7

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, 7}}
var ErrLevel = errors.New("invalid fourwinds level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Clues [][]int `json:"clues"` // -1 denotes an empty cell
}

// Each edge joins adjacent cell centers, to the right or down.
type Edges struct {
	HEdges [][]int `json:"hEdges"`
	VEdges [][]int `json:"vEdges"`
}

func validMatrix(m [][]int, rows, cols, low, high int) bool {
	if len(m) != rows {
		return false
	}
	for _, row := range m {
		if len(row) != cols {
			return false
		}
		for _, v := range row {
			if v < low || v > high {
				return false
			}
		}
	}
	return true
}

var directions = [...]struct{ dr, dc int }{{-1, 0}, {0, 1}, {1, 0}, {0, -1}}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n == 0 || n != Size(p.Level) || !validMatrix(p.Clues, n, n, -1, 2*(n-1)) {
		return false
	}
	total := 0
	for _, row := range p.Clues {
		for _, v := range row {
			if v >= 0 {
				total += v + 1
			}
		}
	}
	return total == n*n
}

// Verify traces every ray directly from its source. Each consumed edge
// discovers one previously unseen blank. The clue sum guarantees coverage,
// and counting all selected edges rules out any leftover links (including
// turns, branches and disconnected components).
func Verify(p Puzzle, e Edges) bool {
	n := p.Size
	if !p.Valid() || !validMatrix(e.HEdges, n, n-1, 0, 1) || !validMatrix(e.VEdges, n-1, n, 0, 1) {
		return false
	}
	var covered [MaxSize][MaxSize]bool
	used := 0
	for r, row := range p.Clues {
		for c, clue := range row {
			if clue < 0 {
				continue
			}
			count := 0
			for _, d := range directions {
				y, x := r, c
				for {
					ny, nx := y+d.dr, x+d.dc
					if ny < 0 || ny >= n || nx < 0 || nx >= n {
						break
					}
					if d.dr == 0 {
						if e.HEdges[y][min(x, nx)] == 0 {
							break
						}
					} else if e.VEdges[min(y, ny)][x] == 0 {
						break
					}
					if p.Clues[ny][nx] >= 0 || covered[ny][nx] {
						return false
					}
					covered[ny][nx] = true
					count++
					y, x = ny, nx
				}
			}
			if count != clue {
				return false
			}
			used += count
		}
	}
	return used == e.Length()
}

func (e Edges) Length() int {
	count := 0
	for _, axis := range [][][]int{e.HEdges, e.VEdges} {
		for _, row := range axis {
			for _, value := range row {
				count += value
			}
		}
	}
	return count
}
