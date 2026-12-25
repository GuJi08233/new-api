// Package galaxies generates and validates Tentai Show puzzles.
package galaxies

import (
	"errors"
	"strings"
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, 7}}
var ErrLevel = errors.New("invalid galaxies level")

// Centers are twice the row and column of a star, relative to cell (0,0).
type Puzzle struct {
	Level   int     `json:"level"`
	Size    int     `json:"size"`
	Centers [][]int `json:"centers"`
}

type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

// Each mask is connected and invariant under a half turn. The first
// occupied square in reading order goes on the first remaining empty cell.
// The last square is its opposite, so their sum gives the doubled center.
var shapes = [][]string{
	{"##"}, {"#", "#"}, {"##", "##"},
	{"###"}, {"#", "#", "#"}, {"####"}, {"#", "#", "#", "#"},
	{"###", "###"}, {"##", "##", "##"},
	{"##.", ".##"}, {".##", "##."}, {"#.", "##", ".#"}, {".#", "##", "#."},
	{".#.", "###", ".#."}, {"##.", ".#.", ".##"}, {".##", ".#.", "##."},
	{"#..", "###", "..#"}, {"..#", "###", "#.."},
	{"###.", ".###"}, {".###", "###."}, {"#.", "##", "##", ".#"}, {".#", "##", "##", "#."},
	{"##.", "###", ".##"}, {".##", "###", "##."},
	{"#.#", "###", "#.#"}, {"###", ".#.", "###"},
}

func (rng *random) tile(level Level) (Puzzle, [][]int, bool) {
	n := level.Size
	p := Puzzle{Level: level.Level, Size: n}
	grid := make([][]int, n)
	for r := range grid {
		grid[r] = make([]int, n)
		for c := range grid[r] {
			grid[r][c] = -1
		}
	}
	singles, free, bent := 0, n*n, false
	options := make([][]string, 0, len(shapes))
	for r, row := range grid {
		for c, k := range row {
			if k >= 0 {
				continue
			}
			options = options[:0]
		nextShape:
			for _, shape := range shapes {
				left := c - strings.IndexByte(shape[0], '#')
				if left < 0 || left+len(shape[0]) > n || r+len(shape) > n {
					continue
				}
				for y, line := range shape {
					for x, ch := range line {
						if ch == '#' && grid[r+y][left+x] >= 0 {
							continue nextShape
						}
					}
				}
				options = append(options, shape)
			}
			shape := []string{"#"}
			if len(options) > 0 {
				shape = options[rng.pick(len(options))]
			} else {
				singles++
			}
			left := c - strings.IndexByte(shape[0], '#')
			dr, dc := 2*r+len(shape)-1, 2*left+len(shape[0])-1
			for y, line := range shape {
				for x, ch := range line {
					if ch == '#' {
						grid[r+y][left+x] = len(p.Centers)
					} else {
						bent = true
					}
				}
			}
			free -= (1 + dr%2) * (1 + dc%2)
			p.Centers = append(p.Centers, []int{dr, dc})
		}
	}
	// Leave enough cells to deduce beyond the forced anchors.
	return p, grid, bent && singles <= n-2 && len(p.Centers) > n && free >= 2*n
}

// Generate keeps the witness separate from the public clues. Singletons
// always close any gaps. Retry only to improve the mix of regions.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	if level < 1 || level > len(Levels) {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	// Seed 1 fits on the first pass at every size. Bound the work even
	// for a stream with unusually many isolated gaps.
	for attempt := range 33 {
		if attempt == 32 {
			rng = 1
		}
		p, grid, ok := rng.tile(Levels[level-1])
		if ok {
			return p, grid, nil
		}
	}
	return Puzzle{}, nil, errors.New("invalid galaxies fallback tiling")
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if p.Level < 1 || p.Level > len(Levels) || n != Levels[p.Level-1].Size || len(p.Centers) == 0 || len(p.Centers) > n*n {
		return false
	}
	claimed := make([]bool, n*n)
	for _, center := range p.Centers {
		if len(center) != 2 {
			return false
		}
		y, x := center[0], center[1]
		if y < 0 || x < 0 || y > 2*n-2 || x > 2*n-2 {
			return false
		}
		for r := y / 2; r <= (y+1)/2; r++ {
			for c := x / 2; c <= (x+1)/2; c++ {
				if claimed[r*n+c] {
					return false
				}
				claimed[r*n+c] = true
			}
		}
	}
	return true
}

// Verify starts one flood fill per center, checking every anchor before
// walking. Reaching all n² cells also proves there are no detached islands
// or cells with an unknown owner. No generation constraints apply here.
func Verify(p Puzzle, regions [][]int) bool {
	n := p.Size
	if !p.Valid() || len(regions) != n {
		return false
	}
	for _, row := range regions {
		if len(row) != n {
			return false
		}
	}
	seen := make([]bool, n*n)
	queue := make([]int, 0, n*n)
	for k, center := range p.Centers {
		y, x := center[0], center[1]
		for r := y / 2; r <= (y+1)/2; r++ {
			for c := x / 2; c <= (x+1)/2; c++ {
				if regions[r][c] != k {
					return false
				}
			}
		}
		head := len(queue)
		start := y/2*n + x/2
		queue = append(queue, start)
		seen[start] = true
		for ; head < len(queue); head++ {
			r, c := queue[head]/n, queue[head]%n
			a, b := y-r, x-c
			if a < 0 || b < 0 || a >= n || b >= n || regions[a][b] != k {
				return false
			}
			for _, cell := range [4][2]int{{r - 1, c}, {r + 1, c}, {r, c - 1}, {r, c + 1}} {
				i, j := cell[0], cell[1]
				if i >= 0 && j >= 0 && i < n && j < n && !seen[i*n+j] && regions[i][j] == k {
					seen[i*n+j] = true
					queue = append(queue, i*n+j)
				}
			}
		}
	}
	return len(queue) == n*n
}
