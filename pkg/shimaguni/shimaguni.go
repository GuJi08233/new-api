// Package shimaguni generates and checks one-island-per-country puzzles.
package shimaguni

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
var ErrLevel = errors.New("invalid shimaguni level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level   int     `json:"level"`
	Size    int     `json:"size"`
	Regions [][]int `json:"regions"`
	Clues   []int   `json:"clues"`
}

var directions = [4][2]int{{-1, 0}, {0, 1}, {1, 0}, {0, -1}}

// Flood-fill whole countries for puzzle validation, or just their land for
// verification. A second component with the same label is always invalid.
func (p Puzzle) connected(grid [][]int) []int {
	n := p.Size
	areas := make([]int, len(p.Clues))
	var seen [MaxSize][MaxSize]bool
	var queue [MaxSize * MaxSize]int
	for r, row := range p.Regions {
		for c, id := range row {
			if seen[r][c] || (grid != nil && grid[r][c] == White) {
				continue
			}
			if areas[id] != 0 {
				return nil
			}
			seen[r][c] = true
			queue[0] = r*n + c
			tail := 1
			for head := 0; head < tail; head++ {
				y, x := queue[head]/n, queue[head]%n
				for _, d := range directions {
					i, j := y+d[0], x+d[1]
					if i < 0 || j < 0 || i >= n || j >= n || seen[i][j] || p.Regions[i][j] != id || (grid != nil && grid[i][j] == White) {
						continue
					}
					queue[tail] = i*n + j
					tail++
					seen[i][j] = true
				}
			}
			areas[id] = tail
		}
	}
	return areas
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || Size(p.Level) != n || len(p.Regions) != n || len(p.Clues) == 0 || len(p.Clues) > n*n {
		return false
	}
	for _, row := range p.Regions {
		if len(row) != n {
			return false
		}
		for _, id := range row {
			if id < 0 || id >= len(p.Clues) {
				return false
			}
		}
	}
	areas := p.connected(nil)
	if areas == nil {
		return false
	}
	for id, k := range p.Clues {
		// -1 is the only no-clue sentinel. A zero clue cannot describe the
		// required non-empty island and must not be treated as hidden data.
		if areas[id] == 0 || (k != NoClue && (k < 1 || k > areas[id])) {
			return false
		}
	}
	return true
}

// Verify uses only the public countries and clues. In particular the
// generator's preference for leaving some sea in every country is not a rule.
func Verify(p Puzzle, grid [][]int) bool {
	if !p.Valid() || len(grid) != p.Size {
		return false
	}
	for _, row := range grid {
		if len(row) != p.Size {
			return false
		}
		for _, v := range row {
			if v != White && v != Black {
				return false
			}
		}
	}
	sizes := p.connected(grid)
	if sizes == nil {
		return false
	}
	for id, k := range p.Clues {
		if sizes[id] == 0 || (k > 0 && sizes[id] != k) {
			return false
		}
	}
	for r, row := range grid {
		for c, v := range row {
			if v == White {
				continue
			}
			id := p.Regions[r][c]
			for _, cell := range [2][2]int{{r - 1, c}, {r, c - 1}} {
				y, x := cell[0], cell[1]
				if y < 0 || x < 0 || grid[y][x] == White {
					continue
				}
				other := p.Regions[y][x]
				if id != other && sizes[id] == sizes[other] {
					return false
				}
			}
		}
	}
	return true
}
