// Package kurotto generates and checks numbered-circle island puzzles.
package kurotto

import "errors"

const (
	MaxSize = 10
	White   = 0
	Black   = 1
	NoClue  = -1
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid kurotto level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Only -1 denotes an ordinary cell. A zero is a numbered white circle.
type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Clues [][]int `json:"clues"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || len(p.Clues) != n {
		return false
	}
	circles := 0
	for _, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for _, k := range row {
			if k < NoClue || k >= n*n {
				return false
			}
			if k >= 0 {
				circles++
			}
		}
	}
	return circles > 0
}

var directions = [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}

// Verify checks only the two public rules. In particular a black island
// need not touch a circle, and two islands may have the same area.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, v := range row {
			if v != White && (v != Black || p.Clues[r][c] >= 0) {
				return false
			}
		}
	}
	var ids [MaxSize][MaxSize]int
	var areas [MaxSize*MaxSize + 1]int
	var queue [MaxSize * MaxSize]int
	id := 0
	for r, row := range grid {
		for c, v := range row {
			if v != Black || ids[r][c] != 0 {
				continue
			}
			id++
			ids[r][c] = id
			queue[0] = r*n + c
			tail := 1
			for head := 0; head < tail; head++ {
				y, x := queue[head]/n, queue[head]%n
				for _, d := range directions {
					rr, cc := y+d[0], x+d[1]
					if rr < 0 || cc < 0 || rr >= n || cc >= n || grid[rr][cc] != Black || ids[rr][cc] != 0 {
						continue
					}
					ids[rr][cc] = id
					queue[tail] = rr*n + cc
					tail++
				}
			}
			areas[id] = tail
		}
	}
	for r, row := range p.Clues {
		for c, k := range row {
			if k == NoClue {
				continue
			}
			var seen [MaxSize*MaxSize + 1]bool
			sum := 0
			for _, d := range directions {
				y, x := r+d[0], c+d[1]
				if y < 0 || x < 0 || y >= n || x >= n {
					continue
				}
				island := ids[y][x]
				if !seen[island] {
					seen[island] = true
					sum += areas[island]
				}
			}
			if sum != k {
				return false
			}
		}
	}
	return true
}
