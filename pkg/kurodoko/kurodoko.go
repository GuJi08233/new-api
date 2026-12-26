// Package kurodoko generates Kuromasu puzzles and checks their public rules.
package kurodoko

import "errors"

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

const MaxSize = 9

var Levels = []Level{{1, 5}, {2, 7}, {3, MaxSize}}
var ErrLevel = errors.New("invalid kurodoko level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Clues are zero on unnumbered squares. The answer is a separate binary
// matrix, where 1 denotes ink and 0 denotes any white square.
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
	numbered := false
	for _, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for _, k := range row {
			if k == 0 {
				continue
			}
			if k < 2 || k > 2*n-1 {
				return false
			}
			numbered = true
		}
	}
	return numbered
}

var directions = [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}

// connected floods white squares starting at the first white cell. At most
// two probes are needed because adjacent black cells have been ruled out.
func connected(grid [][]int, whites int) bool {
	n := len(grid)
	var visited [MaxSize * MaxSize]bool
	var queue [MaxSize * MaxSize]int
	first := 0
	if grid[0][0] == 1 {
		first = 1
	}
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
			if !visited[i] && grid[y][x] == 0 {
				queue[tail], visited[i] = i, true
				tail++
			}
		}
	}
	return tail == whites
}

// Verify traces the four rays directly. It accepts every legal solution,
// independent of the seed and the generator's choice of black squares.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	whites := n * n
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, v := range row {
			if v == 0 {
				continue
			}
			if v != 1 || p.Clues[r][c] != 0 || r > 0 && grid[r-1][c] == 1 || c > 0 && row[c-1] == 1 {
				return false
			}
			whites--
		}
	}
	// A maximum-length clue alone would otherwise admit a blank board.
	if whites == n*n {
		return false
	}
	for r, row := range p.Clues {
		for c, k := range row {
			if k == 0 {
				continue
			}
			seen := 1
			for _, d := range directions {
				y, x := r+d[0], c+d[1]
				for y >= 0 && y < n && x >= 0 && x < n && grid[y][x] == 0 {
					seen++
					y, x = y+d[0], x+d[1]
				}
			}
			if k != seen {
				return false
			}
		}
	}
	return connected(grid, whites)
}
