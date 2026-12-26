package yajilin

import "errors"

// The LCG wraps at 32 bits. Its scaled outputs stay exact in JavaScript.
type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

func matrix(rows, cols int) [][]int {
	m := make([][]int, rows)
	for r := range m {
		m[r] = make([]int, cols)
	}
	return m
}

// Grow a 2x2 cycle by replacing one edge with three sides of a vacant
// square. Then flip elbows across their diagonal to scatter the holes.
// Both moves preserve simplicity and never join distinct parts of the path.
func (rng *random) loop(n int, used []bool) []int {
	first := rng.pick(n-1)*n + rng.pick(n-1)
	path := make([]int, 4, n*n)
	path[0], path[1], path[2], path[3] = first, first+1, first+n+1, first+n
	for _, v := range path {
		used[v] = true
	}
	target := n * n * (68 + rng.pick(8)) / 100
	for len(path) < target {
		m := len(path)
		offset, side := rng.pick(m), 1-2*rng.pick(2)
		for k := range 2 * m {
			i := (offset + k/2) % m
			a, b := path[i], path[(i+1)%m]
			delta := side
			if k%2 == 1 {
				delta = -delta
			}
			if a/n == b/n {
				delta *= n
			} else if a%n+delta < 0 || a%n+delta >= n {
				continue
			}
			u, v := a+delta, b+delta
			if u < 0 || u >= n*n || v < 0 || v >= n*n || used[u] || used[v] {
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
	m := len(path)
	for range m {
		i := rng.pick(m)
		v := path[i]
		opposite := path[(i+m-1)%m] + path[(i+1)%m] - v
		if !used[opposite] {
			path[i] = opposite
			used[v], used[opposite] = false, true
		}
	}
	return path
}

func Generate(level int, seed uint32) (Puzzle, Answer, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Answer{}, ErrLevel
	}
	rng := random(seed)
	for attempt := 0; attempt <= 32; attempt++ {
		// A known eligible initial construction bounds the retry cost.
		if attempt == 32 {
			rng = 17
		}
		used := make([]bool, n*n)
		path := rng.loop(n, used)
		m := len(path)
		if m*3 < 2*n*n {
			continue
		}
		bends := 0
		var top, right, bottom, left bool
		for i, v := range path {
			top = top || v < n
			right = right || v%n == n-1
			bottom = bottom || v >= n*(n-1)
			left = left || v%n == 0
			if path[(i+m-1)%m]+path[(i+1)%m] != 2*v {
				bends++
			}
		}
		if bends < 2*n || !top || !right || !bottom || !left {
			continue
		}
		free := make([]int, 0, n*n-m)
		for i, taken := range used {
			if !taken {
				free = append(free, i)
			}
		}
		black := matrix(n, n)
		target := len(free) * 4 / 9
		placed := 0
		for j := range free {
			k := j + rng.pick(len(free)-j)
			free[j], free[k] = free[k], free[j]
			r, c := free[j]/n, free[j]%n
			if placed == target || r > 0 && black[r-1][c] == 1 || c > 0 && black[r][c-1] == 1 ||
				r+1 < n && black[r+1][c] == 1 || c+1 < n && black[r][c+1] == 1 {
				continue
			}
			black[r][c] = 1
			placed++
		}
		if placed < target {
			continue
		}

		// Favor rays revealing new black cells, breaking ties by the number
		// of playable cells. Skip rays made entirely of other clues.
		seen := make([]bool, n*n)
		covered := 0
		p := Puzzle{Level: level, Size: n, Clues: make([]Clue, 0, len(free)-placed)}
		interior := false
		for _, i := range free {
			r, c := i/n, i%n
			if black[r][c] == 1 {
				continue
			}
			offset := rng.pick(4)
			best, score := Clue{}, 0
			var hits [10]int
			var bestHits [10]int
			for k := range 4 {
				d := directions[(offset+k)%4]
				count, value := 0, 0
				for y, x := r+d.dr, c+d.dc; y >= 0 && y < n && x >= 0 && x < n; y, x = y+d.dr, x+d.dc {
					j := y*n + x
					if black[y][x] == 1 {
						hits[count] = j
						count++
						if !seen[j] {
							value += n
						}
						value++
					} else if used[j] {
						value++
					}
				}
				if value > score {
					best, score = Clue{r, c, d.name, count}, value
					bestHits = hits
				}
			}
			if score == 0 {
				break
			}
			p.Clues = append(p.Clues, best)
			interior = interior || r > 0 && r < n-1 && c > 0 && c < n-1
			for _, j := range bestHits[:best.Count] {
				if !seen[j] {
					covered++
					seen[j] = true
				}
			}
		}
		if len(p.Clues) != len(free)-placed || !interior || covered*2 < placed {
			continue
		}
		a := Answer{black, matrix(n, n-1), matrix(n-1, n)}
		for i, v := range path {
			w := path[(i+1)%m]
			j := min(v, w)
			if v/n == w/n {
				a.H[j/n][j%n] = 1
			} else {
				a.V[j/n][j%n] = 1
			}
		}
		return p, a, nil
	}
	return Puzzle{}, Answer{}, errors.New("yajilin: no eligible loop")
}
