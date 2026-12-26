// Package nurimisaki generates and verifies white-cape puzzles.
package nurimisaki

import "errors"

const (
	MaxSize = 10
	White   = 1
	Black   = 2
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid nurimisaki level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Clues are 0 for ordinary cells, -1 for empty circles and 2..Size
// for circles that specify a straight run including the cape itself.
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
	circle := false
	for _, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for _, k := range row {
			if k < -1 || k == 1 || k > n {
				return false
			}
			circle = circle || k != 0
		}
	}
	return circle
}

var directions = [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}

// Verify uses only public information. Flooding the sea also visits each
// white cell once to check both directions of the cape rule and its ray.
// A connected sea can contain cycles even if a generator made a tree.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	whites, first := 0, 0
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, v := range row {
			if v == White {
				whites++
				first = r*n + c
			} else if v != Black || p.Clues[r][c] != 0 {
				return false
			}
			if r > 0 && c > 0 && v == row[c-1] && v == grid[r-1][c] && v == grid[r-1][c-1] {
				return false
			}
		}
	}
	if whites == 0 {
		return false
	}
	var visited [MaxSize * MaxSize]bool
	var queue [MaxSize * MaxSize]int
	queue[0], visited[first] = first, true
	tail := 1
	for head := 0; head < tail; head++ {
		r, c := queue[head]/n, queue[head]%n
		degree, dy, dx := 0, 0, 0
		for _, d := range directions {
			y, x := r+d[0], c+d[1]
			if y < 0 || x < 0 || y >= n || x >= n || grid[y][x] != White {
				continue
			}
			degree++
			dy, dx = d[0], d[1]
			i := y*n + x
			if !visited[i] {
				queue[tail], visited[i] = i, true
				tail++
			}
		}
		k := p.Clues[r][c]
		if (k != 0) != (degree == 1) || degree == 0 {
			return false
		}
		if k >= 2 {
			length := 1
			for y, x := r+dy, c+dx; y >= 0 && x >= 0 && y < n && x < n && grid[y][x] == White; y, x = y+dy, x+dx {
				length++
			}
			if k != length {
				return false
			}
		}
	}
	return tail == whites
}
