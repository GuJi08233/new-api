// Package dominosa generates double-N domino puzzles and checks arbitrary tilings.
package dominosa

import "errors"

var ErrLevel = errors.New("invalid dominosa level")

type LevelSpec struct {
	Level int `json:"level"`
	N     int `json:"n"`
	Rows  int `json:"rows"`
	Cols  int `json:"cols"`
}

var Levels = []LevelSpec{{1, 3, 4, 5}, {2, 4, 5, 6}, {3, 5, 6, 7}}

type Puzzle struct {
	LevelSpec
	Grid [][]int `json:"grid"`
}

// Every number appears in N mixed dominoes and twice on its double.
func (p Puzzle) Valid() bool {
	if p.Level < 1 || p.Level > len(Levels) || p.LevelSpec != Levels[p.Level-1] || len(p.Grid) != p.Rows {
		return false
	}
	counts := make([]int, p.N+1)
	for _, row := range p.Grid {
		if len(row) != p.Cols {
			return false
		}
		for _, v := range row {
			if v < 0 || v > p.N {
				return false
			}
			counts[v]++
		}
	}
	for _, count := range counts {
		if count != p.N+2 {
			return false
		}
	}
	return true
}

// Match Math.imul and the high 32 bits of the scaled product in engine.js.
type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

// Generate returns public clues and one witness of solvability. Each edge
// is [row1, col1, row2, col2] in zero-based board coordinates.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	if level < 1 || level > len(Levels) {
		return Puzzle{}, nil, ErrLevel
	}
	p := Puzzle{LevelSpec: Levels[level-1]}
	rng := random(seed)
	h, w := p.Rows, p.Cols
	// Start along the even dimension. Flip parallel pairs in random 2x2
	// windows. Each move is its own inverse and preserves perfect coverage.
	mate := make([]int, h*w)
	for i := range mate {
		if w%2 == 0 {
			mate[i] = i ^ 1
		} else {
			mate[i] = (i/w^1)*w + i%w
		}
	}
	horizontal := 0
	if w%2 == 0 {
		horizontal = h * w / 2
	}
	for range 32 * h * w {
		a := rng.pick(h-1)*w + rng.pick(w-1)
		b, c, d := a+1, a+w, a+w+1
		switch {
		case mate[a] == b && mate[c] == d:
			horizontal -= 2
			mate[a], mate[b], mate[c], mate[d] = c, d, a, b
		case mate[a] == c && mate[b] == d:
			horizontal += 2
			mate[a], mate[b], mate[c], mate[d] = b, a, d, c
		}
	}

	// An all-parallel board gives the whole game away. Flip one aligned
	// window if the walk happens to finish on this layout.
	if horizontal == 0 {
		a := 2*rng.pick(h/2)*w + rng.pick(w-1)
		mate[a], mate[a+1], mate[a+w], mate[a+w+1] = a+1, a, a+w+1, a+w
	} else if horizontal == h*w/2 {
		a := rng.pick(h-1)*w + 2*rng.pick(w/2)
		mate[a], mate[a+1], mate[a+w], mate[a+w+1] = a+w, a+w+1, a, a+1
	}

	deck := make([][2]int, 0, h*w/2)
	for a := 0; a <= p.N; a++ {
		for b := a; b <= p.N; b++ {
			deck = append(deck, [2]int{a, b})
		}
	}
	for i := len(deck) - 1; i > 0; i-- {
		j := rng.pick(i + 1)
		deck[i], deck[j] = deck[j], deck[i]
	}
	p.Grid = make([][]int, h)
	for r := range p.Grid {
		p.Grid[r] = make([]int, w)
	}
	pairs := make([][]int, 0, len(deck))
	for i, j := range mate {
		if i > j {
			continue
		}
		tile := deck[len(pairs)]
		side := rng.pick(2)
		p.Grid[i/w][i%w], p.Grid[j/w][j%w] = tile[side], tile[1-side]
		pairs = append(pairs, []int{i / w, i % w, j / w, j % w})
	}
	return p, pairs, nil
}

// Verify uses only the clues. With exactly half as many edges as cells,
// distinct endpoints and distinct unordered values imply both sets are full.
func Verify(p Puzzle, pairs [][]int) bool {
	if !p.Valid() || len(pairs) != p.Rows*p.Cols/2 {
		return false
	}
	covered := make([]bool, p.Rows*p.Cols)
	used := make([]bool, (p.N+1)*(p.N+1))
	for _, pair := range pairs {
		if len(pair) != 4 {
			return false
		}
		r, c, y, x := pair[0], pair[1], pair[2], pair[3]
		if r < 0 || r >= p.Rows || y < 0 || y >= p.Rows || c < 0 || c >= p.Cols || x < 0 || x >= p.Cols {
			return false
		}
		if (r-y)*(r-y)+(c-x)*(c-x) != 1 {
			return false
		}
		i, j := r*p.Cols+c, y*p.Cols+x
		a, b := p.Grid[r][c], p.Grid[y][x]
		tile := min(a, b)*(p.N+1) + max(a, b)
		if covered[i] || covered[j] || used[tile] {
			return false
		}
		covered[i], covered[j], used[tile] = true, true, true
	}
	return true
}
