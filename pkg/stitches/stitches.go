// Package stitches generates patchwork puzzles and verifies arbitrary solutions.
package stitches

import (
	"errors"
	"slices"
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

const (
	MaxSize     = 9
	MaxStitches = MaxSize * MaxSize / 2
)

var Levels = []Level{{1, 5}, {2, 7}, {3, MaxSize}}
var ErrLevel = errors.New("invalid stitches level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level     int     `json:"level"`
	Size      int     `json:"size"`
	Regions   [][]int `json:"regions"`
	RowCounts []int   `json:"rowCounts"`
	ColCounts []int   `json:"colCounts"`
}

// Answer lists zero-based (row, column) pairs. Endpoint order is immaterial.
type Answer [][4]int

// Check the public board independently of the generator. A flood for each
// previously unseen label rejects disconnected pieces with the same label.
// The totals must account for exactly two holes per distinct adjacency.
func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || len(p.Regions) != n || len(p.RowCounts) != n || len(p.ColCounts) != n {
		return false
	}
	for _, row := range p.Regions {
		if len(row) != n {
			return false
		}
		for _, id := range row {
			if id < 0 || id >= n*n {
				return false
			}
		}
	}
	seen := make([]bool, n*n)
	labels := make([]bool, n*n)
	pairs := make(map[[2]int]bool)
	queue := make([]int, 0, n*n)
	for i := range n * n {
		if seen[i] {
			continue
		}
		id := p.Regions[i/n][i%n]
		if labels[id] {
			return false
		}
		labels[id], seen[i] = true, true
		queue = append(queue[:0], i)
		for head := 0; head < len(queue); head++ {
			v := queue[head]
			r, c := v/n, v%n
			for _, cell := range [4][2]int{{r - 1, c}, {r + 1, c}, {r, c - 1}, {r, c + 1}} {
				y, x := cell[0], cell[1]
				if y < 0 || x < 0 || y >= n || x >= n {
					continue
				}
				j, other := y*n+x, p.Regions[y][x]
				if other != id {
					if id < other {
						pairs[[2]int{id, other}] = true
					}
				} else if !seen[j] {
					seen[j] = true
					queue = append(queue, j)
				}
			}
		}
	}
	if len(pairs) == 0 {
		return false
	}
	for _, counts := range [][]int{p.RowCounts, p.ColCounts} {
		total := 0
		for _, count := range counts {
			if count < 0 || count > n {
				return false
			}
			total += count
		}
		if total != 2*len(pairs) {
			return false
		}
	}
	return true
}

// Every submitted pair is adjacent by construction of the check below.
// Distinct pairs with matching clue totals therefore exhaust all adjacencies.
func Verify(p Puzzle, a Answer) bool {
	n := p.Size
	if !p.Valid() || len(a) > n*n/2 {
		return false
	}
	rows, cols := make([]int, n), make([]int, n)
	used := make([]bool, n*n)
	pairs := make(map[[2]int]bool, len(a))
	for _, edge := range a {
		r, c, y, x := edge[0], edge[1], edge[2], edge[3]
		if r < 0 || c < 0 || y < 0 || x < 0 || r >= n || c >= n || y >= n || x >= n {
			return false
		}
		adjacent := r == y && (c+1 == x || x+1 == c) || c == x && (r+1 == y || y+1 == r)
		if !adjacent || used[r*n+c] || used[y*n+x] {
			return false
		}
		u, v := p.Regions[r][c], p.Regions[y][x]
		key := [2]int{min(u, v), max(u, v)}
		if u == v || pairs[key] {
			return false
		}
		pairs[key] = true
		used[r*n+c], used[y*n+x] = true, true
		rows[r]++
		rows[y]++
		cols[c]++
		cols[x]++
	}
	return slices.Equal(rows, p.RowCounts) && slices.Equal(cols, p.ColCounts)
}
