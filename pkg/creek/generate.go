package creek

type random uint32

// Keep the same 32-bit wraparound and high-bit scaling as Math.imul in JS.
func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

func square(n int) [][]int {
	grid := make([][]int, n)
	cells := make([]int, n*n)
	for r := range grid {
		grid[r] = cells[r*n : (r+1)*n : (r+1)*n]
	}
	return grid
}

// Each candidate borders the stream. Prefer a cell touching it on just one
// side so branches tend to extend instead of filling in bends.
func grow(grid [][]int, rng *random) bool {
	n := len(grid)
	for _, row := range grid {
		for c := range row {
			row[c] = 1
		}
	}
	var wetRow, wetCol [MaxSize]int
	var frontier, neighbors [MaxSize * MaxSize]int
	frontier[0] = (1+rng.pick(n-2))*n + 1 + rng.pick(n-2)
	length := 1
	target := (n*n*(47+rng.pick(18)) + 50) / 100
	for range target {
		k := rng.pick(length)
		for range 2 {
			i := frontier[k]
			if wetRow[i/n] == 0 || wetCol[i%n] == 0 {
				break
			}
			j := rng.pick(length)
			next := frontier[j]
			if wetRow[next/n] == 0 || wetCol[next%n] == 0 || neighbors[next] < neighbors[i] {
				k = j
			}
		}
		i := frontier[k]
		length--
		frontier[k] = frontier[length]
		grid[i/n][i%n] = 0
		wetRow[i/n]++
		wetCol[i%n]++
		for _, d := range [4][2]int{{-1, 0}, {0, 1}, {1, 0}, {0, -1}} {
			r, c := i/n+d[0], i%n+d[1]
			if r < 0 || r >= n || c < 0 || c >= n || grid[r][c] == 0 {
				continue
			}
			j := r*n + c
			if neighbors[j] == 0 {
				frontier[length] = j
				length++
			}
			neighbors[j]++
		}
	}
	// Reach every row and column, leaving at most one entirely white.
	open := 0
	for i := range grid {
		if wetRow[i] == 0 || wetCol[i] == 0 {
			return false
		}
		if wetRow[i] == n {
			open++
		}
		if wetCol[i] == n {
			open++
		}
	}
	return open <= 1
}

// Scatter each stone to its four vertices. Reject solid 3x3 areas of
// either color and require all four common kinds of clue before thinning.
func balancedClues(grid, clues [][]int) bool {
	for _, row := range clues {
		clear(row)
	}
	for r, row := range grid {
		for c, cell := range row {
			if cell == 1 {
				clues[r][c]++
				clues[r+1][c]++
				clues[r][c+1]++
				clues[r+1][c+1]++
			}
		}
	}
	kinds := 0
	for r, row := range clues {
		for c, k := range row {
			kinds |= 1 << k
			if (k == 0 || k == 4) && r >= 2 && c >= 2 && r < len(grid) && c < len(grid) &&
				row[c-1] == k && clues[r-1][c] == k && clues[r-1][c-1] == k {
				return false
			}
		}
	}
	return kinds&15 == 15
}

// Generate returns a public puzzle and one witness, never a unique-solution requirement.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	v := n + 1
	grid, clues := square(n), square(v)
	rng := random(seed)
	// Seed zero grows a balanced layout on the first pass at every
	// size. Bound retries and retain the original stream for thinning.
	const retries = 8
	for attempt := 0; attempt <= retries; attempt++ {
		source := &rng
		if attempt == retries {
			source = new(random)
		}
		if grow(grid, source) && balancedClues(grid, clues) {
			break
		}
	}
	// Inside-out Fisher-Yates. Represent every kind, row and column before
	// filling the remaining budget in shuffled order.
	const maxVertices = (MaxSize + 1) * (MaxSize + 1)
	var order [maxVertices]int
	for i := range v * v {
		j := rng.pick(i + 1)
		order[i], order[j] = order[j], i
	}
	remaining := [...]int{21, 26, 30}[level-1]
	var keep [maxVertices]bool
	var rows, cols [MaxSize + 1]bool
	var kinds [5]bool
	for _, i := range order[:v*v] {
		r, c := i/v, i%v
		k := clues[r][c]
		if !kinds[k] || !rows[r] || !cols[c] {
			kinds[k], rows[r], cols[c], keep[i] = true, true, true, true
			remaining--
		}
	}
	for _, i := range order[:v*v] {
		if keep[i] {
			continue
		}
		if remaining > 0 {
			remaining--
		} else {
			clues[i/v][i%v] = -1
		}
	}
	return Puzzle{Level: level, Size: n, Clues: clues}, grid, nil
}
