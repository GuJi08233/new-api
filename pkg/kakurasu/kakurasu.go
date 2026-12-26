// Package kakurasu generates and checks weighted row and column puzzles.
package kakurasu

import "errors"

const MaxSize = 7

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, MaxSize}}
var ErrLevel = errors.New("invalid kakurasu level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level      int   `json:"level"`
	Size       int   `json:"size"`
	RowTargets []int `json:"rowTargets"`
	ColTargets []int `json:"colTargets"`
}

func (p Puzzle) Valid() bool {
	n := Size(p.Level)
	if n == 0 || p.Size != n || len(p.RowTargets) != n || len(p.ColTargets) != n {
		return false
	}
	full := n * (n + 1) / 2
	rows, cols := 0, 0
	for i, row := range p.RowTargets {
		col := p.ColTargets[i]
		if row <= 0 || row >= full || col <= 0 || col >= full {
			return false
		}
		// Both totals count each black square with weight (r+1)*(c+1).
		rows += (i + 1) * row
		cols += (i + 1) * col
	}
	return rows == cols
}

// Verify uses only public clues. The density bound applies to generation,
// since different legal grids can contain different numbers of black cells.
func Verify(p Puzzle, grid [][]int) bool {
	if !p.Valid() || len(grid) != p.Size {
		return false
	}
	var columns [MaxSize]int
	for r, row := range grid {
		if len(row) != p.Size {
			return false
		}
		sum := 0
		for c, cell := range row {
			switch cell {
			case 0:
			case 1:
				sum += c + 1
				columns[c] += r + 1
			default:
				return false
			}
		}
		if sum != p.RowTargets[r] {
			return false
		}
	}
	for c, target := range p.ColTargets {
		if columns[c] != target {
			return false
		}
	}
	return true
}
