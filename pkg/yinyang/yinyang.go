// Package yinyang generates Yin-Yang puzzles and checks the public rules.
package yinyang

import "errors"

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

const MaxSize = 10

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid yinyang level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Clues use 0 for empty, 1 for white and 2 for black.
type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Clues [][]int `json:"clues"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || Size(p.Level) != n || len(p.Clues) != n {
		return false
	}
	var seen [3]bool
	for _, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for _, v := range row {
			if v < 0 || v > 2 {
				return false
			}
			seen[v] = true
		}
	}
	return seen[1] && seen[2]
}

var directions = [4][2]int{{-1, 0}, {0, 1}, {1, 0}, {0, -1}}

func connected(grid [][]int, color, first, count int) bool {
	if count == 0 {
		return false
	}
	n := len(grid)
	var visited [MaxSize * MaxSize]bool
	var queue [MaxSize * MaxSize]int
	queue[0], visited[first] = first, true
	tail := 1
	for head := 0; head < tail; head++ {
		r, c := queue[head]/n, queue[head]%n
		for _, d := range directions {
			y, x := r+d[0], c+d[1]
			if y < 0 || y >= n || x < 0 || x >= n {
				continue
			}
			i := y*n + x
			if !visited[i] && grid[y][x] == color {
				queue[tail], visited[i] = i, true
				tail++
			}
		}
	}
	return tail == count
}

// Verify accepts any completion of the public clues. Neither the generation
// path nor its color balance and clue density are rules of play.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	var counts, first [3]int
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, v := range row {
			if v != 1 && v != 2 || p.Clues[r][c] != 0 && p.Clues[r][c] != v {
				return false
			}
			if r > 0 && c > 0 && row[c-1] == v && grid[r-1][c] == v && grid[r-1][c-1] == v {
				return false
			}
			counts[v]++
			first[v] = r*n + c
		}
	}
	return connected(grid, 1, first[1], counts[1]) && connected(grid, 2, first[2], counts[2])
}
