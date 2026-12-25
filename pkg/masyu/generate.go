package masyu

import "errors"

// The high word of this product is also exact in JavaScript (n <= 100).
type random uint32

func (r *random) pick(n int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

func matrix(rows, cols int) [][]int {
	v := make([][]int, rows)
	for i := range v {
		v[i] = make([]int, cols)
	}
	return v
}

// loop grows an ordered rectangle by pushing a straight run of one or
// two edges sideways. Each push uses only vacant vertices and replaces
// one connected arc by another with the same endpoints, adding two cells.
func (rng *random) loop(n int) []int {
	w, h := 3+rng.pick(n-2), 3+rng.pick(n-2)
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
	target := n * n * (76 + rng.pick(13)) / 100
	for len(path) < target {
		m := len(path)
		offset := rng.pick(m)
		side := 1 - 2*rng.pick(2)
		wide := rng.pick(2) == 1
		for k := 0; k < 2*m; k++ {
			i := (offset + k/2) % m
			a, b := path[i], path[(i+1)%m]
			delta := side
			if k%2 != 0 {
				delta = -delta
			}
			if a/n == b/n {
				delta *= n
			} else if (a+delta)/n != a/n {
				continue
			}
			u, v := a+delta, b+delta
			if u < 0 || u >= n*n || v < 0 || v >= n*n || used[u] || used[v] {
				continue
			}
			path = path[:m+2]
			if wide && i+2 < m && path[i+2]-b == b-a && !used[path[i+2]+delta] {
				used[b] = false
				used[path[i+2]+delta] = true
				copy(path[i+4:], path[i+2:m])
				path[i+3] = path[i+4] + delta
			} else {
				copy(path[i+3:], path[i+1:m])
			}
			path[i+1], path[i+2] = u, v
			used[u], used[v] = true, true
			break
		}
		if len(path) == m {
			break
		}
	}
	return path
}

func Generate(level int, seed uint32) (Puzzle, Edges, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Edges{}, ErrLevel
	}
	rng := random(seed)
	whiteCount, blackCount := 2*n-6, n-3
	// Seed 17 produces an eligible first loop and clue set at every size.
	for attempt := 0; attempt <= 32; attempt++ {
		if attempt == 32 {
			rng = 17
		}
		path := rng.loop(n)
		m := len(path)
		if m*10 < 7*n*n {
			continue
		}
		turn := make([]bool, m)
		bends := 0
		for i, v := range path {
			turn[i] = path[(i+m-1)%m]+path[(i+1)%m] != 2*v
			if turn[i] {
				bends++
			}
		}
		if bends < 2*n {
			continue
		}
		var whites, blacks []int
		for i, v := range path {
			before, after := turn[(i+m-1)%m], turn[(i+1)%m]
			if turn[i] && !before && !after {
				blacks = append(blacks, v)
			}
			if !turn[i] && (before || after) {
				whites = append(whites, v)
			}
		}
		if len(whites) < whiteCount || len(blacks) < blackCount {
			continue
		}
		p := Puzzle{level, n, matrix(n, n)}
		interior := false
		for color, pool := range [][]int{whites, blacks} {
			for j := range []int{whiteCount, blackCount}[color] {
				k := j + rng.pick(len(pool)-j)
				pool[j], pool[k] = pool[k], pool[j]
				v := pool[j]
				r, c := v/n, v%n
				p.Pearls[r][c] = color + 1
				if r > 0 && r < n-1 && c > 0 && c < n-1 {
					interior = true
				}
			}
		}
		// A long witness alone does not prevent a border-only puzzle.
		if !interior {
			continue
		}
		edges := Edges{matrix(n, n-1), matrix(n-1, n)}
		for i, v := range path {
			next := path[(i+1)%m]
			a := min(v, next)
			if v/n == next/n {
				edges.HEdges[a/n][a%n] = 1
			} else {
				edges.VEdges[a/n][a%n] = 1
			}
		}
		return p, edges, nil
	}
	return Puzzle{}, Edges{}, errors.New("masyu: no eligible loop")
}
