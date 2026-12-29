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

// Package tilepaint generates Tilepaint boards and checks any legal solution.
package tilepaint

import "errors"

const (
	MaxSize  = 8
	maxCells = MaxSize * MaxSize
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, MaxSize}}
var ErrLevel = errors.New("invalid tilepaint level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level    int     `json:"level"`
	Size     int     `json:"size"`
	Regions  [][]int `json:"regions"`
	RowClues []int   `json:"row_clues"`
	ColClues []int   `json:"col_clues"`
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

// Flood each label once. A second component of a seen label, a gap in
// the ID range or an out-of-range clue invalidates the public board.
func (p Puzzle) regionCount() int {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || len(p.RowClues) != n || len(p.ColClues) != n || !square(p.Regions, n) {
		return 0
	}
	needsBlack, needsWhite := false, false
	for _, line := range [][]int{p.RowClues, p.ColClues} {
		for _, clue := range line {
			if clue < -1 || clue > n {
				return 0
			}
			needsBlack = needsBlack || clue > 0
			needsWhite = needsWhite || (clue >= 0 && clue < n)
		}
	}
	if !needsBlack && !needsWhite {
		return 0
	}
	// When all hints are zero (or all are full), only a tile outside
	// every hinted line can supply the other color.
	canMix := needsBlack && needsWhite
	var seen [maxCells]bool
	var labels [maxCells]bool
	var queue [maxCells]int
	count, highest := 0, -1
	for v := range n * n {
		id := p.Regions[v/n][v%n]
		if seen[v] {
			continue
		}
		if id < 0 || id >= n*n || labels[id] {
			return 0
		}
		labels[id], seen[v] = true, true
		count++
		highest = max(highest, id)
		queue[0] = v
		end := 1
		clued := false
		for i := 0; i < end; i++ {
			x := queue[i]
			clued = clued || p.RowClues[x/n] >= 0 || p.ColClues[x%n] >= 0
			for _, u := range [4]int{x - n, x + 1, x + n, x - 1} {
				if u < 0 || u >= n*n || (u/n != x/n && u%n != x%n) || seen[u] || p.Regions[u/n][u%n] != id {
					continue
				}
				seen[u] = true
				queue[end] = u
				end++
			}
		}
		canMix = canMix || !clued
	}
	if !canMix || count < 2 || highest+1 != count {
		return 0
	}
	return count
}

// Verify only consults the public clues. Single-cell regions and alternate
// answers are legal even though the generator builds multi-cell tiles.
func Verify(p Puzzle, grid [][]int) bool {
	if !p.Valid() || !square(grid, p.Size) {
		return false
	}
	var colors [maxCells]int
	var columns [MaxSize]int
	black := 0
	for r, row := range grid {
		total := 0
		for c, color := range row {
			if color != 0 && color != 1 {
				return false
			}
			id := p.Regions[r][c]
			if colors[id] != 0 && colors[id] != color+1 {
				return false
			}
			colors[id] = color + 1
			total += color
			columns[c] += color
		}
		if clue := p.RowClues[r]; clue >= 0 && total != clue {
			return false
		}
		black += total
	}
	for c, clue := range p.ColClues {
		if clue >= 0 && columns[c] != clue {
			return false
		}
	}
	return black > 0 && black < p.Size*p.Size
}
