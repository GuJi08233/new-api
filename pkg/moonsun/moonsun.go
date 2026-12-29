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

// Package moonsun generates and verifies Moon or Sun puzzles.
package moonsun

import "errors"

const (
	MaxSize = 8
	Moon    = 1
	Sun     = 2
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 7}, {3, 8}}
var ErrLevel = errors.New("invalid moonsun level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level   int     `json:"level"`
	Size    int     `json:"size"`
	Regions [][]int `json:"regions"`
	Symbols [][]int `json:"symbols"` // 0 is an unmarked cell.
}

// HEdges go right and VEdges go down, starting at the indexed cell center.
type Edges struct {
	HEdges [][]int `json:"hEdges"`
	VEdges [][]int `json:"vEdges"`
}

func (e Edges) Length() int {
	total := 0
	for _, rows := range [][][]int{e.HEdges, e.VEdges} {
		for _, row := range rows {
			for _, edge := range row {
				total += edge
			}
		}
	}
	return total
}

func validGrid(rows [][]int, height, width, limit int) bool {
	if len(rows) != height {
		return false
	}
	for _, row := range rows {
		if len(row) != width {
			return false
		}
		for _, x := range row {
			if x < 0 || x > limit {
				return false
			}
		}
	}
	return true
}

var directions = [4][2]int{{0, 1}, {1, 0}, {0, -1}, {-1, 0}}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || !validGrid(p.Regions, n, n, n*n-1) || !validGrid(p.Symbols, n, n, Sun) {
		return false
	}
	var visited, used [MaxSize * MaxSize]bool
	var queue [MaxSize * MaxSize]int
	count, largest := 0, -1
	for i := range n * n {
		if visited[i] {
			continue
		}
		id := p.Regions[i/n][i%n]
		if used[id] {
			return false
		} // A disconnected piece of a previous room.
		count++
		largest = max(largest, id)
		used[id], visited[i] = true, true
		queue[0] = i
		tail := 1
		hasSymbol := false
		for head := 0; head < tail; head++ {
			r, c := queue[head]/n, queue[head]%n
			if p.Symbols[r][c] != 0 {
				hasSymbol = true
			}
			for _, d := range directions {
				y, x := r+d[0], c+d[1]
				if y < 0 || x < 0 || y >= n || x >= n || p.Regions[y][x] != id {
					continue
				}
				v := y*n + x
				if !visited[v] {
					visited[v] = true
					queue[tail] = v
					tail++
				}
			}
		}
		if !hasSymbol {
			return false
		}
	}
	// The alternating sequence must close, and a single room has no exits.
	return count >= 2 && count%2 == 0 && count == largest+1
}

// Verify only uses public clues and the submitted graph. A room must have
// exactly two boundary edges even if several visits would all agree in phase.
func Verify(p Puzzle, e Edges) bool {
	n := p.Size
	if !p.Valid() || !validGrid(e.HEdges, n, n-1, 1) || !validGrid(e.VEdges, n-1, n, 1) {
		return false
	}
	var adj [MaxSize * MaxSize][2]int
	var degree, crossings, phase [MaxSize * MaxSize]int
	start, count := -1, 0
	for axis, rows := range [][][]int{e.HEdges, e.VEdges} {
		step := [2]int{1, n}[axis]
		for r, row := range rows {
			for c, edge := range row {
				if edge == 0 {
					continue
				}
				a := r*n + c
				b := a + step
				if degree[a] == 2 || degree[b] == 2 {
					return false
				}
				adj[a][degree[a]], adj[b][degree[b]] = b, a
				degree[a]++
				degree[b]++
				start = a
				count++
				u, v := p.Regions[r][c], p.Regions[b/n][b%n]
				if u != v {
					crossings[u]++
					crossings[v]++
				}
			}
		}
	}
	if count < 4 {
		return false
	}
	for i := range n * n {
		id, s := p.Regions[i/n][i%n], p.Symbols[i/n][i%n]
		if degree[i] == 1 || crossings[id] != 2 {
			return false
		}
		if degree[i] == 2 && s != 0 {
			if phase[id] != 0 && phase[id] != s {
				return false
			}
			phase[id] = s
		}
	}
	for i := range n * n {
		id, s := p.Regions[i/n][i%n], p.Symbols[i/n][i%n]
		if phase[id] == 0 || (s == phase[id] && degree[i] == 0) {
			return false
		}
	}
	// Each component is now a cycle. Follow one, including its closing edge.
	prev, cur := -1, start
	for {
		next := adj[cur][0]
		if next == prev {
			next = adj[cur][1]
		}
		u, v := p.Regions[cur/n][cur%n], p.Regions[next/n][next%n]
		if u != v && phase[u] == phase[v] {
			return false
		}
		count--
		if next == start {
			return count == 0
		}
		prev, cur = cur, next
	}
}
