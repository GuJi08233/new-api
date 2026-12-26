package shingoki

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
	target := w * w * (75 + rng.pick(13)) / 100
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
	w := n + 1
	rng := random(seed)
	for attempt := 0; attempt <= 32; attempt++ {
		if attempt == 32 {
			// A known eligible first path at every size bounds retries.
			rng = 0
		}
		path := rng.loop(w)
		m := len(path)
		if 10*m < 7*w*w {
			continue
		}
		turns := make([]int, 0, m)
		for i, v := range path {
			if path[(i+m-1)%m]+path[(i+1)%m] != 2*v {
				turns = append(turns, i)
			}
		}
		if len(turns) < 2*n || m-len(turns) < n+2 {
			continue
		}
		// Every interior point of a run sees its full length. The two
		// runs meeting at a corner both contribute to that black signal.
		whites := make([]Clue, 0, m-len(turns))
		blacks := make([]Clue, len(turns))
		for j, first := range turns {
			next := (j + 1) % len(turns)
			length := (turns[next] + m - first) % m
			v := path[first]
			blacks[j].Row, blacks[j].Col, blacks[j].Color = v/w, v%w, Black
			blacks[j].Value += length
			blacks[next].Value += length
			for k := 1; k < length; k++ {
				v := path[(first+k)%m]
				whites = append(whites, Clue{v / w, v % w, White, length})
			}
		}
		clues := make([]Clue, 0, 2*n+1)
		interior := false
		for color, pool := range [][]Clue{whites, blacks} {
			for i := range n + color {
				j := i + rng.pick(len(pool)-i)
				pool[i], pool[j] = pool[j], pool[i]
				clue := pool[i]
				clues = append(clues, clue)
				if clue.Row > 0 && clue.Row < n && clue.Col > 0 && clue.Col < n {
					interior = true
				}
			}
		}
		if !interior {
			continue
		}
		edges := Edges{matrix(w, n), matrix(n, w)}
		for i, v := range path {
			next := path[(i+1)%m]
			a := min(v, next)
			if v/w == next/w {
				edges.HEdges[a/w][a%w] = 1
			} else {
				edges.VEdges[a/w][a%w] = 1
			}
		}
		return Puzzle{level, n, clues}, edges, nil
	}
	return Puzzle{}, Edges{}, errors.New("shingoki: no eligible path")
}
