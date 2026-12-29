// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published
// by the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU Affero General Public License for more details.

// Package dbchoco implements the Double Choco (双色巧克) area puzzle.
package dbchoco

import "errors"

const MaxRows = 6
const MaxCols = 6

var ErrLevel = errors.New("invalid dbchoco level")

// Level describes one public board size. Every board has an even number of cells.
type Level struct {
	Level int `json:"level"`
	Rows  int `json:"rows"`
	Cols  int `json:"cols"`
}

var Levels = []Level{{Level: 1, Rows: 4, Cols: 4}, {Level: 2, Rows: 5, Cols: 4}, {Level: 3, Rows: 6, Cols: 6}}

func Size(level int) (rows, cols int) {
	if level < 1 || level > len(Levels) {
		return 0, 0
	}
	l := Levels[level-1]
	return l.Rows, l.Cols
}

// Puzzle is the public part of a Double Choco board. Colors use 0 for white
// and 1 for grey. A positive clue is the area of ONE monochrome half of its
// region. Zero means no clue. Each half must be orthogonally connected and
// congruent to the other up to translation and any of the eight D4 symmetries.
type Puzzle struct {
	Level  int     `json:"level"`
	Rows   int     `json:"rows"`
	Cols   int     `json:"cols"`
	Colors [][]int `json:"colors"`
	Clues  [][]int `json:"clues"`
}

// Walls contains only internal edges. The outside frame is always closed.
type Walls struct {
	HWalls [][]int `json:"hWalls"`
	VWalls [][]int `json:"vWalls"`
}

// Edges is retained as a descriptive alias for callers that use the common
// terminology used by the other region-wall games.
type Edges = Walls

func matrix(m [][]int, rows, cols, low, high int) bool {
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

func (p Puzzle) Valid() bool {
	rows, cols := Size(p.Level)
	return rows > 0 && p.Rows == rows && p.Cols == cols &&
		rows*cols%2 == 0 && matrix(p.Colors, rows, cols, 0, 1) &&
		matrix(p.Clues, rows, cols, 0, rows*cols/2)
}

func connected(cells map[int]bool, rows, cols int) bool {
	if len(cells) == 0 {
		return false
	}
	first := -1
	for i := range cells {
		first = i
		break
	}
	seen := map[int]bool{first: true}
	queue := []int{first}
	for head := 0; head < len(queue); head++ {
		i := queue[head]
		r, c := i/cols, i%cols
		for _, n := range [4]int{i - cols, i + cols, i - 1, i + 1} {
			if (n == i-cols && r == 0) || (n == i+cols && r+1 == rows) ||
				(n == i-1 && c == 0) || (n == i+1 && c+1 == cols) ||
				!cells[n] || seen[n] {
				continue
			}
			seen[n] = true
			queue = append(queue, n)
		}
	}
	return len(seen) == len(cells)
}

type point struct{ r, c int }

func shape(cells map[int]bool, cols int) string {
	points := make([]point, 0, len(cells))
	for i := range cells {
		points = append(points, point{i / cols, i % cols})
	}
	best := ""
	for transform := 0; transform < 8; transform++ {
		mapped := make([]point, len(points))
		minR, minC := 1<<30, 1<<30
		for i, p := range points {
			x, y := p.r, p.c
			switch transform {
			case 1:
				y = -y
			case 2:
				x, y = -x, -y
			case 3:
				x = -x
			case 4:
				x, y = y, x
			case 5:
				x, y = y, -x
			case 6:
				x, y = -y, x
			case 7:
				x, y = -y, -x
			}
			mapped[i] = point{x, y}
			if x < minR {
				minR = x
			}
			if y < minC {
				minC = y
			}
		}
		for i := range mapped {
			mapped[i].r -= minR
			mapped[i].c -= minC
		}
		for i := 1; i < len(mapped); i++ {
			for j := i; j > 0 && (mapped[j].r < mapped[j-1].r || mapped[j].r == mapped[j-1].r && mapped[j].c < mapped[j-1].c); j-- {
				mapped[j], mapped[j-1] = mapped[j-1], mapped[j]
			}
		}
		key := make([]byte, 0, len(mapped)*5)
		for _, p := range mapped {
			key = append(key, byte(p.r), ',', byte(p.c), ';')
		}
		candidate := string(key)
		if best == "" || candidate < best {
			best = candidate
		}
	}
	return best
}

// Verify independently reconstructs all regions from open edges. It does not
// consult a generator witness, so any legal multi-solution answer is accepted.
func Verify(p Puzzle, w Walls) bool {
	rows, cols := p.Rows, p.Cols
	if !p.Valid() || !matrix(w.HWalls, rows-1, cols, 0, 1) || !matrix(w.VWalls, rows, cols-1, 0, 1) {
		return false
	}
	owner := make([]int, rows*cols)
	for first := range owner {
		if owner[first] != 0 {
			continue
		}
		id := first + 1
		queue := []int{first}
		owner[first] = id
		for head := 0; head < len(queue); head++ {
			i := queue[head]
			r, c := i/cols, i%cols
			for d, n := range [4]int{i - cols, i + cols, i - 1, i + 1} {
				open := (d == 0 && r > 0 && w.HWalls[r-1][c] == 0) ||
					(d == 1 && r+1 < rows && w.HWalls[r][c] == 0) ||
					(d == 2 && c > 0 && w.VWalls[r][c-1] == 0) ||
					(d == 3 && c+1 < cols && w.VWalls[r][c] == 0)
				if open && owner[n] == 0 {
					owner[n] = id
					queue = append(queue, n)
				}
			}
		}
		white, grey := map[int]bool{}, map[int]bool{}
		clue := 0
		for _, i := range queue {
			if p.Colors[i/cols][i%cols] == 0 {
				white[i] = true
			} else {
				grey[i] = true
			}
			if p.Clues[i/cols][i%cols] > 0 {
				if clue != 0 && clue != p.Clues[i/cols][i%cols] {
					return false
				}
				clue = p.Clues[i/cols][i%cols]
			}
		}
		if len(white) == 0 || len(white) != len(grey) || !connected(white, rows, cols) || !connected(grey, rows, cols) || shape(white, cols) != shape(grey, cols) || clue != 0 && clue != len(white) {
			return false
		}
	}
	for i, id := range owner {
		r, c := i/cols, i%cols
		if r+1 < rows && w.HWalls[r][c] == 1 && owner[i+cols] == id || c+1 < cols && w.VWalls[r][c] == 1 && owner[i+1] == id {
			return false
		}
	}
	return true
}
