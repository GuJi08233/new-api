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

package reflectlink

import "slices"

// Fixed-width arithmetic makes seeded boards portable to the JS engine.
type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

func matrix(h, w int) [][]int {
	rows := make([][]int, h)
	for r := range rows {
		rows[r] = make([]int, w)
	}
	return rows
}

func (e Edges) connect(n, a, b int) {
	v := min(a, b)
	if a/n == b/n {
		e.HEdges[v/n][v%n] = 1
	} else {
		e.VEdges[v/n][v%n] = 1
	}
}

// Generate starts with a rectangle, or a figure eight whose two visits to
// the middle cell are straight. Detouring an edge around two unused cells
// preserves its circuit and all existing crossings. Every rectangle has
// space for at least one detour, so we never publish a plain rectangle.
func Generate(level int, seed uint32) (Puzzle, Edges, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Edges{}, ErrLevel
	}
	rng := random(seed)
	var corners []int
	if level == 3 {
		r, c := 2+rng.pick(n-4), 2+rng.pick(n-4)
		corners = []int{r * n, r*n + n - 1, n*n - 1, n*(n-1) + c, c, 0}
	} else {
		h, w := n-rng.pick(2), n-rng.pick(2)
		top := rng.pick(n-h+1)*n + rng.pick(n-w+1)
		bottom := top + (h-1)*n
		corners = []int{top, top + w - 1, bottom + w - 1, bottom}
	}
	path := make([]int, 0, n*n+1)
	var used [MaxSize * MaxSize]bool
	for i, a := range corners {
		b := corners[(i+1)%len(corners)]
		step := 1
		if a/n != b/n {
			step = n
		}
		if a > b {
			step = -step
		}
		for v := a; v != b; v += step {
			path = append(path, v)
			used[v] = true
		}
	}
	type detour struct{ at, a, b int }
	var options [2 * (MaxSize*MaxSize + 1)]detour
	steps := level + 1 + rng.pick(level+2)
	for range steps {
		count := 0
		for i, a := range path {
			b := path[(i+1)%len(path)]
			offset := 1
			if a/n == b/n {
				offset = n
			}
			for _, d := range []int{-offset, offset} {
				x, y := a+d, b+d
				if x < 0 || x >= n*n || y < 0 || y >= n*n || (offset == 1 && x/n != a/n) || used[x] || used[y] {
					continue
				}
				options[count] = detour{i + 1, x, y}
				count++
			}
		}
		if count == 0 {
			break
		}
		move := options[rng.pick(count)]
		path = slices.Insert(path, move.at, move.a, move.b)
		used[move.a], used[move.b] = true, true
	}
	if rng.pick(2) == 1 {
		for i, v := range path {
			path[i] = v/n*n + n - 1 - v%n
		}
	}
	e := Edges{HEdges: matrix(n, n-1), VEdges: matrix(n-1, n)}
	for i, a := range path {
		e.connect(n, a, path[(i+1)%len(path)])
	}
	p := Puzzle{Level: level, Size: n, Mirrors: matrix(n, n), Clues: matrix(n, n)}
	net := e.network()
	turns := make([]int, 0, len(path))
	for r, row := range p.Mirrors {
		for c := range row {
			p.Clues[r][c] = -1
			mirror := slices.Index(openings[:], net[r][c])
			if mirror > 0 {
				row[c] = mirror
				turns = append(turns, r*n+c)
			}
		}
	}
	for i := range len(turns) * (5 - level) / 6 {
		j := i + rng.pick(len(turns)-i)
		turns[i], turns[j] = turns[j], turns[i]
		r, c := turns[i]/n, turns[i]%n
		p.Clues[r][c] = net.armClue(r, c)
	}
	return p, e, nil
}
