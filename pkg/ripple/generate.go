package ripple

type random uint32

func (rng *random) pick(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

// Start from one or two horizontal regions per row. Cache all legal
// permutations in lexicographic order (at most 360 rows). Each bit denotes
// a column/value pair, so we can reject a row in one comparison.
type strip struct {
	split  int
	values [MaxSize]int
	bits   uint64
}

func strips(n int, minimum int) []strip {
	var rows []strip
	for k := minimum; k <= MaxRegionSize && k <= n; k++ {
		if n-k != 0 && n-k < minimum {
			continue
		}
		strip{split: k}.extend(n, 0, 0, &rows)
	}
	return rows
}

func (s strip) extend(n, c, used int, rows *[]strip) {
	if c == n {
		*rows = append(*rows, s)
		return
	}
	if c == s.split {
		used = 0
	}
	limit := s.split
	if c >= s.split {
		limit = n - s.split
	}
digits:
	for v := 1; v <= limit; v++ {
		if used&(1<<v) != 0 {
			continue
		}
		for d := 1; d <= v && d <= c; d++ {
			if s.values[c-d] == v {
				continue digits
			}
		}
		next := s
		next.values[c] = v
		next.bits |= 1 << (c*MaxRegionSize + v - 1)
		next.extend(n, c+1, used|1<<v, rows)
	}
}

var options = [MaxSize + 1][]strip{5: strips(5, 2), 6: strips(6, 2), 7: strips(7, 2)}

// A 1+5 opening adds fives to the 6×6 board. All subsequent regions
// have at least two cells, so at most one of its twelve is a singleton.
var opening = strips(6, 1)

type layout struct {
	n, budget int
	rows      [MaxSize]strip
}

func (b *layout) stack(r int, rng *random) bool {
	if r == b.n {
		return true
	}
	b.budget--
	var blocked uint64
	for d := 1; d <= MaxRegionSize && d <= r; d++ {
		for c, v := range b.rows[r-d].values[:b.n] {
			if v >= d {
				blocked |= 1 << (c*MaxRegionSize + v - 1)
			}
		}
	}
	choices := options[b.n]
	if b.n == 6 && r == 0 {
		choices = opening
	}
	start := rng.pick(len(choices))
	for i := range choices {
		s := &choices[(start+i)%len(choices)]
		if s.bits&blocked != 0 {
			continue
		}
		b.rows[r] = *s
		if b.stack(r+1, rng) {
			return true
		}
		if b.budget <= 0 {
			return false
		}
	}
	return false
}

// Index by digit minus one. Use an 8-wide padded grid to prevent row wrap.
type region struct {
	pos  [MaxRegionSize]int
	size int
}

func (a region) connected() bool {
	// Grow a connected prefix by attaching each neighbour to its frontier.
	end := 1
	for i := 0; i < end; i++ {
		for j := end; j < a.size; j++ {
			switch a.pos[i] - a.pos[j] {
			case -8, -1, 1, 8:
				a.pos[end], a.pos[j] = a.pos[j], a.pos[end]
				end++
			}
		}
	}
	return end == a.size
}

// Exchange equal digits across a shared border. Both permutations and
// all ripple distances are invariant. Only keep connected partitions.
func (b *layout) grow(rng *random) [64]int {
	var groups [2 * MaxSize]region
	var owner [64]int
	for r, s := range b.rows[:b.n] {
		for c, v := range s.values[:b.n] {
			id := 2 * r
			if c >= s.split {
				id++
			}
			i := r*8 + c
			owner[i] = id
			groups[id].pos[v-1] = i
			groups[id].size++
		}
	}
	var order [maxCells]int
	for i := range b.n * (b.n - 1) {
		j := rng.pick(i + 1)
		order[i], order[j] = order[j], i
	}
	for _, edge := range order[:b.n*(b.n-1)] {
		i := edge/b.n*8 + edge%b.n
		x, y := owner[i], owner[i+8]
		if x == y {
			continue
		}
		k := min(groups[x].size, groups[y].size)
		limit := (1 << k) - 1
		if groups[x].size == groups[y].size {
			limit >>= 1
		}
		start := rng.pick(limit)
		for j := range min(limit, 5) {
			mask := 1 + (start+j)%limit
			a, other := groups[x], groups[y]
			for v := range k {
				if mask&(1<<v) != 0 {
					a.pos[v], other.pos[v] = other.pos[v], a.pos[v]
				}
			}
			if !a.connected() || !other.connected() {
				continue
			}
			groups[x], groups[y] = a, other
			for v := range k {
				owner[a.pos[v]], owner[other.pos[v]] = x, y
			}
			break
		}
	}
	return owner
}

// Generate returns the public board and a separate witness. The row
// search is bounded. Seed 10 fits the budget for every size, and even
// on fallback the border exchanges and clues use the original stream.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	b := layout{n: n}
	for attempt := range 5 {
		b.budget = 24
		stream := &rng
		if attempt == 4 {
			fallback := random(10)
			stream = &fallback
		}
		if b.stack(0, stream) {
			break
		}
	}
	owner := b.grow(&rng)
	p := Puzzle{Level: level, Size: n, Regions: make([][]int, n), Clues: make([][]int, n)}
	solution := make([][]int, n)
	var ids, left [2 * MaxSize]int
	var order [maxCells]int
	mode, count := rng.pick(8), 0
	for r := range n {
		p.Regions[r], p.Clues[r], solution[r] = make([]int, n), make([]int, n), make([]int, n)
		for c := range n {
			y, x := r, c
			if mode&1 != 0 {
				y = n - 1 - y
			}
			if mode&2 != 0 {
				x = n - 1 - x
			}
			if mode&4 != 0 {
				y, x = x, y
			}
			key := owner[y*8+x]
			if ids[key] == 0 {
				count++
				ids[key] = count
			}
			id := ids[key] - 1
			p.Regions[r][c] = id
			left[id]++
			solution[r][c] = b.rows[y].values[x]
			i := r*n + c
			j := rng.pick(i + 1)
			order[i], order[j] = order[j], i
		}
	}
	// 36%, 31%, 27%. Always leave something to deduce in every region.
	// Reserve the last few clues for the region closest to completion.
	// When the remaining budget equals its blanks minus one, spending
	// it there guarantees a direct first move.
	starter := 0
	for id := range count {
		if left[id] < left[starter] {
			starter = id
		}
	}
	remaining := 2*n - 1
	for _, i := range order[:n*n] {
		r, c := i/n, i%n
		id := p.Regions[r][c]
		if left[id] == 1 || (remaining == left[starter]-1 && id != starter) {
			continue
		}
		left[id]--
		if left[id] < left[starter] {
			starter = id
		}
		p.Clues[r][c] = solution[r][c]
		remaining--
		if remaining == 0 {
			break
		}
	}
	return p, solution, nil
}
