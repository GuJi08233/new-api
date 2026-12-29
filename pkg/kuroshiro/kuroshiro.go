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

// Package kuroshiro implements the Kuroshiro loop puzzle.
package kuroshiro

import "errors"

const MaxSize = 7

var Levels = []Level{{Level: 1, Size: 5}, {Level: 2, Size: 6}, {Level: 3, Size: 7}}
var ErrLevel = errors.New("invalid kuroshiro level")

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Clues [][]int `json:"clues"` // 0 empty, 1 white, 2 black
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n == 0 || n != Size(p.Level) || len(p.Clues) != n {
		return false
	}
	var counts [3]int
	for _, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for _, color := range row {
			if color < 0 || color > 2 {
				return false
			}
			counts[color]++
		}
	}
	return counts[1] > 0 && counts[2] > 0 && counts[1]+counts[2] >= 4
}

type Edges struct {
	HEdges [][]int `json:"hEdges"`
	VEdges [][]int `json:"vEdges"`
}

func binary(rows [][]int, height, width int) bool {
	if len(rows) != height {
		return false
	}
	for _, row := range rows {
		if len(row) != width {
			return false
		}
		for _, v := range row {
			if v != 0 && v != 1 {
				return false
			}
		}
	}
	return true
}

// Verify checks only the public clues and submitted edges. Each visited cell
// has two neighbours, so walking from one circle must return to that circle.
func Verify(p Puzzle, e Edges) bool {
	n := p.Size
	if !p.Valid() || !binary(e.HEdges, n, n-1) || !binary(e.VEdges, n-1, n) {
		return false
	}
	var adj [MaxSize * MaxSize][2]int
	start, used := -1, 0
	for r, row := range p.Clues {
		for c, color := range row {
			i := r*n + c
			var neighbors [4]int
			d := 0
			if c > 0 && e.HEdges[r][c-1] == 1 {
				neighbors[d] = i - 1
				d++
			}
			if c+1 < n && e.HEdges[r][c] == 1 {
				neighbors[d] = i + 1
				d++
			}
			if r > 0 && e.VEdges[r-1][c] == 1 {
				neighbors[d] = i - n
				d++
			}
			if r+1 < n && e.VEdges[r][c] == 1 {
				neighbors[d] = i + n
				d++
			}
			if d == 0 && color == 0 {
				continue
			}
			if d != 2 {
				return false
			}
			if color != 0 {
				start = i
			}
			adj[i] = [2]int{neighbors[0], neighbors[1]}
			used++
		}
	}
	lastColor := p.Clues[start/n][start%n]
	turns := 0
	prev, cur := start, adj[start][0]
	for visited := 1; visited <= used; visited++ {
		next := adj[cur][0]
		if next == prev {
			next = adj[cur][1]
		}
		// Circle endpoints can turn freely. Count only bends on empty cells
		// strictly inside this arc, including the arc back to the first circle.
		if color := p.Clues[cur/n][cur%n]; color != 0 {
			if (color == lastColor && turns != 0) || (color != lastColor && turns != 1) {
				return false
			}
			lastColor, turns = color, 0
		} else if cur-prev != next-cur {
			turns++
		}
		if cur == start {
			return visited == used
		}
		prev, cur = cur, next
	}
	return false
}
