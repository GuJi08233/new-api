package midloop

import "errors"

type random uint32

// JavaScript uses Math.imul for the recurrence. The second product fits
// exactly in its 53-bit mantissa for every pool size used here.
func (rng *random) pick(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

func matrix(rows, cols int) [][]int {
	data := make([]int, rows*cols)
	m := make([][]int, rows)
	for i := range m {
		m[i] = data[i*cols : (i+1)*cols : (i+1)*cols]
	}
	return m
}

// Start with a rectangle. Replacing one edge with the three other sides
// of a cell preserves a single simple cycle when both new vertices are free.
func (rng *random) loop(w int) []int {
	width, height := 3+rng.pick(w-3), 3+rng.pick(w-3)
	left, top := rng.pick(w-width), rng.pick(w-height)
	path := make([]int, 0, w*w)
	for c := left; c < left+width; c++ {
		path = append(path, top*w+c)
	}
	for r := top; r < top+height; r++ {
		path = append(path, r*w+left+width)
	}
	for c := left + width; c > left; c-- {
		path = append(path, (top+height)*w+c)
	}
	for r := top + height; r > top; r-- {
		path = append(path, r*w+left)
	}
	used := make([]bool, w*w)
	for _, v := range path {
		used[v] = true
	}
	target := w * w * (50 + rng.pick(28)) / 100
	for len(path) < target {
		m := len(path)
		offset := rng.pick(m)
		side := 1 - 2*rng.pick(2)
		for j := 0; j < 2*m; j++ {
			i := (offset + j/2) % m
			a, b := path[i], path[(i+1)%m]
			d := side
			if j%2 != 0 {
				d = -d
			}
			if a/w == b/w {
				d *= w
			} else if a%w+d < 0 || a%w+d >= w {
				continue
			}
			u, v := a+d, b+d
			if u < 0 || u >= w*w || v < 0 || v >= w*w || used[u] || used[v] {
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
	return path
}

func Generate(level int, seed uint32) (Puzzle, Edges, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Edges{}, ErrLevel
	}
	rng := random(seed)
	for attempt := 0; attempt <= 32; attempt++ {
		if attempt == 32 {
			// Use a known eligible rectangle expansion to bound retries.
			rng = 0
		}
		path := rng.loop(n)
		m := len(path)
		if 100*m < 50*n*n || 100*m > 78*n*n {
			continue
		}
		var turns [MaxSize * MaxSize]int
		count := 0
		for i, v := range path {
			if path[(i+m-1)%m]+path[(i+1)%m] != 2*v {
				turns[count] = v
				count++
			}
		}
		if count < n+2 {
			continue
		}
		// The sum of the endpoint coordinates is the midpoint on
		// the doubled lattice, even for a one-edge run.
		var pool [MaxSize * MaxSize]Dot
		for i, a := range turns[:count] {
			b := turns[(i+1)%count]
			pool[i] = Dot{a/n + b/n, a%n + b%n}
		}
		low := max([3]int{6, 10, 16}[level-1], (55*count+99)/100)
		high := 75 * count / 100
		if low > high {
			continue
		}
		total := low + rng.pick(high-low+1)
		// Partial Fisher-Yates shuffle. Every puzzle teaches both kinds.
		var vertex, edge bool
		for i := range total {
			j := i + rng.pick(count-i)
			pool[i], pool[j] = pool[j], pool[i]
			if (pool[i].DR+pool[i].DC)%2 == 0 {
				vertex = true
			} else {
				edge = true
			}
		}
		if !vertex || !edge {
			continue
		}
		dots := append([]Dot(nil), pool[:total]...)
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
		return Puzzle{level, n, dots}, edges, nil
	}
	return Puzzle{}, Edges{}, errors.New("midloop: no eligible path")
}
