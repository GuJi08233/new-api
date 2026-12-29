// Package nanro generates and verifies Nanro number networks.
package nanro

import "errors"

const (
	MaxSize       = 10
	MaxRegionSize = 6
	maxCells      = MaxSize * MaxSize
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, 10}}
var ErrLevel = errors.New("invalid nanro level")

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
	Clues   [][]int `json:"clues"`
}

func square(rows [][]int, n int) bool {
	if len(rows) != n {
		return false
	}
	for _, row := range rows {
		if len(row) != n {
			return false
		}
	}
	return true
}

type neighbors struct {
	cells [4]int
	count int
}

// Keep the order (up, right, down, left) identical to the JS engine.
func neighborhood(n int) [maxCells]neighbors {
	var graph [maxCells]neighbors
	for i := 0; i < n*n; i++ {
		for _, j := range [4]int{i - n, i + 1, i + n, i - 1} {
			if j < 0 || j >= n*n || i%n-j%n > 1 || j%n-i%n > 1 {
				continue
			}
			graph[i].cells[graph[i].count] = j
			graph[i].count++
		}
	}
	return graph
}

// Every label must describe exactly one orthogonally connected region.
// The generator's limits on region sizes and shape of the filled subset
// are not additional solution rules.
func (p Puzzle) areas(graph *[maxCells]neighbors) (areas [maxCells]int, count int) {
	n := p.Size
	var seen [maxCells]bool
	var queue [maxCells]int
	for i := 0; i < n*n; i++ {
		if seen[i] {
			continue
		}
		id := p.Regions[i/n][i%n]
		if id < 0 || id >= n*n || areas[id] != 0 {
			return areas, 0
		}
		queue[0], seen[i], areas[id] = i, true, 1
		for head := 0; head < areas[id]; head++ {
			adj := graph[queue[head]]
			for _, j := range adj.cells[:adj.count] {
				if !seen[j] && p.Regions[j/n][j%n] == id {
					seen[j] = true
					queue[areas[id]] = j
					areas[id]++
				}
			}
		}
		count++
	}
	for _, size := range areas[:count] {
		if size == 0 {
			return areas, 0
		}
	}
	return areas, count
}

func (p Puzzle) consistent(grid [][]int, partial bool) bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || !square(p.Regions, n) || !square(p.Clues, n) || !square(grid, n) {
		return false
	}
	graph := neighborhood(n)
	area, groups := p.areas(&graph)
	if groups == 0 {
		return false
	}
	var digit, count [maxCells]int
	filled, start := 0, 0
	for r, row := range grid {
		for c, v := range row {
			if v < 0 || v > 9 || (p.Clues[r][c] != 0 && p.Clues[r][c] != v) {
				return false
			}
			if v == 0 {
				continue
			}
			id := p.Regions[r][c]
			count[id]++
			if v > area[id] || count[id] > v || (digit[id] != 0 && digit[id] != v) {
				return false
			}
			digit[id] = v
			if c > 0 && row[c-1] == v && p.Regions[r][c-1] != id ||
				r > 0 && grid[r-1][c] == v && p.Regions[r-1][c] != id {
				return false
			}
			if r > 0 && c > 0 && row[c-1] > 0 && grid[r-1][c] > 0 && grid[r-1][c-1] > 0 {
				return false
			}
			filled++
			start = r*n + c
		}
	}
	if partial {
		return true
	}
	for id := 0; id < groups; id++ {
		if digit[id] == 0 || count[id] != digit[id] {
			return false
		}
	}

	var seen [maxCells]bool
	var queue [maxCells]int
	queue[0], seen[start] = start, true
	tail := 1
	for head := 0; head < tail; head++ {
		adj := graph[queue[head]]
		for _, j := range adj.cells[:adj.count] {
			if !seen[j] && grid[j/n][j%n] > 0 {
				seen[j] = true
				queue[tail] = j
				tail++
			}
		}
	}
	return tail == filled
}

// Valid checks the public walls and the constraints decidable from clues alone.
func (p Puzzle) Valid() bool { return p.consistent(p.Clues, true) }

// Verify accepts any legal completion, without knowing the seed or witness.
func Verify(p Puzzle, grid [][]int) bool { return p.consistent(grid, false) }
