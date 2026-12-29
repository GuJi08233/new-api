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

package dosunfuwari

// The client uses the same unsigned arithmetic and shuffle order.
type random uint32

func (rng *random) pick(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

func (rng *random) shuffle(order []int) {
	for i := len(order) - 1; i > 0; i-- {
		j := rng.pick(i + 1)
		order[i], order[j] = order[j], order[i]
	}
}

const free = -2

type layout struct {
	n             int
	labels, balls [maxCells]int
}

func (b *layout) supported(v, ball int) bool {
	u := v - b.n
	if ball == Iron {
		u = v + b.n
	}
	return u < 0 || u >= b.n*b.n || b.labels[u] == -1 || b.balls[u] == ball
}

// Start at a supported cell and find a different, oppositely supported
// endpoint through unclaimed space. Reserving the entire path gives this
// pair a connected region before any remaining cells are distributed.
func (b *layout) pair(start, ball, id, rotation int) bool {
	var queue, prev [maxCells]int
	n := b.n
	dirs := [4]int{-n, 1, n, -1}
	queue[0], prev[start] = start, -1
	end := 1
	for i := 0; i < end; i++ {
		v := queue[i]
		for j := range 4 {
			u := v + dirs[(rotation+j)%4]
			if u < 0 || u >= n*n || (u/n != v/n && u%n != v%n) || b.labels[u] != free || prev[u] != 0 {
				continue
			}
			prev[u] = v + 1
			if b.supported(u, 3-ball) {
				b.balls[start], b.balls[u] = ball, 3-ball
				for ; u >= 0; u = prev[u] - 1 {
					b.labels[u] = id
				}
				return true
			}
			queue[end] = u
			end++
		}
	}
	return false
}

func (b *layout) grow(order []int, rng *random) bool {
	n := b.n
	for {
		left, added := 0, 0
		rng.shuffle(order)
		for _, v := range order {
			if b.labels[v] != free {
				continue
			}
			left++
			dirs := [4]int{-n, 1, n, -1}
			rotation := rng.pick(4)
			for j := range 4 {
				u := v + dirs[(rotation+j)%4]
				if u >= 0 && u < n*n && (u/n == v/n || u%n == v%n) && b.labels[u] >= 0 {
					b.labels[v] = b.labels[u]
					added++
					break
				}
			}
		}
		if left == added {
			return true
		}
		if added == 0 {
			return false
		} // An island without a pair.
	}
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	b := layout{n: n}
	order := make([]int, n*n)
	for attempt := 0; ; attempt++ {
		if attempt == 64 {
			// Bounded constructive fallback. A random interior wall splits
			// each column into two runs of at least two cells.
			for c := range n {
				wall := 2 + rng.pick(n-4)
				for r := range n {
					v := r*n + c
					b.labels[v], b.balls[v] = c, 0
					if r == wall {
						b.labels[v] = -1
					}
					if r > wall {
						b.labels[v] += n
					}
					if r == 0 || r == wall+1 {
						b.balls[v] = Balloon
					}
					if r == n-1 || r == wall-1 {
						b.balls[v] = Iron
					}
				}
			}
			break
		}
		for v := range order {
			order[v], b.labels[v], b.balls[v] = v, free, 0
		}
		rng.shuffle(order)
		for _, v := range order[:n-2+rng.pick(n)] {
			b.labels[v] = -1
		}
		target, count := n+rng.pick(n/2+1), 0
		for count < target {
			rng.shuffle(order)
			ball := 1 + rng.pick(2)
			found := false
			for _, v := range order {
				if b.labels[v] == free && b.supported(v, ball) && b.pair(v, ball, count, rng.pick(4)) {
					found = true
					count++
					break
				}
			}
			if !found {
				break
			}
		}
		if count >= n && b.grow(order, &rng) {
			break
		}
	}
	p := Puzzle{Level: level, Size: n, Walls: make([][]bool, n), Regions: make([][]int, n)}
	grid := make([][]int, n)
	for r := range n {
		p.Walls[r] = make([]bool, n)
		p.Regions[r] = b.labels[r*n : (r+1)*n : (r+1)*n]
		grid[r] = b.balls[r*n : (r+1)*n : (r+1)*n]
		for c := range n {
			p.Walls[r][c] = p.Regions[r][c] == -1
		}
	}
	return p, grid, nil
}
