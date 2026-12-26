package kurodoko

type random uint32

// Inside-out Fisher-Yates with a 32-bit LCG. The scaled product fits
// exactly in a JavaScript number for all three board sizes.
func (rng *random) shuffle(count int) []int {
	order := make([]int, count)
	for i := range order {
		*rng = *rng*1664525 + 1013904223
		j := int(uint64(*rng) * uint64(i+1) >> 32)
		order[i] = order[j]
		order[j] = i
	}
	return order
}

func square(n int) [][]int {
	grid := make([][]int, n)
	cells := make([]int, n*n)
	for r := range grid {
		grid[r] = cells[r*n : (r+1)*n : (r+1)*n]
	}
	return grid
}

func inkLayout(n, target int, order []int) [][]int {
	grid := square(n)
	placed := 0
	for _, i := range order {
		r, c := i/n, i%n
		if r > 0 && grid[r-1][c] == 1 || c > 0 && grid[r][c-1] == 1 ||
			r+1 < n && grid[r+1][c] == 1 || c+1 < n && grid[r][c+1] == 1 {
			continue
		}
		grid[r][c] = 1
		// The white neighbors are still linked around the surrounding
		// ring unless at least two gaps (including the boundary) cut it.
		gaps := 0
		if r == 0 || r == n-1 || c == 0 || c == n-1 {
			gaps++
		}
		for _, y := range [2]int{r - 1, r + 1} {
			if y < 0 || y >= n {
				continue
			}
			if c > 0 {
				gaps += grid[y][c-1]
			}
			if c+1 < n {
				gaps += grid[y][c+1]
			}
		}
		if gaps > 1 && !connected(grid, n*n-placed-1) {
			grid[r][c] = 0
			continue
		}
		placed++
		if placed == target {
			return grid
		}
	}
	// A maximal sparse placement can stall. On the even/even sublattice
	// every odd row and column stays open, so no search or retry is needed.
	grid = square(n)
	for _, i := range order {
		r, c := i/n, i%n
		if r%2 == 0 && c%2 == 0 {
			grid[r][c] = 1
			target--
			if target == 0 {
				break
			}
		}
	}
	return grid
}

// Generate samples decreasing clue densities. Each black square must stop
// at least one selected ray, so simply erasing any ink changes a clue.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	grid := inkLayout(n, [...]int{5, 11, 18}[level-1], rng.shuffle(n*n))
	order := rng.shuffle(n * n)
	remaining := [...]int{10, 15, 21}[level-1]
	clues := square(n)
	var counts [MaxSize * MaxSize]int
	var covered [MaxSize * MaxSize]bool
	for _, i := range order {
		r, c := i/n, i%n
		if grid[r][c] == 1 {
			continue
		}
		counts[i] = 1
		needed := false
		for _, d := range directions {
			y, x := r+d[0], c+d[1]
			for y >= 0 && y < n && x >= 0 && x < n {
				if grid[y][x] == 1 {
					if !covered[y*n+x] {
						covered[y*n+x], needed = true, true
					}
					break
				}
				counts[i]++
				y, x = y+d[0], x+d[1]
			}
		}
		if needed {
			clues[r][c] = counts[i]
			remaining--
		}
	}
	for _, i := range order {
		if remaining == 0 {
			break
		}
		r, c := i/n, i%n
		if counts[i] > 0 && clues[r][c] == 0 {
			clues[r][c] = counts[i]
			remaining--
		}
	}
	return Puzzle{Level: level, Size: n, Clues: clues}, grid, nil
}
