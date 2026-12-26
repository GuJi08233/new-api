package castlewall

type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

func matrix(rows, cols int) [][]int {
	m := make([][]int, rows)
	cells := make([]int, rows*cols)
	for i := range m {
		m[i] = cells[i*cols : (i+1)*cols : (i+1)*cols]
	}
	return m
}

// Walk clockwise. Replacing an edge by three sides of an empty unit
// square preserves simplicity. The two new vertices consume exactly two
// free cells on the right (inside) or left (outside) of the old edge.
func (rng *random) loop(n, reserve int) []int {
	w, h := n-1-rng.pick(n/2-2), n-1-rng.pick(n/2-2)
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
	var used [MaxSize * MaxSize]bool
	for _, i := range path {
		used[i] = true
	}
	free := [2]int{(w - 2) * (h - 2), n*n - w*h}
	initial := len(path)
	target := 2 * (3*n*n/10 + 1 + rng.pick(n-2))
	for len(path) < target {
		m := len(path)
		offset, side := rng.pick(m), rng.pick(2)
		for k := 0; k < 2*m; k++ {
			i, s := (offset+k/2)%m, (side+k)%2
			// An initial inward notch puts vertices strictly inside the
			// original bounding box. Later steps never remove them.
			if free[s] < reserve+2 || (m == initial && s != 0) {
				continue
			}
			a, b := path[i], path[(i+1)%m]
			dr, dc := b%n-a%n, a/n-b/n
			if s != 0 {
				dr, dc = -dr, -dc
			}
			r, c := a/n+dr, a%n+dc
			if r < 0 || r >= n || c < 0 || c >= n {
				continue
			}
			u, v := a+dr*n+dc, b+dr*n+dc
			if used[u] || used[v] {
				continue
			}
			path = path[:m+2]
			copy(path[i+3:], path[i+1:m])
			path[i+1], path[i+2] = u, v
			used[u], used[v] = true, true
			free[s] -= 2
			break
		}
		if len(path) == m {
			break
		}
	}
	return path
}

// Prefer a positive parallel count. If all rays are empty, use a
// nontrivial zero constraint or leave just the color.
func (rng *random) wall(i, n, color int, a Answer) Clue {
	w := Clue{Row: i / n, Col: i % n, Color: color}
	first := rng.pick(4)
	for k := 0; k < 4; k++ {
		d := (first + k) % 4
		dy, dx := [4]int{-1, 0, 1, 0}[d], [4]int{0, 1, 0, -1}[d]
		r, c := w.Row, w.Col
		length, total := 0, 0
		for r+dy >= 0 && r+dy < n && c+dx >= 0 && c+dx < n {
			if dx == 0 {
				total += a.VLinks[min(r, r+dy)][c]
			} else {
				total += a.HLinks[r][min(c, c+dx)]
			}
			length++
			r, c = r+dy, c+dx
		}
		if total > 0 {
			w.Dir, w.Value = d+1, total
			return w
		}
		if w.Dir == 0 && length >= 3 {
			w.Dir = d + 1
		}
	}
	if rng.pick(4) == 0 {
		w.Dir = 0
	}
	return w
}

func Generate(level int, seed uint32) (Puzzle, Answer, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Answer{}, ErrLevel
	}
	rng := random(seed)
	reserve := n * n / 12
	path := rng.loop(n, reserve)
	a := Answer{HLinks: matrix(n, n-1), VLinks: matrix(n-1, n)}
	var used [MaxSize * MaxSize]bool
	for j, i := range path {
		used[i] = true
		next := path[(j+1)%len(path)]
		t := min(i, next)
		if i/n == next/n {
			a.HLinks[t/n][t%n] = 1
		} else {
			a.VLinks[t/n][t%n] = 1
		}
	}
	// Classify with a horizontal scan just below each row, independently
	// of the construction budgets and the verifier's vertical ray.
	var cells [2][MaxSize * MaxSize]int
	var counts [2]int
	for r := 0; r < n; r++ {
		side := 1
		for c := n - 1; c >= 0; c-- {
			i := r*n + c
			if r < n-1 {
				side ^= a.VLinks[r][c]
			}
			if !used[i] {
				cells[side][counts[side]] = i
				counts[side]++
			}
		}
	}
	p := Puzzle{Level: level, Size: n, Clues: make([]Clue, 0, 2*reserve)}
	for side, count := range counts {
		for j := 0; j < reserve; j++ {
			k := rng.pick(count - j)
			i := cells[side][k]
			cells[side][k] = cells[side][count-j-1]
			p.Clues = append(p.Clues, rng.wall(i, n, side+1, a))
		}
	}
	return p, a, nil
}
