// Package ripple generates and verifies classic Ripple Effect puzzles.
package ripple

import "errors"

const (
	MaxSize       = 7
	MaxRegionSize = 5
	maxCells      = MaxSize * MaxSize
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, MaxSize}}
var ErrLevel = errors.New("invalid ripple level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Regions uses dense zero-based labels. Zero in Clues means empty.
type Puzzle struct {
	Level   int     `json:"level"`
	Size    int     `json:"size"`
	Regions [][]int `json:"regions"`
	Clues   [][]int `json:"clues"`
}

func square(rows [][]int, n int) bool {
	if len(rows) != n {
		return false
	}
	for _, row := range rows {
		if len(row) != n {
			return false
		}
	}
	return true
}

// Flood each component once. Encountering a previously counted label
// outside its component means the partition is disconnected.
func (p Puzzle) areas() *[maxCells]int {
	n := p.Size
	if n <= 0 || Size(p.Level) != n || !square(p.Regions, n) || !square(p.Clues, n) {
		return nil
	}
	var seen [maxCells]bool
	var area [maxCells]int
	count, largest := 0, -1
	for i := range n * n {
		if seen[i] {
			continue
		}
		id := p.Regions[i/n][i%n]
		if id < 0 || id >= n*n || area[id] != 0 {
			return nil
		}
		count++
		largest = max(largest, id)
		var queue [MaxRegionSize]int
		queue[0], seen[i] = i, true
		tail := 1
		for head := 0; head < tail; head++ {
			r, c := queue[head]/n, queue[head]%n
			for _, point := range [4][2]int{{r - 1, c}, {r + 1, c}, {r, c - 1}, {r, c + 1}} {
				y, x := point[0], point[1]
				j := y*n + x
				if y < 0 || y >= n || x < 0 || x >= n || seen[j] || p.Regions[y][x] != id {
					continue
				}
				if tail == MaxRegionSize {
					return nil
				}
				queue[tail], seen[j] = j, true
				tail++
			}
		}
		area[id] = tail
	}
	if largest+1 != count {
		return nil
	}
	return &area
}

// A complete k-cell region with k distinct entries in [1,k] is a
// permutation. Check all earlier cells in range, even across walls.
func (p Puzzle) consistent(area *[maxCells]int, grid [][]int, partial bool) bool {
	var used [maxCells]int
	for r, row := range grid {
		for c, v := range row {
			if partial && v == 0 {
				continue
			}
			id := p.Regions[r][c]
			if v < 1 || v > area[id] || used[id]&(1<<v) != 0 {
				return false
			}
			used[id] |= 1 << v
			if clue := p.Clues[r][c]; clue != 0 && v != clue {
				return false
			}
			for d := 1; d <= v; d++ {
				if (r >= d && grid[r-d][c] == v) || (c >= d && row[c-d] == v) {
					return false
				}
			}
		}
	}
	return true
}

func (p Puzzle) Valid() bool {
	area := p.areas()
	return area != nil && p.consistent(area, p.Clues, true)
}

// Verify accepts every completion of the public clues without consulting
// the seed, generation strategy or original solution.
func Verify(p Puzzle, grid [][]int) bool {
	area := p.areas()
	return area != nil && square(grid, p.Size) && p.consistent(area, grid, false)
}
