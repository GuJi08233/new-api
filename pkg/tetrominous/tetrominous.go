// Package tetrominous generates and verifies letter-labelled tetromino partitions.
package tetrominous

import "errors"

const MaxSize = 10

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid tetrominous level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Puzzle contains only the public givens. Zero denotes a blank.
type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Clues [][]int `json:"clues"`
}

func (p Puzzle) Valid() bool {
	if p.Size == 0 || p.Size != Size(p.Level) || len(p.Clues) != p.Size {
		return false
	}
	for _, row := range p.Clues {
		if len(row) != p.Size {
			return false
		}
		for _, v := range row {
			if v < 0 || v > 5 {
				return false
			}
		}
	}
	return true
}

// Normalize the bounding box of four connected cells to landscape.
// The remaining 3×2 masks include both reflections of each free shape.
func shape(cells [4]int, n int) int {
	top, left, bottom, right := n, n, 0, 0
	for _, i := range cells {
		r, c := i/n, i%n
		top, left = min(top, r), min(left, c)
		bottom, right = max(bottom, r), max(right, c)
	}
	h, w := bottom-top+1, right-left+1
	if h == 1 || w == 1 {
		return 1 // I
	}
	if h == 2 && w == 2 {
		return 2 // O
	}
	mask := 0
	for _, i := range cells {
		r, c := i/n-top, i%n-left
		if h > w {
			r, c = c, r
		}
		mask |= 1 << (3*r + c)
	}
	switch mask {
	case 0b111010, 0b010111:
		return 3 // T
	case 0b111001, 0b111100, 0b001111, 0b100111:
		return 4 // L
	case 0b011110, 0b110011:
		return 5 // S
	}
	return 0
}

// Verify checks only the three public rules, never the generated witness.
// Flood maximal components so two equal shapes sharing an edge count as one.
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
			if v < 1 || v > 5 || (p.Clues[r][c] != 0 && p.Clues[r][c] != v) {
				return false
			}
		}
	}
	var seen [MaxSize * MaxSize]bool
	for first := range n * n {
		if seen[first] {
			continue
		}
		v := grid[first/n][first%n]
		queue := [4]int{first}
		seen[first] = true
		tail := 1
		for head := 0; head < tail; head++ {
			r, c := queue[head]/n, queue[head]%n
			for _, next := range [4][2]int{{r - 1, c}, {r + 1, c}, {r, c - 1}, {r, c + 1}} {
				y, x := next[0], next[1]
				j := y*n + x
				if y < 0 || y >= n || x < 0 || x >= n || seen[j] || grid[y][x] != v {
					continue
				}
				if tail == 4 {
					return false
				}
				queue[tail], seen[j] = j, true
				tail++
			}
		}
		if tail != 4 || shape(queue, n) != v {
			return false
		}
	}
	return true
}
