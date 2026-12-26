// Package chocona generates and checks region-count rectangle shading puzzles.
package chocona

import "errors"

const (
	MaxSize = 10
	NoClue  = -1
	White   = 0
	Black   = 1
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid chocona level")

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
	Clues   []int   `json:"clues"`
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

var directions = [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}

// A label must form a single connected region. Generation density and
// region size preferences are not additional rules for solving a puzzle.
func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || !square(p.Regions, n) || len(p.Clues) == 0 || len(p.Clues) > n*n {
		return false
	}
	var seen, used [MaxSize * MaxSize]bool
	var queue [MaxSize * MaxSize]int
	count := 0
	for i := range n * n {
		if seen[i] {
			continue
		}
		id := p.Regions[i/n][i%n]
		if id < 0 || id >= len(p.Clues) || used[id] {
			return false
		}
		used[id], seen[i], queue[0] = true, true, i
		count++
		tail := 1
		for head := 0; head < tail; head++ {
			r, c := queue[head]/n, queue[head]%n
			for _, d := range directions {
				y, x := r+d[0], c+d[1]
				j := y*n + x
				if y >= 0 && x >= 0 && y < n && x < n && !seen[j] && p.Regions[y][x] == id {
					seen[j], queue[tail] = true, j
					tail++
				}
			}
		}
		if p.Clues[id] < NoClue || p.Clues[id] > tail {
			return false
		}
	}
	return count == len(p.Clues)
}

// Verify only uses the public board. A black component may cross any
// number of walls. Diagonal contact never joins two components.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || !square(grid, n) {
		return false
	}
	var counts [MaxSize * MaxSize]int
	for r, row := range grid {
		for c, v := range row {
			if v != White && v != Black {
				return false
			}
			counts[p.Regions[r][c]] += v
		}
	}
	for id, target := range p.Clues {
		if target >= 0 && counts[id] != target {
			return false
		}
	}
	var seen [MaxSize * MaxSize]bool
	var queue [MaxSize * MaxSize]int
	for i := range n * n {
		if seen[i] || grid[i/n][i%n] == White {
			continue
		}
		top, bottom, left, right := i/n, i/n, i%n, i%n
		seen[i], queue[0] = true, i
		tail := 1
		for head := 0; head < tail; head++ {
			r, c := queue[head]/n, queue[head]%n
			top, bottom = min(top, r), max(bottom, r)
			left, right = min(left, c), max(right, c)
			for _, d := range directions {
				y, x := r+d[0], c+d[1]
				j := y*n + x
				if y >= 0 && x >= 0 && y < n && x < n && !seen[j] && grid[y][x] == Black {
					seen[j], queue[tail] = true, j
					tail++
				}
			}
		}
		if tail != (bottom-top+1)*(right-left+1) {
			return false
		}
	}
	// Independently check the local form of the rectangle rule.
	for r := 1; r < n; r++ {
		for c := 1; c < n; c++ {
			if grid[r-1][c-1]+grid[r-1][c]+grid[r][c-1]+grid[r][c] == 3 {
				return false
			}
		}
	}
	return true
}
