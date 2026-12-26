package stitches

import "errors"

type random uint32

// Identical to the JS Math.imul step followed by unsigned scaling.
func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

const (
	maxCells   = MaxSize * MaxSize
	maxPatches = 11
)

// Start at non-touching cells, then expand one distance layer at a time.
// Shuffling each frontier randomizes ties without splitting a patch.
func (rng *random) grow(n, patches int) []int {
	var order, queue [maxCells]int
	cells := make([]int, n*n)
	for i := range cells {
		order[i] = i
		cells[i] = -1
	}
	tail := 0
	for left := n * n; left > 0 && tail < patches; left-- {
		k := rng.pick(left)
		i := order[k]
		order[k] = order[left-1]
		if i >= n && cells[i-n] >= 0 || i+n < n*n && cells[i+n] >= 0 ||
			i%n > 0 && cells[i-1] >= 0 || i%n < n-1 && cells[i+1] >= 0 {
			continue
		}
		queue[tail], cells[i] = i, tail
		tail++
	}
	if tail < patches {
		return nil
	}
	for head := 0; head < tail; {
		end := tail
		for ; head < end; head++ {
			k := head + rng.pick(end-head)
			queue[head], queue[k] = queue[k], queue[head]
			i := queue[head]
			for _, j := range [4]int{i - n, i + n, i - 1, i + 1} {
				if j < 0 || j >= n*n || cells[j] >= 0 || (j/n != i/n && j%n != i%n) {
					continue
				}
				cells[j], queue[tail] = cells[i], j
				tail++
			}
		}
	}
	return cells
}

// Group boundary segments by unordered patch pair, in encounter order.
// Give short seams first choice, bounding the number of backtracks
// before retrying with a new partition.
func (rng *random) match(n, patches int, cells []int) Answer {
	var index [maxPatches * maxPatches]int
	// Contracting each patch leaves a simple planar graph (at most 3V-6 edges).
	var seams [3*maxPatches - 6][][2]int
	count := 0
	for i, u := range cells {
		for _, j := range [2]int{i + 1, i + n} {
			if j >= n*n || j == i+1 && j%n == 0 {
				continue
			}
			v := cells[j]
			if u == v {
				continue
			}
			key := min(u, v)*patches + max(u, v)
			if index[key] == 0 {
				count++
				index[key] = count
			}
			s := index[key] - 1
			seams[s] = append(seams[s], [2]int{i, j})
		}
	}
	if count*5 < n*n {
		return nil
	}
	// Stable insertion sort preserves the same tie order in both engines.
	for i := 1; i < count; i++ {
		for k := i; k > 0 && len(seams[k]) < len(seams[k-1]); k-- {
			seams[k], seams[k-1] = seams[k-1], seams[k]
		}
	}
	if len(seams[count/2]) < 2 {
		return nil
	}
	var used [maxCells]bool
	answer := make(Answer, count)
	budget := count * 3
	var assign func(int, int) bool
	assign = func(s, horizontal int) bool {
		if s == count {
			return horizontal >= 2 && count-horizontal >= 2
		}
		if budget == 0 {
			return false
		}
		budget--
		edges := seams[s]
		start := rng.pick(len(edges))
		for offset := range edges {
			edge := edges[(start+offset)%len(edges)]
			i, j := edge[0], edge[1]
			if used[i] || used[j] {
				continue
			}
			used[i], used[j] = true, true
			next := horizontal
			if j == i+1 {
				next++
			}
			answer[s] = [4]int{i / n, i % n, j / n, j % n}
			if assign(s+1, next) {
				return true
			}
			used[i], used[j] = false, false
		}
		return false
	}
	if !assign(0, 0) {
		return nil
	}
	return answer
}

func Generate(level int, seed uint32) (Puzzle, Answer, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	for attempt := 0; attempt <= 48; attempt++ {
		// Bound retries with a seed whose first partition works at every level.
		if attempt == 48 {
			rng = 9
		}
		patches := [...]int{4, 7, 10}[level-1] + rng.pick(2)
		cells := rng.grow(n, patches)
		if cells == nil {
			continue
		}
		a := rng.match(n, patches, cells)
		if a == nil {
			continue
		}
		p := Puzzle{
			Level: level, Size: n, Regions: make([][]int, n),
			RowCounts: make([]int, n), ColCounts: make([]int, n),
		}
		for r := range n {
			p.Regions[r] = cells[r*n : (r+1)*n : (r+1)*n]
		}
		for _, e := range a {
			p.RowCounts[e[0]]++
			p.RowCounts[e[2]]++
			p.ColCounts[e[1]]++
			p.ColCounts[e[3]]++
		}
		return p, a, nil
	}
	return Puzzle{}, nil, errors.New("stitches: no eligible partition")
}
