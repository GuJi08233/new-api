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

// Package hotaru generates and checks Hotaru Beam puzzles.
package hotaru

import (
	"errors"
	"math/bits"
)

const MaxSize = 8
const maxCells = MaxSize * MaxSize

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 7}, {3, 8}}
var ErrLevel = errors.New("invalid hotaru level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Row and Col are zero based. Only the initial direction is prescribed.
type Clue struct {
	Row   int    `json:"row"`
	Col   int    `json:"col"`
	Dir   string `json:"dir"`
	Turns int    `json:"turns"`
}

type Puzzle struct {
	Level int    `json:"level"`
	Size  int    `json:"size"`
	Clues []Clue `json:"clues"`
}

// HEdges[r][c] goes right, VEdges[r][c] goes down.
type Edges struct {
	HEdges [][]int `json:"hEdges"`
	VEdges [][]int `json:"vEdges"`
}

func (c Clue) target(n int) int {
	v := c.Row*n + c.Col
	switch c.Dir {
	case "U":
		if c.Row > 0 {
			return v - n
		}
	case "D":
		if c.Row+1 < n {
			return v + n
		}
	case "L":
		if c.Col > 0 {
			return v - 1
		}
	case "R":
		if c.Col+1 < n {
			return v + 1
		}
	}
	return -1
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || Size(p.Level) != n || len(p.Clues) < 2 || len(p.Clues) > n*n {
		return false
	}
	var lamps [maxCells]bool
	for _, c := range p.Clues {
		if c.Row < 0 || c.Row >= n || c.Col < 0 || c.Col >= n || c.target(n) < 0 || c.Turns < 0 || c.Turns > n*n-len(p.Clues) {
			return false
		}
		v := c.Row*n + c.Col
		if lamps[v] {
			return false
		}
		lamps[v] = true
	}
	return true
}

// Each bit is a neighboring cell. The largest board fits in one word.
func bit(v int) uint64 { return 1 << v }

// Verify follows the submitted graph only. Neither the seed nor a canonical
// answer is needed. Blank cells of degree two force a unique continuation.
func Verify(p Puzzle, e Edges) bool {
	if !p.Valid() {
		return false
	}
	n := p.Size
	var adj, covered [maxCells]uint64
	var lamps uint64
	var outgoing [maxCells]uint64
	for _, c := range p.Clues {
		v := c.Row*n + c.Col
		lamps |= bit(v)
		outgoing[v] = bit(c.target(n))
	}
	for axis, m := range [][][]int{e.HEdges, e.VEdges} {
		if len(m) != n-axis {
			return false
		}
		step := 1
		if axis == 1 {
			step = n
		}
		for r, row := range m {
			if len(row) != n-1+axis {
				return false
			}
			for col, x := range row {
				if x == 0 {
					continue
				}
				if x != 1 {
					return false
				}
				a := r*n + col
				b := a + step
				adj[a] |= bit(b)
				adj[b] |= bit(a)
			}
		}
	}
	for _, c := range p.Clues {
		start := c.Row*n + c.Col
		if adj[start]&outgoing[start] == 0 {
			return false
		}
		prev, v := start, c.target(n)
		turns := 0
		visited := bit(start)
		for {
			if visited&bit(v) != 0 {
				return false
			}
			visited |= bit(v)
			covered[prev] |= bit(v)
			covered[v] |= bit(prev)
			if lamps&bit(v) != 0 {
				// Only an opposing, straight beam may share the same path.
				if turns != c.Turns || turns > 0 && outgoing[v] == bit(prev) {
					return false
				}
				break
			}
			if bits.OnesCount64(adj[v]) != 2 {
				return false
			}
			next := bits.TrailingZeros64(adj[v] &^ bit(prev))
			if next-v != v-prev {
				turns++
			}
			prev, v = v, next
		}
	}
	// This also excludes free cycles and paths between two receiving ports.
	if adj != covered {
		return false
	}
	var reached uint64
	frontier := bit(bits.TrailingZeros64(lamps))
	for frontier != 0 {
		v := bits.TrailingZeros64(frontier)
		reached |= bit(v)
		frontier = (frontier | adj[v]) &^ reached
	}
	return lamps&^reached == 0
}

// Length counts distinct active edges of a verified answer.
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
