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

// Package herugolf generates Herugolf boards and checks any legal solution.
package herugolf

import "errors"

const MaxSize = 7

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, MaxSize}}
var ErrLevel = errors.New("invalid herugolf level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Ball struct {
	R     int `json:"r"`
	C     int `json:"c"`
	Value int `json:"value"`
}

type Cell struct {
	R int `json:"r"`
	C int `json:"c"`
}

type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Balls []Ball  `json:"balls"`
	Holes []Cell  `json:"holes"`
	Water [][]int `json:"water"`
}

func (p Puzzle) inside(r, c int) bool {
	return r >= 0 && r < p.Size && c >= 0 && c < p.Size
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n == 0 || n != Size(p.Level) || len(p.Water) != n || len(p.Balls) == 0 || len(p.Balls) > n*n/2 || len(p.Holes) != len(p.Balls) {
		return false
	}
	var taken [MaxSize][MaxSize]bool
	for r, row := range p.Water {
		if len(row) != n {
			return false
		}
		for c, v := range row {
			if v != 0 && v != 1 {
				return false
			}
			taken[r][c] = v == 1
		}
	}
	for _, b := range p.Balls {
		if !p.inside(b.R, b.C) || taken[b.R][b.C] || b.Value < 1 || b.Value >= n {
			return false
		}
		taken[b.R][b.C] = true
	}
	for _, h := range p.Holes {
		if !p.inside(h.R, h.C) || taken[h.R][h.C] {
			return false
		}
		taken[h.R][h.C] = true
	}
	return true
}

// Verify accepts any assignment of balls to holes. Reserve every tee up
// front, including those whose paths have not yet been visited.
func Verify(p Puzzle, paths [][][]int) bool {
	if !p.Valid() || len(paths) != len(p.Balls) {
		return false
	}
	var used, holes [MaxSize][MaxSize]bool
	for _, b := range p.Balls {
		used[b.R][b.C] = true
	}
	for _, h := range p.Holes {
		holes[h.R][h.C] = true
	}
	for i, b := range p.Balls {
		path := paths[i]
		if len(path) < 2 || len(path) > b.Value+1 || len(path[0]) != 2 || path[0][0] != b.R || path[0][1] != b.C {
			return false
		}
		r, c := b.R, b.C
		for s, point := range path[1:] {
			if len(point) != 2 || !p.inside(point[0], point[1]) {
				return false
			}
			distance := b.Value - s
			dr, dc := point[0]-r, point[1]-c
			horizontal := dr == 0 && (dc == distance || dc == -distance)
			vertical := dc == 0 && (dr == distance || dr == -distance)
			if !horizontal && !vertical {
				return false
			}
			// Only empty ground and water may be flown over. A hole ends
			// the path immediately, even if more strokes would be available.
			for step := 1; step <= distance; step++ {
				r += dr / distance
				c += dc / distance
				terminal := step == distance && s == len(path)-2
				if used[r][c] || holes[r][c] != terminal {
					return false
				}
				used[r][c] = true
			}
			if p.Water[r][c] != 0 {
				return false
			}
		}
	}
	// Equal counts and distinct, terminal holes imply a bijection.
	return true
}
