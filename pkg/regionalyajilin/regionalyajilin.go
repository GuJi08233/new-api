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

// Package regionalyajilin implements the Regional Yajilin loop puzzle.
package regionalyajilin

import "errors"

const MaxSize = 7

var Levels = []Level{{Level: 1, Size: 5}, {Level: 2, Size: 6}, {Level: 3, Size: 7}}
var ErrLevel = errors.New("invalid regionalyajilin level")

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

type Puzzle struct {
	Level       int     `json:"level"`
	Size        int     `json:"size"`
	Regions     [][]int `json:"regions"`
	RegionClues []int   `json:"regionClues"` // -1 leaves the region unconstrained.
}

type Answer struct {
	Shaded [][]int `json:"shaded"`
	HEdges [][]int `json:"hEdges"`
	VEdges [][]int `json:"vEdges"`
}

// Adjacent cells in row-major order. Never wrap at a row boundary.
func neighbors(v, n int) []int {
	result := make([]int, 0, 4)
	if v >= n {
		result = append(result, v-n)
	}
	if v%n > 0 {
		result = append(result, v-1)
	}
	if v%n < n-1 {
		result = append(result, v+1)
	}
	if v < n*(n-1) {
		result = append(result, v+n)
	}
	return result
}

func (p Puzzle) Valid() bool {
	n, k := p.Size, len(p.RegionClues)
	if n == 0 || n != Size(p.Level) || k == 0 || k > n*n || len(p.Regions) != n {
		return false
	}
	for _, row := range p.Regions {
		if len(row) != n {
			return false
		}
	}
	// One flood per id. Encountering the same id again means it is split.
	seen := make([]bool, n*n)
	found := make([]bool, k)
	queue := make([]int, 0, n*n)
	for v := range n * n {
		if seen[v] {
			continue
		}
		id := p.Regions[v/n][v%n]
		if id < 0 || id >= k || found[id] {
			return false
		}
		found[id], seen[v] = true, true
		queue = append(queue[:0], v)
		for i := 0; i < len(queue); i++ {
			for _, w := range neighbors(queue[i], n) {
				if !seen[w] && p.Regions[w/n][w%n] == id {
					seen[w] = true
					queue = append(queue, w)
				}
			}
		}
		if clue := p.RegionClues[id]; clue < -1 || clue > len(queue) {
			return false
		}
	}
	for _, present := range found {
		if !present {
			return false
		}
	}
	return true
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

// Verify uses only public constraints. In a finite degree-two graph, a
// single connected component is exactly one simple cycle.
func Verify(p Puzzle, a Answer) bool {
	n := p.Size
	if !p.Valid() || !binary(a.Shaded, n, n) || !binary(a.HEdges, n, n-1) || !binary(a.VEdges, n-1, n) {
		return false
	}
	counts := make([]int, len(p.RegionClues))
	white, start := 0, -1
	var links [MaxSize * MaxSize][2]int
	for r, row := range a.Shaded {
		for c, black := range row {
			v := r*n + c
			var adjacent [4]int
			edges := adjacent[:0]
			if r > 0 && a.VEdges[r-1][c] == 1 {
				edges = append(edges, v-n)
			}
			if r < n-1 && a.VEdges[r][c] == 1 {
				edges = append(edges, v+n)
			}
			if c > 0 && a.HEdges[r][c-1] == 1 {
				edges = append(edges, v-1)
			}
			if c < n-1 && a.HEdges[r][c] == 1 {
				edges = append(edges, v+1)
			}
			if black == 1 {
				if len(edges) != 0 || r > 0 && a.Shaded[r-1][c] == 1 || c > 0 && row[c-1] == 1 {
					return false
				}
				counts[p.Regions[r][c]]++
				continue
			}
			if len(edges) != 2 {
				return false
			}
			links[v] = [2]int{edges[0], edges[1]}
			start = v
			white++
		}
	}
	for id, clue := range p.RegionClues {
		if clue >= 0 && counts[id] != clue {
			return false
		}
	}
	if white == 0 {
		return false
	}
	prev, cur := -1, start
	for steps := 1; steps <= white; steps++ {
		next := links[cur][0]
		if next == prev {
			next = links[cur][1]
		}
		prev, cur = cur, next
		if cur == start {
			return steps == white
		}
	}
	return false
}
