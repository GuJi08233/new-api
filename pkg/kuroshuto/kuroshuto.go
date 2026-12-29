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

// Package kuroshuto generates Kuroshuto boards and checks any legal solution.
package kuroshuto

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
var ErrLevel = errors.New("invalid kuroshuto level")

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

// landings includes only in-bounds endpoints exactly d orthogonal steps
// away. A jump ignores every intervening cell, even black cells and clues.
func landings(v, n, d int) uint64 {
	var mask uint64
	r, c := v/n, v%n
	if r >= d {
		mask |= 1 << (v - d*n)
	}
	if r+d < n {
		mask |= 1 << (v + d*n)
	}
	if c >= d {
		mask |= 1 << (v - d)
	}
	if c+d < n {
		mask |= 1 << (v + d)
	}
	return mask
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || !square(p.Clues, n) {
		return false
	}
	var numbered uint64
	for r, row := range p.Clues {
		for c, d := range row {
			if d < 0 || d >= n {
				return false
			}
			if d > 0 {
				numbered |= 1 << (r*n + c)
			}
		}
	}
	if numbered == 0 {
		return false
	}
	for r, row := range p.Clues {
		for c, d := range row {
			if d > 0 && landings(r*n+c, n, d)&^numbered == 0 {
				return false
			}
		}
	}
	return true
}

// Verify checks only the public clues and the submitted binary board.
// Any legal solution wins, including placements with extra isolated blacks.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || !square(grid, n) {
		return false
	}
	var black uint64
	for r, row := range grid {
		for c, color := range row {
			if color == 0 {
				continue
			}
			v := r*n + c
			if color != 1 || p.Clues[r][c] != 0 || landings(v, n, 1)&black != 0 {
				return false
			}
			black |= 1 << v
		}
	}
	if black == 0 || !boards[p.Level-1].connected(black) {
		return false
	}
	for r, row := range p.Clues {
		for c, d := range row {
			if d == 0 {
				continue
			}
			// Exactly one bit must be set. Neither zero nor multiple hits count.
			hits := landings(r*n+c, n, d) & black
			if hits == 0 || hits&(hits-1) != 0 {
				return false
			}
		}
	}
	return true
}
