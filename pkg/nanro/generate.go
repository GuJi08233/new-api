package nanro

type random uint32

func (r *random) next(n int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

func (r *random) shuffle(values []int) {
	for i := len(values) - 1; i > 0; i-- {
		j := r.next(i + 1)
		values[i], values[j] = values[j], values[i]
	}
}

func matrix(n int) [][]int {
	rows := make([][]int, n)
	cells := make([]int, n*n)
	for i := range rows {
		rows[i] = cells[i*n : (i+1)*n : (i+1)*n]
	}
	return rows
}

type network struct {
	graph                                *[maxCells]neighbors
	limit, budget, filled, groups        int
	order, region, digit, weight, degree [maxCells]int
}

// Grow a randomized connected network. Once a cell closes a square it
// can never be added, so each frontier cell is inspected only once.
// Attach each blank to a neighboring number as part of its region.
func (b *network) grow(n int, rng *random) bool {
	var seen [maxCells]bool
	var stack [maxCells]int
	stack[0] = rng.next(n * n)
	seen[stack[0]] = true
	dirs := [4]int{-n, 1, n, -1}
frontier:
	for length := 1; length > 0; {
		index := rng.next(length)
		i := stack[index]
		length--
		stack[index] = stack[length]
		for k, d := range dirs {
			if (i%n == 0 && k >= 2) || (i%n == n-1 && k < 2) {
				continue
			}
			a, c := i+d, i+dirs[(k+1)%4]
			if a >= 0 && a < n*n && c >= 0 && c < n*n && b.weight[a] > 0 && b.weight[c] > 0 && b.weight[c+d] > 0 {
				continue frontier
			}
		}
		b.weight[i] = 1
		b.order[b.filled] = i
		b.filled++
		adj := b.graph[i]
		for _, j := range adj.cells[:adj.count] {
			if !seen[j] {
				seen[j] = true
				stack[length] = j
				length++
			} else if b.weight[j] > 0 {
				b.degree[i]++
				b.degree[j]++
			}
		}
	}

	blanks := stack[:0]
	for i := 0; i < n*n; i++ {
		if b.weight[i] == 0 {
			blanks = append(blanks, i)
		}
	}
	rng.shuffle(blanks)
	rng.shuffle(b.order[:b.filled])
	for _, i := range blanks {
		best, weight := -1, b.limit
		adj := b.graph[i]
		for _, j := range adj.cells[:adj.count] {
			if b.weight[j] > 0 && b.weight[j] < weight {
				best, weight = j, b.weight[j]
			}
		}
		if best < 0 {
			return false
		}
		b.region[i] = best // resolve the owning cell's label after partitioning
		b.weight[best]++
	}
	return true
}

// Partition the network into connected prefixes, starting at a cell with
// fewest remaining exits. Each prefix remembers which neighboring digits
// it would touch. Backtrack over lengths only, with a fixed work budget.
func (b *network) partition(left, id int) bool {
	if left == 0 {
		b.groups = id
		return true
	}
	if b.budget == 0 {
		return false
	}
	b.budget--
	next, degree := -1, 5
	for _, i := range b.order[:b.filled] {
		if b.digit[i] == 0 && b.degree[i] < degree {
			next, degree = i, b.degree[i]
			if degree == 0 {
				break
			}
		}
	}
	var cells, forbidden [5]int
	k, area, mask := 0, 0, 0
	for next >= 0 && k < len(cells) {
		cells[k] = next
		b.digit[next], b.region[next] = -1, id
		area += b.weight[next]
		adj := b.graph[next]
		for _, j := range adj.cells[:adj.count] {
			if b.weight[j] > 0 {
				b.degree[j]--
				if b.digit[j] > 0 {
					mask |= 1 << b.digit[j]
				}
			}
		}
		forbidden[k] = mask
		k++
		next, degree = -1, 5
		for _, i := range cells[:k] {
			adj := b.graph[i]
			for _, j := range adj.cells[:adj.count] {
				if b.weight[j] > 0 && b.digit[j] == 0 && b.degree[j] < degree && area+b.weight[j] <= b.limit {
					next, degree = j, b.degree[j]
				}
			}
		}
	}
	for ; k > 0; k-- {
		if area >= 2 && forbidden[k-1]&(1<<k) == 0 {
			for _, i := range cells[:k] {
				b.digit[i] = k
			}
			if b.partition(left-k, id+1) {
				return true
			}
		}
		last := cells[k-1]
		b.digit[last] = 0
		area -= b.weight[last]
		adj := b.graph[last]
		for _, j := range adj.cells[:adj.count] {
			if b.weight[j] > 0 {
				b.degree[j]++
			}
		}
	}
	return false
}

// Alternating 2s and 3s in two-row bands give a guaranteed construction.
// Each 3 bridges to the next band, and no two bridges are side by side.
func (b *network) bands(n int, rng *random) {
	b.groups = n * n / 4
	phase := rng.next(2)
	for r := 0; r < n; r += 2 {
		for c := 0; c < n; c += 2 {
			i := r*n + c
			k := 2 + (r/2+c/2+phase)%2
			for _, j := range [4]int{i, i + 1, i + n, i + n + 1} {
				b.region[j] = r/2*(n/2) + c/2
			}
			b.digit[i], b.digit[i+1] = k, k
			if k == 3 {
				b.digit[i+n+rng.next(2)] = k
			}
		}
	}
}

// Generate returns the public puzzle and one private witness.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	limit := MaxRegionSize
	if level == 1 {
		limit--
	}
	graph := neighborhood(n)
	var b network
	for attempt := 0; ; attempt++ {
		b = network{graph: &graph, limit: limit, budget: 80}
		if attempt == 16 {
			b.bands(n, &rng)
			break
		}
		if b.grow(n, &rng) && b.partition(b.filled, 0) {
			for i := 0; i < n*n; i++ {
				if b.weight[i] == 0 {
					b.region[i] = b.region[b.region[i]]
				}
			}
			break
		}
	}

	p := Puzzle{Level: level, Size: n, Regions: matrix(n), Clues: matrix(n)}
	solution := matrix(n)
	var order, choices, counts [maxCells]int
	for i := range b.groups {
		order[i] = i
	}
	for i := 0; i < n*n; i++ {
		id, v := b.region[i], b.digit[i]
		p.Regions[i/n][i%n], solution[i/n][i%n] = id, v
		if v > 0 {
			counts[id]++
			if rng.next(counts[id]) == 0 {
				choices[id] = i
			}
		}
	}
	rng.shuffle(order[:b.groups])
	// Give one clue per region on easy, then about 80% and 70%.
	given := (b.groups*[3]int{100, 80, 70}[level-1] + 50) / 100
	for _, id := range order[:given] {
		i := choices[id]
		p.Clues[i/n][i%n] = b.digit[i]
	}
	return p, solution, nil
}
