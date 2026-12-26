// Package numberlink generates full-cover puzzles and verifies ordered paths.
package numberlink

import "errors"

// Wire limits also bound allocation before a session is loaded.
const (
	MinPairs = 4
	MaxPairs = 9
	MaxSize  = 9
	maxCells = MaxSize * MaxSize
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 7}, {3, MaxSize}}
var ErrLevel = errors.New("invalid numberlink level")

var pairRanges = [][2]int{{MinPairs, 5}, {6, 7}, {7, MaxPairs}}

type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Clues [][]int `json:"clues"` // 0 is empty. Each positive label occurs twice.
}

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

func adjacent(a, b [2]int) bool {
	dr, dc := a[0]-b[0], a[1]-b[1]
	return dr*dr+dc*dc == 1
}

func (p Puzzle) pairs() int {
	if p.Size <= 0 || Size(p.Level) != p.Size || len(p.Clues) != p.Size {
		return 0
	}
	bounds := pairRanges[p.Level-1]
	var first [MaxPairs + 1][2]int
	var counts [MaxPairs + 1]int
	k := 0
	for r, row := range p.Clues {
		if len(row) != p.Size {
			return 0
		}
		for c, id := range row {
			if id == 0 {
				continue
			}
			if id < 0 || id > bounds[1] || counts[id] == 2 {
				return 0
			}
			cell := [2]int{r, c}
			if counts[id] == 1 && adjacent(first[id], cell) {
				return 0
			}
			first[id] = cell
			counts[id]++
			k = max(k, id)
		}
	}
	if k < bounds[0] {
		return 0
	}
	for id := 1; id <= k; id++ {
		if counts[id] != 2 {
			return 0
		}
	}
	return k
}

func (p Puzzle) Valid() bool { return p.pairs() != 0 }

// Verify checks the public clues alone. Consecutive coordinates are the
// only edges, even if two stretches of one path run alongside each other.
// Distinct vertices give degree one at the ends and two in the interior.
// Every component must start and finish on a matching pair, in either order.
func Verify(p Puzzle, paths [][][2]int) bool {
	if len(paths) == 0 || len(paths) != p.pairs() {
		return false
	}
	n := p.Size
	var seen [maxCells]bool
	remaining := n * n
	for _, path := range paths {
		if len(path) < 3 || len(path) > remaining {
			return false
		}
		label := 0
		for i, cell := range path {
			r, c := cell[0], cell[1]
			if r < 0 || r >= n || c < 0 || c >= n || seen[r*n+c] {
				return false
			}
			seen[r*n+c] = true
			if i > 0 && !adjacent(path[i-1], cell) {
				return false
			}
			clue := p.Clues[r][c]
			switch i {
			case 0:
				if clue == 0 {
					return false
				}
				label = clue
			case len(path) - 1:
				if clue != label {
					return false
				}
			default:
				if clue != 0 {
					return false
				}
			}
		}
		remaining -= len(path)
	}
	return remaining == 0
}
