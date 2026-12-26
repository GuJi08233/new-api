package shimaguni

type random uint32

// The high word of this product is exact in JavaScript too.
func (rng *random) draw(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

const padded = (MaxSize + 2) * (MaxSize + 2)
const maxCountries = 21

// Zero is a sentinel around the board. Convert the one-based labels to
// public IDs only when exporting the two matrices.
type layout struct {
	region, land [padded]int
	area, size   [maxCountries + 1]int
	count        int
}

// Start with shuffled bands of 2x2 and 2x3 blocks. A border cell may
// change hands only if its old neighbours can still reach one another
// around the cell's corners. This local test preserves connectivity.
func (b *layout) partition(n int, rng *random) {
	stride := n + 2
	steps := [...]int{-stride, 1, stride, -1}
	transpose := rng.draw(2) == 1
	wide := (n/2)*(n/2) - [...]int{8, 14, 21}[n/2-3]
	for y := 1; y <= n; y += 2 {
		extra := 0
		if rng.draw((n-y+1)/2) < wide {
			extra = 2
			wide--
		}
		for x := 1; x <= n; {
			width := 2
			if rng.draw((n-x+1-extra)/2) < extra {
				width++
				extra--
			}
			b.count++
			b.area[b.count] = width * 2
			for r := y; r < y+2; r++ {
				for c := x; c < x+width; c++ {
					i := r*stride + c
					if transpose {
						i = c*stride + r
					}
					b.region[i] = b.count
				}
			}
			x += width
		}
	}
	for range 2 * n * n {
		i := (rng.draw(n)+1)*stride + rng.draw(n) + 1
		from, to := b.region[i], b.region[i+steps[rng.draw(4)]]
		if to == 0 || from == to || b.area[from] <= 3 || b.area[to] >= 6 {
			continue
		}
		links := 0
		for j, d := range steps {
			if b.region[i+d] != from {
				continue
			}
			links++
			next := steps[(j+1)%4]
			if b.region[i+next] == from && b.region[i+d+next] == from {
				links--
			}
		}
		if links == 1 {
			b.region[i] = to
			b.area[from]--
			b.area[to]++
		}
	}
}

// Every prefix of a BFS is a connected island. For each prefix record
// which island sizes already touch it across a border. Try the preferred
// size, then the remaining prefixes cyclically, then a different start.
func (b *layout) grow(n int, rng *random) bool {
	stride := n + 2
	steps := [...]int{-stride, 1, stride, -1}
	var cells [maxCountries + 1][6]int
	var used [maxCountries + 1]int
	for i, id := range b.region {
		if id != 0 {
			cells[id][used[id]] = i
			used[id]++
		}
	}
	var visited [padded]int
	var queue, blocked [6]int
	distinct, contacts := 0, 0
	var seen [6]bool
	for id := 1; id <= b.count; id++ {
		area := b.area[id]
		start := rng.draw(area)
		for attempt := 0; attempt < area; attempt++ {
			tag := id*6 + attempt
			queue[0] = cells[id][(start+attempt)%area]
			visited[queue[0]] = tag
			tail, mask := 1, 0
			rotation := rng.draw(4)
			for j := 0; j < area-1; j++ {
				for k := range 4 {
					i := queue[j] + steps[(rotation+k)%4]
					if b.land[i] != 0 {
						mask |= 1 << b.land[i]
					}
					if b.region[i] == id && visited[i] != tag {
						queue[tail] = i
						tail++
						visited[i] = tag
					}
				}
				blocked[j+1] = mask
			}
			preferred := rng.draw(area - 1)
			for j := 0; j < area-1; j++ {
				size := 1 + (preferred+j)%(area-1)
				if blocked[size]&(1<<size) != 0 {
					continue
				}
				for _, i := range queue[:size] {
					b.land[i] = size
				}
				b.size[id] = size
				if blocked[size] != 0 {
					contacts++
				}
				if !seen[size] {
					distinct++
					seen[size] = true
				}
				break
			}
			if b.size[id] != 0 {
				break
			}
		}
		if b.size[id] == 0 {
			return false
		}
	}
	return distinct >= 3 && contacts >= 2
}

func square(n int) [][]int {
	rows := make([][]int, n)
	cells := make([]int, n*n)
	for i := range rows {
		rows[i] = cells[i*n : (i+1)*n : (i+1)*n]
	}
	return rows
}

// Generate returns one witness for testing. Only the puzzle is persisted.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	var b layout
	for attempt := 0; ; attempt++ {
		// A known first-pass seed bounds retries on a crowded layout.
		if attempt == 16 {
			rng = 0
		}
		b = layout{}
		b.partition(n, &rng)
		if b.grow(n, &rng) {
			break
		}
	}
	clues := make([]int, b.count)
	copy(clues, b.size[1:])
	var order [maxCountries]int
	for id := range clues {
		j := rng.draw(id + 1)
		order[id] = order[j]
		order[j] = id
	}
	for _, id := range order[:b.count*3/10] {
		clues[id] = NoClue
	}
	regions, grid := square(n), square(n)
	for r, row := range regions {
		for c := range row {
			i := (r+1)*(n+2) + c + 1
			row[c] = b.region[i] - 1
			if b.land[i] != 0 {
				grid[r][c] = Black
			}
		}
	}
	return Puzzle{level, n, regions, clues}, grid, nil
}
