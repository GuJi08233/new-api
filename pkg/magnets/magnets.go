// Package magnets generates domino tilings and checks magnetic polarity puzzles.
package magnets

import "errors"

type Level struct {
	Level int `json:"level"`
	Rows  int `json:"rows"`
	Cols  int `json:"cols"`
}

var Levels = []Level{{1, 4, 6}, {2, 6, 6}, {3, 6, 8}}
var ErrLevel = errors.New("invalid magnets level")

// Each domino is a pair of zero-based, row-major cell indices. An entry
// of -1 in a clue array means that the player need not match that count.
type Puzzle struct {
	Level    int     `json:"level"`
	Rows     int     `json:"rows"`
	Cols     int     `json:"cols"`
	Dominoes [][]int `json:"dominoes"`
	RowPos   []int   `json:"row_pos"`
	RowNeg   []int   `json:"row_neg"`
	ColPos   []int   `json:"col_pos"`
	ColNeg   []int   `json:"col_neg"`
}

type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

func (rng *random) permutation(n int) []int {
	order := make([]int, n)
	for i := range order {
		j := rng.pick(i + 1)
		order[i] = order[j]
		order[j] = i
	}
	return order
}

// Flipping two parallel dominoes within their 2×2 square preserves a
// perfect matching at every step. There is no retry or search budget.
func (rng *random) tiling(rows, cols int) [][]int {
	mate := make([]int, rows*cols)
	for i := range mate {
		mate[i] = i ^ 1
	}
	for range 6 * len(mate) {
		a := rng.pick(rows-1)*cols + rng.pick(cols-1)
		b, c, d := a+1, a+cols, a+cols+1
		switch {
		case mate[a] == b && mate[c] == d:
			mate[a], mate[c], mate[b], mate[d] = c, a, d, b
		case mate[a] == c && mate[b] == d:
			mate[a], mate[b], mate[c], mate[d] = b, a, d, c
		}
	}
	pairs := make([][]int, 0, len(mate)/2)
	for i, j := range mate {
		if i < j {
			pairs = append(pairs, []int{i, j})
		}
	}
	return pairs
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	if level < 1 || level > len(Levels) {
		return Puzzle{}, nil, ErrLevel
	}
	size := Levels[level-1]
	rows, cols := size.Rows, size.Cols
	rng := random(seed)
	p := Puzzle{
		Level: level, Rows: rows, Cols: cols, Dominoes: rng.tiling(rows, cols),
		RowPos: make([]int, rows), RowNeg: make([]int, rows),
		ColPos: make([]int, cols), ColNeg: make([]int, cols),
	}
	n := len(p.Dominoes)
	minimum := (45*n + 99) / 100
	count := minimum + rng.pick(70*n/100-minimum+1)
	active := make([]bool, rows*cols)
	for _, id := range rng.permutation(n)[:count] {
		for _, i := range p.Dominoes[id] {
			active[i] = true
		}
	}
	// The grid graph is bipartite. Each connected magnetic component
	// admits either starting pole, then all adjacent poles alternate.
	grid := make([][]int, rows)
	for r := range grid {
		grid[r] = make([]int, cols)
	}
	queue := make([]int, 0, 2*count)
	for start, on := range active {
		if !on || grid[start/cols][start%cols] != 0 {
			continue
		}
		grid[start/cols][start%cols] = 2*rng.pick(2) - 1
		queue = append(queue[:0], start)
		for head := 0; head < len(queue); head++ {
			r, c := queue[head]/cols, queue[head]%cols
			pole := grid[r][c]
			if pole == 1 {
				p.RowPos[r]++
				p.ColPos[c]++
			} else {
				p.RowNeg[r]++
				p.ColNeg[c]++
			}
			for _, pos := range [4][2]int{{r - 1, c}, {r + 1, c}, {r, c - 1}, {r, c + 1}} {
				y, x := pos[0], pos[1]
				if y < 0 || x < 0 || y >= rows || x >= cols || !active[y*cols+x] || grid[y][x] != 0 {
					continue
				}
				grid[y][x] = -pole
				queue = append(queue, y*cols+x)
			}
		}
	}
	// Hide one sign on a third (standard) or half (challenge) of lines.
	if level > 1 {
		for _, axis := range [][2][]int{{p.RowPos, p.RowNeg}, {p.ColPos, p.ColNeg}} {
			lines := len(axis[0])
			for _, i := range rng.permutation(lines)[:lines/(5-level)] {
				axis[rng.pick(2)][i] = -1
			}
		}
	}
	return p, grid, nil
}

func (p Puzzle) Valid() bool {
	if p.Level < 1 || p.Level > len(Levels) {
		return false
	}
	size := Levels[p.Level-1]
	if p.Rows != size.Rows || p.Cols != size.Cols || len(p.Dominoes) != p.Rows*p.Cols/2 {
		return false
	}
	seen := make([]bool, p.Rows*p.Cols)
	for _, pair := range p.Dominoes {
		if len(pair) != 2 {
			return false
		}
		for _, i := range pair {
			if i < 0 || i >= len(seen) || seen[i] {
				return false
			}
			seen[i] = true
		}
		a, b := min(pair[0], pair[1]), max(pair[0], pair[1])
		if b-a != p.Cols && (b-a != 1 || a/p.Cols != b/p.Cols) {
			return false
		}
	}
	visible := false
	for _, axis := range []struct {
		clues        []int
		lines, width int
	}{
		{p.RowPos, p.Rows, p.Cols}, {p.RowNeg, p.Rows, p.Cols},
		{p.ColPos, p.Cols, p.Rows}, {p.ColNeg, p.Cols, p.Rows},
	} {
		if len(axis.clues) != axis.lines {
			return false
		}
		for _, count := range axis.clues {
			if count < -1 || count > axis.width/2 {
				return false
			}
			visible = visible || count >= 0
		}
	}
	return visible
}

// Verify uses only public constraints, including on replays. Density and
// the generator's choice of which clues to hide are not solution rules.
func Verify(p Puzzle, grid [][]int) bool {
	if !p.Valid() || len(grid) != p.Rows {
		return false
	}
	pos, neg := make([]int, p.Cols), make([]int, p.Cols)
	for r, row := range grid {
		if len(row) != p.Cols {
			return false
		}
		plus, minus := 0, 0
		for c, pole := range row {
			switch pole {
			case 0:
				continue
			case 1:
				plus++
				pos[c]++
			case -1:
				minus++
				neg[c]++
			default:
				return false
			}
			if (r > 0 && grid[r-1][c] == pole) || (c > 0 && row[c-1] == pole) {
				return false
			}
		}
		if (p.RowPos[r] >= 0 && p.RowPos[r] != plus) || (p.RowNeg[r] >= 0 && p.RowNeg[r] != minus) {
			return false
		}
	}
	for c := range pos {
		if (p.ColPos[c] >= 0 && p.ColPos[c] != pos[c]) || (p.ColNeg[c] >= 0 && p.ColNeg[c] != neg[c]) {
			return false
		}
	}
	for _, pair := range p.Dominoes {
		a, b := pair[0], pair[1]
		if grid[a/p.Cols][a%p.Cols] != -grid[b/p.Cols][b%p.Cols] {
			return false
		}
	}
	return true
}
