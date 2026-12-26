package mochikoro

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

// A bit denotes white. A fresh row starts as the complement, so the
// first two rows form a single diagonal chain. Later rows can either
// extend an entire rectangle or shorten/split a new one. Both changes
// leave at most one vertically black pair in each gap, precluding pools.
func (rng *random) nextRow(n, prev, older, oldest int) int {
	mask := (1 << n) - 1
	row := mask ^ prev
	bit := 1 << rng.draw(n)
	if prev&bit != 0 {
		if bit&older&oldest != 0 {
			return row
		}
		run := bit
		for more := bit << 1; more&prev != 0; more <<= 1 {
			run |= more
		}
		for more := bit >> 1; more&prev != 0; more >>= 1 {
			run |= more
		}
		row = (row &^ (run<<1 | run>>1)) | run
	} else {
		row &^= bit
	}
	// Keep gaps short for the next generation. A shortened edge run
	// needs a surviving diagonal contact at its other end.
	gaps := mask ^ row
	if gaps&(gaps>>1)&(gaps>>2)&(gaps>>3) != 0 {
		return mask ^ prev
	}
	contacts := prev | prev<<1 | prev>>1
	for rest := row; rest != 0; {
		start := rest & -rest
		run := rest &^ (rest + start)
		if run&contacts == 0 {
			return mask ^ prev
		}
		rest &^= run
	}
	return row
}

type rectangle struct{ r, c, w, h int }

// Generate also returns one witness for tests. Sessions store only Puzzle.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	var rows [MaxSize]int
	var blocks [MaxSize * MaxSize]rectangle
	count := 0
	for attempt := 0; attempt <= 32; attempt++ {
		// Seed 4 meets the variety constraints on its first draw at every size.
		if attempt == 32 {
			rng = 4
		}
		mask := (1 << n) - 1
		top := 0
		for i, color := 0, rng.draw(2); i < n; color ^= 1 {
			length := 1 + rng.draw(3)
			if color != 0 {
				top |= ((1 << length) - 1) << i
			}
			i += length
		}
		rows[0], rows[1] = top&mask, mask&^top
		for r := 2; r < n; r++ {
			oldest := 0
			if r >= 3 {
				oldest = rows[r-3]
			}
			rows[r] = rng.nextRow(n, rows[r-1], rows[r-2], oldest)
		}
		count = 0
		white, bars, boxes := 0, 0, 0
		for r, row := range rows[:n] {
			for c := 0; c < n; c++ {
				if row&(1<<c) == 0 || (c > 0 && row&(1<<(c-1)) != 0) || (r > 0 && rows[r-1]&(1<<c) != 0) {
					continue
				}
				w, h := 1, 1
				for row&(1<<(c+w)) != 0 {
					w++
				}
				for r+h < n && rows[r+h]&(1<<c) != 0 {
					h++
				}
				blocks[count] = rectangle{r, c, w, h}
				count++
				white += w * h
				if w > 1 && h > 1 {
					boxes++
				} else if w+h > 2 {
					bars++
				}
			}
		}
		if white*100 >= 45*n*n && white*100 <= 65*n*n && count >= 5 && boxes > 0 && bars > 0 {
			break
		}
	}
	// Reflect and transpose the row growth so no edge has a privileged role.
	turn := rng.draw(8)
	transform := func(r, c int) (int, int) {
		if turn&1 != 0 {
			r = n - 1 - r
		}
		if turn&2 != 0 {
			c = n - 1 - c
		}
		if turn&4 != 0 {
			return c, r
		}
		return r, c
	}
	grid, clues := square(n), square(n)
	for r, row := range rows[:n] {
		for c := range n {
			if row&(1<<c) == 0 {
				y, x := transform(r, c)
				grid[y][x] = Black
			}
		}
	}
	low, high := (count*65+99)/100, count*85/100
	shown := low + rng.draw(high-low+1)
	// Reserve clues for both a box and a bar so no board has only ones.
	for i := range count {
		j := i + rng.draw(count-i)
		blocks[i], blocks[j] = blocks[j], blocks[i]
	}
	for i := range shown {
		if i < 2 {
			for j := i; j < count; j++ {
				b := blocks[j]
				if (i == 0 && min(b.w, b.h) > 1) || (i == 1 && min(b.w, b.h) == 1 && b.w+b.h > 2) {
					blocks[i], blocks[j] = blocks[j], blocks[i]
					break
				}
			}
		}
		b := blocks[i]
		r, c := transform(b.r+rng.draw(b.h), b.c+rng.draw(b.w))
		clues[r][c] = b.w * b.h
	}
	return Puzzle{level, n, clues}, grid, nil
}
