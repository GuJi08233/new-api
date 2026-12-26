package norinori

// MaxRegionSize bounds the area of regions in an issued game.
const MaxRegionSize = 7

type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

type layout struct {
	n, count, horizontal int
	ink, blocked         [maxCells]bool
	owner                [maxCells]int // zero until claimed
	area                 [maxCells/2 + 1]int
}

func (b *layout) claim(i, id int) {
	b.owner[i] = id
	b.area[id]++
}

func (b *layout) domino(a, z int) {
	n := b.n
	if a/n == z/n {
		b.horizontal++
	}
	for _, i := range [2]int{a, z} {
		b.ink[i], b.blocked[i] = true, true
		if i >= n {
			b.blocked[i-n] = true
		}
		if i+n < n*n {
			b.blocked[i+n] = true
		}
		if i%n > 0 {
			b.blocked[i-1] = true
		}
		if i%n < n-1 {
			b.blocked[i+1] = true
		}
	}
}

// Cut the perimeter of a small rectangle at two separated dominoes.
// Each of the resulting arcs connects one end of each domino, so both
// are guaranteed to cross a wall. A 3x3 ring can turn a corner too.
func (b *layout) cross(i, shape int, rng *random) {
	n := b.n
	// The low and high bits select an extra column and row respectively.
	width, height := 2+shape%2, 2+shape/2
	if i%n+width > n || i/n+height > n {
		return
	}
	var ring [8]int
	length, split := 6, 3
	switch shape {
	case 1:
		ring = [8]int{i + n, i, i + 1, i + 2, i + 2 + n, i + 1 + n}
	case 2:
		ring = [8]int{i, i + 1, i + 1 + n, i + 1 + 2*n, i + 2*n, i + n}
	case 3:
		path := [8]int{i, i + 1, i + 2, i + 2 + n, i + 2 + 2*n, i + 1 + 2*n, i + 2*n, i + n}
		length, split = 8, 3+rng.pick(3)
		start := rng.pick(8)
		for k := range ring {
			ring[k] = path[(start+k)%8]
		}
	}
	for _, cell := range ring[:length] {
		if b.owner[cell] != 0 {
			return
		}
	}
	a, z, c, d := ring[0], ring[1], ring[split], ring[split+1]
	if b.blocked[a] || b.blocked[z] || b.blocked[c] || b.blocked[d] {
		return
	}
	b.domino(a, z)
	b.domino(c, d)
	for k, cell := range ring[:length] {
		id := b.count + 1
		if k > 0 && k <= split {
			id++
		}
		b.claim(cell, id)
	}
	b.count += 2
}

func (b *layout) grow(rng *random) bool {
	n := b.n
	var order [maxCells]int
	for i := range n * n {
		j := rng.pick(i + 1)
		order[i], order[j] = order[j], i
	}
	for _, i := range order[:n*n] {
		if b.count >= n*n/9 {
			break
		}
		b.cross(i, 1+rng.pick(3), rng)
	}
	crossed := b.count
	// Complete a maximal packing in shuffled order.
	for _, i := range order[:n*n] {
		if b.blocked[i] || b.owner[i] != 0 {
			continue
		}
		j := i + 1
		right := i%n < n-1 && !b.blocked[j] && b.owner[j] == 0
		down := i+n < n*n && !b.blocked[i+n] && b.owner[i+n] == 0
		if !right && !down {
			continue
		}
		if down && (!right || rng.pick(2) == 1) {
			j = i + n
		}
		b.domino(i, j)
		b.count++
		b.claim(i, b.count)
		b.claim(j, b.count)
	}
	// Require both orientations, at least a third of cells shaded, and
	// at least two fifths of dominoes crossing boundaries.
	if b.horizontal == 0 || b.horizontal == b.count || b.count*6 < n*n || crossed*5 < b.count*2 {
		return false
	}
	// Grow from all cores, preferring smaller neighbours. Repeat only
	// for cells that had no reachable frontier on the previous pass.
	left := n * n
	for left > 0 {
		pending := 0
		for _, i := range order[:left] {
			if b.owner[i] != 0 {
				continue
			}
			best := 0
			for _, j := range [4]int{i - n, i + n, i - 1, i + 1} {
				if j < 0 || j >= n*n || (j == i-1 && i%n == 0) || (j == i+1 && i%n == n-1) {
					continue
				}
				id := b.owner[j]
				if id != 0 && b.area[id] < MaxRegionSize && (best == 0 || b.area[id] < b.area[best]) {
					best = id
				}
			}
			if best != 0 {
				b.claim(i, best)
			} else {
				order[pending] = i
				pending++
			}
		}
		if pending == left {
			return false
		}
		left = pending
	}
	return true
}

// Generate returns a public partition and a separate witness for tests.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	var b layout
	// Cap retries for a crowded layout. Seed zero fits in one pass on
	// each size and is included in the cross-language fixtures.
	for attempt := 0; attempt <= 16; attempt++ {
		if attempt == 16 {
			rng = 0
		}
		b = layout{n: n}
		if b.grow(&rng) {
			break
		}
	}
	// Canonical row-major IDs conceal which cores were placed together.
	var ids [maxCells/2 + 1]int
	next := 0
	regions, solution := make([][]int, n), make([][]int, n)
	for r := range n {
		regions[r], solution[r] = make([]int, n), make([]int, n)
		for c := range n {
			i := r*n + c
			id := b.owner[i]
			if ids[id] == 0 {
				next++
				ids[id] = next
			}
			regions[r][c] = ids[id] - 1
			if b.ink[i] {
				solution[r][c] = 1
			}
		}
	}
	return Puzzle{level, n, regions}, solution, nil
}
