package tetrominous

import (
	"errors"
	"math/bits"
)

type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

// Anchor each orientation at its first square in reading order. A blocked
// rim rejects placements crossing an edge, including left overhangs.
const stride = MaxSize + 2

type piece struct {
	letter int
	cells  [4]int
}

var orientations = [...]piece{
	{1, [4]int{0, 1, 2, 3}}, {1, [4]int{0, stride, 2 * stride, 3 * stride}},
	{2, [4]int{0, 1, stride, stride + 1}},
	{3, [4]int{0, 1, 2, stride + 1}}, {3, [4]int{0, stride - 1, stride, stride + 1}},
	{3, [4]int{0, stride, stride + 1, 2 * stride}}, {3, [4]int{0, stride - 1, stride, 2 * stride}},
	{4, [4]int{0, 1, 2, stride}}, {4, [4]int{0, 1, 2, stride + 2}},
	{4, [4]int{0, stride, stride + 1, stride + 2}}, {4, [4]int{0, stride - 2, stride - 1, stride}},
	{4, [4]int{0, 1, stride, 2 * stride}}, {4, [4]int{0, 1, stride + 1, 2*stride + 1}},
	{4, [4]int{0, stride, 2 * stride, 2*stride + 1}}, {4, [4]int{0, stride, 2*stride - 1, 2 * stride}},
	{5, [4]int{0, 1, stride - 1, stride}}, {5, [4]int{0, 1, stride + 1, stride + 2}},
	{5, [4]int{0, stride, stride + 1, 2*stride + 1}}, {5, [4]int{0, stride - 1, stride, 2*stride - 1}},
}

type tiling struct {
	board  [stride * (MaxSize + 4)]int
	pieces [MaxSize * MaxSize / 4]piece
	rng    random
	budget int
}

// At the first hole, every remaining tiling must use one of the 19
// orientations. Since 19 is prime, any nonzero step visits all of them.
func (t *tiling) cover(first, remaining, used int) bool {
	if remaining == 0 {
		return bits.OnesCount(uint(used)) >= 4
	}
	for t.board[first] != 0 {
		first++
	}
	t.budget--
	i, step := t.rng.pick(19), 1+t.rng.pick(18)
candidates:
	for range orientations {
		if t.budget <= 0 {
			return false
		}
		p := orientations[i]
		i = (i + step) % 19
		for k, offset := range p.cells {
			j := first + offset
			b, v := &t.board, p.letter
			if b[j] != 0 || b[j-1] == v || b[j+1] == v || b[j-stride] == v || b[j+stride] == v {
				continue candidates
			}
			p.cells[k] = j
		}
		for _, j := range p.cells {
			t.board[j] = p.letter
		}
		if t.cover(first+1, remaining-1, used|1<<p.letter) {
			t.pieces[remaining-1] = p
			return true
		}
		for _, j := range p.cells {
			t.board[j] = 0
		}
	}
	return false
}

// Short search paths for prefixes that exceed our budget. These are the first 32 seeds
// per size completing within 14 backtracks. They bound the cost independently
// of the input seed. Symmetry and clue selection keep using the original RNG.
var shortPaths = [...][32]random{
	{
		3, 6, 26, 38, 70, 80, 88, 90,
		99, 106, 107, 110, 112, 117, 132, 135,
		138, 139, 142, 146, 149, 152, 153, 158,
		160, 164, 168, 181, 187, 200, 204, 206,
	},
	{
		16, 31, 47, 59, 78, 98, 101, 102,
		113, 130, 159, 172, 199, 205, 251, 336,
		366, 369, 391, 417, 420, 448, 519, 525,
		561, 600, 603, 619, 645, 665, 674, 685,
	},
	{
		136, 171, 444, 505, 606, 695, 794, 1152,
		1179, 1707, 1946, 3014, 3409, 3722, 3830, 3831,
		4114, 5296, 5476, 6874, 7416, 7634, 7834, 8007,
		8583, 8811, 9408, 9464, 9977, 11188, 11443, 11894,
	},
}

// Generate returns the public clues and one witness separately.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	t := tiling{rng: random(seed), budget: 96}
	for i := range t.board {
		if i/stride < 1 || i/stride > n || i%stride < 1 || i%stride > n {
			t.board[i] = -1
		}
	}
	count := n * n / 4
	if !t.cover(stride+1, count, 0) {
		rng := t.rng
		t.rng = shortPaths[level-1][rng.pick(32)]
		t.budget = count + 15
		if !t.cover(stride+1, count, 0) {
			return Puzzle{}, nil, errors.New("tetrominous: invalid short path")
		}
		t.rng = rng
	}
	clues, grid := make([][]int, n), make([][]int, n)
	for r := range grid {
		grid[r], clues[r] = make([]int, n), make([]int, n)
	}
	symmetry := t.rng.pick(8)
	// Sample pieces for a second clue without replacement: 44%, 39%, 33%.
	extra := [...]int{16, 25, 33}[level-1] - count
	for i, p := range t.pieces[:count] {
		a, b := t.rng.pick(4), -1
		if t.rng.pick(count-i) < extra {
			extra--
			b = (a + 1 + t.rng.pick(3)) % 4
		}
		for k, j := range p.cells {
			r, c := j/stride-1, j%stride-1
			if symmetry&1 != 0 {
				r, c = c, r
			}
			if symmetry&2 != 0 {
				r = n - 1 - r
			}
			if symmetry&4 != 0 {
				c = n - 1 - c
			}
			grid[r][c] = p.letter
			if k == a || k == b {
				clues[r][c] = p.letter
			}
		}
	}
	return Puzzle{Level: level, Size: n, Clues: clues}, grid, nil
}
