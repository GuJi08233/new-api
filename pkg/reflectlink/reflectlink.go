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

// Package reflectlink generates and verifies Reflect Link puzzles.
package reflectlink

import (
	"errors"
	"math/bits"
)

const MaxSize = 7

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, 7}}
var ErrLevel = errors.New("invalid reflectlink level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level   int     `json:"level"`
	Size    int     `json:"size"`
	Mirrors [][]int `json:"mirrors"` // 0 empty, 1 NE, 2 NW, 3 SE, 4 SW
	Clues   [][]int `json:"clues"`   // -1 unless this mirror is numbered
}

// Each edge joins adjacent cell centers, to the right or down.
type Edges struct {
	HEdges [][]int `json:"hEdges"`
	VEdges [][]int `json:"vEdges"`
}

const (
	north = 1 << iota
	east
	south
	west
	crossing = north | east | south | west
)

var openings = [...]int{0, north | east, north | west, south | east, south | west}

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

func (p Puzzle) Valid() bool {
	n := p.Size
	if n == 0 || n != Size(p.Level) || !validMatrix(p.Mirrors, n, n, 0, 4) || !validMatrix(p.Clues, n, n, -1, 2*n-1) {
		return false
	}
	for r, row := range p.Mirrors {
		for c, mirror := range row {
			clue := p.Clues[r][c]
			if mirror == 0 {
				if clue != -1 {
					return false
				}
				continue
			}
			mask := openings[mirror]
			vertical, horizontal := r, c
			if mask&south != 0 {
				vertical = n - 1 - r
			}
			if mask&east != 0 {
				horizontal = n - 1 - c
			}
			if vertical == 0 || horizontal == 0 || (clue != -1 && (clue < 3 || clue > vertical+horizontal+1)) {
				return false
			}
		}
	}
	return true
}

// Each endpoint records the compass direction of its incident edge.
type network [MaxSize][MaxSize]int

func (e Edges) network() network {
	var net network
	for r, row := range e.HEdges {
		for c, v := range row {
			if v == 1 {
				net[r][c] |= east
				net[r][c+1] |= west
			}
		}
	}
	for r, row := range e.VEdges {
		for c, v := range row {
			if v == 1 {
				net[r][c] |= south
				net[r+1][c] |= north
			}
		}
	}
	return net
}

var dr = [...]int{-1, 0, 1, 0}
var dc = [...]int{0, 1, 0, -1}

// A numbered mirror counts its own cell once, plus the edges in both
// straight arms up to the first turn. Crossings do not stop a ray.
// For example one edge right and two up give 1 + 2 + 1 = 4.
func (net *network) armClue(r, c int) int {
	total := 1
	for d := range 4 {
		for y, x := r, c; net[y][x]&(1<<d) != 0; y, x = y+dr[d], x+dc[d] {
			total++
		}
	}
	return total
}

// Verify uses only public constraints. Pairing opposite half-edges at a
// crossing separates two touching circuits even in a connected graph.
func Verify(p Puzzle, e Edges) bool {
	n := p.Size
	if !p.Valid() || !validMatrix(e.HEdges, n, n-1, 0, 1) || !validMatrix(e.VEdges, n-1, n, 0, 1) {
		return false
	}
	net := e.network()
	startR, startC := -1, -1
	for r, row := range p.Mirrors {
		for c, mirror := range row {
			mask := net[r][c]
			if bits.OnesCount(uint(mask))%2 != 0 || (mirror != 0 && mask != openings[mirror]) {
				return false
			}
			if clue := p.Clues[r][c]; clue != -1 && net.armClue(r, c) != clue {
				return false
			}
			if mask != 0 && startR < 0 {
				startR, startC = r, c
			}
		}
	}
	if startR < 0 {
		return false
	}
	r, c := startR, startC
	first := bits.TrailingZeros(uint(net[r][c]))
	d := first
	length := e.Length()
	for step := 1; step <= length; step++ {
		r, c = r+dr[d], c+dc[d]
		if mask := net[r][c]; mask != crossing {
			// At degree two only the other edge remains after arrival.
			d = bits.TrailingZeros(uint(mask &^ (1 << ((d + 2) % 4))))
		}
		if r == startR && c == startC && d == first {
			return step == length
		}
	}
	return false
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
