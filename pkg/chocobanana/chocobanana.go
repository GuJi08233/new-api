// Package chocobanana generates and checks Choco Banana puzzles.
package chocobanana

import "errors"

const (
	MaxSize = 10
	White   = 0
	Black   = 1
	NoClue  = 0
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid chocobanana level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Clues contain the area of the cell's same-color component, or zero for an unmarked cell.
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

	for _, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for _, k := range row {
			if k < NoClue || k > n*n {
				return false
			}
		}
	}
	return true
}

var directions = [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}

// Verify considers only public clues and the submitted coloring. A component
// may be unnumbered or carry any number of identical area clues.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	for _, row := range grid {
		if len(row) != n {
			return false
		}
		for _, v := range row {
			if v != Black && v != White {
				return false
			}
		}
	}
	var seen [MaxSize * MaxSize]bool
	var queue [MaxSize * MaxSize]int
	for r, row := range grid {
		for c, color := range row {
			start := r*n + c
			if seen[start] {
				continue
			}
			seen[start], queue[0] = true, start
			area := 1
			left, right, bottom := c, c, r
			for head := 0; head < area; head++ {
				y, x := queue[head]/n, queue[head]%n
				left, right, bottom = min(left, x), max(right, x), max(bottom, y)
				for _, d := range directions {
					rr, cc := y+d[0], x+d[1]
					i := rr*n + cc
					if rr < 0 || rr >= n || cc < 0 || cc >= n || seen[i] || grid[rr][cc] != color {
						continue
					}
					seen[i], queue[area] = true, i
					area++
				}
			}
			// Row-major traversal always starts on the top edge.
			rectangular := area == (bottom-r+1)*(right-left+1)
			if rectangular != (color == Black) {
				return false
			}
			for _, i := range queue[:area] {
				if k := p.Clues[i/n][i%n]; k != NoClue && k != area {
					return false
				}
			}
		}
	}
	return true
}
