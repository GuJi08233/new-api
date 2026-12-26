package nuribou

import (
	"errors"
	"math/bits"
)

type random uint32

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
	cells, ends                 [MaxSize * MaxSize]int
	count                       int
	bar                         [padded]int
	blocked                     [padded]bool
	pairs, lengths, axes, black int
}

// A one-cell border and the orthogonal halo of every bar are off limits.
// Only endpoints of a legal candidate can meet another bar diagonally.
func (b *layout) place(i, step, length, stride int) bool {
	end := i + (length-1)*step
	for j := i; j <= end; j += step {
		if b.blocked[j] {
			return false
		}
	}
	pairs := b.pairs
	for _, j := range [...]int{i, end} {
		for _, d := range [...]int{-stride - 1, -stride + 1, stride - 1, stride + 1} {
			k := b.bar[j+d]
			if k == length {
				return false
			}
			if k > 0 {
				pairs |= 1 << (4*min(k, length) + max(k, length))
			}
		}
		if length == 1 {
			break
		}
	}
	for j := i; j <= end; j += step {
		b.bar[j] = length
		b.blocked[j], b.blocked[j-1], b.blocked[j+1] = true, true, true
		b.blocked[j-stride], b.blocked[j+stride] = true, true
	}
	if length > 1 {
		if step == 1 {
			b.axes |= 1
		} else {
			b.axes |= 2
		}
	}
	b.black += length
	b.pairs = pairs
	b.lengths |= 1 << length
	return true
}

// Anchor the longer bars near an edge. Short bars then interlock diagonally
// across the interior. Keep the last row in reserve to subdivide large islands.
func (b *layout) build(n, minimum int, rng *random) bool {
	stride := n + 2
	for i := range stride {
		for _, j := range [...]int{i, stride*(stride-1) + i, i * stride, (i+1)*stride - 1} {
			b.blocked[j], b.bar[j] = true, -1
		}
	}
	for _, length := range [...]int{4, 3} {
		for attempt := 0; attempt < 16; attempt++ {
			i := (rng.draw(2)+1)*stride + rng.draw(n-length+1) + 1
			step := 1
			if rng.draw(2) == 0 {
				step = stride
				i = i%stride*stride + i/stride
			}
			if b.place(i, step, length, stride) {
				break
			}
		}
	}
	for r := 1; r <= n; r++ {
		for c := 1; c <= n; c++ {
			i := r*stride + c
			if b.blocked[i] {
				continue
			}
			step := 1
			if rng.draw(2) == 0 {
				step = stride
			}
			lengths := [...]int{1, 2, 3, 4}
			if rng.draw(4) == 0 {
				lengths[0], lengths[1] = 2, 1
			}
			for _, length := range lengths {
				if b.place(i, step, length, stride) || (length > 1 && b.place(i, stride+1-step, length, stride)) {
					break
				}
			}
		}
		if r >= n-1 && b.black*100 >= 35*n*n && b.black*100 <= 55*n*n &&
			b.lengths == 0b11110 && b.axes == 3 && bits.OnesCount(uint(b.pairs)) >= 3 && b.islands(n, minimum) {
			return true
		}
	}
	return false
}

// Keep each BFS contiguously in cells, with one exclusive end per island.
// The padded border is non-white, so even corner cells use the same four steps.
func (b *layout) islands(n, minimum int) bool {
	stride := n + 2
	seen := b.bar
	b.count = 0
	tail := 0
	for r := 1; r <= n; r++ {
		for c := 1; c <= n; c++ {
			i := r*stride + c
			if seen[i] != 0 {
				continue
			}
			start := tail
			b.cells[tail], seen[i] = i, 1
			tail++
			for head := start; head < tail; head++ {
				for _, step := range [...]int{-stride, stride, -1, 1} {
					j := b.cells[head] + step
					if seen[j] != 0 {
						continue
					}
					seen[j] = 1
					b.cells[tail] = j
					tail++
				}
				if tail-start > 12 {
					return false
				}
			}
			b.ends[b.count] = tail
			b.count++
		}
	}
	return b.count >= minimum
}

// Generate returns the public puzzle and one witness. The seed is never
// required to verify an answer. Keep the draws in sync with engine.js.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	var b layout
	for attempt := 0; ; attempt++ {
		b = layout{}
		if attempt == 32 {
			// Seed 5 succeeds on its first pass for all three sizes. Preserve
			// the caller's stream for the orientation and clue positions.
			fallback := random(5)
			if !b.build(n, 4*level, &fallback) {
				return Puzzle{}, nil, errors.New("nuribou: fallback layout failed validation")
			}
			break
		}
		if b.build(n, 4*level, &rng) {
			break
		}
	}
	start := 0
	for _, end := range b.ends[:b.count] {
		area := end - start
		b.bar[b.cells[start+rng.draw(area)]] = -area
		start = end
	}
	orientation := rng.draw(8)
	grid, clues := square(n), square(n)
	for r := range n {
		for c := range n {
			y, x := r, c
			if orientation&1 != 0 {
				y = n - 1 - y
			}
			if orientation&2 != 0 {
				x = n - 1 - x
			}
			if orientation&4 != 0 {
				y, x = x, y
			}
			v := b.bar[(r+1)*(n+2)+c+1]
			if v > 0 {
				grid[y][x] = Black
			} else {
				clues[y][x] = -v
			}
		}
	}
	return Puzzle{level, n, clues}, grid, nil
}
