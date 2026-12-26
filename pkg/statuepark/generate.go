package statuepark

import (
	"errors"
	"math/bits"
	"slices"
)

type random uint32

func (rng *random) draw(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

type placement struct {
	mask, blocked uint64
}

type park struct {
	n                int
	all, left, right uint64
	options          [][]placement
}

func (b *park) adjacent(mask uint64) uint64 {
	return mask<<b.n | mask>>b.n | (mask&^b.left)>>1 | (mask&^b.right)<<1
}

func newPark(n int, bank []string) park {
	b := park{n: n, all: uint64(1)<<(n*n) - 1}
	for r := range n {
		b.left |= 1 << (r * n)
	}
	b.right = b.left << (n - 1)
	// Try the most constrained shapes first. Mix locations once per shape
	// so cyclic searches do not keep trying the same occupied corner.
	for _, id := range []string{"F5", "I4", "O4", "T4", "S4", "L4", "I3", "V3"} {
		if !slices.Contains(bank, id) {
			continue
		}
		var options []placement
		seen := map[string]bool{}
		for s := range 8 {
			shape := transform(pieces[id], s)
			if seen[shape] {
				continue
			}
			seen[shape] = true
			var mask uint64
			h, w := 0, 0
			for i := 0; i < len(shape); i += 2 {
				r, c := int(shape[i]-'0'), int(shape[i+1]-'0')
				h, w = max(h, r+1), max(w, c+1)
				mask |= 1 << (r*n + c)
			}
			for r := 0; r <= n-h; r++ {
				for c := 0; c <= n-w; c++ {
					m := mask << (r*n + c)
					options = append(options, placement{m, m | b.adjacent(m)})
				}
			}
		}
		rng := random(n)
		for i := len(options) - 1; i > 0; i-- {
			j := rng.draw(i + 1)
			options[i], options[j] = options[j], options[i]
		}
		b.options = append(b.options, options)
	}
	return b
}

var parks = []park{newPark(6, banks[0]), newPark(7, banks[1]), newPark(8, banks[2])}

// A future piece cannot cover an entire disconnected path component:
// its boundary cells already touch a statue. Prune these branches early.
func (b *park) place(rng *random, blocked, black uint64, layout []uint64, budget *int) bool {
	if len(layout) == 0 {
		return true
	}
	*budget--
	options := b.options[len(b.options)-len(layout)]
	index := rng.draw(len(options))
	for range options {
		p := options[index]
		index++
		if index == len(options) {
			index = 0
		}
		if p.mask&blocked != 0 {
			continue
		}
		white := b.all &^ (black | p.mask)
		reached := white & -white
		for {
			next := reached | b.adjacent(reached)&white
			if next == reached {
				break
			}
			reached = next
		}
		if reached == white && b.place(rng, blocked|p.blocked, black|p.mask, layout[1:], budget) {
			layout[0] = p.mask
			return true
		}
		if *budget <= 0 {
			return false
		}
	}
	return false
}

func square(n int) [][]int {
	rows := make([][]int, n)
	cells := make([]int, n*n)
	for i := range rows {
		rows[i] = cells[i*n : (i+1)*n : (i+1)*n]
	}
	return rows
}

// Generate returns a public puzzle and one possible answer.
// Restart poor prefixes early. Seed zero is a bounded last resort,
// retaining the original random stream for the public clues.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	bank := slices.Clone(banks[level-1])
	var layout [6]uint64
	for attempt := 0; ; attempt++ {
		budget := 18
		if attempt == 8 {
			retry := random(0)
			budget = 2048
			if !parks[level-1].place(&retry, 0, 0, layout[:len(bank)], &budget) {
				return Puzzle{}, nil, errors.New("no layout for statuepark bank")
			}
			break
		}
		if parks[level-1].place(&rng, 0, 0, layout[:len(bank)], &budget) {
			break
		}
	}
	grid, clues := square(n), square(n)
	// Reveal roughly 31%, 29% and 27% of the park, including 1–2
	// different black dots per statue. Sample paths without replacement.
	dots := []int{11, 14, 17}[level-1]
	for _, mask := range layout[:len(bank)] {
		count := bits.OnesCount64(mask)
		first := rng.draw(count)
		second := -1
		if rng.draw(2) != 0 {
			second = (first + 1 + rng.draw(count-1)) % count
		}
		for j := 0; mask != 0; j++ {
			i := bits.TrailingZeros64(mask)
			grid[i/n][i%n] = 1
			if j == first || j == second {
				clues[i/n][i%n] = Black
				dots--
			}
			mask &= mask - 1
		}
	}
	var paths [MaxSize * MaxSize]int
	count := 0
	for i := range n * n {
		if grid[i/n][i%n] == 0 {
			paths[count] = i
			count++
		}
	}
	for range dots {
		j := rng.draw(count)
		i := paths[j]
		clues[i/n][i%n] = White
		count--
		paths[j] = paths[count]
	}
	return Puzzle{Level: level, Size: n, Bank: bank, Clues: clues}, grid, nil
}
