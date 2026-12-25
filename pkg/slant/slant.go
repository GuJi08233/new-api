// Package slant generates Slant (Gokigen Naname) puzzles and verifies any
// board that satisfies the public vertex clues and forest rule.
package slant

import "errors"

// Level describes one of the three square boards offered by the game.
type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{Level: 1, Size: 5}, {Level: 2, Size: 7}, {Level: 3, Size: 9}}

var ErrLevel = errors.New("invalid slant level")

// Puzzle contains only public clues. A clue of -1 means that vertex is blank.
type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Clues [][]int `json:"clues"`
}

// Valid checks the public shape and clue range. It deliberately does not
// inspect a witness, which keeps the verifier independent from generation.
func (p Puzzle) Valid() bool {
	if p.Level < 1 || p.Level > len(Levels) || p.Size != Levels[p.Level-1].Size {
		return false
	}
	vertices := p.Size + 1
	if len(p.Clues) != vertices {
		return false
	}
	visible := false
	for r, row := range p.Clues {
		if len(row) != vertices {
			return false
		}
		for c, clue := range row {
			maxDegree := 4
			if r == 0 || r == p.Size {
				maxDegree /= 2
			}
			if c == 0 || c == p.Size {
				maxDegree /= 2
			}
			if clue < -1 || clue > maxDegree {
				return false
			}
			visible = visible || clue >= 0
		}
	}
	return visible
}

type random uint32

// pick mirrors engine.js. The multiplication is intentionally done in 64
// bits, which is exact for all board-sized n and matches JS's safe integers.
func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

type dsu struct {
	parent []int
	rank   []uint8
}

func newDSU(n int) dsu {
	parent := make([]int, n)
	for i := range parent {
		parent[i] = i
	}
	return dsu{parent: parent, rank: make([]uint8, n)}
}

func (d dsu) find(x int) int {
	for d.parent[x] != x {
		d.parent[x] = d.parent[d.parent[x]]
		x = d.parent[x]
	}
	return x
}

func (d dsu) canJoin(a, b int) bool { return d.find(a) != d.find(b) }

func (d dsu) join(a, b int) {
	a, b = d.find(a), d.find(b)
	if a == b {
		return
	}
	if d.rank[a] < d.rank[b] {
		a, b = b, a
	}
	d.parent[b] = a
	if d.rank[a] == d.rank[b] {
		d.rank[a]++
	}
}

func vertex(size, row, col int) int { return row*(size+1) + col }

// buildSolution walks cells in row-major order. If both diagonals preserve
// acyclicity, the deterministic PRNG chooses one. If only one does, it is
// forced. This produces a full forest without search or retries.
func buildSolution(size int, rng *random) [][]int {
	grid := make([][]int, size)
	for row := range grid {
		grid[row] = make([]int, size)
	}
	sets := newDSU((size + 1) * (size + 1))
	slashes := 0
	for row := 0; row < size; row++ {
		for col := 0; col < size; col++ {
			slashA, slashB := vertex(size, row+1, col), vertex(size, row, col+1)
			backA, backB := vertex(size, row, col), vertex(size, row+1, col+1)
			// The bottom-right vertex is new in row-major order, so a
			// backslash is always legal.
			if sets.canJoin(slashA, slashB) && rng.pick(2) == 0 {
				slashes++
				grid[row][col] = 1
				sets.join(slashA, slashB)
			} else {
				grid[row][col] = 2
				sets.join(backA, backB)
			}
		}
	}
	// In a uniform board all other diagonals lie on parallel lines.
	// Flipping the last cell connects distinct lines and cannot close a loop.
	if slashes == 0 || slashes == size*size {
		grid[size-1][size-1] = 3 - grid[size-1][size-1]
	}
	return grid
}

func degrees(size int, grid [][]int) [][]int {
	clues := make([][]int, size+1)
	for row := range clues {
		clues[row] = make([]int, size+1)
	}
	for row := range grid {
		for col, slash := range grid[row] {
			if slash == 1 {
				clues[row+1][col]++
				clues[row][col+1]++
			} else {
				clues[row][col]++
				clues[row+1][col+1]++
			}
		}
	}
	return clues
}

func permutation(rng *random, n int) []int {
	order := make([]int, n)
	for i := range order {
		j := rng.pick(i + 1)
		order[i] = order[j]
		order[j] = i
	}
	return order
}

// chooseClues keeps a stable, moderate fraction of vertices. Corners and the
// centre are always represented, then a shuffled spread guarantees every row
// and column gets a useful public vertex on the small boards.
func chooseClues(level int, all [][]int, rng *random) [][]int {
	n := len(all)
	clues := make([][]int, n)
	for row := range clues {
		clues[row] = make([]int, n)
		for col := range clues[row] {
			clues[row][col] = -1
		}
	}
	target := []int{(n*n + 1) / 2, (2*n*n + 1) / 5, (n*n + 2) / 3}[level-1]
	selected := make([]bool, n*n)
	selectedCount := 0
	add := func(index int) {
		if !selected[index] && selectedCount < target {
			selected[index] = true
			selectedCount++
		}
	}
	for _, index := range []int{0, n - 1, n * (n - 1), n*n - 1, (n/2)*n + n/2} {
		add(index)
	}
	// First cover every row and column with a shuffled vertex. This avoids a
	// board that visually collapses into a handful of isolated clues.
	for _, row := range permutation(rng, n) {
		add(row*n + rng.pick(n))
	}
	for _, col := range permutation(rng, n) {
		add(rng.pick(n)*n + col)
	}
	for _, index := range permutation(rng, n*n) {
		add(index)
	}
	for index, on := range selected {
		if on {
			clues[index/n][index%n] = all[index/n][index%n]
		}
	}
	return clues
}

// Generate returns public clues and one legal witness. The witness is never
// needed by Verify and is intended only for tests and deterministic clients.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	if level < 1 || level > len(Levels) {
		return Puzzle{}, nil, ErrLevel
	}
	size := Levels[level-1].Size
	rng := random(seed)
	grid := buildSolution(size, &rng)
	p := Puzzle{Level: level, Size: size, Clues: chooseClues(level, degrees(size, grid), &rng)}
	return p, grid, nil
}

// Verify accepts any full board satisfying the public clues and the global
// no-cycle rule. It never compares against the generator's witness, so valid
// alternate solutions are accepted.
func Verify(p Puzzle, grid [][]int) bool {
	if !p.Valid() || len(grid) != p.Size {
		return false
	}
	sets := newDSU((p.Size + 1) * (p.Size + 1))
	degreesFound := make([][]int, p.Size+1)
	for row := range degreesFound {
		degreesFound[row] = make([]int, p.Size+1)
	}
	for row, values := range grid {
		if len(values) != p.Size {
			return false
		}
		for col, slash := range values {
			var a, b int
			switch slash {
			case 1:
				a, b = vertex(p.Size, row+1, col), vertex(p.Size, row, col+1)
			case 2:
				a, b = vertex(p.Size, row, col), vertex(p.Size, row+1, col+1)
			default:
				return false
			}
			if !sets.canJoin(a, b) {
				return false
			}
			sets.join(a, b)
			if slash == 1 {
				degreesFound[row+1][col]++
				degreesFound[row][col+1]++
			} else {
				degreesFound[row][col]++
				degreesFound[row+1][col+1]++
			}
		}
	}
	for row, clues := range p.Clues {
		for col, clue := range clues {
			if clue >= 0 && degreesFound[row][col] != clue {
				return false
			}
		}
	}
	return true
}
