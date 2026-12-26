package kurotto

type random uint32

// All scaled products fit exactly in a JavaScript number.
func (rng *random) draw(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

func square(n int) [][]int {
	rows := make([][]int, n)
	cells := make([]int, n*n)
	for i := range rows {
		rows[i] = cells[i*n : (i+1)*n : (i+1)*n]
	}
	return rows
}

const padded = (MaxSize + 2) * (MaxSize + 2)

type layout struct {
	island [padded]int
	sum    [padded]int
	show   [padded]bool
}

// Shuffle the padded positions once for both shading and tie-breaking.
// Label the shading by flood fill, leaving a white border around it.
func (b *layout) build(n, level int, rng *random) bool {
	stride, cells := n+2, n*n
	steps := [...]int{-stride, stride, -1, 1}
	var order, stack, area [MaxSize * MaxSize]int
	for i := range cells {
		j := rng.draw(i + 1)
		order[i] = order[j]
		order[j] = (i/n+1)*stride + i%n + 1
	}
	black := cells * (37 + rng.draw(11)) / 100
	for _, i := range order[:black] {
		b.island[i] = -1
	}
	var sizes [MaxSize * MaxSize]bool
	islands, distinct := 0, 0
	for _, i := range order[:black] {
		if b.island[i] != -1 {
			continue
		}
		islands++
		stack[0], b.island[i] = i, islands
		for count := 1; count > 0; {
			count--
			cell := stack[count]
			area[islands]++
			for _, step := range steps {
				j := cell + step
				if b.island[j] == -1 {
					b.island[j] = islands
					stack[count] = j
					count++
				}
			}
		}
		if !sizes[area[islands]] {
			distinct++
			sizes[area[islands]] = true
		}
	}
	if distinct < 3 {
		return false
	}

	// Prefer different multi-island sums, then cover every remaining
	// island. Only a small number of circles are allowed to be zero.
	whites := order[black:cells]
	target := cells * (29 + rng.draw(6)) / 100
	var seen [MaxSize * MaxSize]int
	var covered, chosen [MaxSize * MaxSize]bool
	zeros, multi, total := 0, 0, 0
	for _, i := range whites {
		neighbors := 0
		for _, step := range steps {
			id := b.island[i+step]
			if id != 0 && seen[id] != i {
				seen[id] = i
				b.sum[i] += area[id]
				neighbors++
			}
		}
		if neighbors == 0 && zeros < level {
			zeros++
		} else if neighbors >= 2 && !chosen[b.sum[i]] && multi < target/2 {
			multi++
			chosen[b.sum[i]] = true
			for _, step := range steps {
				covered[b.island[i+step]] = true
			}
		} else {
			continue
		}
		b.show[i] = true
		total++
	}
	if zeros == 0 || multi < 2 {
		return false
	}
	covered[0] = true
	for _, i := range whites {
		for _, step := range steps {
			if !covered[b.island[i+step]] {
				b.show[i] = true
				total++
				for _, d := range steps {
					covered[b.island[i+d]] = true
				}
				break
			}
		}
	}
	for _, i := range whites {
		if total >= target {
			break
		}
		if !b.show[i] && b.sum[i] > 0 {
			b.show[i] = true
			total++
		}
	}
	return total == target
}

// Generate returns the public clues and one valid answer for testing.
// A bounded retry ends with a known first-pass seed for each board size.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	var b layout
	for attempt := 0; attempt <= 16; attempt++ {
		if attempt == 16 {
			rng = 0
		}
		b = layout{}
		if b.build(n, level, &rng) {
			break
		}
	}
	grid, clues := square(n), square(n)
	for r, row := range grid {
		for c := range row {
			i := (r+1)*(n+2) + c + 1
			if b.island[i] != 0 {
				row[c] = Black
			}
			clues[r][c] = NoClue
			if b.show[i] {
				clues[r][c] = b.sum[i]
			}
		}
	}
	return Puzzle{level, n, clues}, grid, nil
}
