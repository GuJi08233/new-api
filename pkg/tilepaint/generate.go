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

package tilepaint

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

// Start with a bent tile at a random location, then make a maximal matching
// of the remaining cells. Absorb isolated cells before merging small tiles.
// Every merge follows a shared edge, so no connectivity repair is needed.
func (rng *random) partition(n, target int) ([][]int, int, int) {
	var edges [][2]int
	labels := make([]int, n*n)
	sizes := make([]int, n*n)
	for i := range labels {
		labels[i], sizes[i] = i, 1
		if i%n > 0 {
			edges = append(edges, [2]int{i - 1, i})
		}
		if i >= n {
			edges = append(edges, [2]int{i - n, i})
		}
	}
	// Point the horizontal arm inward if the L could otherwise
	// isolate a single corner cell.
	bend := rng.pick(n * n)
	dx, dy := 1, n
	if bend%n == n-1 || (bend%n > 0 && rng.pick(2) == 1) {
		dx = -1
	}
	if bend/n == n-1 || (bend/n > 0 && rng.pick(2) == 1) {
		dy = -n
	}
	if (bend%n == 1 || bend%n == n-2) && (bend/n == 1 || bend/n == n-2) {
		if bend%n == 1 {
			dx = 1
		} else {
			dx = -1
		}
	}
	labels[bend+dx], labels[bend+dy] = bend, bend
	sizes[bend] = 3
	count := n*n - 2
	order := make([]int, len(edges))
	for i := range order {
		order[i] = i
	}
	rng.shuffle(order)
	for pass := range 4 {
		if pass == 2 {
			rng.shuffle(order)
		}
		for _, i := range order {
			u, v := edges[i][0], edges[i][1]
			a, b := labels[u], labels[v]
			if a == b || a == bend || b == bend {
				continue
			}
			if pass == 0 && (sizes[a] != 1 || sizes[b] != 1) {
				continue
			}
			if pass == 1 && sizes[a] > 1 && sizes[b] > 1 {
				continue
			}
			if pass >= 2 && (count <= target || pass == 2 && sizes[a]+sizes[b] > 5) {
				continue
			}
			for j, id := range labels {
				if id == b {
					labels[j] = a
				}
			}
			sizes[a] += sizes[b]
			count--
		}
	}
	var ids [maxCells]int
	k := 0
	for i, label := range labels {
		if ids[label] == 0 {
			k++
			ids[label] = k
		}
		labels[i] = ids[label] - 1
	}
	rows := make([][]int, n)
	for r := range rows {
		rows[r] = labels[r*n : (r+1)*n : (r+1)*n]
	}
	return rows, k, labels[bend]
}

// A tile contributes its full intersection with each line, or nothing.
// Track the sum still required and the capacity of all unassigned tiles.
// Stop at the second solution. Only generation uses this search.
type lineSums [2 * MaxSize]int

type constraints struct {
	weights   []lineSums
	remaining []lineSums
}

func newConstraints(regions [][]int, k int) constraints {
	s := constraints{weights: make([]lineSums, k), remaining: make([]lineSums, k+1)}
	n := len(regions)
	for r, row := range regions {
		for c, id := range row {
			s.weights[id][r]++
			s.weights[id][n+c]++
		}
	}
	for id := k - 1; id >= 0; id-- {
		for i, w := range s.weights[id] {
			s.remaining[id][i] = s.remaining[id+1][i] + w
		}
	}
	return s
}

func (s constraints) solutions(id int, need lineSums, limit int) int {
	if id == len(s.weights) {
		return 1
	}
	total := 0
colors:
	for black := range 2 {
		next := need
		for i, w := range s.weights[id] {
			if w == 0 || need[i] < 0 {
				continue
			}
			next[i] -= black * w
			if next[i] < 0 || next[i] > s.remaining[id+1][i] {
				continue colors
			}
		}
		total += s.solutions(id+1, next, limit-total)
		if total == limit {
			break
		}
	}
	return total
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	regions, k, bend := rng.partition(n, [...]int{8, 10, 17}[level-1])
	s := newConstraints(regions, k)
	order := make([]int, k)
	for i := range order {
		order[i] = i
	}
	black := make([]int, k)
	var clues lineSums
	const attempts = 8
	for attempt := range attempts + 1 {
		clear(black)
		if attempt < attempts {
			rng.shuffle(order)
			for _, id := range order[:(k+rng.pick(2))/2] {
				black[id] = 1
			}
		} else {
			// The reserved L has a unique projection onto its two rows and
			// columns. Its three black cells are a bounded, unique fallback.
			black[bend] = 1
		}
		clues = lineSums{}
		for id, w := range s.weights {
			for i, v := range w {
				clues[i] += black[id] * v
			}
		}
		if s.solutions(0, clues, 2) == 1 {
			break
		}
	}
	// Remove clues only while the remaining ones determine the whole grid.
	lines := make([]int, 2*n)
	for i := range lines {
		lines[i] = i
	}
	rng.shuffle(lines)
	left := [...]int{0, 2, 5}[level-1]
	for _, i := range lines {
		if left == 0 {
			break
		}
		old := clues[i]
		clues[i] = -1
		if s.solutions(0, clues, 2) == 1 {
			left--
		} else {
			clues[i] = old
		}
	}
	p := Puzzle{Level: level, Size: n, Regions: regions, RowClues: clues[:n:n], ColClues: clues[n : 2*n : 2*n]}
	grid := make([][]int, n)
	for r, row := range regions {
		grid[r] = make([]int, n)
		for c, id := range row {
			grid[r][c] = black[id]
		}
	}
	return p, grid, nil
}
