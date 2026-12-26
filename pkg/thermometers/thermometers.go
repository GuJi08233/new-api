// Package thermometers generates and verifies straight-tube Thermometers puzzles.
package thermometers

import "errors"

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

const maxSize = 7

var Levels = []Level{{1, 5}, {2, 6}, {3, maxSize}}
var ErrLevel = errors.New("invalid thermometers level")

// Row and Col locate the bulb. DR and DC give the unit step towards the tip.
type Tube struct {
	Row    int `json:"row"`
	Col    int `json:"col"`
	DR     int `json:"dr"`
	DC     int `json:"dc"`
	Length int `json:"length"`
}

type Puzzle struct {
	Level     int    `json:"level"`
	Size      int    `json:"size"`
	Tubes     []Tube `json:"tubes"`
	RowCounts []int  `json:"rowCounts"`
	ColCounts []int  `json:"colCounts"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if p.Level < 1 || p.Level > len(Levels) || n != Levels[p.Level-1].Size ||
		len(p.RowCounts) != n || len(p.ColCounts) != n || len(p.Tubes) < n || len(p.Tubes) > n*n/2 {
		return false
	}
	rows, cols := 0, 0
	for i, row := range p.RowCounts {
		col := p.ColCounts[i]
		if row < 0 || col < 0 || row > n || col > n {
			return false
		}
		rows += row
		cols += col
	}
	if rows != cols || rows == 0 || rows == n*n {
		return false
	}
	var seen [maxSize][maxSize]bool
	covered := 0
	for _, tube := range p.Tubes {
		if tube.Length < 2 || tube.Length > n ||
			!(tube.DR == 0 && (tube.DC == 1 || tube.DC == -1) ||
				tube.DC == 0 && (tube.DR == 1 || tube.DR == -1)) {
			return false
		}
		r, c := tube.Row, tube.Col
		for range tube.Length {
			if r < 0 || r >= n || c < 0 || c >= n || seen[r][c] {
				return false
			}
			seen[r][c] = true
			covered++
			r, c = r+tube.DR, c+tube.DC
		}
	}
	return covered == n*n
}

// Verify checks the submitted grid against public clues alone. In particular,
// it neither reconstructs a seed nor compares with the generator's witness.
func Verify(p Puzzle, grid [][]int) bool {
	if !p.Valid() || len(grid) != p.Size {
		return false
	}
	var cols [maxSize]int
	for r, row := range grid {
		if len(row) != p.Size {
			return false
		}
		sum := 0
		for c, v := range row {
			if v != 0 && v != 1 {
				return false
			}
			sum += v
			cols[c] += v
		}
		if sum != p.RowCounts[r] {
			return false
		}
	}
	for c, count := range p.ColCounts {
		if cols[c] != count {
			return false
		}
	}
	for _, tube := range p.Tubes {
		r, c := tube.Row, tube.Col
		previous := 1
		for range tube.Length {
			if grid[r][c] > previous {
				return false
			}
			previous = grid[r][c]
			r, c = r+tube.DR, c+tube.DC
		}
	}
	return true
}
