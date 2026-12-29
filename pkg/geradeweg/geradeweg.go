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

// Package geradeweg implements the Geradeweg (Straight Path) loop puzzle.
package geradeweg

import "errors"

const MaxSize = 8

var Levels = []Level{{Level: 1, Size: 6}, {Level: 2, Size: 7}, {Level: 3, Size: 8}}
var ErrLevel = errors.New("invalid geradeweg level")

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

type Clue struct {
	Row   int `json:"row"`
	Col   int `json:"col"`
	Value int `json:"value"`
}

type Puzzle struct {
	Level int    `json:"level"`
	Size  int    `json:"size"`
	Clues []Clue `json:"clues"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n != Size(p.Level) || len(p.Clues) == 0 || len(p.Clues) > n*n {
		return false
	}
	seen := make([]bool, n*n)
	for _, c := range p.Clues {
		if c.Row < 0 || c.Row >= n || c.Col < 0 || c.Col >= n || c.Value < 1 || c.Value >= n {
			return false
		}
		i := c.Row*n + c.Col
		if seen[i] {
			return false
		}
		seen[i] = true
	}
	return true
}

// HEdges[r][c] joins cell (r,c) to (r,c+1). VEdges[r][c] joins (r,c) to (r+1,c).
type Edges struct {
	HEdges [][]int `json:"hEdges"`
	VEdges [][]int `json:"vEdges"`
}

func (e Edges) Length() int {
	total := 0
	for _, rows := range [][][]int{e.HEdges, e.VEdges} {
		for _, row := range rows {
			for _, v := range row {
				total += v
			}
		}
	}
	return total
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

func isCorner(adj [][]int, i, n int) bool {
	if len(adj[i]) != 2 {
		return false
	}
	a, b := adj[i][0], adj[i][1]
	return a/n != b/n && a%n != b%n
}

func armLength(adj [][]int, from, previous, n int) int {
	length := 1
	for !isCorner(adj, from, n) {
		next := adj[from][0]
		if next == previous {
			next = adj[from][1]
		}
		previous, from = from, next
		length++
	}
	return length
}

// Verify accepts any legal loop satisfying the public clues. The witness used
// by Generate is deliberately not required, so alternate valid solutions pass.
func Verify(p Puzzle, e Edges) bool {
	if !p.Valid() || !binary(e.HEdges, p.Size, p.Size-1) || !binary(e.VEdges, p.Size-1, p.Size) {
		return false
	}
	n := p.Size
	adj := make([][]int, n*n)
	degree := make([]int, n*n)
	add := func(a, b int) bool {
		if degree[a] >= 2 || degree[b] >= 2 {
			return false
		}
		adj[a] = append(adj[a], b)
		adj[b] = append(adj[b], a)
		degree[a]++
		degree[b]++
		return true
	}
	count, start := 0, -1
	for r, row := range e.HEdges {
		for c, v := range row {
			if v == 1 {
				if !add(r*n+c, r*n+c+1) {
					return false
				}
				count++
				start = r*n + c
			}
		}
	}
	for r, row := range e.VEdges {
		for c, v := range row {
			if v == 1 {
				if !add(r*n+c, (r+1)*n+c) {
					return false
				}
				count++
				start = r*n + c
			}
		}
	}
	if count < 4 || start < 0 {
		return false
	}
	for _, d := range degree {
		if d != 0 && d != 2 {
			return false
		}
	}
	// A degree-two graph can still contain several cycles. Walk one cycle and
	// require that it consumes every active edge.
	seen := make([]bool, n*n)
	prev, cur := -1, start
	usedEdges := 0
	for {
		if seen[cur] && cur != start {
			return false
		}
		seen[cur] = true
		var next int
		if adj[cur][0] != prev {
			next = adj[cur][0]
		} else {
			next = adj[cur][1]
		}
		prev, cur = cur, next
		usedEdges++
		if cur == start {
			break
		}
		if usedEdges > count {
			return false
		}
	}
	if usedEdges != count {
		return false
	}
	for i, d := range degree {
		if d == 2 && !seen[i] {
			return false
		}
	}
	for _, clue := range p.Clues {
		i := clue.Row*n + clue.Col
		if degree[i] != 2 {
			return false
		}
		straight := adj[i][0]/n == adj[i][1]/n || adj[i][0]%n == adj[i][1]%n
		if straight {
			left := armLength(adj, adj[i][0], i, n)
			right := armLength(adj, adj[i][1], i, n)
			if left+right != clue.Value {
				return false
			}
		} else {
			if armLength(adj, adj[i][0], i, n) != clue.Value || armLength(adj, adj[i][1], i, n) != clue.Value {
				return false
			}
		}
	}
	return true
}
