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

package geradeweg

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

type candidateClue struct {
	clue   Clue
	corner bool
}

func Generate(level int, seed uint32) (Puzzle, Edges, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Edges{}, ErrLevel
	}
	r := random(seed)
	for attempt := 0; attempt < 64; attempt++ {
		path := r.loop(n)
		m := len(path)
		if m < 8 {
			continue
		}
		corners := make([]int, 0, m)
		for i := range path {
			prev, next := path[(i+m-1)%m], path[(i+1)%m]
			if prev/n != next/n && prev%n != next%n {
				corners = append(corners, i)
			}
		}
		if len(corners) < 4 {
			continue
		}
		clues := make([]candidateClue, 0, m)
		for j, ci := range corners {
			next := corners[(j+1)%len(corners)]
			length := (next - ci + m) % m
			if length < 2 {
				continue
			}
			// Interior cells on a straight run all expose the whole segment.
			for k := 1; k < length-1; k++ {
				v := path[(ci+k)%m]
				clues = append(clues, candidateClue{Clue{v / n, v % n, length}, false})
			}
		}
		for j, ci := range corners {
			prev := corners[(j+len(corners)-1)%len(corners)]
			next := corners[(j+1)%len(corners)]
			a := (ci - prev + m) % m
			b := (next - ci + m) % m
			if a == b {
				v := path[ci]
				clues = append(clues, candidateClue{Clue{v / n, v % n, a}, true})
			}
		}
		if len(clues) < n+2 {
			continue
		}
		// Keep both clue families and leave some cells blank on larger boards.
		straight, corner := 0, 0
		for _, c := range clues {
			if c.corner {
				corner++
			} else {
				straight++
			}
		}
		if straight == 0 || corner == 0 {
			continue
		}
		target := n + 2 + r.pick(n+2)
		if target > len(clues) {
			target = len(clues)
		}
		selected := make([]Clue, 0, target)
		usedClue := make([]bool, len(clues))
		// Always expose both rule families. This also keeps generated boards
		// useful when the random target is close to the minimum clue count.
		for _, wantCorner := range []bool{true, false} {
			for i, candidate := range clues {
				if candidate.corner != wantCorner {
					continue
				}
				usedClue[i] = true
				selected = append(selected, candidate.clue)
				break
			}
		}
		for len(selected) < target {
			i := r.pick(len(clues))
			if usedClue[i] {
				continue
			}
			usedClue[i] = true
			selected = append(selected, clues[i].clue)
		}
		edges := Edges{matrix(n, n-1), matrix(n-1, n)}
		for i, v := range path {
			next := path[(i+1)%m]
			if v/n == next/n {
				edges.HEdges[v/n][min(v%n, next%n)] = 1
			} else {
				edges.VEdges[min(v/n, next/n)][v%n] = 1
			}
		}
		p := Puzzle{Level: level, Size: n, Clues: selected}
		if Verify(p, edges) {
			return p, edges, nil
		}
	}
	return Puzzle{}, Edges{}, errors.New("geradeweg: no eligible path")
}
