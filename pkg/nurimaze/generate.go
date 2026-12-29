package nurimaze

import "errors"

type random uint32

func (r *random) next(limit int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(limit) >> 32)
}

type maze struct {
	n      int
	white  [MaxSize * MaxSize]bool
	degree [MaxSize * MaxSize]int // number of white neighbors, even for a wall
}

func (m *maze) paint(i int, white bool) {
	m.white[i] = white
	delta := -1
	if white {
		delta = 1
	}
	for _, j := range neighbors[m.n][i] {
		m.degree[j] += delta
	}
}

// Each DFS extension touches the existing tree exactly once. No later
// extension can make a rejected cell eligible again during backtracking.
func (m *maze) grow(rng *random) {
	var stack [MaxSize * MaxSize]int
	stack[0] = rng.next(m.n * m.n)
	m.paint(stack[0], true)
	for depth := 0; depth >= 0; {
		var choices [4]int
		count := 0
		for _, j := range neighbors[m.n][stack[depth]] {
			if !m.white[j] && m.degree[j] == 1 {
				choices[count] = j
				count++
			}
		}
		if count == 0 {
			depth--
			continue
		}
		depth++
		stack[depth] = choices[rng.next(count)]
		m.paint(stack[depth], true)
	}
}

// At a solid block's corner, trade an adjacent leaf for that corner when
// possible. Recheck the whole board because a removed leaf can open a block
// behind the scan. Discard the attempt if any solid block remains.
func (m *maze) repair() bool {
	n := m.n
	for pass := 0; pass < 2; pass++ {
		for i := n + 1; i < n*n; i++ {
			if i%n == 0 || m.white[i] || m.white[i-1] || m.white[i-n] || m.white[i-n-1] {
				continue
			}
			if pass == 1 {
				return false
			}
			fixed := false
			for _, corner := range [4]int{i, i - 1, i - n, i - n - 1} {
				if m.degree[corner] == 2 {
					for _, j := range neighbors[n][corner] {
						if m.white[j] && m.degree[j] == 1 {
							m.paint(j, false)
							break
						}
					}
				}
				if m.degree[corner] == 1 {
					m.paint(corner, true)
					fixed = true
					break
				}
			}
			if !fixed {
				return false
			}
		}
	}
	return true
}

// A tree needs only a parent check in BFS. The last vertex is farthest.
func (m *maze) farthest(start int, parent []int) int {
	var queue [MaxSize * MaxSize]int
	queue[0], parent[start] = start, -1
	tail := 1
	for head := 0; head < tail; head++ {
		i := queue[head]
		for _, j := range neighbors[m.n][i] {
			if m.white[j] && j != parent[i] {
				queue[tail], parent[j] = j, i
				tail++
			}
		}
	}
	return queue[tail-1]
}

func (m *maze) clues(level int, rng *random, symbols []string) bool {
	n := m.n
	var parent, path, leaves [MaxSize * MaxSize]int
	count := 0
	for i := range n * n {
		symbols[i] = "."
		if m.white[i] && m.degree[i] == 1 {
			leaves[count] = i
			count++
		}
	}
	if count < level+2 {
		return false
	}
	start := m.farthest(leaves[0], parent[:])
	goal := m.farthest(start, parent[:])
	length, turns := 0, 0
	for i := goal; i != -1; i = parent[i] {
		if length >= 2 && path[length-2]-path[length-1] != path[length-1]-i {
			turns++
		}
		path[length] = i
		length++
	}
	if length < 2*n || turns < n/2 {
		return false
	}
	symbols[start], symbols[goal] = "S", "G"
	// Sample a pearl in each band of the interior of the diameter.
	for k := range level + 1 {
		lo, hi := k*(length-2)/(level+1), (k+1)*(length-2)/(level+1)
		symbols[path[1+lo+rng.next(hi-lo)]] = "O"
	}
	for placed := 0; placed < level; {
		k := rng.next(count)
		i := leaves[k]
		count--
		leaves[k] = leaves[count]
		if symbols[i] == "." {
			symbols[i] = "T"
			placed++
		}
	}
	return true
}

func (m *maze) partition(level int, rng *random, regions, grid []int) {
	n := m.n
	var order [MaxSize * MaxSize]int
	for i := range n * n {
		order[i], regions[i] = i, -1
		if !m.white[i] {
			grid[i] = Black
		}
	}
	for i := n*n - 1; i > 0; i-- {
		j := rng.next(i + 1)
		order[i], order[j] = order[j], order[i]
	}
	id := 0
	for _, i := range order[:n*n] {
		if regions[i] >= 0 {
			continue
		}
		regions[i] = id
		target := 2
		if level > 1 {
			target += rng.next(2)
		}
		if rng.next(6) == 0 {
			target = 1
		}
		cells := [3]int{i}
		for size := 1; size < target; size++ {
			var choices [8]int
			count := 0
			for _, cell := range cells[:size] {
				for _, j := range neighbors[n][cell] {
					if regions[j] < 0 && grid[j] == grid[i] {
						choices[count] = j
						count++
					}
				}
			}
			if count == 0 {
				break
			}
			cells[size] = choices[rng.next(count)]
			regions[cells[size]] = id
		}
		id++
	}
}

func matrix[T any](flat []T, n int) [][]T {
	rows := make([][]T, n)
	for r := range n {
		rows[r] = flat[r*n : (r+1)*n : (r+1)*n]
	}
	return rows
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	symbols := make([]string, n*n)
	for attempt := 0; attempt < 128; attempt++ {
		// Bound retries with the tested seed-zero stream for this size.
		if attempt == 64 {
			rng = 0
		}
		m := maze{n: n}
		m.grow(&rng)
		if !m.repair() || !m.clues(level, &rng, symbols) {
			continue
		}
		regions, grid := make([]int, n*n), make([]int, n*n)
		m.partition(level, &rng, regions, grid)
		p := Puzzle{level, n, matrix(regions, n), matrix(symbols, n)}
		return p, matrix(grid, n), nil
	}
	return Puzzle{}, nil, errors.New("could not generate a nurimaze board")
}
