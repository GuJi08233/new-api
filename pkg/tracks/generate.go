package tracks

import "sort"

type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

func matrix(rows, cols int) [][]int {
	m := make([][]int, rows)
	cells := make([]int, rows*cols)
	for r := range m {
		m[r] = cells[r*cols : (r+1)*cols : (r+1)*cols]
	}
	return m
}

// Start with a shortest path to the opposite or adjacent side. Replacing
// an edge by the other three sides of an empty square preserves simplicity.
func (rng *random) route(n int) []int {
	from := (1 + rng.pick(n-2)) * n
	to := (1+rng.pick(n-2))*n + n - 1
	if rng.pick(2) == 0 {
		to = (n-1)*n + n/2 + rng.pick(n/2-1)
	}
	path := make([]int, 0, n*n)
	used := make([]bool, n*n)
	for i := from; ; {
		path = append(path, i)
		used[i] = true
		if i == to {
			break
		}
		dx, dy := to%n-i%n, to/n-i/n
		if rng.pick(dx+max(dy, -dy)) < dx {
			i++
		} else if dy > 0 {
			i += n
		} else {
			i -= n
		}
	}
	low, high := (38*n*n+99)/100, 68*n*n/100
	target := low + rng.pick(high-low+1)
	if (target-len(path))%2 != 0 {
		if target == high {
			target--
		} else {
			target++
		}
	}
	for len(path) < target {
		m := len(path)
		offset, side := rng.pick(m-1), rng.pick(2)
		for k := 0; k < 2*(m-1); k++ {
			i := (offset + k/2) % (m - 1)
			a, b := path[i], path[i+1]
			d := 1 - 2*((side+k)%2)
			if a/n == b/n {
				d *= n
			} else if a%n+d < 0 || a%n+d >= n {
				continue
			}
			u, v := a+d, b+d
			if u < 0 || u >= n*n || used[u] || used[v] {
				continue
			}
			path = path[:m+2]
			copy(path[i+3:], path[i+1:m])
			path[i+1], path[i+2] = u, v
			used[u], used[v] = true, true
			break
		}
		if len(path) == m {
			break
		}
	}
	turns := 0
	for i := 1; i < len(path)-1; i++ {
		if path[i-1]+path[i+1] != 2*path[i] {
			turns++
		}
	}
	if len(path) < low || turns < n {
		return nil
	}
	return path
}

func Generate(level int, seed uint32) (Puzzle, Answer, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Answer{}, ErrLevel
	}
	rng := random(seed)
	var path []int
	for attempt := 0; attempt < 12 && path == nil; attempt++ {
		path = rng.route(n)
	}
	if path == nil {
		// Guaranteed staircase across the central rows, with alternating
		// one-cell steps between vertical runs of half the board height.
		for c := range n {
			for j := range n / 2 {
				r := 1 + j
				if c%2 == 1 {
					r = n/2 - j
				}
				path = append(path, r*n+c)
			}
		}
	}
	startSide, endSide := "W", "E"
	if path[len(path)-1]%n != n-1 {
		endSide = "S"
	}
	if rng.pick(2) == 1 {
		for i, v := range path {
			path[i] = v%n*n + v/n
		}
		startSide = "N"
		if endSide == "S" {
			endSide = "E"
		} else {
			endSide = "S"
		}
	}
	last := path[len(path)-1]
	p := Puzzle{
		Level: level, Size: n,
		RowClues: make([]int, n), ColClues: make([]int, n),
		Start: Station{path[0] / n, path[0] % n, startSide},
		End:   Station{last / n, last % n, endSide},
	}
	a := Answer{matrix(n, n-1), matrix(n-1, n)}
	for k, i := range path {
		p.RowClues[i/n]++
		p.ColClues[i%n]++
		if k == 0 {
			continue
		}
		j := path[k-1]
		t := min(i, j)
		if i/n == j/n {
			a.HLinks[t/n][t%n] = 1
		} else {
			a.VLinks[t/n][t%n] = 1
		}
	}
	// Sample one tile per stretch, then remove any traversal-order hint.
	count := level + 1 + rng.pick(2)
	p.Givens = make([]Given, count)
	for k := range count {
		lo, hi := k*(len(path)-2)/count, (k+1)*(len(path)-2)/count
		i := path[1+lo+rng.pick(hi-lo)]
		r, c := i/n, i%n
		p.Givens[k] = Given{r, c, a.mask(r, c)}
	}
	sort.Slice(p.Givens, func(i, j int) bool {
		a, b := p.Givens[i], p.Givens[j]
		return a.Row*n+a.Col < b.Row*n+b.Col
	})
	return p, a, nil
}
