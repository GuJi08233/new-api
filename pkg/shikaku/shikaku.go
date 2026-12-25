// Package shikaku generates rectangle puzzles and verifies public-clue tilings.
package shikaku

import "errors"

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, 10}}
var ErrLevel = errors.New("invalid shikaku level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Clues [][]int `json:"clues"` // Zero denotes an empty cell.
}

// Rect starts at the zero-based top left cell (R, C).
type Rect struct {
	R int `json:"r"`
	C int `json:"c"`
	H int `json:"h"`
	W int `json:"w"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || Size(p.Level) != n || len(p.Clues) != n {
		return false
	}
	sum := 0
	for _, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for _, area := range row {
			if area < 0 || area == 1 || area > n*n {
				return false
			}
			sum += area
		}
	}
	return sum == n*n
}

// Verify accepts any exact cover, including partitions that cannot be
// constructed by guillotine cuts. The seed and generator are irrelevant.
func Verify(p Puzzle, rects []Rect) bool {
	n := p.Size
	if !p.Valid() || len(rects) == 0 || len(rects) > n*n/2 {
		return false
	}
	covered := make([]bool, n*n)
	remaining := n * n
	for _, box := range rects {
		// Bound each operand before adding or multiplying untrusted ints.
		if box.R < 0 || box.C < 0 || box.H <= 0 || box.W <= 0 ||
			box.H > n-box.R || box.W > n-box.C {
			return false
		}
		clue := 0
		for r := box.R; r < box.R+box.H; r++ {
			for c := box.C; c < box.C+box.W; c++ {
				i := r*n + c
				if covered[i] {
					return false
				}
				covered[i] = true
				if value := p.Clues[r][c]; value != 0 {
					if clue != 0 {
						return false
					}
					clue = value
				}
			}
		}
		if box.H*box.W != clue {
			return false
		}
		remaining -= clue
	}
	return remaining == 0
}
