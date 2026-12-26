package nurimisaki

type random uint32

// Scale the high bits. The product is exact in JS for all board sizes.
func (rng *random) draw(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

func square(n int) [][]int {
	grid := make([][]int, n)
	cells := make([]int, n*n)
	for r := range grid {
		grid[r] = cells[r*n : (r+1)*n : (r+1)*n]
	}
	return grid
}

// The outer ring of zeroes stops rays and keeps the frontier on the board.
type layout [(MaxSize + 2) * (MaxSize + 2)]uint8

// Grow an induced tree. A cell enters the frontier once, when its first
// neighbor opens. A second neighbor would close a cycle (including a white
// 2x2), so discard that candidate permanently.
func (sea *layout) grow(n int, rng *random) {
	stride := n + 2
	for r := 1; r <= n; r++ {
		for c := 1; c <= n; c++ {
			sea[r*stride+c] = Black
		}
	}
	var degree layout
	var frontier [MaxSize * MaxSize]int
	frontier[0] = (1+rng.draw(n))*stride + 1 + rng.draw(n)
	for count := 1; count > 0; {
		j := rng.draw(count)
		i := frontier[j]
		count--
		frontier[j] = frontier[count]
		if degree[i] > 1 {
			continue
		}
		sea[i] = White
		for _, step := range [...]int{-stride, stride, -1, 1} {
			next := i + step
			degree[next]++
			if sea[next] == Black && degree[next] == 1 {
				frontier[count] = next
				count++
			}
		}
	}
}

// Generate returns the public puzzle and one witness. Never persist the
// witness or use it as the acceptance criterion for a submission.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	stride := n + 2
	rng := random(seed)
	var sea layout
	var capes [MaxSize * MaxSize]int
	var ray layout
	count := 0
	const treeAttempts = 12
	for attempt := 0; attempt <= treeAttempts; attempt++ {
		if attempt < treeAttempts {
			sea.grow(n, &rng)
		} else {
			// Guaranteed fallback: full alternating rows with one interior
			// bridge per gap. Both ends of every full row remain capes.
			for r := 1; r <= n; r++ {
				bridge := 2 + rng.draw(n-2)
				for c := 1; c <= n; c++ {
					i := r*stride + c
					sea[i] = Black
					if r%2 == 1 || c == bridge {
						sea[i] = White
					}
				}
			}
		}
		count = 0
		black, block := 0, false
		for r := 1; r <= n; r++ {
			for c := 1; c <= n; c++ {
				i := r*stride + c
				if sea[i] == Black {
					black++
					if sea[i-1] == Black && sea[i-stride] == Black && sea[i-stride-1] == Black {
						block = true
					}
					continue
				}
				degree, direction := 0, 0
				for _, step := range [...]int{-stride, stride, -1, 1} {
					if sea[i+step] == White {
						degree++
						direction = step
					}
				}
				if degree == 1 {
					capes[count] = i
					count++
					ray[i] = 1
					for j := i + direction; sea[j] == White; j += direction {
						ray[i]++
					}
				}
			}
		}
		if !block && count >= max(5, n-2) && black*4 >= n*n && black*100 <= 45*n*n {
			break
		}
	}
	grid, clues := square(n), square(n)
	for r := range grid {
		for c := range grid[r] {
			grid[r][c] = int(sea[(r+1)*stride+c+1])
		}
	}
	// Fisher-Yates, revealing the nearest integer to two thirds.
	for j := range count {
		k := j + rng.draw(count-j)
		capes[j], capes[k] = capes[k], capes[j]
		i := capes[j]
		value := -1
		if j < (2*count+1)/3 {
			value = int(ray[i])
		}
		clues[i/stride-1][i%stride-1] = value
	}
	return Puzzle{level, n, clues}, grid, nil
}
