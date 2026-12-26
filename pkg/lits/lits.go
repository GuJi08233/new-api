// Package lits generates and verifies LITS region shading puzzles.
package lits

import "errors"

const MaxSize = 10

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid lits level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Regions labels every cell with a dense, zero-based region ID.
type Puzzle struct {
	Level   int     `json:"level"`
	Size    int     `json:"size"`
	Regions [][]int `json:"regions"`
}

// Flood the component with the same value as first. Used for both the
// partition and the black network, independently of the generator.
func flood(grid [][]int, first int, seen *[MaxSize * MaxSize]bool) int {
	n := len(grid)
	value := grid[first/n][first%n]
	var queue [MaxSize * MaxSize]int
	queue[0], seen[first] = first, true
	tail := 1
	for head := 0; head < tail; head++ {
		i := queue[head]
		r, c := i/n, i%n
		for _, next := range [4][2]int{{r - 1, c}, {r + 1, c}, {r, c - 1}, {r, c + 1}} {
			y, x := next[0], next[1]
			j := y*n + x
			if y >= 0 && y < n && x >= 0 && x < n && !seen[j] && grid[y][x] == value {
				queue[tail], seen[j] = j, true
				tail++
			}
		}
	}
	return tail
}

func (p Puzzle) regionCount() int {
	n := p.Size
	if n == 0 || n != Size(p.Level) || len(p.Regions) != n {
		return 0
	}
	for _, row := range p.Regions {
		if len(row) != n {
			return 0
		}
	}
	var seen [MaxSize * MaxSize]bool
	var used [MaxSize * MaxSize / 4]bool
	count, highest := 0, -1
	for i := range n * n {
		if seen[i] {
			continue
		}
		id := p.Regions[i/n][i%n]
		if id < 0 || id >= n*n/4 || used[id] || flood(p.Regions, i, &seen) < 4 {
			return 0
		}
		used[id] = true
		count++
		highest = max(highest, id)
	}
	if highest+1 != count {
		return 0
	}
	return count
}

func (p Puzzle) Valid() bool { return p.regionCount() != 0 }

// Normalize the longer axis to horizontal. Except for I, every legal
// tetromino spans exactly 3×2. These masks exhaust the connected forms
// including reflections, excluding O and disconnected sets of four.
func shape(cells [4]int, n int) byte {
	top, left, bottom, right := n, n, 0, 0
	for _, i := range cells {
		r, c := i/n, i%n
		top, left = min(top, r), min(left, c)
		bottom, right = max(bottom, r), max(right, c)
	}
	h, w := bottom-top+1, right-left+1
	if max(h, w) == 4 && min(h, w) == 1 {
		return 'I'
	}
	if max(h, w) != 3 || min(h, w) != 2 {
		return 0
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
	case 0b111001, 0b111100, 0b001111, 0b100111:
		return 'L'
	case 0b111010, 0b010111:
		return 'T'
	case 0b011110, 0b110011:
		return 'S'
	}
	return 0
}

// Verify accepts any legal shading of the public partition. In particular,
// a network with cycles is allowed if it contains no solid 2×2 square.
func Verify(p Puzzle, grid [][]int) bool {
	n, count := p.Size, p.regionCount()
	if count == 0 || len(grid) != n {
		return false
	}
	var cells [MaxSize * MaxSize / 4][4]int
	var counts [MaxSize * MaxSize / 4]int
	var letters [MaxSize * MaxSize / 4]byte
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, v := range row {
			if v == 0 {
				continue
			}
			id := p.Regions[r][c]
			if v != 1 || counts[id] == 4 ||
				(r > 0 && c > 0 && row[c-1] == 1 && grid[r-1][c] == 1 && grid[r-1][c-1] == 1) {
				return false
			}
			cells[id][counts[id]] = r*n + c
			counts[id]++
		}
	}
	for id := range count {
		if counts[id] != 4 {
			return false
		}
		letters[id] = shape(cells[id], n)
		if letters[id] == 0 {
			return false
		}
	}
	for id := range count {
		for _, i := range cells[id] {
			r, c := i/n, i%n
			for _, next := range [2][2]int{{r + 1, c}, {r, c + 1}} {
				y, x := next[0], next[1]
				if y < n && x < n && grid[y][x] == 1 {
					other := p.Regions[y][x]
					if other != id && letters[id] == letters[other] {
						return false
					}
				}
			}
		}
	}
	var seen [MaxSize * MaxSize]bool
	return flood(grid, cells[0][0], &seen) == 4*count
}
