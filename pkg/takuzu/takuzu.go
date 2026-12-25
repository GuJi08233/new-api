// Package takuzu generates and validates binary Takuzu (Binairo) boards.
package takuzu

import (
	"errors"
)

var ErrDifficulty = errors.New("invalid takuzu difficulty")

type Level struct {
	Difficulty int `json:"difficulty"`
	Size       int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, 10}}

type Puzzle struct {
	Difficulty int   `json:"difficulty"`
	Size       int   `json:"size"`
	Givens     []int `json:"givens"`
}

func Size(difficulty int) int {
	if difficulty < 1 || difficulty > len(Levels) {
		return 0
	}
	return Levels[difficulty-1].Size
}

// Generate returns a public puzzle and its private witness. The witness is
// intentionally a separate return value so callers do not accidentally expose
// it when serializing a puzzle or a session state.
func Generate(difficulty int, seed uint32) (Puzzle, []int, error) {
	n := Size(difficulty)
	if n == 0 {
		return Puzzle{}, nil, ErrDifficulty
	}

	solution := baseBoards[n]
	if solution == nil {
		return Puzzle{}, nil, ErrDifficulty
	}
	solution = make([]int, len(solution))
	copy(solution, baseBoards[n])
	// Reversal and global complementation preserve all three Takuzu axioms.
	if seed&1 != 0 {
		reverseRows(solution, n)
	}
	if seed&2 != 0 {
		reverseColumns(solution, n)
	}
	if seed&4 != 0 {
		for i := range solution {
			solution[i] ^= 1
		}
	}

	// A deterministic Fisher-Yates stream chooses a different, balanced set of
	// clues for each seed. Seed a permutation first so every row and column has
	// at least one blank, then fill the remaining blank budget from the stream.
	rng := random(seed ^ uint32(n*0x9e3779b9))
	order := make([]int, n*n)
	for i := range order {
		order[i] = i
	}
	for i := len(order) - 1; i > 0; i-- {
		j := int(rng.next() % uint32(i+1))
		order[i], order[j] = order[j], order[i]
	}
	// Leave roughly half the cells open, with a little seed-dependent variety.
	blankTarget := n*n/2 + int(seed%max(1, uint32(n/2))) - n/4
	if blankTarget < n*n/2-1 {
		blankTarget = n*n/2 - 1
	}
	if blankTarget > n*n-n {
		blankTarget = n*n - n
	}
	selected := make([]bool, n*n)
	rowBlanks := make([]int, n)
	colBlanks := make([]int, n)
	rowOrder, colOrder := make([]int, 0, n), make([]int, 0, n)
	seenRows, seenCols := make([]bool, n), make([]bool, n)
	for _, cell := range order {
		row, col := cell/n, cell%n
		if !seenRows[row] {
			seenRows[row] = true
			rowOrder = append(rowOrder, row)
		}
		if !seenCols[col] {
			seenCols[col] = true
			colOrder = append(colOrder, col)
		}
		if len(rowOrder) == n && len(colOrder) == n {
			break
		}
	}
	for i := 0; i < n; i++ {
		cell := rowOrder[i]*n + colOrder[i]
		selected[cell] = true
		rowBlanks[rowOrder[i]]++
		colBlanks[colOrder[i]]++
	}
	blanks := n
	for _, cell := range order {
		if blanks >= blankTarget {
			break
		}
		if selected[cell] {
			continue
		}
		r, c := cell/n, cell%n
		// Do not empty the final fixed cell of a row or column. This keeps the
		// public board useful and avoids a visually empty line.
		if rowBlanks[r] >= n-1 || colBlanks[c] >= n-1 {
			continue
		}
		selected[cell] = true
		rowBlanks[r]++
		colBlanks[c]++
		blanks++
	}
	givens := make([]int, n*n)
	for i := range givens {
		if selected[i] {
			givens[i] = -1
		} else {
			givens[i] = solution[i]
		}
	}
	p := Puzzle{Difficulty: difficulty, Size: n, Givens: givens}
	return p, solution, nil
}

type random uint32

func (r *random) next() uint32 {
	*r = *r*1664525 + 1013904223
	return uint32(*r)
}

func reverseRows(board []int, n int) {
	for row := 0; row < n/2; row++ {
		other := n - row - 1
		for col := 0; col < n; col++ {
			board[row*n+col], board[other*n+col] = board[other*n+col], board[row*n+col]
		}
	}
}

func reverseColumns(board []int, n int) {
	for col := 0; col < n/2; col++ {
		other := n - col - 1
		for row := 0; row < n; row++ {
			board[row*n+col], board[row*n+other] = board[row*n+other], board[row*n+col]
		}
	}
}

// Valid checks the shape and the public clues. It deliberately does not
// require the givens to determine a unique completion: any board satisfying
// these clues and the three rules is a valid player answer.
func (p Puzzle) Valid() bool {
	if p.Size != Size(p.Difficulty) || len(p.Givens) != p.Size*p.Size {
		return false
	}
	for _, value := range p.Givens {
		if value < -1 || value > 1 {
			return false
		}
	}
	return true
}

// Verify independently applies all three Takuzu axioms and checks every
// public clue. It accepts any valid completion rather than comparing a hidden
// answer, which prevents answer leakage and permits alternate solutions.
func Verify(p Puzzle, grid []int) bool {
	if !p.Valid() || len(grid) != p.Size*p.Size {
		return false
	}
	n := p.Size
	for i, value := range grid {
		if value != 0 && value != 1 || p.Givens[i] >= 0 && p.Givens[i] != value {
			return false
		}
	}
	for row := 0; row < n; row++ {
		if !validLine(grid[row*n:row*n+n], n) {
			return false
		}
	}
	for col := 0; col < n; col++ {
		line := make([]int, n)
		for row := 0; row < n; row++ {
			line[row] = grid[row*n+col]
		}
		if !validLine(line, n) {
			return false
		}
	}
	rows := make(map[string]struct{}, n)
	cols := make(map[string]struct{}, n)
	for row := 0; row < n; row++ {
		key := stringBits(grid[row*n : row*n+n])
		if _, ok := rows[key]; ok {
			return false
		}
		rows[key] = struct{}{}
	}
	for col := 0; col < n; col++ {
		line := make([]int, n)
		for row := 0; row < n; row++ {
			line[row] = grid[row*n+col]
		}
		key := stringBits(line)
		if _, ok := cols[key]; ok {
			return false
		}
		cols[key] = struct{}{}
	}
	return true
}

func validLine(line []int, n int) bool {
	zeros, ones := 0, 0
	for i, value := range line {
		switch value {
		case 0:
			zeros++
		case 1:
			ones++
		default:
			return false
		}
		if i >= 2 && line[i-2] == value && line[i-1] == value {
			return false
		}
	}
	return zeros == n/2 && ones == n/2
}

func stringBits(line []int) string {
	result := make([]byte, len(line))
	for i, value := range line {
		result[i] = byte('0' + value)
	}
	return string(result)
}

var baseBoards = map[int][]int{
	6: {
		0, 0, 1, 0, 1, 1,
		0, 0, 1, 1, 0, 1,
		1, 1, 0, 0, 1, 0,
		0, 1, 0, 0, 1, 1,
		1, 0, 1, 1, 0, 0,
		1, 1, 0, 1, 0, 0,
	},
	8: {
		0, 0, 1, 0, 1, 0, 1, 1,
		0, 1, 0, 1, 0, 1, 0, 1,
		1, 0, 0, 1, 1, 0, 1, 0,
		0, 0, 1, 0, 1, 1, 0, 1,
		1, 1, 0, 1, 0, 1, 0, 0,
		1, 0, 1, 0, 1, 0, 1, 0,
		0, 1, 1, 0, 0, 1, 0, 1,
		1, 1, 0, 1, 0, 0, 1, 0,
	},
	10: {
		0, 0, 1, 0, 0, 1, 1, 0, 1, 1,
		0, 1, 0, 0, 1, 0, 1, 1, 0, 1,
		1, 0, 0, 1, 0, 1, 0, 1, 1, 0,
		1, 0, 1, 0, 1, 0, 1, 0, 1, 0,
		0, 1, 1, 0, 0, 1, 1, 0, 0, 1,
		1, 1, 0, 1, 1, 0, 0, 1, 0, 0,
		1, 0, 1, 1, 0, 1, 0, 0, 1, 0,
		0, 1, 1, 0, 1, 0, 1, 0, 0, 1,
		0, 1, 0, 1, 0, 1, 0, 1, 0, 1,
		1, 0, 0, 1, 1, 0, 0, 1, 1, 0,
	},
}
