package chocona

// Use the high word of the scaled unsigned LCG in both languages.
type random uint32

func (r *random) next(n int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

func (r *random) shuffle(order []int) {
	for i := len(order) - 1; i > 0; i-- {
		j := r.next(i + 1)
		order[i], order[j] = order[j], order[i]
	}
}

const padded = (MaxSize + 2) * (MaxSize + 2)

type board struct {
	n, stride int
	steps     [4]int
	order     []int
	black     [padded]int
	owner     [padded]int
}

// Reserve a one-cell orthogonal moat around each piece. Try long or
// chunky pieces first at each shuffled anchor, then fill smaller gaps.
func (b *board) rectangles(rng *random) bool {
	shapes := [...][2]int{{2, 2}, {2, 3}, {3, 2}, {1, 2}, {2, 1}, {1, 3}, {3, 1}}
	var blocked [padded]bool
	target := b.n * b.n * (36 + rng.next(16)) / 100
	total, pieces, bars := 0, 0, 0
	for _, i := range b.order {
		if blocked[i] {
			continue
		}
		r, c := i/b.stride, i%b.stride
		offset := rng.next(len(shapes))
		for k := 0; k <= len(shapes); k++ {
			h, w := 1, 1
			if k < len(shapes) {
				shape := shapes[(offset+k)%len(shapes)]
				h, w = shape[0], shape[1]
			}
			if pieces == 0 && (h < 2 || w < 2) || r+h > b.n+1 || c+w > b.n+1 || total+h*w > target {
				continue
			}
			fits := true
			for y := range h {
				for x := range w {
					if blocked[i+y*b.stride+x] {
						fits = false
					}
				}
			}
			if !fits {
				continue
			}
			for y := range h {
				for x := range w {
					j := i + y*b.stride + x
					b.black[j], blocked[j] = Black, true
					for _, step := range b.steps {
						blocked[j+step] = true
					}
				}
			}
			total += h * w
			pieces++
			if min(h, w) == 1 && max(h, w) > 1 {
				bars++
			}
			break
		}
		if total == target {
			break
		}
	}
	return pieces >= 4 && bars > 0 && total*10 >= 3*b.n*b.n
}

// Grow polyominoes along random frontier edges. Edges crossing a chocolate
// boundary get a second ticket. Isolated cells join the smallest neighbor
// with spare capacity. Start with a white pair to make zero clues possible.
func (b *board) regions(rng *random) []int {
	for _, i := range b.order {
		b.owner[i] = -1
	}
	var sizes, counts [MaxSize * MaxSize]int
	num := 0
	for _, i := range b.order {
		if b.black[i] != White {
			continue
		}
		for _, step := range b.steps {
			j := i + step
			if b.owner[j] < 0 && b.black[j] == White {
				b.owner[i], b.owner[j] = 1, 1
				sizes[0], num = 2, 1
				break
			}
		}
		if num > 0 {
			break
		}
	}
	if num == 0 {
		return nil
	}
	for _, i := range b.order {
		if b.owner[i] >= 0 {
			continue
		}
		want := 3 + rng.next(3)
		var frontier [5 * 4 * 2]int
		length := 0
		j := i
		for {
			b.owner[j] = num + 1
			sizes[num]++
			counts[num] += b.black[j]
			if sizes[num] == want {
				break
			}
			for _, step := range b.steps {
				q := j + step
				if b.owner[q] >= 0 {
					continue
				}
				frontier[length] = q
				length++
				if b.black[q] != b.black[j] {
					frontier[length] = q
					length++
				}
			}
			for length > 0 {
				k := rng.next(length)
				length--
				j, frontier[k] = frontier[k], frontier[length]
				if b.owner[j] < 0 {
					break
				}
			}
			if b.owner[j] >= 0 {
				break
			}
		}
		if sizes[num] > 1 {
			num++
			continue
		}
		best := -1
		for _, step := range b.steps {
			id := b.owner[i+step] - 1
			if id >= 0 && sizes[id] < 6 && (best < 0 || sizes[id] < sizes[best]) {
				best = id
			}
		}
		if best < 0 {
			return nil
		}
		b.owner[i] = best + 1
		sizes[best]++
		counts[best] += b.black[i]
		sizes[num], counts[num] = 0, 0
	}
	// Keep about three quarters of the labels, including a zero, several
	// mixed regions and at least one count greater than one.
	ids := make([]int, num)
	for id := range ids {
		ids[id] = id
	}
	rng.shuffle(ids)
	hide := max((num*15+99)/100, (num*(20+rng.next(11))+50)/100)
	zeros, mixed, multi := 0, 0, 0
	for _, id := range ids {
		if counts[id] == 0 {
			zeros++
		}
	}
	for _, id := range ids {
		if hide > 0 && zeros > 3 && counts[id] == 0 {
			counts[id] = NoClue
			zeros--
			hide--
		}
	}
	for _, id := range ids {
		k := counts[id]
		if k == NoClue {
			continue
		}
		if hide > 0 && (k > 0 || zeros > 1) {
			if k == 0 {
				zeros--
			}
			counts[id] = NoClue
			hide--
			continue
		}
		if k > 0 && k < sizes[id] {
			mixed++
		}
		if k > 1 {
			multi++
		}
	}
	if zeros == 0 || zeros > 3 || mixed < 3 || multi == 0 {
		return nil
	}
	return counts[:num]
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	stride := n + 2
	order := make([]int, n*n)
	for attempt := 0; ; attempt++ {
		// Bound unlucky rejection streaks with the golden seed, which
		// succeeds within the first few attempts at every size.
		if attempt == 32 {
			rng = 0
		}
		b := board{n: n, stride: stride, steps: [4]int{-stride, stride, -1, 1}, order: order}
		for i := range order {
			order[i] = (i/n+1)*stride + i%n + 1
		}
		rng.shuffle(order)
		if !b.rectangles(&rng) {
			continue
		}
		rng.shuffle(order)
		clues := b.regions(&rng)
		if clues == nil {
			continue
		}
		regions, grid := make([][]int, n), make([][]int, n)
		for r := range n {
			start := (r+1)*stride + 1
			regions[r] = b.owner[start : start+n : start+n]
			grid[r] = b.black[start : start+n : start+n]
			for c := range n {
				regions[r][c]--
			}
		}
		return Puzzle{level, n, regions, clues}, grid, nil
	}
}
