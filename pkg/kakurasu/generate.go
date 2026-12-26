package kakurasu

type random uint32

func (rng *random) pick(bound int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(bound) >> 32)
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	// A shuffled permutation reserves a black square per row and column.
	// Its nonzero rotation reserves a disjoint white square in every line.
	var order [MaxSize]int
	for i := range n {
		j := rng.pick(i + 1)
		order[i] = order[j]
		order[j] = i
	}
	shift := 1 + rng.pick(n-1)
	minimum := (35*n*n + 99) / 100
	black := minimum + rng.pick(n*n-2*minimum+1) - n
	free := n * (n - 2)
	p := Puzzle{level, n, make([]int, n), make([]int, n)}
	grid := make([][]int, n)
	for r := range n {
		grid[r] = make([]int, n)
		for c := range n {
			if c == order[(r+shift)%n] {
				continue
			}
			if c != order[r] {
				// Sample the remaining black squares without replacement.
				fill := rng.pick(free) < black
				free--
				if !fill {
					continue
				}
				black--
			}
			grid[r][c] = 1
			p.RowTargets[r] += c + 1
			p.ColTargets[c] += r + 1
		}
	}
	return p, grid, nil
}
