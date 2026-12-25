// Package aquarium generates and verifies gravity-based water level puzzles.
package aquarium

import (
	"errors"
	"slices"
)

type Level struct {
	Difficulty int `json:"difficulty"`
	Size       int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, 7}}
var ErrDifficulty = errors.New("invalid aquarium difficulty")

func Size(difficulty int) int {
	if difficulty < 1 || difficulty > len(Levels) {
		return 0
	}
	return Levels[difficulty-1].Size
}

// Puzzle stores the public clues and the server's scoring level. Neither the
// generation seed nor the witness is needed for verification.
type Puzzle struct {
	Difficulty int     `json:"difficulty"`
	Size       int     `json:"size"`
	Tanks      [][]int `json:"tanks"`
	RowClues   []int   `json:"row_clues"`
	ColClues   []int   `json:"col_clues"`
}

type random uint32

// Keep the high bits of the product, as in the JS generator.
func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

// Merge across shuffled shared walls only. First grow small, irregular
// tanks, then absorb any isolated squares through their first shared wall.
func (rng *random) partition(n int) [][]int {
	owner := make([]int, n*n)
	groups := make([][]int, n*n)
	var walls [][2]int
	for i := range owner {
		owner[i], groups[i] = i, []int{i}
		if i%n > 0 {
			walls = append(walls, [2]int{i - 1, i})
		}
		if i >= n {
			walls = append(walls, [2]int{i - n, i})
		}
	}
	for i := len(walls) - 1; i > 0; i-- {
		j := rng.pick(i + 1)
		walls[i], walls[j] = walls[j], walls[i]
	}
	for pass := range 2 {
		for _, wall := range walls {
			a, b := owner[wall[0]], owner[wall[1]]
			if a == b {
				continue
			}
			x, y := len(groups[a]), len(groups[b])
			if (pass == 0 && x+y > 5) || (pass == 1 && min(x, y) > 1) {
				continue
			}
			for _, i := range groups[b] {
				owner[i] = a
			}
			groups[a] = append(groups[a], groups[b]...)
			groups[b] = nil
		}
	}
	return slices.DeleteFunc(groups, func(g []int) bool { return len(g) == 0 })
}

// Generate avoids boards solved just by filling the full rows or columns.
// The bounded fallback is a checked golden puzzle on every level. These
// quality criteria never restrict which solutions a player can submit.
func Generate(difficulty int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(difficulty)
	if n == 0 {
		return Puzzle{}, nil, ErrDifficulty
	}
	rng := random(seed)
	for range 32 {
		p, grid, balanced := rng.candidate(difficulty, n)
		if balanced {
			return p, grid, nil
		}
	}
	rng = 0
	p, grid, _ := rng.candidate(difficulty, n)
	return p, grid, nil
}

// Each waterline must leave 35–65% total coverage attainable. Consecutive
// heights differ by at most n cells, less than the width of this interval.
// The feasible range never becomes empty, even in the final tank.
func (rng *random) candidate(difficulty, n int) (Puzzle, [][]int, bool) {
	p := Puzzle{difficulty, n, make([][]int, n), make([]int, n), make([]int, n)}
	solution := make([][]int, n)
	for r := range n {
		p.Tanks[r], solution[r] = make([]int, n), make([]int, n)
	}
	partial := 0
	limit := n * n * 65 / 100
	remaining, filled := n*n, 0
	for id, group := range rng.partition(n) {
		widths := make([]int, n)
		top, bottom := n, -1
		for _, i := range group {
			r := i / n
			p.Tanks[r][i%n] = id
			widths[r]++
			top, bottom = min(top, r), max(bottom, r)
		}
		remaining -= len(group)
		var levels []int
		count := filled
		for line := bottom + 1; line >= top; line-- {
			if line <= bottom {
				count += widths[line]
			}
			if count <= limit && count+remaining >= n*n-limit {
				levels = append(levels, line)
			}
		}
		line := levels[rng.pick(len(levels))]
		if line > top && line <= bottom {
			partial++
		}
		for _, i := range group {
			r, c := i/n, i%n
			if r >= line {
				solution[r][c] = 1
				p.RowClues[r]++
				p.ColClues[c]++
				filled++
			}
		}
	}
	// Keep at least three nontrivial clues per axis and require the
	// witness to use more intermediate levels on larger boards.
	for _, clues := range [][]int{p.RowClues, p.ColClues} {
		mixed := 0
		for _, value := range clues {
			if value > 0 && value < n {
				mixed++
			}
		}
		if mixed < 3 {
			return p, solution, false
		}
	}
	return p, solution, partial >= difficulty+1
}

// Valid checks the stored dimensions, clue totals and orthogonal connectivity.
// A second flood starting with a previously visited ID is a disconnected tank.
func (p Puzzle) Valid() bool {
	n := p.Size
	if n == 0 || n != Size(p.Difficulty) || len(p.Tanks) != n || len(p.RowClues) != n || len(p.ColClues) != n {
		return false
	}
	rows, cols := 0, 0
	for i, row := range p.Tanks {
		if len(row) != n || p.RowClues[i] < 0 || p.RowClues[i] > n || p.ColClues[i] < 0 || p.ColClues[i] > n {
			return false
		}
		rows += p.RowClues[i]
		cols += p.ColClues[i]
	}
	if rows != cols || rows == 0 || rows == n*n {
		return false
	}
	seen := make([]bool, n*n)
	visited := make([]bool, n*n)
	queue := make([]int, 0, n*n)
	for i := range visited {
		if visited[i] {
			continue
		}
		id := p.Tanks[i/n][i%n]
		if id < 0 || id >= n*n || seen[id] {
			return false
		}
		seen[id], visited[i] = true, true
		queue = append(queue[:0], i)
		for head := 0; head < len(queue); head++ {
			cell := queue[head]
			for _, step := range [][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}} {
				r, c := cell/n+step[0], cell%n+step[1]
				if r < 0 || c < 0 || r >= n || c >= n || visited[r*n+c] || p.Tanks[r][c] != id {
					continue
				}
				visited[r*n+c] = true
				queue = append(queue, r*n+c)
			}
		}
	}
	return true
}

// Verify accepts any solution. In each tank the lowest dry cell must be
// strictly above the highest wet cell, including across separate row segments.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	wet, dry := make([]int, n*n), make([]int, n*n)
	for id := range wet {
		wet[id], dry[id] = n, -1
	}
	cols := make([]int, n)
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		count := 0
		for c, value := range row {
			id := p.Tanks[r][c]
			switch value {
			case 0:
				dry[id] = r
			case 1:
				wet[id] = min(wet[id], r)
				count++
				cols[c]++
			default:
				return false
			}
			if dry[id] >= wet[id] {
				return false
			}
		}
		if count != p.RowClues[r] {
			return false
		}
	}
	return slices.Equal(cols, p.ColClues)
}
