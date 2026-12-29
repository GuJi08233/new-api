/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package regionalyajilin

import "errors"

type random uint32

func (r *random) pick(limit int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(limit) >> 32)
}

func matrix(rows, cols int) [][]int {
	data := make([]int, rows*cols)
	out := make([][]int, rows)
	for i := range out {
		out[i] = data[i*cols : (i+1)*cols : (i+1)*cols]
	}
	return out
}

// Grow a unit square by replacing single edges with three sides of an
// unused square. Each detour adds two vertices and preserves simplicity.
func (rng *random) loop(n int, used []bool) []int {
	first := rng.pick(n-1)*n + rng.pick(n-1)
	path := make([]int, 4, n*n)
	path[0], path[1], path[2], path[3] = first, first+1, first+n+1, first+n
	for _, v := range path {
		used[v] = true
	}
	target := n*n - (n - 2)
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
	// Move random corners across their diagonals to disperse the holes.
	m := len(path)
	if n*n-m > n*n/4 {
		return nil
	}
	for range 5 * m {
		i := rng.pick(m)
		v := path[i]
		across := path[(i+m-1)%m] + path[(i+1)%m] - v
		if !used[across] {
			// The vacated corner must be isolated from the remaining holes.
			isolated := true
			for _, w := range neighbors(v, n) {
				if !used[w] {
					isolated = false
					break
				}
			}
			if !isolated {
				continue
			}
			used[v], used[across] = false, true
			path[i] = across
		}
	}
	for v, taken := range used {
		if !taken && (v >= n && !used[v-n] || v%n != 0 && !used[v-1]) {
			return nil
		}
	}
	return path
}

// Grow connected regions simultaneously from shuffled cells. There are
// more regions than holes, so at least one clue must be zero.
func (r *random) partition(n, level int, used []bool) Puzzle {
	k := n*n/4 + 1
	queue := make([]int, n*n)
	ids := make([]int, n*n)
	for i := range queue {
		queue[i], ids[i] = i, -1
	}
	for i := range k {
		j := i + r.pick(n*n-i)
		queue[i], queue[j] = queue[j], queue[i]
		ids[queue[i]] = i
	}
	queue = queue[:k]
	for i := 0; i < len(queue); i++ {
		v := queue[i]
		for _, w := range neighbors(v, n) {
			if ids[w] < 0 {
				ids[w] = ids[v]
				queue = append(queue, w)
			}
		}
	}
	p := Puzzle{Level: level, Size: n, Regions: matrix(n, n), RegionClues: make([]int, k)}
	for v, id := range ids {
		p.Regions[v/n][v%n] = id
		if !used[v] {
			p.RegionClues[id]++
		}
	}
	// Reserve a zero and a positive clue, then hide more counts at higher levels.
	zero, positive := false, false
	optional := make([]int, 0, k)
	for id, count := range p.RegionClues {
		switch {
		case count == 0 && !zero:
			zero = true
		case count > 0 && !positive:
			positive = true
		default:
			optional = append(optional, id)
		}
	}
	for range level {
		j := r.pick(len(optional))
		p.RegionClues[optional[j]] = -1
		optional = append(optional[:j], optional[j+1:]...)
	}
	return p
}

func Generate(level int, seed uint32) (Puzzle, Answer, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Answer{}, ErrLevel
	}
	rng := random(seed)
	for attempt := 0; attempt <= 48; attempt++ {
		// Bound retries with a reproducible construction for all three sizes.
		loopRNG := &rng
		if attempt == 48 {
			fallback := [...]random{1, 0, 17}
			loopRNG = &fallback[level-1]
		}
		used := make([]bool, n*n)
		path := loopRNG.loop(n, used)
		if path == nil {
			continue
		}
		a := Answer{Shaded: matrix(n, n), HEdges: matrix(n, n-1), VEdges: matrix(n-1, n)}
		for v, taken := range used {
			if !taken {
				a.Shaded[v/n][v%n] = 1
			}
		}
		for i, v := range path {
			w := path[(i+1)%len(path)]
			u := min(v, w)
			if v/n == w/n {
				a.HEdges[u/n][u%n] = 1
			} else {
				a.VEdges[u/n][u%n] = 1
			}
		}
		return rng.partition(n, level, used), a, nil
	}
	return Puzzle{}, Answer{}, errors.New("unable to generate regionalyajilin")
}
