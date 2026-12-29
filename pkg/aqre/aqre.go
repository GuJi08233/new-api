// Package aqre implements the Aqre (three-in-a-row limit) logic puzzle.
package aqre

import "errors"

const (
	MaxSize = 10
	NoClue  = -1
	White   = 0
	Black   = 1
)

var ErrLevel = errors.New("invalid aqre level")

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

// Puzzle is the public board. RegionClues uses -1 for an unnumbered region.
// A zero is a real clue and means that every cell in that region is white.
type Puzzle struct {
	Level       int     `json:"level"`
	Size        int     `json:"size"`
	Regions     [][]int `json:"regions"`
	RegionClues []int   `json:"region_clues"`
}

var directions = [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}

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

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || !square(p.Regions, n) || len(p.RegionClues) == 0 || len(p.RegionClues) > n*n {
		return false
	}
	seen := make([]bool, n*n)
	used := make([]bool, len(p.RegionClues))
	queue := make([]int, n*n)
	regions := 0
	for i := range n * n {
		if seen[i] {
			continue
		}
		id := p.Regions[i/n][i%n]
		if id < 0 || id >= len(p.RegionClues) || used[id] {
			return false
		}
		used[id] = true
		seen[i] = true
		queue[0] = i
		tail := 1
		for head := 0; head < tail; head++ {
			r, c := queue[head]/n, queue[head]%n
			for _, d := range directions {
				y, x := r+d[0], c+d[1]
				if y < 0 || y >= n || x < 0 || x >= n {
					continue
				}
				j := y*n + x
				if !seen[j] && p.Regions[y][x] == id {
					seen[j] = true
					queue[tail] = j
					tail++
				}
			}
		}
		clue := p.RegionClues[id]
		if clue < NoClue || clue > tail {
			return false
		}
		regions++
	}
	return regions == len(p.RegionClues)
}

func hasLongRun(grid [][]int, n int) bool {
	for r := range n {
		for c := range n {
			if c >= 3 && grid[r][c] == grid[r][c-1] && grid[r][c] == grid[r][c-2] && grid[r][c] == grid[r][c-3] {
				return true
			}
			if r >= 3 && grid[r][c] == grid[r-1][c] && grid[r][c] == grid[r-2][c] && grid[r][c] == grid[r-3][c] {
				return true
			}
		}
	}
	return false
}

// Verify accepts every legal solution, without consulting a hidden generated answer.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || !square(grid, n) {
		return false
	}
	counts := make([]int, len(p.RegionClues))
	black := make([]int, 0, n*n)
	for r, row := range grid {
		for c, value := range row {
			if value != White && value != Black {
				return false
			}
			counts[p.Regions[r][c]] += value
			if value == Black {
				black = append(black, r*n+c)
			}
		}
	}
	if len(black) == 0 || hasLongRun(grid, n) {
		return false
	}
	for id, clue := range p.RegionClues {
		if clue >= 0 && counts[id] != clue {
			return false
		}
	}
	seen := make([]bool, n*n)
	queue := make([]int, n*n)
	seen[black[0]] = true
	queue[0] = black[0]
	tail := 1
	for head := 0; head < tail; head++ {
		r, c := queue[head]/n, queue[head]%n
		for _, d := range directions {
			y, x := r+d[0], c+d[1]
			if y < 0 || y >= n || x < 0 || x >= n {
				continue
			}
			j := y*n + x
			if !seen[j] && grid[y][x] == Black {
				seen[j] = true
				queue[tail] = j
				tail++
			}
		}
	}
	return tail == len(black)
}
