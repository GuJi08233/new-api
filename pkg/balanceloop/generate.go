package balanceloop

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
	target := w * w * (50 + rng.pick(23)) / 100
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
			rng = 1
		}
		path := rng.loop(n)
		m := len(path)
		if 100*m < 45*n*n || 100*m > 75*n*n {
			continue
		}
		var turns [MaxSize * MaxSize]int
		count := 0
		for i, v := range path {
			if path[(i+m-1)%m]+path[(i+1)%m] != 2*v {
				turns[count] = i
				count++
			}
		}
		if count < n {
			continue
		}
		// Partition the cyclic path into runs. At a corner use the previous
		// and current run lengths. Inside a run use the two offsets.
		var pool [MaxSize * MaxSize]Pearl
		previous := (turns[0] + m - turns[count-1]) % m
		for j, first := range turns[:count] {
			length := (turns[(j+1)%count] + m - first) % m
			for k := 0; k < length; k++ {
				i := (first + k) % m
				v := path[i]
				left, right := k, length-k
				if k == 0 {
					left = previous
				}
				color := Black
				if left == right {
					color = White
				}
				pool[i] = Pearl{v / n, v % n, color, left + right}
			}
			previous = length
		}
		// Draw a uniform sample without replacement. A monochrome
		// sample cannot teach both rules, so discard it.
		total := m * (30 + rng.pick(15)) / 100
		minimum := (55*total + 99) / 100
		numbered := minimum + rng.pick(75*total/100-minimum+1)
		both := false
		for i := 0; i < total; i++ {
			j := i + rng.pick(m-i)
			pool[i], pool[j] = pool[j], pool[i]
			if pool[i].Color != pool[0].Color {
				both = true
			}
			if i >= numbered {
				pool[i].Num = 0
			}
		}
		if !both {
			continue
		}
		pearls := append([]Pearl(nil), pool[:total]...)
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
		return Puzzle{level, n, pearls}, edges, nil
	}
	return Puzzle{}, Edges{}, errors.New("balanceloop: no eligible path")
}
