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

// Package pentominous generates and verifies partitions into free pentominoes.
package pentominous

import (
	"errors"
	"slices"
	"strings"
)

const (
	Area    = 5
	MaxCols = 7
	NoClue  = ""
	letters = "FILNPTUVWXYZ"
)

type Level struct {
	Level int `json:"level"`
	Rows  int `json:"rows"`
	Cols  int `json:"cols"`
}

var Levels = []Level{{1, 5, 5}, {2, 5, 6}, {3, 5, 7}}
var ErrLevel = errors.New("invalid pentominous level")

func Size(level int) (rows, cols int) {
	if level < 1 || level > len(Levels) {
		return 0, 0
	}
	l := Levels[level-1]
	return l.Rows, l.Cols
}

type Puzzle struct {
	Level int        `json:"level"`
	Rows  int        `json:"rows"`
	Cols  int        `json:"cols"`
	Clues [][]string `json:"clues"`
}

// HWalls[r][c] is below (r,c), VWalls[r][c] is to its right.
type Walls struct {
	HWalls [][]int `json:"hWalls"`
	VWalls [][]int `json:"vWalls"`
}

func (p Puzzle) Valid() bool {
	rows, cols := Size(p.Level)
	if rows == 0 || rows != p.Rows || cols != p.Cols || len(p.Clues) != rows {
		return false
	}
	for _, row := range p.Clues {
		if len(row) != cols {
			return false
		}
		for _, clue := range row {
			if clue != "" && (len(clue) != 1 || !strings.Contains(letters, clue)) {
				return false
			}
		}
	}
	return true
}

func validWalls(m [][]int, rows, cols int) bool {
	if len(m) != rows {
		return false
	}
	for _, row := range m {
		if len(row) != cols {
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

// A shape fits in a 5x5 bounding box. Translate the upper left of the
// bounding box to the origin, then sort its five row-major offsets.
type shape [Area]int

func normalized(cells shape, stride int) shape {
	top, left := stride, stride
	for _, i := range cells {
		top = min(top, i/stride)
		left = min(left, i%stride)
	}
	for j, i := range cells {
		cells[j] = (i/stride-top)*Area + i%stride - left
	}
	slices.Sort(cells[:])
	return cells
}

var orientations, names = catalog()

func catalog() ([]shape, map[shape]string) {
	patterns := [len(letters)]string{
		".##/##./.#.", "#####", "#/#/#/##", "##../.###",
		"##/##/#", "###/.#/.#", "#.#/###", "#/#/###",
		"#/##/.##", ".#/###/.#", ".#../####", "##/.#/.##",
	}
	var order []shape
	lookup := make(map[shape]string)
	for i, pattern := range patterns {
		var s shape
		n := 0
		for r, row := range strings.Split(pattern, "/") {
			for c, ch := range row {
				if ch == '#' {
					s[n] = r*Area + c
					n++
				}
			}
		}
		for t := range 8 {
			key := normalized(s, Area)
			if _, seen := lookup[key]; !seen {
				order = append(order, key)
				lookup[key] = letters[i : i+1]
			}
			for j, k := range s {
				r, c := k/Area, k%Area
				if t == 3 {
					s[j] = r*Area + Area - 1 - c
				} else {
					s[j] = c*Area + Area - 1 - r
				}
			}
		}
	}
	return order, lookup
}

// Verify flood-fills only through open sides. Every wall must separate
// distinct components with different letters. No seed or solution is needed.
func Verify(p Puzzle, w Walls) bool {
	rows, cols := p.Rows, p.Cols
	if !p.Valid() || !validWalls(w.HWalls, rows-1, cols) || !validWalls(w.VWalls, rows, cols-1) {
		return false
	}
	var seen [Area * MaxCols]bool
	var labels [Area * MaxCols]string
	for i := range rows * cols {
		if seen[i] {
			continue
		}
		cells := shape{i}
		seen[i] = true
		tail := 1
		for head := 0; head < tail; head++ {
			j := cells[head]
			r, c := j/cols, j%cols
			open := [4]bool{r > 0 && w.HWalls[r-1][c] == 0, r+1 < rows && w.HWalls[r][c] == 0, c > 0 && w.VWalls[r][c-1] == 0, c+1 < cols && w.VWalls[r][c] == 0}
			for d, step := range [4]int{-cols, cols, -1, 1} {
				k := j + step
				if !open[d] || seen[k] {
					continue
				}
				if tail == Area {
					return false
				}
				seen[k] = true
				cells[tail] = k
				tail++
			}
		}
		if tail != Area {
			return false
		}
		name := names[normalized(cells, cols)]
		if name == "" {
			return false
		}
		for _, j := range cells {
			if clue := p.Clues[j/cols][j%cols]; clue != "" && clue != name {
				return false
			}
			labels[j] = name
		}
	}
	for i := range rows * cols {
		r, c := i/cols, i%cols
		if r+1 < rows && w.HWalls[r][c] == 1 && labels[i] == labels[i+cols] ||
			c+1 < cols && w.VWalls[r][c] == 1 && labels[i] == labels[i+1] {
			return false
		}
	}
	return true
}
