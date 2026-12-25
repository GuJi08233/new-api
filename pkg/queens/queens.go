// Package queens generates connected color regions and checks crown placements.
package queens

import "errors"

type Level struct {
	Difficulty int `json:"difficulty"`
	Size       int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 7}, {3, 8}}

var ErrDifficulty = errors.New("invalid queens difficulty")

func Size(difficulty int) int {
	if difficulty < 1 || difficulty > len(Levels) {
		return 0
	}
	return Levels[difficulty-1].Size
}

type Puzzle struct {
	Difficulty int     `json:"difficulty"`
	Size       int     `json:"size"`
	Regions    [][]int `json:"regions"`
}

// Take the high bits of the product, as in the JavaScript generator.
type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

func (rng *random) permutation(n int) []int {
	order := make([]int, n)
	for i := range order {
		j := rng.pick(i + 1)
		order[i], order[j] = order[j], i
	}
	return order
}

// Exhaust the possible columns in random order. Only the previous row
// can touch this row. The search has at most n! leaves and always has a
// solution for n=6..8 (e.g. even columns followed by odd columns).
func (rng *random) place(cols []int, row, used int) bool {
	if row == len(cols) {
		return true
	}
	for _, col := range rng.permutation(len(cols)) {
		if used&(1<<col) != 0 || (row > 0 && col >= cols[row-1]-1 && col <= cols[row-1]+1) {
			continue
		}
		cols[row] = col
		if rng.place(cols, row+1, used|1<<col) {
			return true
		}
	}
	return false
}

type cell struct{ row, col int }

func (c cell) neighbors(n int) []cell {
	cells := make([]cell, 0, 4)
	for _, next := range [...]cell{{c.row - 1, c.col}, {c.row + 1, c.col}, {c.row, c.col - 1}, {c.row, c.col + 1}} {
		if next.row >= 0 && next.row < n && next.col >= 0 && next.col < n {
			cells = append(cells, next)
		}
	}
	return cells
}

// Generate returns the witness separately. Region IDs are shuffled so they
// never encode the row containing their crown.
func Generate(difficulty int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(difficulty)
	if n == 0 {
		return Puzzle{}, nil, ErrDifficulty
	}
	rng := random(seed)
	cols := make([]int, n)
	rng.place(cols, 0, 0)
	ids := rng.permutation(n)
	regions, solution := make([][]int, n), make([][]int, n)
	for row, col := range cols {
		solution[row] = make([]int, n)
		solution[row][col] = 1
		regions[row] = make([]int, n)
		for i := range regions[row] {
			regions[row][i] = -1
		}
		regions[row][col] = ids[row]
	}

	// No two crowns share an orthogonal neighbor: that would require
	// the same row, the same column or diagonal contact. Give each
	// region a second cell before expanding, ruling out singletons.
	type edge struct {
		cell
		id int
	}
	frontier := make([]edge, 0, 2*n*(n-1))
	expand := func(from cell, id int) {
		for _, to := range from.neighbors(n) {
			if regions[to.row][to.col] == -1 {
				frontier = append(frontier, edge{to, id})
			}
		}
	}
	for row, col := range cols {
		crown := cell{row, col}
		options := crown.neighbors(n)
		second := options[rng.pick(len(options))]
		regions[second.row][second.col] = ids[row]
		expand(crown, ids[row])
		expand(second, ids[row])
	}
	// Each newly colored cell contributes its outgoing edges once. The
	// grid is connected, so exhaustion of the frontier implies coverage.
	for len(frontier) > 0 {
		i := rng.pick(len(frontier))
		e := frontier[i]
		last := len(frontier) - 1
		frontier[i] = frontier[last]
		frontier = frontier[:last]
		if regions[e.row][e.col] != -1 {
			continue
		}
		regions[e.row][e.col] = e.id
		expand(e.cell, e.id)
	}
	return Puzzle{Difficulty: difficulty, Size: n, Regions: regions}, solution, nil
}

// Valid requires one connected region of at least two cells per ID.
func (p Puzzle) Valid() bool {
	n := p.Size
	if n == 0 || n != Size(p.Difficulty) || len(p.Regions) != n {
		return false
	}
	for _, row := range p.Regions {
		if len(row) != n {
			return false
		}
	}
	visited, seen := make([]bool, n*n), make([]bool, n)
	queue := make([]cell, 0, n*n)
	count := 0
	for r, row := range p.Regions {
		for c, id := range row {
			if visited[r*n+c] {
				continue
			}
			if id < 0 || id >= n || seen[id] {
				return false
			}
			seen[id] = true
			count++
			visited[r*n+c] = true
			queue = append(queue[:0], cell{r, c})
			for i := 0; i < len(queue); i++ {
				for _, next := range queue[i].neighbors(n) {
					k := next.row*n + next.col
					if !visited[k] && p.Regions[next.row][next.col] == id {
						visited[k] = true
						queue = append(queue, next)
					}
				}
			}
			if len(queue) < 2 {
				return false
			}
		}
	}
	return count == n
}

// Verify checks only the public regions and the submitted binary matrix.
// With exactly n crowns, uniqueness on each axis and in each region also
// guarantees none are empty. Only adjacent rows can touch diagonally.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	rows, cols, regions := make([]bool, n), make([]bool, n), make([]bool, n)
	count := 0
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, value := range row {
			if value == 0 {
				continue
			}
			id := p.Regions[r][c]
			if value != 1 || rows[r] || cols[c] || regions[id] {
				return false
			}
			if r > 0 && ((c > 0 && grid[r-1][c-1] == 1) || (c+1 < n && grid[r-1][c+1] == 1)) {
				return false
			}
			rows[r], cols[c], regions[id] = true, true, true
			count++
		}
	}
	return count == n
}
