// Package norinori generates and verifies two-in-each-region domino puzzles.
package norinori

import "errors"

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

const MaxSize = 10
const maxCells = MaxSize * MaxSize

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid norinori level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Regions is a square matrix of dense, zero-based region IDs.
type Puzzle struct {
	Level   int     `json:"level"`
	Size    int     `json:"size"`
	Regions [][]int `json:"regions"`
}

// Flood a component of equal labels. Used independently for the public
// partition and for the player's ink, which can cross any number of walls.
func flood(grid [][]int, first int, seen *[maxCells]bool) int {
	n := len(grid)
	var queue [maxCells]int
	queue[0], seen[first] = first, true
	label := grid[first/n][first%n]
	tail := 1
	for head := 0; head < tail; head++ {
		r, c := queue[head]/n, queue[head]%n
		for _, cell := range [4][2]int{{r - 1, c}, {r + 1, c}, {r, c - 1}, {r, c + 1}} {
			y, x := cell[0], cell[1]
			j := y*n + x
			if y >= 0 && y < n && x >= 0 && x < n && !seen[j] && grid[y][x] == label {
				seen[j], queue[tail] = true, j
				tail++
			}
		}
	}
	return tail
}

func (p Puzzle) regionCount() int {
	n := p.Size
	if n <= 0 || Size(p.Level) != n || len(p.Regions) != n {
		return 0
	}
	for _, row := range p.Regions {
		if len(row) != n {
			return 0
		}
	}
	var seen [maxCells]bool
	var found [maxCells / 2]bool
	count, largest := 0, -1
	for i := range n * n {
		if seen[i] {
			continue
		}
		id := p.Regions[i/n][i%n]
		if id < 0 || id >= n*n/2 || found[id] || flood(p.Regions, i, &seen) < 2 {
			return 0
		}
		found[id] = true
		count++
		largest = max(largest, id)
	}
	if largest+1 != count {
		return 0
	}
	return count
}

func (p Puzzle) Valid() bool { return p.regionCount() > 0 }

// Verify checks only the public rules. In particular the two black squares
// in a region need not belong to the same domino.
func Verify(p Puzzle, grid [][]int) bool {
	n, regions := p.Size, p.regionCount()
	if regions == 0 || len(grid) != n {
		return false
	}
	var counts [maxCells / 2]int
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, v := range row {
			if v != 0 && v != 1 {
				return false
			}
			counts[p.Regions[r][c]] += v
		}
	}
	for _, count := range counts[:regions] {
		if count != 2 {
			return false
		}
	}
	var seen [maxCells]bool
	for i := range n * n {
		if grid[i/n][i%n] == 1 && !seen[i] && flood(grid, i, &seen) != 2 {
			return false
		}
	}
	return true
}
