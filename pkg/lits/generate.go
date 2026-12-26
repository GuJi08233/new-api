package lits

import "math/bits"

type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

type placement struct {
	kind  int
	other [3]int
}

type board struct {
	neighbors [][]int
	choices   [][]placement
}

// Each digit is a cell in a 4-wide template. Transposition supplies the
// other nine orientations. Order is part of the browser's seed contract.
func newBoard(n int) board {
	b := board{make([][]int, n*n), make([][]placement, n*n)}
	for i := range n * n {
		r, c := i/n, i%n
		for _, pos := range [4][2]int{{r - 1, c}, {r + 1, c}, {r, c - 1}, {r, c + 1}} {
			y, x := pos[0], pos[1]
			if y >= 0 && y < n && x >= 0 && x < n {
				b.neighbors[i] = append(b.neighbors[i], y*n+x)
			}
		}
		for _, form := range []struct {
			kind  int
			cells string
		}{
			{1, "0124"}, {1, "0126"}, {1, "0456"}, {1, "2456"},
			{2, "0123"}, {3, "0125"}, {3, "1456"}, {4, "0156"}, {4, "1245"},
		} {
			for axis := range 2 {
				var cells [4]int
				fits := true
				for k := range 4 {
					d := int(form.cells[k] - '0')
					dy, dx := d/4, d%4
					if axis == 1 {
						dy, dx = dx, dy
					}
					if r+dy >= n || c+dx >= n {
						fits = false
						break
					}
					cells[k] = i + dy*n + dx
				}
				if !fits {
					continue
				}
				for k, anchor := range cells {
					b.choices[anchor] = append(b.choices[anchor], placement{form.kind, [3]int{cells[(k+1)%4], cells[(k+2)%4], cells[(k+3)%4]}})
				}
			}
		}
	}
	return b
}

var boards = [...]board{newBoard(6), newBoard(8), newBoard(MaxSize)}

const maxCells = MaxSize * MaxSize

// A prospective anchor has one black neighbor, whose kind it cannot
// repeat. All three other cells must have none. Thus every piece adds
// exactly one edge to the tree, which also rules out any black 2×2.
func (b board) grow(rng *random, owners, black []int) bool {
	var touch [maxCells]int // 0 free, 1..4 single contact, -1 blocked
	var frontier [maxCells]int
	var regions [maxCells / 5][10]int
	var sizes [maxCells / 5]int
	area := len(owners)
	frontier[0] = rng.pick(area)
	left, count, kinds := 1, 0, 0
	for left > 0 && count < (area+6)/7 {
		k := rng.pick(left)
		anchor := frontier[k]
		left--
		frontier[k] = frontier[left]
		if touch[anchor] < 0 {
			continue
		}
		options := b.choices[anchor]
		start := rng.pick(len(options))
		for j := range len(options) {
			p := options[(start+j)%len(options)]
			if touch[anchor] == p.kind || touch[p.other[0]] != 0 || touch[p.other[1]] != 0 || touch[p.other[2]] != 0 {
				continue
			}
			piece := [4]int{anchor, p.other[0], p.other[1], p.other[2]}
			for _, i := range piece {
				touch[i], owners[i], black[i] = -1, count+1, 1
			}
			for _, i := range piece {
				for _, next := range b.neighbors[i] {
					if touch[next] == 0 {
						touch[next] = p.kind
						frontier[left] = next
						left++
					} else {
						touch[next] = -1
					}
				}
			}
			copy(regions[count][:], piece[:])
			sizes[count] = 4
			count++
			kinds |= 1 << p.kind
			break
		}
	}
	if count*9 < area || bits.OnesCount(uint(kinds)) < 3 {
		return false
	}

	// One random boundary edge per region per pass. Give every piece
	// its fifth cell before allowing a sixth, and retry a trapped pocket.
	var edges [40]int
	remaining := area - 4*count
	for remaining > 0 {
		before := remaining
		start := rng.pick(count)
		for j := range count {
			id := (start + j) % count
			if sizes[id] == 10 {
				continue
			}
			total := 0
			for _, i := range regions[id][:sizes[id]] {
				for _, next := range b.neighbors[i] {
					if owners[next] == 0 {
						edges[total] = next
						total++
					}
				}
			}
			if total == 0 {
				if sizes[id] == 4 {
					return false
				}
				continue
			}
			cell := edges[rng.pick(total)]
			owners[cell] = id + 1
			regions[id][sizes[id]] = cell
			sizes[id]++
			remaining--
		}
		if before == remaining {
			return false
		}
	}
	return true
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	b := boards[level-1]
	owners, black := make([]int, n*n), make([]int, n*n)
	rng := random(seed)
	// Bound retries even for an unlucky sequence. These seeds each
	// complete both growth passes on their very first attempt.
	for attempt := 0; ; attempt++ {
		if attempt == 12 {
			rng = [...]random{1, 1, 0}[level-1]
		}
		if b.grow(&rng, owners, black) {
			break
		}
		clear(owners)
		clear(black)
	}
	for i := range owners {
		owners[i]--
	}
	p := Puzzle{level, n, make([][]int, n)}
	solution := make([][]int, n)
	for r := range n {
		p.Regions[r] = owners[r*n : (r+1)*n : (r+1)*n]
		solution[r] = black[r*n : (r+1)*n : (r+1)*n]
	}
	return p, solution, nil
}
