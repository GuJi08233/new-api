package chocobanana

import "math/bits"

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

// Set bits are white. A white rectangle has exactly the same maximal
// horizontal run in each row. Any partial overlap or branch rules it out.
type board [MaxSize]int

func (rows *board) whiteBox(n, r, bit int) bool {
	row := rows[r]
	run := bit
	for b := bit << 1; row&b != 0; b <<= 1 {
		run |= b
	}
	for b := bit >> 1; row&b != 0; b >>= 1 {
		run |= b
	}
	border := run | run<<1 | run>>1
	for y := r - 1; y >= 0 && rows[y]&run != 0; y-- {
		if rows[y]&border != run {
			return false
		}
	}
	for y := r + 1; y < n && rows[y]&run != 0; y++ {
		if rows[y]&border != run {
			return false
		}
	}
	return true
}

// Require a white perimeter. Each side is contiguous, so one probe per
// side covers every white component that could change shape.
func (rows *board) place(n, r, c, h, w int) bool {
	if r+h > n || c+w > n {
		return false
	}
	run := ((1 << w) - 1) << c
	sides := (run<<1 | run>>1 | run) & ((1 << n) - 1)
	if r > 0 && rows[r-1]&run != run || r+h < n && rows[r+h]&run != run {
		return false
	}
	for y := r; y < r+h; y++ {
		if rows[y]&sides != sides {
			return false
		}
	}
	for y := r; y < r+h; y++ {
		rows[y] ^= run
	}
	if c > 0 && rows.whiteBox(n, r, 1<<(c-1)) || c+w < n && rows.whiteBox(n, r, 1<<(c+w)) ||
		r > 0 && rows.whiteBox(n, r-1, 1<<c) || r+h < n && rows.whiteBox(n, r+h, 1<<c) {
		for y := r; y < r+h; y++ {
			rows[y] ^= run
		}
		return false
	}
	return true
}

const (
	banana = iota
	single
	bar
	box
)

type region struct{ kind, area, cell int }

// Generate returns a public puzzle and one witness, never needed for scoring.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	cells := n * n
	required := [...]int{5, 8, 12}[level-1]
	var rows board
	var order, queue [MaxSize * MaxSize]int
	var groups [MaxSize * MaxSize]region
	count := 0
	grid, clues := square(n), square(n)
	for attempt := 0; attempt <= 32; attempt++ {
		// Seed 0 meets the constraints on its first pass at all sizes.
		if attempt == 32 {
			rng = 0
		}
		for i := range cells {
			order[i] = i
		}
		for r := range n {
			rows[r] = (1 << n) - 1
		}
		count = 0
		black, kinds := 0, 0
		target := (cells*(39+rng.draw(13)) + 99) / 100
		for j := 0; j < cells && black < target; j++ {
			k := j + rng.draw(cells-j)
			i := order[k]
			order[k] = order[j]
			r, c := i/n, i%n
			bit := 1 << c
			need := (bit | bit<<1 | bit>>1) & ((1 << n) - 1)
			if rows[r]&need != need || r > 0 && rows[r-1]&bit == 0 || r+1 < n && rows[r+1]&bit == 0 {
				continue
			}
			// Begin with a box. In narrower gaps try both dominoes, then a square.
			h := 1
			if black == 0 || rng.draw(5) == 0 {
				h = 2
			}
			w := 2 + rng.draw(2)
			if rng.draw(2) != 0 {
				w, h = h, w
			}
			if !rows.place(n, r, c, h, w) {
				if black == 0 {
					continue
				}
				h = min(h, 2)
				w = 3 - h
				if !rows.place(n, r, c, h, w) {
					w, h = h, w
					if !rows.place(n, r, c, h, w) {
						if !rows.place(n, r, c, 1, 1) {
							continue
						}
						w, h = 1, 1
					}
				}
			}
			area := w * h
			kind := box
			if area == 1 {
				kind = single
			} else if area <= 3 {
				kind = bar
			}
			kinds |= 1 << kind
			black += area
			groups[count] = region{kind, area, i + rng.draw(h)*n + rng.draw(w)}
			count++
		}
		if kinds != (1<<single|1<<bar|1<<box) || black*100 < 35*cells || black*100 > 62*cells {
			continue
		}
		rectangles := count
		for r := range n {
			for c := range n {
				grid[r][c] = Black
				if rows[r]&(1<<c) != 0 {
					grid[r][c] = White
				}
			}
		}
		// Consume remaining white bits and sample a cell from each region.
		for r := range n {
			for rows[r] != 0 {
				bit := rows[r] & -rows[r]
				queue[0] = r*n + bits.TrailingZeros(uint(bit))
				rows[r] ^= bit
				tail := 1
				for head := 0; head < tail; head++ {
					v := queue[head]
					y, b := v/n, 1<<(v%n)
					if rows[y]&(b>>1) != 0 {
						rows[y] ^= b >> 1
						queue[tail] = v - 1
						tail++
					}
					if rows[y]&(b<<1) != 0 {
						rows[y] ^= b << 1
						queue[tail] = v + 1
						tail++
					}
					if y > 0 && rows[y-1]&b != 0 {
						rows[y-1] ^= b
						queue[tail] = v - n
						tail++
					}
					if y+1 < n && rows[y+1]&b != 0 {
						rows[y+1] ^= b
						queue[tail] = v + n
						tail++
					}
				}
				groups[count] = region{banana, tail, queue[rng.draw(tail)]}
				count++
			}
		}
		if count >= rectangles+2 && count*65 >= 100*required {
			break
		}
	}
	low, high := max(required, (count*45+99)/100), count*65/100
	shown := low + rng.draw(high-low+1)
	for i := range count {
		j := i + rng.draw(count-i)
		groups[i], groups[j] = groups[j], groups[i]
	}
	// Reserve one white region, singleton, bar and box before taking the rest.
	for i := range shown {
		if i <= box {
			j := i
			for groups[j].kind != i {
				j++
			}
			groups[i], groups[j] = groups[j], groups[i]
		}
		g := groups[i]
		clues[g.cell/n][g.cell%n] = g.area
	}
	return Puzzle{level, n, clues}, grid, nil
}
