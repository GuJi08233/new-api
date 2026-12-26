// Package statuepark constructs and checks Statue Park puzzles.
package statuepark

import (
	"errors"
	"slices"
)

const (
	MaxSize = 8
	Black   = 1
	White   = 2 // White clue. A white cell in a submitted grid is zero.
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 7}, {3, 8}}
var ErrLevel = errors.New("invalid statuepark level")

var banks = [][]string{
	{"I3", "V3", "L4", "T4"},
	{"I4", "O4", "T4", "L4", "S4"},
	{"I4", "O4", "T4", "L4", "S4", "F5"},
}

// Pairs of row/column digits, in the orientation used by the piece tray.
var pieces = map[string]string{
	"I3": "000102", "V3": "001011", "I4": "00010203", "O4": "00011011",
	"T4": "00010211", "L4": "00102021", "S4": "01021011", "F5": "0102101121",
}

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level int      `json:"level"`
	Size  int      `json:"size"`
	Bank  []string `json:"bank"`
	Clues [][]int  `json:"clues"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || Size(p.Level) != n || !slices.Equal(p.Bank, banks[p.Level-1]) || len(p.Clues) != n {
		return false
	}
	for _, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for _, v := range row {
			if v < 0 || v > White {
				return false
			}
		}
	}
	return true
}

// Turn a translated, rotated or reflected piece into sorted coordinate pairs.
// Swap axes, then independently reverse each axis to enumerate all of D4.
func transform(shape string, symmetry int) string {
	var rows, cols [5]int
	minR, minC := MaxSize, MaxSize
	count := len(shape) / 2
	for i := range count {
		r, c := int(shape[2*i]-'0'), int(shape[2*i+1]-'0')
		if symmetry&1 != 0 {
			r, c = c, r
		}
		if symmetry&2 != 0 {
			r = -r
		}
		if symmetry&4 != 0 {
			c = -c
		}
		rows[i], cols[i] = r, c
		minR, minC = min(minR, r), min(minC, c)
	}
	var cells [5]int
	for i := range count {
		cells[i] = (rows[i]-minR)*MaxSize + cols[i] - minC
	}
	slices.Sort(cells[:count])
	var result [10]byte
	for i, v := range cells[:count] {
		result[2*i], result[2*i+1] = '0'+byte(v/MaxSize), '0'+byte(v%MaxSize)
	}
	return string(result[:2*count])
}

func canonical(shape string) string {
	key := transform(shape, 0)
	for s := 1; s < 8; s++ {
		key = min(key, transform(shape, s))
	}
	return key
}

var steps = [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}

// Verify derives maximal components from the submitted colors alone. It
// doesn't know which placements were tried or how the dots were chosen.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, v := range row {
			clue := p.Clues[r][c]
			if (v != 0 && v != 1) || (clue == Black && v != 1) || (clue == White && v != 0) {
				return false
			}
		}
	}
	remaining := make(map[string]int, len(p.Bank))
	for _, id := range p.Bank {
		remaining[canonical(pieces[id])]++
	}
	var seen [MaxSize * MaxSize]bool
	var queue [MaxSize * MaxSize]int
	paths := 0
	for start := range n * n {
		if seen[start] {
			continue
		}
		color := grid[start/n][start%n]
		seen[start] = true
		queue[0] = start
		end := 1
		for head := 0; head < end; head++ {
			r, c := queue[head]/n, queue[head]%n
			for _, d := range steps {
				y, x := r+d[0], c+d[1]
				i := y*n + x
				if y >= 0 && y < n && x >= 0 && x < n && !seen[i] && grid[y][x] == color {
					queue[end] = i
					end++
					seen[i] = true
				}
			}
		}
		if color == 0 {
			paths++
			continue
		}
		if end < 3 || end > 5 {
			return false
		}
		var shape [10]byte
		for i, v := range queue[:end] {
			shape[2*i], shape[2*i+1] = '0'+byte(v/n), '0'+byte(v%n)
		}
		key := canonical(string(shape[:end*2]))
		if remaining[key] == 0 {
			return false
		}
		remaining[key]--
		if remaining[key] == 0 {
			delete(remaining, key)
		}
	}
	return paths == 1 && len(remaining) == 0
}
