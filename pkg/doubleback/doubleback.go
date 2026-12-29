// Package doubleback generates Double Back puzzles and verifies arbitrary solutions.
package doubleback

import "errors"

const MaxSize = 10
const maxCells = MaxSize * MaxSize

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid doubleback level")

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
}

// HEdges[r][c] goes right and VEdges[r][c] goes down from cell (r,c).
type Edges struct {
	HEdges [][]int `json:"hEdges"`
	VEdges [][]int `json:"vEdges"`
}

func validMatrix(rows [][]int, height, width, upper int) bool {
	if len(rows) != height {
		return false
	}
	for _, row := range rows {
		if len(row) != width {
			return false
		}
		for _, value := range row {
			if value < 0 || value >= upper {
				return false
			}
		}
	}
	return true
}

func (p Puzzle) Valid() bool { return p.regionCount() > 0 }

// Flood once per region. Encountering the same label again means it is
// disconnected. IDs must form a dense range, independent of scan order.
func (p Puzzle) regionCount() int {
	n := p.Size
	if n == 0 || n != Size(p.Level) || !validMatrix(p.Regions, n, n, n*n/2) {
		return 0
	}
	var seen [maxCells]bool
	var labels [maxCells / 2]bool
	var queue [maxCells]int
	count, highest := 0, -1
	for cell := range n * n {
		if seen[cell] {
			continue
		}
		id := p.Regions[cell/n][cell%n]
		if labels[id] {
			return 0
		}
		labels[id], seen[cell] = true, true
		count++
		highest = max(highest, id)
		queue[0] = cell
		end := 1
		for i := 0; i < end; i++ {
			v := queue[i]
			for _, u := range [4]int{v - n, v + n, v - 1, v + 1} {
				if u < 0 || u >= n*n || (u/n != v/n && u%n != v%n) || seen[u] || p.Regions[u/n][u%n] != id {
					continue
				}
				seen[u] = true
				queue[end] = u
				end++
			}
		}
		if end < 2 {
			return 0
		}
	}
	if count < 2 || highest+1 != count {
		return 0
	}
	return count
}

// Verify uses only the submitted graph and public walls. In a single
// cycle every visit contributes exactly two boundary crossings.
func Verify(p Puzzle, e Edges) bool {
	n, count := p.Size, p.regionCount()
	if count == 0 || !validMatrix(e.HEdges, n, n-1, 2) || !validMatrix(e.VEdges, n-1, n, 2) {
		return false
	}
	var adj [maxCells][2]int
	var degree [maxCells]int
	var crossings [maxCells / 2]int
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
				x, y := p.Regions[r][c], p.Regions[b/n][b%n]
				if x != y {
					crossings[x]++
					crossings[y]++
				}
			}
		}
	}
	for _, d := range degree[:n*n] {
		if d != 2 {
			return false
		}
	}
	for _, edges := range crossings[:count] {
		if edges != 4 {
			return false
		}
	}
	var seen [maxCells]bool
	var queue [maxCells]int
	seen[0] = true
	end := 1
	for i := 0; i < end; i++ {
		for _, u := range adj[queue[i]] {
			if !seen[u] {
				seen[u] = true
				queue[end] = u
				end++
			}
		}
	}
	return end == n*n
}
