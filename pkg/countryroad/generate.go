package countryroad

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

// Replacing an edge by three sides of an unused square adds two
// vertices without ever breaking the loop or creating an intersection.
func (rng *random) loop(n int) []int {
	w, h := n-rng.pick(3), n-rng.pick(3)
	x, y := rng.pick(n-w+1), rng.pick(n-h+1)
	path := make([]int, 0, n*n)
	for c := x; c < x+w-1; c++ {
		path = append(path, y*n+c)
	}
	for r := y; r < y+h-1; r++ {
		path = append(path, r*n+x+w-1)
	}
	for c := x + w - 1; c > x; c-- {
		path = append(path, (y+h-1)*n+c)
	}
	for r := y + h - 1; r > y; r-- {
		path = append(path, r*n+x)
	}
	used := make([]bool, n*n)
	for _, i := range path {
		used[i] = true
	}
	low, high := (3*n*n+9)/10, 2*n*n/5
	target := 2 * (low + rng.pick(high-low+1))
	for len(path) < target {
		m := len(path)
		offset, side := rng.pick(m), rng.pick(2)
		for k := 0; k < 2*m; k++ {
			i := (offset + k/2) % m
			a, b := path[i], path[(i+1)%m]
			dir := (side + k) % 2
			if a/n != b/n {
				dir += 2
			}
			u, v := adjacent(a, n)[dir], adjacent(b, n)[dir]
			if u < 0 || v < 0 || used[u] || used[v] {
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
	m, turns := len(path), 0
	for i, v := range path {
		if path[(i+m-1)%m]+path[(i+1)%m] != 2*v {
			turns++
		}
	}
	if m < 2*low || turns < 2*n {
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
	for attempt := 0; attempt < 16 && path == nil; attempt++ {
		path = rng.loop(n)
	}
	if path == nil {
		// Known rich loop at every size. Keep the original stream for the partition.
		fallback := random(0)
		path = fallback.loop(n)
	}
	a := Answer{matrix(n, n-1), matrix(n-1, n)}
	cells := make([]int, n*n)
	for i := range cells {
		cells[i] = -1
	}
	lengths := make([]int, 0, len(path))
	offset := rng.pick(len(path))
	left := 0
	for i := range path {
		u, v := path[(i+offset)%len(path)], path[(i+offset+1)%len(path)]
		if left == 0 {
			left = min(1+rng.pick(4), len(path)-i)
			lengths = append(lengths, left)
		}
		cells[u] = len(lengths) - 1
		left--
		t := min(u, v)
		if u/n == v/n {
			a.HLinks[t/n][t%n] = 1
		} else {
			a.VLinks[t/n][t%n] = 1
		}
	}

	// Flood each empty component once. Reservoir sampling chooses one of
	// its contacts with the loop. No empty pair can straddle a boundary.
	queue := make([]int, 0, n*n)
	for i, id := range cells {
		if id != -1 {
			continue
		}
		queue = append(queue[:0], i)
		cells[i] = -2
		room, contacts := 0, 0
		for head := 0; head < len(queue); head++ {
			for _, j := range adjacent(queue[head], n) {
				if j < 0 {
					continue
				}
				if cells[j] == -1 {
					cells[j] = -2
					queue = append(queue, j)
				} else if cells[j] >= 0 {
					contacts++
					if rng.pick(contacts) == 0 {
						room = cells[j]
					}
				}
			}
		}
		for _, j := range queue {
			cells[j] = room
		}
	}

	// Randomize labels separately so region IDs do not reveal traversal order.
	k := len(lengths)
	labels := make([]int, k)
	for i := range labels {
		j := rng.pick(i + 1)
		labels[i] = labels[j]
		labels[j] = i
	}
	p := Puzzle{level, n, matrix(n, n), make([]int, k)}
	for i, id := range cells {
		p.Regions[i/n][i%n] = labels[id]
	}
	reveal := (k*62 + 50) / 100
	for i, steps := range lengths {
		if rng.pick(k-i) < reveal {
			p.Clues[labels[i]] = steps
			reveal--
		}
	}
	return p, a, nil
}
