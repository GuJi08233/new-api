// Package nuribou generates and checks white islands separated by straight black bars.
package nuribou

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
var ErrLevel = errors.New("invalid nuribou level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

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
	area := 0
	for _, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for _, k := range row {
			if k < 0 || k > n*n {
				return false
			}
			area += k
		}
	}
	return area > 0 && area <= n*n
}

var directions = [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}

// Verify uses only the public clues. Construction limits on lengths, island
// sizes and density do not constrain the player's answer.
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
			if v != White && (v != Black || p.Clues[r][c] != NoClue) {
				return false
			}
		}
	}

	var ids [MaxSize][MaxSize]int
	var lengths [MaxSize*MaxSize + 1]int
	var queue [MaxSize * MaxSize]int
	id := 0
	for r, row := range grid {
		for c, color := range row {
			if ids[r][c] != 0 {
				continue
			}
			id++
			ids[r][c] = id
			queue[0] = r*n + c
			tail, clue := 1, 0
			minR, maxR, minC, maxC := r, r, c, c
			for head := 0; head < tail; head++ {
				y, x := queue[head]/n, queue[head]%n
				if k := p.Clues[y][x]; k > 0 {
					if clue != 0 {
						return false
					}
					clue = k
				}
				minR, maxR = min(minR, y), max(maxR, y)
				minC, maxC = min(minC, x), max(maxC, x)
				for _, d := range directions {
					rr, cc := y+d[0], x+d[1]
					if rr < 0 || cc < 0 || rr >= n || cc >= n || ids[rr][cc] != 0 || grid[rr][cc] != color {
						continue
					}
					ids[rr][cc] = id
					queue[tail] = rr*n + cc
					tail++
				}
			}
			if color == White {
				if tail != clue {
					return false
				}
				continue
			}
			if (minR != maxR && minC != maxC) || tail != (maxR-minR+1)*(maxC-minC+1) {
				return false
			}
			lengths[id] = tail
		}
	}
	for r := 1; r < n; r++ {
		for c, id := range ids[r][:n] {
			if lengths[id] == 0 {
				continue
			}
			for _, x := range [...]int{c - 1, c + 1} {
				if x >= 0 && x < n {
					other := ids[r-1][x]
					if other != id && lengths[id] == lengths[other] {
						return false
					}
				}
			}
		}
	}
	return true
}
