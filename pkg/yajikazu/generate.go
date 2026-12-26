package yajikazu

type random uint32

func (rng *random) pick(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

// Black squares can only touch at corners. A diagonal chain that closes
// a ring or reaches the boundary twice cuts off white cells. Treat the
// exterior as one vertex and never join a component to itself.
func shading(n int, rng *random) ([][]int, int) {
	area := n * n
	var order [MaxSize * MaxSize]int
	var parent [MaxSize*MaxSize + 1]int
	grid := make([][]int, n)
	cells := make([]int, area)
	for i := range area {
		j := rng.pick(i + 1)
		order[i], order[j] = order[j], i
		cells[i] = White
		parent[i] = i
	}
	parent[area] = area
	for r := range grid {
		grid[r] = cells[r*n : (r+1)*n : (r+1)*n]
	}
	minimum := (area*24 + 99) / 100
	target := minimum + rng.pick(area*38/100-minimum+1)
	black := 0
candidate:
	for _, i := range order[:area] {
		r, c := i/n, i%n
		if r > 0 && cells[i-n] == Black || r+1 < n && cells[i+n] == Black ||
			c > 0 && cells[i-1] == Black || c+1 < n && cells[i+1] == Black {
			continue
		}
		var roots [4]int
		k := 0
		if r == 0 || r == n-1 || c == 0 || c == n-1 {
			roots[0], k = area, 1
		}
		for _, d := range [4][2]int{{-1, -1}, {-1, 1}, {1, -1}, {1, 1}} {
			y, x := r+d[0], c+d[1]
			if y < 0 || x < 0 || y >= n || x >= n || grid[y][x] != Black {
				continue
			}
			root := y*n + x
			for parent[root] != root {
				root = parent[root]
			}
			for _, previous := range roots[:k] {
				if root == previous {
					continue candidate
				}
			}
			roots[k] = root
			k++
		}
		if k > 0 {
			// Keep the exterior as the root of any boundary component.
			root := roots[0]
			for _, v := range roots[:k] {
				if v == area {
					root = area
				}
			}
			parent[i] = root
			for _, v := range roots[:k] {
				parent[v] = root
			}
		}
		cells[i] = Black
		black++
		if black == target {
			break
		}
	}
	if black < minimum {
		// On an even board every other row and column form a connected
		// white scaffold. Fill the remaining quarter if a shuffle stalls.
		phase := rng.pick(4)
		for i := range cells {
			cells[i] = White
			if (i/n)%2*2+i%2 == phase {
				cells[i] = Black
			}
		}
		black = area / 4
	}
	return grid, black
}

// Generate returns a public puzzle and a separate witness. Both colors
// use the same direction preferences so the arrow alone doesn't reveal ink.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	grid, remaining := shading(n, &rng)
	decoys := (remaining*3 + 3) / 4
	p := Puzzle{Level: level, Size: n, Clues: make([][]Clue, n)}
	// Prefix counts keep all four ray lookups constant-time, including
	// rays that cross several black cells.
	var rows, cols [MaxSize][MaxSize + 1]int
	for r, row := range grid {
		for c, value := range row {
			rows[r][c+1], cols[c][r+1] = rows[r][c], cols[c][r]
			if value == Black {
				rows[r][c+1]++
				cols[c][r+1]++
			}
		}
	}
	clues := make([]Clue, n*n)
	for r := range n {
		p.Clues[r] = clues[r*n : (r+1)*n : (r+1)*n]
		for c := range n {
			best, limit := -1, 0
			var clue Clue
			counts := [4]int{cols[c][r], rows[r][n] - rows[r][c+1], cols[c][n] - cols[c][r+1], rows[r][c]}
			for dir, distance := range [4]int{r, n - 1 - c, n - 1 - r, c} {
				count := counts[dir]
				if distance == 0 {
					continue
				}
				rank := distance + rng.pick(n/2+1)
				if count > 0 {
					rank += 2 * n
				}
				if rank > best {
					best, limit = rank, (distance+1)/2
					clue = Clue{Dir: dir + 1, Count: count}
				}
			}
			if grid[r][c] == Black {
				// Sample without replacement. Shift by one within the
				// feasible range for a ray with no neighboring black cells.
				if rng.pick(remaining) < decoys {
					if clue.Count == limit || (clue.Count > 1 && rng.pick(2) == 0) {
						clue.Count--
					} else {
						clue.Count++
					}
					decoys--
				}
				remaining--
			}
			p.Clues[r][c] = clue
		}
	}
	return p, grid, nil
}
