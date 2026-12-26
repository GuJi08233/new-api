// Package aquapelago generates island puzzles and checks their public rules.
package aquapelago

import "errors"

const (
	White   = 1
	Black   = 2
	MaxSize = 10
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid aquapelago level")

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

// The generator's five-cell limit is not a rule of the puzzle.
func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || Size(p.Level) != n || len(p.Clues) != n {
		return false
	}
	numbered := false
	for r, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for c, k := range row {
			if k == 0 {
				continue
			}
			if k < 1 || k > n*n/2 || r > 0 && p.Clues[r-1][c] != 0 || c > 0 && row[c-1] != 0 {
				return false
			}
			numbered = true
		}
	}
	return numbered
}

var orthogonal = [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}
var diagonal = [4][2]int{{-1, -1}, {-1, 1}, {1, -1}, {1, 1}}

// Verify checks only the clues and submitted colors. Multiple numbers in
// one chain must all match its actual size. Unnumbered chains are legal.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	sea, first := 0, -1
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, v := range row {
			switch v {
			case White:
				if p.Clues[r][c] != 0 || r > 0 && c > 0 && grid[r-1][c] == White && row[c-1] == White && grid[r-1][c-1] == White {
					return false
				}
				sea++
				first = r*n + c
			case Black:
				if r > 0 && grid[r-1][c] == Black || c > 0 && row[c-1] == Black {
					return false
				}
			default:
				return false
			}
		}
	}
	if sea == 0 {
		return false
	}
	var seen [MaxSize * MaxSize]bool
	var queue [MaxSize * MaxSize]int
	queue[0], seen[first] = first, true
	tail := 1
	for head := 0; head < tail; head++ {
		r, c := queue[head]/n, queue[head]%n
		for _, d := range orthogonal {
			y, x := r+d[0], c+d[1]
			i := y*n + x
			if y >= 0 && y < n && x >= 0 && x < n && !seen[i] && grid[y][x] == White {
				queue[tail], seen[i] = i, true
				tail++
			}
		}
	}
	if tail != sea {
		return false
	}
	// All unseen cells are now islands.
	for start := 0; start < n*n; start++ {
		if seen[start] {
			continue
		}
		queue[0], seen[start] = start, true
		tail = 1
		for head := 0; head < tail; head++ {
			r, c := queue[head]/n, queue[head]%n
			for _, d := range diagonal {
				y, x := r+d[0], c+d[1]
				i := y*n + x
				if y >= 0 && y < n && x >= 0 && x < n && !seen[i] && grid[y][x] == Black {
					queue[tail], seen[i] = i, true
					tail++
				}
			}
		}
		for _, i := range queue[:tail] {
			if k := p.Clues[i/n][i%n]; k != 0 && k != tail {
				return false
			}
		}
	}
	return true
}
