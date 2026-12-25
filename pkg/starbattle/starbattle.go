// Package starbattle generates connected star puzzles and verifies placements.
package starbattle

import (
	"errors"
	"math"
	"math/bits"
	"sync"
)

type Level struct {
	Level        int `json:"level"`
	Size         int `json:"size"`
	StarsPerUnit int `json:"stars_per_unit"`
}

const masterSize = 9

var Levels = []Level{{1, 6, 1}, {2, 7, 1}, {3, masterSize, 2}}
var ErrLevel = errors.New("invalid star battle level")

type Puzzle struct {
	Level        int     `json:"level"`
	Size         int     `json:"size"`
	StarsPerUnit int     `json:"stars_per_unit"`
	Regions      [][]int `json:"regions"`
}

// Keep unsigned wraparound and the high product bits in sync with engine.js.
type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

func (rng *random) shuffle(values []int) {
	for i := len(values) - 1; i > 0; i-- {
		j := rng.pick(i + 1)
		values[i], values[j] = values[j], values[i]
	}
}

// Enumerate once so every legal layout is equally accessible, independent
// of the number of branches above it. Only compatible row pairs are visited.
// With three rows left, every untouched column must be used now and again
// in the last row. The final row must complete every non-full column.
var masterLayouts = sync.OnceValue(func() [][2 * masterSize]int {
	const n = masterSize
	const all = 1<<n - 1
	var masks []int
	for m := 1; m <= all; m++ {
		if m&(m<<1) == 0 && bits.OnesCount(uint(m)) == 2 {
			masks = append(masks, m)
		}
	}
	var next [1 << n][]int
	next[0] = masks
	for _, prev := range masks {
		for _, m := range masks {
			if m&(prev|prev<<1|prev>>1) == 0 {
				next[prev] = append(next[prev], m)
			}
		}
	}
	var layouts [][2 * n]int
	var layout [2 * n]int
	var visit func(int, int, int, int)
	visit = func(r, prev, used, full int) {
		if r == n {
			layouts = append(layouts, layout)
			return
		}
		required := 0
		switch n - r {
		case 3:
			required = all &^ used
		case 1:
			required = all &^ full
		}
		for _, m := range next[prev] {
			if m&full != 0 || m&required != required {
				continue
			}
			layout[2*r] = r*n + bits.TrailingZeros(uint(m))
			layout[2*r+1] = r*n + bits.Len(uint(m)) - 1
			visit(r+1, m, used|m, full|(used&m))
		}
	}
	visit(0, 0, 0, 0)
	return layouts
})

func (rng *random) singlePlacement(n int) []int {
	options := make([][]int, n)
	for r := range options {
		options[r] = make([]int, n)
		for c := range n {
			options[r][c] = 1 << c
		}
		rng.shuffle(options[r])
	}
	cells := make([]int, n)
	var search func(int, int, int) bool
	search = func(r, blocked, used int) bool {
		if r == n {
			return true
		}
		for _, m := range options[r] {
			if m&(blocked|used) != 0 {
				continue
			}
			cells[r] = r*n + bits.TrailingZeros(uint(m))
			if search(r+1, m|m<<1|m>>1, used|m) {
				return true
			}
		}
		return false
	}
	if !search(0, 0, 0) {
		return nil
	}
	return cells
}

func neighbors(i, n int) []int {
	cells := make([]int, 0, 4)
	if i >= n {
		cells = append(cells, i-n)
	}
	if i+n < n*n {
		cells = append(cells, i+n)
	}
	if i%n > 0 {
		cells = append(cells, i-1)
	}
	if i%n < n-1 {
		cells = append(cells, i+1)
	}
	return cells
}

// Split one axis into four two-row bands and one single row. The four
// stars in a band occupy four distinct columns. Pairing in column order
// gives disjoint rectangles, so no path can trap or steal another star.
func (rng *random) seedPairs(cells, ids []int, solution [][]int) {
	n := len(ids)
	transpose := rng.pick(2) == 1
	index := func(r, c int) int {
		if transpose {
			return c*n + r
		}
		return r*n + c
	}
	single := 2 * rng.pick((n+1)/2)
	for top := 0; top < n; {
		h := 2
		if top == single {
			h = 1
		}
		var pair [4]int
		count := 0
		for c := range n {
			for r := top; r < top+h; r++ {
				i := index(r, c)
				if solution[i/n][i%n] == 1 {
					pair[count] = r*n + c
					count++
				}
			}
		}
		for j := range h {
			a, b := pair[2*j], pair[2*j+1]
			left, right := a%n, b%n
			id := ids[top+j]
			// A shortest path with a random turn. If both stars lie in
			// one row two columns apart, add a fourth cell within the band.
			turn := left + rng.pick(right-left+1)
			for c := left; c <= turn; c++ {
				cells[index(a/n, c)] = id
			}
			for c := turn; c <= right; c++ {
				cells[index(b/n, c)] = id
			}
			if a/n == b/n && right-left == 2 {
				if h == 2 {
					cells[index(2*top+1-a/n, turn)] = id
				} else if left == 0 || (right < n-1 && rng.pick(2) == 1) {
					cells[index(top, right+1)] = id
				} else {
					cells[index(top, left-1)] = id
				}
			}
		}
		top += h
	}
}

// Each claimed cell adds its outgoing edges once. All stars already
// belong to connected seeds, so growth cannot change a region's quota.
func (rng *random) grow(cells []int, n int) {
	type edge struct{ to, id int }
	frontier := make([]edge, 0, 2*n*(n-1))
	expand := func(i int) {
		for _, j := range neighbors(i, n) {
			if cells[j] < 0 {
				frontier = append(frontier, edge{j, cells[i]})
			}
		}
	}
	for i, id := range cells {
		if id >= 0 {
			expand(i)
		}
	}
	for len(frontier) > 0 {
		index := rng.pick(len(frontier))
		e := frontier[index]
		last := len(frontier) - 1
		frontier[index] = frontier[last]
		frontier = frontier[:last]
		if cells[e.to] >= 0 {
			continue
		}
		cells[e.to] = e.id
		expand(e.to)
	}
}

// Prefer regions that rule out more alternative layouts. This bounded
// selection only affects generation. Verify always accepts every legal grid.
func solutionCount(cells []int, limit int) int {
	count := 0
candidates:
	for _, layout := range masterLayouts() {
		var totals [masterSize]int
		for _, i := range layout {
			id := cells[i]
			totals[id]++
			if totals[id] > 2 {
				continue candidates
			}
		}
		count++
		if count >= limit {
			break
		}
	}
	return count
}

// Generate keeps the witness separate from the public puzzle.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	if level < 1 || level > len(Levels) {
		return Puzzle{}, nil, ErrLevel
	}
	rules := Levels[level-1]
	n, k := rules.Size, rules.StarsPerUnit
	rng := random(seed)
	var stars []int
	if k == 1 {
		stars = rng.singlePlacement(n)
		if stars == nil {
			return Puzzle{}, nil, errors.New("no star placement")
		}
	} else {
		layouts := masterLayouts()
		stars = layouts[seed%uint32(len(layouts))][:]
	}
	ids := make([]int, n)
	solution := make([][]int, n)
	for r := range n {
		ids[r] = r
		solution[r] = make([]int, n)
	}
	for _, i := range stars {
		solution[i/n][i%n] = 1
	}
	rng.shuffle(ids)
	var cells []int
	best := math.MaxInt
	for attempt := 0; attempt < 12; attempt++ {
		candidate := make([]int, n*n)
		for i := range candidate {
			candidate[i] = -1
		}
		if k == 1 {
			// Distinct rows and columns plus diagonal exclusion ensure that
			// no two single stars share a side neighbor.
			for r, i := range stars {
				adj := neighbors(i, n)
				candidate[i], candidate[adj[rng.pick(len(adj))]] = ids[r], ids[r]
			}
		} else {
			rng.seedPairs(candidate, ids, solution)
		}
		rng.grow(candidate, n)
		if k == 1 {
			cells = candidate
			break
		}
		if count := solutionCount(candidate, best); count < best {
			cells, best = candidate, count
			if count == 1 {
				break
			}
		}
	}
	regions := make([][]int, n)
	for r := range regions {
		regions[r] = cells[r*n : (r+1)*n : (r+1)*n]
	}
	return Puzzle{level, n, k, regions}, solution, nil
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if p.Level < 1 || p.Level > len(Levels) {
		return false
	}
	rules := Levels[p.Level-1]
	if n != rules.Size || p.StarsPerUnit != rules.StarsPerUnit || len(p.Regions) != n {
		return false
	}
	for _, row := range p.Regions {
		if len(row) != n {
			return false
		}
	}
	seen := make([]bool, n)
	visited := make([]bool, n*n)
	queue := make([]int, 0, n*n)
	count := 0
	for i := range visited {
		if visited[i] {
			continue
		}
		id := p.Regions[i/n][i%n]
		if id < 0 || id >= n || seen[id] {
			return false
		}
		seen[id], visited[i] = true, true
		left, right, bottom := i%n, i%n, i/n
		count++
		queue = append(queue[:0], i)
		for head := 0; head < len(queue); head++ {
			for _, j := range neighbors(queue[head], n) {
				if !visited[j] && p.Regions[j/n][j%n] == id {
					visited[j] = true
					left, right = min(left, j%n), max(right, j%n)
					bottom = max(bottom, j/n)
					queue = append(queue, j)
				}
			}
		}
		// Two cells can avoid contact iff the region spans at least
		// three rows or three columns. The scan starts on its top row.
		if len(queue) < 2*p.StarsPerUnit || (p.StarsPerUnit == 2 && bottom-i/n < 2 && right-left < 2) {
			return false
		}
	}
	return count == n
}

// Verify checks only the public clues and a binary grid, including on replay.
func Verify(p Puzzle, grid [][]int) bool {
	n, k := p.Size, p.StarsPerUnit
	if !p.Valid() || len(grid) != n {
		return false
	}
	cols, regions := make([]int, n), make([]int, n)
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		count := 0
		for c, v := range row {
			if v == 0 {
				continue
			}
			if v != 1 || (c > 0 && row[c-1] == 1) {
				return false
			}
			if r > 0 {
				for x := max(0, c-1); x <= min(n-1, c+1); x++ {
					if grid[r-1][x] == 1 {
						return false
					}
				}
			}
			count++
			cols[c]++
			regions[p.Regions[r][c]]++
		}
		if count != k {
			return false
		}
	}
	for i := range n {
		if cols[i] != k || regions[i] != k {
			return false
		}
	}
	return true
}
