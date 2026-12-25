// Package fillomino generates and verifies Fillomino (connected-number) puzzles.
package fillomino

import (
	"errors"
	"slices"
)

// Level describes one of the three board sizes.
type Level struct {
	Level    int `json:"level"`
	Size     int `json:"size"`
	MaxDigit int `json:"max_digit"`
}

var Levels = []Level{{1, 5, 5}, {2, 7, 7}, {3, 9, 9}}

var ErrLevel = errors.New("invalid fillomino level")

// Puzzle contains only public clues. The generated witness is deliberately
// returned separately so it cannot leak through a game session.
type Puzzle struct {
	Level    int     `json:"level"`
	Size     int     `json:"size"`
	MaxDigit int     `json:"max_digit"`
	Clues    [][]int `json:"clues"`
}

func (p Puzzle) Valid() bool {
	if p.Level < 1 || p.Level > len(Levels) {
		return false
	}
	spec := Levels[p.Level-1]
	if p.Size != spec.Size || p.MaxDigit != spec.MaxDigit || len(p.Clues) != p.Size {
		return false
	}
	for _, row := range p.Clues {
		if len(row) != p.Size {
			return false
		}
		for _, value := range row {
			if value < 0 || value > p.MaxDigit {
				return false
			}
		}
	}
	return true
}

type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

// -1 marks an edge. Keep this order in sync with engine.js.
func neighbors(cell, size int) [4]int {
	cells := [4]int{cell - size, cell + size, cell - 1, cell + 1}
	if cell < size {
		cells[0] = -1
	}
	if cells[1] >= size*size {
		cells[1] = -1
	}
	if cell%size == 0 {
		cells[2] = -1
	}
	if cell%size == size-1 {
		cells[3] = -1
	}
	return cells
}

// Randomize a serpentine path by connecting the first cell to another
// neighbor and reversing the intervening prefix. Each cut stays connected.
func (rng *random) path(size int) []int {
	path := make([]int, size*size)
	for i := range path {
		path[i] = i
		if i/size%2 == 1 {
			path[i] += size - 1 - 2*(i%size)
		}
	}
	for range len(path) * 2 {
		next := neighbors(path[0], size)[rng.pick(4)]
		if next >= 0 && next != path[1] {
			slices.Reverse(path[:slices.Index(path, next)])
		}
	}
	return path
}

// Reject touching equal sizes at each cut instead of repeatedly discarding
// whole boards. A dead end can still occur near the tail of the path.
func (rng *random) partition(spec Level, clueCount int) [][]int {
	path := rng.path(spec.Size)
	values := make([]int, len(path))
	regions := make([][]int, 0, clueCount)
	for range 32 {
		clear(values)
		regions = regions[:0]
		rest := path
		for len(rest) > 0 && len(regions) < clueCount {
			limit := min(len(rest), spec.MaxDigit)
			offset := rng.pick(limit)
			cut := 0
		candidates:
			for i := range limit {
				n := 1 + (offset+i)%limit
				for _, cell := range rest[:n] {
					for _, next := range neighbors(cell, spec.Size) {
						if next >= 0 && values[next] == n {
							continue candidates
						}
					}
				}
				cut = n
				break
			}
			if cut == 0 {
				break
			}
			for _, cell := range rest[:cut] {
				values[cell] = cut
			}
			regions = append(regions, rest[:cut])
			rest = rest[cut:]
		}
		if len(rest) == 0 {
			return regions
		}
	}
	// Guaranteed fallback for every seed: alternate full rows with rows
	// split into two unequal lengths (all board widths are odd).
	regions = regions[:0]
	for i := range path {
		path[i] = i
	}
	for r := range spec.Size {
		row := path[r*spec.Size : (r+1)*spec.Size]
		if r%2 == 1 {
			cut := 1 + rng.pick(spec.Size-1)
			regions = append(regions, row[:cut])
			row = row[cut:]
		}
		regions = append(regions, row)
	}
	return regions
}

// Generate returns public clues and one valid completed grid.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	if level < 1 || level > len(Levels) {
		return Puzzle{}, nil, ErrLevel
	}
	spec := Levels[level-1]
	rng := random(seed)
	// Reveal one cell per region, then sample without replacement up to
	// 48%, 39% and 32% respectively.
	count := [...]int{12, 19, 26}[level-1]
	regions := rng.partition(spec, count)
	clues, grid := make([][]int, spec.Size), make([][]int, spec.Size)
	for r := range grid {
		clues[r], grid[r] = make([]int, spec.Size), make([]int, spec.Size)
	}
	hidden := make([]int, 0, spec.Size*spec.Size)
	for _, region := range regions {
		hint := rng.pick(len(region))
		for i, cell := range region {
			r, c := cell/spec.Size, cell%spec.Size
			grid[r][c] = len(region)
			if i == hint {
				clues[r][c] = len(region)
			} else {
				hidden = append(hidden, cell)
			}
		}
	}
	for range count - len(regions) {
		i := rng.pick(len(hidden))
		r, c := hidden[i]/spec.Size, hidden[i]%spec.Size
		clues[r][c] = grid[r][c]
		hidden[i] = hidden[len(hidden)-1]
		hidden = hidden[:len(hidden)-1]
	}
	return Puzzle{Level: level, Size: spec.Size, MaxDigit: spec.MaxDigit, Clues: clues}, grid, nil
}

// Verify checks the public Fillomino rules and accepts any legal solution.
func Verify(p Puzzle, grid [][]int) bool {
	if !p.Valid() || len(grid) != p.Size {
		return false
	}
	for r, row := range grid {
		if len(row) != p.Size {
			return false
		}
		for c, value := range row {
			if value < 1 || value > p.MaxDigit || (p.Clues[r][c] != 0 && p.Clues[r][c] != value) {
				return false
			}
		}
	}
	visited := make([]bool, p.Size*p.Size)
	queue := make([]int, 0, p.Size*p.Size)
	for start := range visited {
		if visited[start] {
			continue
		}
		visited[start] = true
		queue = append(queue[:0], start)
		for head := 0; head < len(queue); head++ {
			cell := queue[head]
			r, c := cell/p.Size, cell%p.Size
			for _, next := range neighbors(cell, p.Size) {
				if next < 0 || visited[next] {
					continue
				}
				if grid[next/p.Size][next%p.Size] == grid[r][c] {
					visited[next] = true
					queue = append(queue, next)
				}
			}
		}
		if len(queue) != grid[start/p.Size][start%p.Size] {
			return false
		}
	}
	return true
}
