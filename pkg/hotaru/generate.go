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

package hotaru

import (
	"errors"
	"slices"
)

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

func free(n, v, d int, used uint64) bool {
	u := v + d
	return u >= 0 && u < n*n && (v/n == u/n || v%n == u%n) && used&bit(u) == 0
}

func lamp(n, v, next, turns int) Clue {
	dir := "R"
	switch next - v {
	case -n:
		dir = "U"
	case n:
		dir = "D"
	case -1:
		dir = "L"
	}
	return Clue{v / n, v % n, dir, turns}
}

// With one outgoing beam per lamp and no shared edges a connected graph
// has exactly one cycle. Grow it by replacing edges with three sides of
// unused unit squares, then attach trees directed back towards the cycle.
func Generate(level int, seed uint32) (Puzzle, Edges, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Edges{}, ErrLevel
	}
	rng := random(seed)
	for range 128 {
		start := rng.pick(n-1)*n + rng.pick(n-1)
		loop := []int{start, start + 1, start + n + 1, start + n}
		used := bit(start) | bit(start+1) | bit(start+n+1) | bit(start+n)
		target := n*n/2 + rng.pick(n)
		for len(loop) < target {
			k := len(loop)
			offset := rng.pick(2 * k)
			for j := range 2 * k {
				index := (j + offset) % (2 * k)
				i := index / 2
				a, b := loop[i], loop[(i+1)%k]
				d := 1
				if a/n == b/n {
					d = n
				}
				if index%2 != 0 {
					d = -d
				}
				if !free(n, a, d, used) || !free(n, b, d, used) {
					continue
				}
				loop = slices.Insert(loop, i+1, a+d, b+d)
				used |= bit(a+d) | bit(b+d)
				break
			}
			if len(loop) == k {
				break
			}
		}
		if len(loop) < n*n/2 {
			continue
		}
		if rng.pick(2) == 1 {
			slices.Reverse(loop)
		}
		pos := rng.pick(len(loop))
		path := append(slices.Clone(loop[pos:]), loop[:pos+1]...)
		// Cut at lamps, never counting a bend at a lamp. Reserve arcs with
		// each of the four bend classes in a random order.
		goals := [4]int{0, 1, 2, 3 + rng.pick(level)}
		for i := 3; i > 0; i-- {
			j := rng.pick(i + 1)
			goals[i], goals[j] = goals[j], goals[i]
		}
		p := Puzzle{Level: level, Size: n}
		for i := 0; i < len(loop); {
			goal := 0
			if len(p.Clues) < len(goals) {
				goal = goals[len(p.Clues)]
			} else {
				goal = rng.pick(level + 2)
			}
			j, turns := i+1, 0
			for j < len(loop) {
				if path[j+1]-path[j] != path[j]-path[j-1] {
					if turns == goal {
						break
					}
					turns++
				}
				j++
			}
			if len(p.Clues) < len(goals) && turns != goal {
				break
			}
			p.Clues = append(p.Clues, lamp(n, path[i], path[i+1], turns))
			i = j
		}
		if len(p.Clues) < len(goals) {
			continue
		}
		e := Edges{matrix(n, n-1), matrix(n-1, n)}
		for i := range loop {
			e.connect(n, path[i], path[i+1])
		}
		base := len(p.Clues)
		dirs := [4]int{1, -1, n, -n}
		branches := level + 2 + rng.pick(3)
		for range branches {
			// Walk backwards so that every new beam lands on a free port of
			// an existing lamp. Its source can itself receive future beams.
			first := rng.pick(len(p.Clues))
			for j := range len(p.Clues) {
				c := p.Clues[(first+j)%len(p.Clues)]
				v := c.Row*n + c.Col
				prev, turns := -1, 0
				length := 2 + rng.pick(level+3)
				for range length {
					offset := rng.pick(4)
					d := 0
					for i := range 4 {
						step := dirs[(offset+i)%4]
						if free(n, v, step, used) {
							d = step
							break
						}
					}
					if d == 0 {
						break
					}
					if prev >= 0 && v-prev != d {
						turns++
					}
					prev, v = v, v+d
					used |= bit(v)
					e.connect(n, prev, v)
				}
				if prev >= 0 {
					p.Clues = append(p.Clues, lamp(n, v, prev, turns))
					break
				}
			}
		}
		if len(p.Clues) >= base+2 {
			// Never expose the construction order in public clues.
			slices.SortFunc(p.Clues, func(a, b Clue) int { return (a.Row-b.Row)*n + a.Col - b.Col })
			return p, e, nil
		}
	}
	return Puzzle{}, Edges{}, errors.New("hotaru: unable to grow beam network")
}
