// Package nurimaze implements a region-shading maze with a tree of white cells.
package nurimaze

import "errors"

const (
	MaxSize = 10
	White   = 0
	Black   = 1
)

var ErrLevel = errors.New("invalid nurimaze level")

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, 10}}

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level   int        `json:"level"`
	Size    int        `json:"size"`
	Regions [][]int    `json:"regions"`
	Symbols [][]string `json:"symbols"`
}

// The order also breaks ties in the two diameter searches in generate.go.
var neighbors [MaxSize + 1][][]int

func init() {
	for _, level := range Levels {
		n := level.Size
		neighbors[n] = make([][]int, n*n)
		for i := range n * n {
			for _, d := range [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}} {
				y, x := i/n+d[0], i%n+d[1]
				if y >= 0 && y < n && x >= 0 && x < n {
					neighbors[n][i] = append(neighbors[n][i], y*n+x)
				}
			}
		}
	}
}

func square[T any](rows [][]T, n int) bool {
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

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || !square(p.Regions, n) || !square(p.Symbols, n) {
		return false
	}
	var seen, used [MaxSize * MaxSize]bool
	var queue [MaxSize * MaxSize]int
	starts, goals, regions, maxID := 0, 0, 0, -1
	for i := range n * n {
		switch p.Symbols[i/n][i%n] {
		case "S":
			starts++
		case "G":
			goals++
		case ".", "O", "T":
		default:
			return false
		}
		if seen[i] {
			continue
		}
		id := p.Regions[i/n][i%n]
		if id < 0 || id >= n*n || used[id] {
			return false
		}
		maxID = max(id, maxID)
		used[id] = true
		regions++
		queue[0], seen[i] = i, true
		tail := 1
		for head := 0; head < tail; head++ {
			for _, j := range neighbors[n][queue[head]] {
				if !seen[j] && p.Regions[j/n][j%n] == id {
					queue[tail], seen[j] = j, true
					tail++
				}
			}
		}
	}
	return starts == 1 && goals == 1 && regions == maxID+1
}

// Verify depends only on the public puzzle. A different tree may satisfy the
// same clues, even with a different number of walls.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || !square(grid, n) {
		return false
	}
	var colors, parent, queue [MaxSize * MaxSize]int
	start, goal, pearls, white, edges := 0, 0, 0, 0, 0
	for r, row := range grid {
		for c, v := range row {
			if v != White && v != Black {
				return false
			}
			id := p.Regions[r][c]
			if colors[id] != 0 && colors[id] != v+1 {
				return false
			}
			colors[id] = v + 1
			if r > 0 && c > 0 && v == row[c-1] && v == grid[r-1][c] && v == grid[r-1][c-1] {
				return false
			}
			symbol := p.Symbols[r][c]
			if v == Black {
				if symbol != "." {
					return false
				}
				continue
			}
			i := r*n + c
			switch symbol {
			case "S":
				start = i
			case "G":
				goal = i
			case "O":
				pearls++
			}
			parent[i] = -1
			white++
			if r > 0 && grid[r-1][c] == White {
				edges++
			}
			if c > 0 && row[c-1] == White {
				edges++
			}
		}
	}
	if edges != white-1 {
		return false
	}
	// Only unvisited white cells have parent -1. A cycle and an isolated
	// component can cancel in the edge count, so connectivity is essential.
	queue[0], parent[start] = start, start
	tail := 1
	for head := 0; head < tail; head++ {
		i := queue[head]
		for _, j := range neighbors[n][i] {
			if parent[j] == -1 {
				queue[tail], parent[j] = j, i
				tail++
			}
		}
	}
	if tail != white {
		return false
	}
	for i := goal; i != start; i = parent[i] {
		switch p.Symbols[i/n][i%n] {
		case "T":
			return false
		case "O":
			pearls--
		}
	}
	return pearls == 0
}
