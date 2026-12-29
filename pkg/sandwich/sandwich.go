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

// Package sandwich generates and verifies Sandwich Sudoku Latin squares.
package sandwich

import "errors"

const MaxSize = 6

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 4}, {2, 5}, {3, MaxSize}}
var ErrLevel = errors.New("invalid sandwich level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level    int     `json:"level"`
	Size     int     `json:"size"`
	Clues    [][]int `json:"clues"`
	RowClues []int   `json:"rowClues"`
	ColClues []int   `json:"colClues"`
}

// sandwichSum takes a complete permutation. Neither endpoint contributes.
func sandwichSum(line []int) int {
	inside, sum := false, 0
	for _, v := range line {
		if v == 1 || v == len(line) {
			if inside {
				return sum
			}
			inside = true
		} else if inside {
			sum += v
		}
	}
	return -1
}

func square(grid [][]int, n int) bool {
	if len(grid) != n {
		return false
	}
	for _, row := range grid {
		if len(row) != n {
			return false
		}
	}
	return true
}

// Check a partial line against at most 6! permutations, never solving the
// board. Values are copied so even failed searches leave the puzzle intact.
func possible(line [MaxSize]int, n, clue, used, pos int) bool {
	for pos < n && line[pos] != 0 {
		pos++
	}
	if pos == n {
		return sandwichSum(line[:n]) == clue
	}
	for v := 1; v <= n; v++ {
		if used&(1<<v) == 0 {
			line[pos] = v
			if possible(line, n, clue, used|(1<<v), pos+1) {
				return true
			}
		}
	}
	return false
}

func validLine(line []int, clue int, partial bool) bool {
	n, used := len(line), 0
	if clue < -1 || clue > (n+1)*(n-2)/2 {
		return false
	}
	for _, v := range line {
		if partial && v == 0 {
			continue
		}
		if v < 1 || v > n || used&(1<<v) != 0 {
			return false
		}
		used |= 1 << v
	}
	if clue == -1 {
		return true
	}
	if !partial {
		return sandwichSum(line) == clue
	}
	var values [MaxSize]int
	copy(values[:], line)
	return possible(values, n, clue, used, 0)
}

func (p Puzzle) validLines(grid [][]int, partial bool) bool {
	var column [MaxSize]int
	for i, row := range grid {
		for r := range grid {
			column[r] = grid[r][i]
		}
		if !validLine(row, p.RowClues[i], partial) || !validLine(column[:p.Size], p.ColClues[i], partial) {
			return false
		}
	}
	return true
}

func (p Puzzle) Valid() bool {
	n := p.Size
	return n > 0 && Size(p.Level) == n && len(p.RowClues) == n && len(p.ColClues) == n &&
		square(p.Clues, n) && p.validLines(p.Clues, true)
}

// Verify accepts every completion consistent with the public clues.
func Verify(p Puzzle, grid [][]int) bool {
	if !p.Valid() || !square(grid, p.Size) {
		return false
	}
	for r, row := range p.Clues {
		for c, v := range row {
			if v != 0 && grid[r][c] != v {
				return false
			}
		}
	}
	return p.validLines(grid, false)
}
