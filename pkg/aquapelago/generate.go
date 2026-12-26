package aquapelago

import (
	"errors"
	"math/bits"
)

type random uint32

func (rng *random) draw(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

// A row is a bit mask of islands. Adjacent rows cannot share a set bit,
// and their union must cover at least one of every two adjacent columns.
func rowChoices(n int) [][]int {
	limit := 1 << n
	choices := make([][]int, limit+1)
	for mask := 0; mask < limit; mask++ {
		if mask&(mask<<1) == 0 {
			choices[limit] = append(choices[limit], mask)
		}
	}
	for _, a := range choices[limit] {
		for _, b := range choices[limit] {
			empty := (limit - 1) &^ (a | b)
			if a&b == 0 && empty&(empty<<1) == 0 {
				choices[a] = append(choices[a], b)
			}
		}
	}
	return choices
}

var transitions = [...][][]int{rowChoices(6), rowChoices(8), rowChoices(10)}

type layout struct {
	n          int
	rng        random
	choices    [][]int
	rows, seen [MaxSize]int
	// The final traversal stores each chain contiguously for clue selection.
	cells, lengths [MaxSize * MaxSize]int
	count, groups  int
	last, begin    int
	edge           bool
	budget         int
}

// With no shared island edges, a diagonal cycle or two contacts with the
// boundary would cut the sea. Reject either as soon as a row introduces it.
func (b *layout) trace(r, bit, parentRow, parentBit int) bool {
	if b.seen[r]&bit != 0 || b.count-b.begin == 5 {
		return false
	}
	if r == 0 || r == b.n-1 || bit == 1 || bit == 1<<(b.n-1) {
		if b.edge {
			return false
		}
		b.edge = true
	}
	b.seen[r] |= bit
	b.cells[b.count] = r*b.n + bits.TrailingZeros(uint(bit))
	b.count++
	for y := r - 1; y <= r+1; y += 2 {
		if y < 0 || y > b.last {
			continue
		}
		next := b.rows[y] & (bit<<1 | bit>>1)
		if y == parentRow {
			next &^= parentBit
		}
		for ; next != 0; next &= next - 1 {
			if !b.trace(y, next&-next, r, bit) {
				return false
			}
		}
	}
	return true
}

func (b *layout) allowed(last int) bool {
	b.seen = [MaxSize]int{}
	b.count, b.groups, b.last = 0, 0, last
	singles, pairs, long := 0, 0, 0
	for r := last; r >= 0; r-- {
		for mask := b.rows[r]; mask != 0; mask &= mask - 1 {
			bit := mask & -mask
			if b.seen[r]&bit != 0 {
				continue
			}
			b.begin, b.edge = b.count, false
			if !b.trace(r, bit, -1, 0) {
				return false
			}
			size := b.count - b.begin
			b.lengths[b.groups] = size
			b.groups++
			switch size {
			case 1:
				singles++
			case 2:
				pairs++
			default:
				long++
			}
		}
		// Before the final row only newly extended groups need checking.
		if last < b.n-1 {
			return true
		}
	}
	area := b.n * b.n
	return singles > 0 && pairs > 0 && long > 0 && pairs+long >= b.n/2-1 &&
		b.groups >= b.n-1 && b.groups <= area/6+2 && (b.count-b.groups)*10 >= area
}

func (b *layout) fill(r, prev int) bool {
	options := b.choices[prev]
	start := b.rng.draw(len(options))
	for i := range options {
		if b.budget == 0 {
			return false
		}
		b.budget--
		mask := options[(start+i)%len(options)]
		b.rows[r] = mask
		if b.allowed(r) && (r == b.n-1 || b.fill(r+1, mask)) {
			return true
		}
	}
	return false
}

func square(n int) [][]int {
	grid := make([][]int, n)
	cells := make([]int, n*n)
	for r := range grid {
		grid[r] = cells[r*n : (r+1)*n : (r+1)*n]
	}
	return grid
}

// Generate randomizes the search order, then reveals one island per chain.
// Every level has admissible layouts, independent of the order visited.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	b := layout{n: n, rng: random(seed), choices: transitions[level-1]}
	// Bound even pathological searches. Seed zero reaches a valid layout
	// within 28 candidates on every level. Only use it if both randomized
	// passes stall, retaining the original stream for symmetry and clues.
	const maxCandidates = 96
	for attempt := 0; ; attempt++ {
		b.budget = maxCandidates
		if attempt == 2 {
			stream := b.rng
			b.rng = 0
			if !b.fill(0, 1<<n) {
				return Puzzle{}, nil, errors.New("no admissible aquapelago layout")
			}
			b.rng = stream
			break
		}
		if b.fill(0, 1<<n) {
			break
		}
	}
	symmetry := b.rng.draw(8)
	grid, clues := square(n), square(n)
	for _, row := range grid {
		for c := range row {
			row[c] = White
		}
	}
	offset := 0
	for _, length := range b.lengths[:b.groups] {
		pick := b.rng.draw(length)
		for j, i := range b.cells[offset : offset+length] {
			r, c := i/n, i%n
			if symmetry&1 != 0 {
				r, c = c, r
			}
			if symmetry&2 != 0 {
				r = n - 1 - r
			}
			if symmetry&4 != 0 {
				c = n - 1 - c
			}
			grid[r][c] = Black
			if j == pick {
				clues[r][c] = length
			}
		}
		offset += length
	}
	return Puzzle{Level: level, Size: n, Clues: clues}, grid, nil
}
