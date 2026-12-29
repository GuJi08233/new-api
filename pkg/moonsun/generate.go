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

package moonsun

import "math/rand/v2"

func matrix(rows, cols int) [][]int {
	data := make([]int, rows*cols)
	m := make([][]int, rows)
	for i := range m {
		m[i] = data[i*cols : (i+1)*cols : (i+1)*cols]
	}
	return m
}

// Grow a rectangle by detouring around unit squares. Each detour adds two
// unused cells, so there is always a simple cycle, even if growth stalls.
func randomLoop(n int, rng *rand.Rand) []int {
	w, h := n-2-rng.IntN(2), n-2-rng.IntN(2)
	x, y := rng.IntN(n-w), rng.IntN(n-h)
	path := make([]int, 0, n*n)
	for c := x; c < x+w; c++ {
		path = append(path, y*n+c)
	}
	for r := y; r < y+h; r++ {
		path = append(path, r*n+x+w)
	}
	for c := x + w; c > x; c-- {
		path = append(path, (y+h)*n+c)
	}
	for r := y + h; r > y; r-- {
		path = append(path, r*n+x)
	}
	var used [MaxSize * MaxSize]bool
	for _, v := range path {
		used[v] = true
	}
	target := n * n * (52 + rng.IntN(12)) / 100
	for len(path) < target {
		m := len(path)
		offset, side := rng.IntN(m), 1-2*rng.IntN(2)
		for j := range 2 * m {
			i := (offset + j/2) % m
			a, b := path[i], path[(i+1)%m]
			d := side
			if j%2 != 0 {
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

// Partition the cycle into consecutive arcs, then give each room one
// neighboring free cell per round. Prefer cells sharing multiple sides to
// keep shapes compact. Room IDs are shuffled to conceal traversal order.
func Generate(level int, seed uint32) (Puzzle, Edges, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Edges{}, ErrLevel
	}
	rng := rand.New(rand.NewPCG(uint64(seed), uint64(level)))
	path := randomLoop(n, rng)
	e := Edges{matrix(n, n-1), matrix(n-1, n)}
	for i, v := range path {
		next := path[(i+1)%len(path)]
		a := min(v, next)
		if v/n == next/n {
			e.HEdges[a/n][a%n] = 1
		} else {
			e.VEdges[a/n][a%n] = 1
		}
	}
	p := Puzzle{level, n, matrix(n, n), matrix(n, n)}
	for _, row := range p.Regions {
		for c := range row {
			row[c] = -1
		}
	}
	rooms := 4 + 2*level
	lengths := make([]int, rooms)
	for i := range lengths {
		lengths[i] = 2
	}
	for i := 2 * rooms; i < len(path); i++ {
		a, b := rng.IntN(rooms), rng.IntN(rooms)
		if lengths[b] < lengths[a] {
			a = b
		}
		lengths[a]++
	}
	cells := make([][]int, rooms)
	phase := make([]int, rooms)
	cursor, first := rng.IntN(len(path)), rng.IntN(2)
	for i, id := range rng.Perm(rooms) {
		phase[id] = 1 + (first+i)%2
		for range lengths[id] {
			v := path[cursor%len(path)]
			cursor++
			p.Regions[v/n][v%n] = id
			cells[id] = append(cells[id], v)
		}
	}
	for left := n*n - len(path); left > 0; {
		for _, id := range rng.Perm(rooms) {
			var contacts [MaxSize * MaxSize]int
			best, score, ties := -1, 0, 0
			for _, v := range cells[id] {
				for _, d := range directions {
					y, x := v/n+d[0], v%n+d[1]
					if y < 0 || x < 0 || y >= n || x >= n || p.Regions[y][x] != -1 {
						continue
					}
					w := y*n + x
					contacts[w]++
					if contacts[w] > score {
						score, ties = contacts[w], 0
					}
					if contacts[w] == score {
						ties++
						if rng.IntN(ties) == 0 {
							best = w
						}
					}
				}
			}
			if best >= 0 {
				p.Regions[best/n][best%n] = id
				cells[id] = append(cells[id], best)
				left--
			}
		}
	}
	// Place at least one chosen symbol on each arc. Only the opposite
	// symbol may occur off the loop. Leave blank cells for routing choices.
	for id, room := range cells {
		for side, part := range [][]int{room[:lengths[id]], room[lengths[id]:]} {
			if len(part) == 0 {
				continue
			}
			s := phase[id]
			if side == 1 {
				s = Moon + Sun - s
			}
			required := rng.IntN(len(part))
			for i, v := range part {
				if i == required || rng.IntN(100) < 55-5*level {
					p.Symbols[v/n][v%n] = s
				}
			}
		}
	}
	return p, e, nil
}
