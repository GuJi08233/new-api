// Package mochikoro generates and checks diagonally linked white rectangle puzzles.
package mochikoro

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
var ErrLevel = errors.New("invalid mochikoro level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Clues contain the area of the white rectangle, or zero for an unmarked cell.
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

var directions = [8][2]int{
	{-1, 0}, {1, 0}, {0, -1}, {0, 1},
	{-1, -1}, {-1, 1}, {1, -1}, {1, 1},
}

// Verify depends only on the submitted cells and public clues. First
// flood each orthogonal island, then flood the diagonal chain once.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	white, first := 0, -1
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, v := range row {
			if v == White {
				white++
				first = r*n + c
				continue
			}
			if v != Black || p.Clues[r][c] != NoClue {
				return false
			}
			if r > 0 && c > 0 && row[c-1] == Black && grid[r-1][c] == Black && grid[r-1][c-1] == Black {
				return false
			}
		}
	}
	if white == 0 {
		return false
	}
	var seen [MaxSize * MaxSize]bool
	var queue [MaxSize * MaxSize]int
	flood := func(start, neighbors int) int {
		queue[0], seen[start] = start, true
		tail := 1
		for head := 0; head < tail; head++ {
			r, c := queue[head]/n, queue[head]%n
			for _, d := range directions[:neighbors] {
				y, x := r+d[0], c+d[1]
				i := y*n + x
				if y < 0 || x < 0 || y >= n || x >= n || seen[i] || grid[y][x] != White {
					continue
				}
				queue[tail], seen[i] = i, true
				tail++
			}
		}
		return tail
	}
	for r, row := range grid {
		for c, v := range row {
			if v != White || seen[r*n+c] {
				continue
			}
			area := flood(r*n+c, 4)
			left, right, bottom, target := c, c, r, 0
			for _, i := range queue[:area] {
				y, x := i/n, i%n
				left, right, bottom = min(left, x), max(right, x), max(bottom, y)
				if k := p.Clues[y][x]; k != NoClue {
					if target != 0 || k != area {
						return false
					}
					target = k
				}
			}
			// The first row-major cell is on the top edge.
			if area != (bottom-r+1)*(right-left+1) {
				return false
			}
		}
	}
	clear(seen[:])
	return flood(first, 8) == white
}
