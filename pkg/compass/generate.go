package compass

import "errors"

var ErrLevel = errors.New("invalid compass level")

type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

type region struct {
	cells                           [MaxSize * MaxSize]int
	count, top, bottom, left, right int
}

func (b *region) add(cell, n int) {
	r, c := cell/n, cell%n
	b.cells[b.count] = cell
	b.count++
	b.top, b.bottom = min(b.top, r), max(b.bottom, r)
	b.left, b.right = min(b.left, c), max(b.right, c)
}

// Each random seed gets a perpendicular first step on both axes in its
// own 2x2 tile. This guarantees at least three cells even if surrounded.
// Then draw uniformly from the exposed edges, discarding stale edges.
func (rng *random) grow(n int, regions []region, grid []int) {
	for i := range grid {
		grid[i] = -1
	}
	half := n / 2
	var tiles [MaxSize * MaxSize / 4]int
	for i := range half * half {
		tiles[i] = i
	}
	for id := range regions {
		left := half*half - id
		j := rng.pick(left)
		tile := tiles[j]
		tiles[j] = tiles[left-1]
		top := 2*(tile/half)*n + 2*(tile%half)
		corner := rng.pick(4)
		regions[id] = region{top: n, left: n}
		for _, pos := range []int{corner, corner ^ 1, corner ^ 2} {
			cell := top + (pos/2)*n + pos%2
			grid[cell] = id
			regions[id].add(cell, n)
		}
	}
	type edge struct{ cell, id int }
	var frontier [4 * MaxSize * MaxSize]edge
	length := 0
	expose := func(cell, id int) {
		for _, next := range [4]int{cell - n, cell + n, cell - 1, cell + 1} {
			if next < 0 || next >= len(grid) || grid[next] != -1 || next%n-cell%n > 1 || cell%n-next%n > 1 {
				continue
			}
			frontier[length] = edge{next, id}
			length++
		}
	}
	for cell, id := range grid {
		if id >= 0 {
			expose(cell, id)
		}
	}
	for length > 0 {
		i := rng.pick(length)
		e := frontier[i]
		length--
		frontier[i] = frontier[length]
		if grid[e.cell] != -1 {
			continue
		}
		grid[e.cell] = e.id
		regions[e.id].add(e.cell, n)
		expose(e.cell, e.id)
	}
}

// Rotate the clue budget across regions. Reveal four directions at an
// extreme cell on one compass (including a zero). Prefer interior anchors
// elsewhere, and hide zeroes first when the budget is smaller.
func (rng *random) clue(b *region, n, rank, k int) Compass {
	offset := rng.pick(b.count)
	best, anchor := -1, 0
	for j := range b.count {
		cell := b.cells[(j+offset)%b.count]
		r, c := cell/n, cell%n
		score := 0
		if r > b.top && r < b.bottom {
			score++
		}
		if c > b.left && c < b.right {
			score++
		}
		if rank == 0 && r == b.top {
			score = 3
		}
		if score > best {
			best, anchor = score, cell
		}
	}
	r, c := anchor/n, anchor%n
	var counts [4]int
	for _, cell := range b.cells[:b.count] {
		y, x := cell/n, cell%n
		if y < r {
			counts[0]++
		}
		if y > r {
			counts[1]++
		}
		if x > c {
			counts[2]++
		}
		if x < c {
			counts[3]++
		}
	}
	hidden := 1
	if rank < k/4 {
		hidden = 0
	} else if rank >= k-k/4 {
		hidden = 2
	}
	for range hidden {
		start := rng.pick(4)
		hide := -1
		for j := range 4 {
			i := (start + j) % 4
			if counts[i] == 0 {
				hide = i
				break
			}
			if hide < 0 && counts[i] > 0 {
				hide = i
			}
		}
		counts[hide] = -1
	}
	return Compass{r, c, counts[0], counts[1], counts[2], counts[3]}
}

// Generate returns a public puzzle and a separate witness. Keep random
// draws and traversal order in sync with Games/compass/engine.js.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	rng.pick(1) // Mix adjacent seeds before choosing the number of regions.
	bounds := limits[level-1]
	k := bounds[0] + rng.pick(bounds[1]-bounds[0]+1)
	var regions [MaxCompasses]region
	cells := make([]int, n*n)
	for attempt := 0; attempt < 32; attempt++ {
		rng.grow(n, regions[:k], cells)
		irregular := 0
		for i := range k {
			b := &regions[i]
			if (b.bottom-b.top+1)*(b.right-b.left+1) > b.count {
				irregular++
			}
		}
		if irregular*2 >= k {
			break
		}
	}
	p := Puzzle{level, n, make([]Compass, k)}
	offset := rng.pick(k)
	for i := range k {
		p.Compasses[i] = rng.clue(&regions[i], n, (offset+i)%k, k)
	}
	grid := make([][]int, n)
	for r := range n {
		grid[r] = cells[r*n : (r+1)*n : (r+1)*n]
	}
	return p, grid, nil
}
