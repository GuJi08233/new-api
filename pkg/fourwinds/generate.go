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

package fourwinds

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

// Generate scatters sources, then extends a random active ray one cell
// at a time. Blocked rays are retired permanently. Seed another source
// if a pocket is unreachable. An isolated singleton becomes a zero clue.
func Generate(level int, seed uint32) (Puzzle, Edges, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Edges{}, ErrLevel
	}
	rng := random(seed)
	p := Puzzle{Level: level, Size: n, Clues: matrix(n, n)}
	e := Edges{HEdges: matrix(n, n-1), VEdges: matrix(n-1, n)}
	var taken [MaxSize * MaxSize]bool
	type ray struct{ source, tip, dir int }
	active := make([]ray, 0, n*n)
	order := make([]int, n*n)
	for i := range order {
		p.Clues[i/n][i%n] = -1
		j := rng.pick(i + 1)
		order[i] = order[j]
		order[j] = i
	}
	// Give the first source two perpendicular arms, including a ray of
	// length two, so the puzzle always has both axes and a through cell.
	first := order[0]
	long := 0
	if first/n < n/2 {
		long = 2
	}
	side := 1
	if first%n >= n/2 {
		side = 3
	}
	if rng.pick(2) == 1 {
		long, side = side, long
	}
	sources := 0
	for _, source := range order {
		if taken[source] {
			continue
		}
		taken[source] = true
		p.Clues[source/n][source%n] = 0
		for dir, d := range directions {
			tip := source
			length := 0
			if source == first {
				if dir == long {
					length = 2
				} else if dir == side {
					length = 1
				}
			}
			for range length {
				next := tip + d.dr*n + d.dc
				e.connect(n, tip, next)
				taken[next] = true
				tip = next
			}
			p.Clues[source/n][source%n] += length
			active = append(active, ray{source, tip, dir})
		}
		sources++
		if sources < n {
			continue
		}
		for len(active) > 0 {
			index := rng.pick(len(active))
			a := &active[index]
			d := directions[a.dir]
			r, c := a.tip/n+d.dr, a.tip%n+d.dc
			next := r*n + c
			if r < 0 || r >= n || c < 0 || c >= n || taken[next] {
				active[index] = active[len(active)-1]
				active = active[:len(active)-1]
				continue
			}
			taken[next] = true
			e.connect(n, a.tip, next)
			a.tip = next
			p.Clues[a.source/n][a.source%n]++
		}
	}
	return p, e, nil
}
