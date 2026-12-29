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

package kuroshiro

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

// loop starts with a rectangle and replaces an edge by a two-cell detour.
// Every replacement preserves a simple cycle and gives deterministic variety.
func (r *random) loop(n int) []int {
	width, height := 3+r.pick(n-2), 3+r.pick(n-2)
	left, top := r.pick(n-width+1), r.pick(n-height+1)
	path := make([]int, 0, n*n)
	for c := left; c < left+width; c++ {
		path = append(path, top*n+c)
	}
	for row := top + 1; row < top+height; row++ {
		path = append(path, row*n+left+width-1)
	}
	for c := left + width - 2; c >= left; c-- {
		path = append(path, (top+height-1)*n+c)
	}
	for row := top + height - 2; row > top; row-- {
		path = append(path, row*n+left)
	}
	used := make([]bool, n*n)
	for _, v := range path {
		used[v] = true
	}
	target := n * n * (58 + r.pick(23)) / 100
	for len(path) < target {
		m := len(path)
		offset := r.pick(m)
		side := 1 - 2*r.pick(2)
		changed := false
		for j := 0; j < 2*m; j++ {
			i := (offset + j/2) % m
			a, b := path[i], path[(i+1)%m]
			d := side
			if j%2 == 1 {
				d = -d
			}
			if a/n == b/n {
				d *= n
			} else if a%n+d < 0 || a%n+d >= n {
				continue
			}
			u, v := a+d, b+d
			if u < 0 || u >= n*n || v < 0 || v >= n*n || used[u] || used[v] {
				continue
			}
			path = append(path, 0, 0)
			copy(path[i+3:], path[i+1:m])
			path[i+1], path[i+2] = u, v
			used[u], used[v] = true, true
			changed = true
			break
		}
		if !changed {
			break
		}
	}
	return path
}

// Generate hides an even number of separated bends. Each hidden bend
// switches colour, so the colour also matches across the closing edge.
func Generate(level int, seed uint32) (Puzzle, Edges, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Edges{}, ErrLevel
	}
	rng := random(seed)
	for range 64 {
		path := rng.loop(n)
		m := len(path)
		var corners []int
		for i, v := range path {
			if v-path[(i+m-1)%m] != path[(i+1)%m]-v {
				corners = append(corners, i)
			}
		}
		k := len(corners)
		if k < 6 {
			continue
		}
		// Pick alternate corners in cyclic order so two hidden bends always
		// have at least one visible circle between them. Leave same-colour arcs.
		offset := rng.pick(k)
		hidden := 2 * ((k - 2) / 4)
		marked := make([]bool, m)
		for j := range k {
			if j%2 == 1 || j >= 2*hidden {
				marked[corners[(offset+j)%k]] = true
			}
		}
		p := Puzzle{Level: level, Size: n, Clues: matrix(n, n)}
		e := Edges{HEdges: matrix(n, n-1), VEdges: matrix(n-1, n)}
		color := 1 + rng.pick(2)
		for i, v := range path {
			next := path[(i+1)%m]
			a := min(v, next)
			if v/n == next/n {
				e.HEdges[a/n][a%n] = 1
			} else {
				e.VEdges[a/n][a%n] = 1
			}
			bend := v-path[(i+m-1)%m] != next-v
			if bend && !marked[i] {
				color = 3 - color
				continue
			}
			if bend || rng.pick(5) < 4-level {
				p.Clues[v/n][v%n] = color
			}
		}
		if Verify(p, e) {
			return p, e, nil
		}
	}
	return Puzzle{}, Edges{}, errors.New("could not generate kuroshiro loop")
}
