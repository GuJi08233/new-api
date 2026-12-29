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

package herugolf

import "errors"

// The client uses the same unsigned arithmetic and shuffle order.
type random uint32

func (rng *random) pick(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

// Generate first packs disjoint routes. Holes, water and the public ball
// order are derived only after the routes are fixed.
func Generate(level int, seed uint32) (Puzzle, [][][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	p := Puzzle{Level: level, Size: n, Water: make([][]int, n)}
	for r := range n {
		p.Water[r] = make([]int, n)
	}
	// The first ball always turns. Choose its bounding rectangle directly
	// so even the most unlucky seed has a multi-stroke route over water.
	k := 3 + rng.pick(level)
	r, c := rng.pick(n-k+1), rng.pick(n-k)
	dr, dc := 1, 1
	if rng.pick(2) == 1 {
		r += k - 1
		dr = -1
	}
	if rng.pick(2) == 1 {
		c += k
		dc = -1
	}
	first := [][]int{{r, c}, {r, c + dc*k}, {r + dr*(k-1), c + dc*k}}
	if rng.pick(2) == 1 {
		first = append(first, []int{r + dr*(k-1), c + dc*2})
	}
	if rng.pick(2) == 1 {
		for _, pt := range first {
			pt[0], pt[1] = pt[1], pt[0]
		}
	}
	var paths [][][]int
	var occupied [MaxSize][MaxSize]bool
	var flights []Cell
	path := first
	for path != nil {
		paths = append(paths, path)
		r, c := path[0][0], path[0][1]
		p.Balls = append(p.Balls, Ball{r, c, k})
		occupied[r][c] = true
		for s, to := range path[1:] {
			d := k - s
			dr, dc := (to[0]-r)/d, (to[1]-c)/d
			for step := 1; step <= d; step++ {
				r += dr
				c += dc
				occupied[r][c] = true
				if step < d {
					flights = append(flights, Cell{r, c})
				}
			}
		}
		if len(paths) == level+2 {
			break
		}
		path, k = rng.nextRoute(p, &occupied)
	}
	for _, path := range paths {
		last := path[len(path)-1]
		p.Holes = append(p.Holes, Cell{last[0], last[1]})
	}
	// Guarantee at least one overflight. Additional pools may decorate
	// unused turf, but must never obscure a landing.
	pool := flights[rng.pick(len(flights))]
	p.Water[pool.R][pool.C] = 1
	for _, f := range flights {
		if rng.pick(4) == 0 {
			p.Water[f.R][f.C] = 1
		}
	}
	for r := range n {
		for c := range n {
			if !occupied[r][c] && rng.pick(6) == 0 {
				p.Water[r][c] = 1
			}
		}
	}
	for i := len(paths) - 1; i > 0; i-- {
		j := rng.pick(i + 1)
		paths[i], paths[j] = paths[j], paths[i]
		p.Balls[i], p.Balls[j] = p.Balls[j], p.Balls[i]
		j = rng.pick(i + 1)
		p.Holes[i], p.Holes[j] = p.Holes[j], p.Holes[i]
	}
	if !Verify(p, paths) {
		return Puzzle{}, nil, errors.New("invalid generated herugolf board")
	}
	return p, paths, nil
}

// Try bent routes first, then shorter ones in tighter gaps. With at most
// three perpendicular strokes and decreasing lengths a candidate cannot
// hit itself. Only earlier routes need to be checked here.
func (rng *random) nextRoute(p Puzzle, occupied *[MaxSize][MaxSize]bool) ([][]int, int) {
	dirs := [4]Cell{{-1, 0}, {0, 1}, {1, 0}, {0, -1}}

	n := p.Size
candidate:
	for attempt := 0; attempt < 96; attempt++ {
		choices := p.Level + 1
		if attempt >= 48 {
			choices = 1
		}
		k := 2 + rng.pick(choices)
		strokes := 1 + rng.pick(min(3, k))
		r, c := rng.pick(n), rng.pick(n)
		dir := rng.pick(4)
		if occupied[r][c] {
			continue
		}
		path := [][]int{{r, c}}
		for s := 0; s < strokes; s++ {
			if s > 0 {
				dir = (dir + 1 + 2*rng.pick(2)) % 4
			}
			for range k - s {
				r += dirs[dir].R
				c += dirs[dir].C
				if !p.inside(r, c) || occupied[r][c] {
					continue candidate
				}
			}
			path = append(path, []int{r, c})
		}
		return path, k
	}
	// A one-stroke putt fills a remaining adjacent pair, if any.
	offset := rng.pick(n * n)
	for j := range n * n {
		index := (offset + j) % (n * n)
		r, c := index/n, index%n
		if occupied[r][c] {
			continue
		}
		for _, dir := range dirs {
			y, x := r+dir.R, c+dir.C
			if p.inside(y, x) && !occupied[y][x] {
				return [][]int{{r, c}, {y, x}}, 1
			}
		}
	}
	return nil, 0
}
