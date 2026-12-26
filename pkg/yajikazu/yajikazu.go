// Package yajikazu generates and verifies classic Yajikazu arrow-shading
// puzzles.  The verifier only uses the public clues, so every legal shading
// of a puzzle is accepted.
package yajikazu

import "errors"

const (
	White   = 1
	Black   = 2
	MaxSize = 10
)

var directions = [4][2]int{{-1, 0}, {0, 1}, {1, 0}, {0, -1}}

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}

var ErrLevel = errors.New("invalid yajikazu level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Clue is the arrow and its number. Directions are 1=up, 2=right,
// 3=down, and 4=left.
type Clue struct {
	Dir   int `json:"dir"`
	Count int `json:"count"`
}

type Puzzle struct {
	Level int      `json:"level"`
	Size  int      `json:"size"`
	Clues [][]Clue `json:"clues"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || Size(p.Level) != n || len(p.Clues) != n {
		return false
	}
	for _, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for _, clue := range row {
			// Even an impossible count can be crossed out on a black square.
			if clue.Dir < 1 || clue.Dir > 4 || clue.Count < 0 {
				return false
			}
		}
	}
	return true
}

func validGrid(grid [][]int, n int) bool {
	if len(grid) != n {
		return false
	}
	for _, row := range grid {
		if len(row) != n {
			return false
		}
		for _, value := range row {
			if value != White && value != Black {
				return false
			}
		}
	}
	return true
}

func whiteConnected(grid [][]int) bool {
	n := len(grid)
	start := -1
	white := 0
	for r, row := range grid {
		for c, value := range row {
			if value == White {
				white++
				if start < 0 {
					start = r*n + c
				}
			}
		}
	}
	if start < 0 {
		return false
	}
	seen := [MaxSize * MaxSize]bool{}
	queue := [MaxSize * MaxSize]int{}
	queue[0], seen[start] = start, true
	tail := 1
	for head := 0; head < tail; head++ {
		i := queue[head]
		r, c := i/n, i%n
		for _, d := range directions {
			y, x := r+d[0], c+d[1]
			if y < 0 || y >= n || x < 0 || x >= n {
				continue
			}
			j := y*n + x
			if !seen[j] && grid[y][x] == White {
				seen[j] = true
				queue[tail] = j
				tail++
			}
		}
	}
	return tail == white
}

// Verify checks the three public Yajikazu axioms independently of the
// generator and its witness.
func Verify(p Puzzle, grid [][]int) bool {
	if !p.Valid() || !validGrid(grid, p.Size) {
		return false
	}
	n := p.Size
	for r, row := range grid {
		for c, value := range row {
			if value != Black {
				continue
			}
			if r > 0 && grid[r-1][c] == Black || c > 0 && row[c-1] == Black {
				return false
			}
		}
	}
	if !whiteConnected(grid) {
		return false
	}
	for r, row := range grid {
		for c, value := range row {
			if value != White {
				continue
			}
			clue := p.Clues[r][c]
			count := 0
			d := directions[clue.Dir-1]
			dr, dc := d[0], d[1]
			for y, x := r+dr, c+dc; y >= 0 && y < n && x >= 0 && x < n; y, x = y+dr, x+dc {
				if grid[y][x] == Black {
					count++
				}
			}
			if count != clue.Count {
				return false
			}
		}
	}
	return true
}
