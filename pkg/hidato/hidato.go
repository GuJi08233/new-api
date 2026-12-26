// Package hidato contains the deterministic Hidato puzzle generator and the
// independent verifier used by the game server and browser client.
package hidato

import "errors"

// Level describes one of the three classic square boards.
type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{Level: 1, Size: 5}, {Level: 2, Size: 6}, {Level: 3, Size: 7}}

var ErrLevel = errors.New("invalid hidato level")

// Puzzle contains public clues. Zero is an empty clue cell.
type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Clues [][]int `json:"clues"`
}

type random uint32

// pick intentionally mirrors engine.js. The uint64 product is exact for all
// limits used by this package and avoids the signed overflow rules of Go.
func (rng *random) pick(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

func sizeForLevel(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

func permutation(rng *random, n int) []int {
	order := make([]int, n)
	for i := range order {
		j := rng.pick(i + 1)
		order[i] = order[j]
		order[j] = i
	}
	return order
}

// transform applies one of the eight square symmetries. All of them preserve
// king adjacency, so the transformed serpentine walk remains a legal witness.
func transform(size, row, col, mode int) (int, int) {
	last := size - 1
	switch mode {
	case 0:
		return row, col
	case 1:
		return col, last - row
	case 2:
		return last - row, last - col
	case 3:
		return last - col, row
	case 4:
		return row, last - col
	case 5:
		return last - row, col
	case 6:
		return col, row
	default:
		return last - col, last - row
	}
}

// buildSolution makes a full Hamiltonian path in O(N). The two deterministic
// perturbations make the path orientation seed-dependent without search or a
// hidden witness in the public puzzle.
func buildSolution(size int, rng *random) [][]int {
	grid := make([][]int, size)
	for row := range grid {
		grid[row] = make([]int, size)
	}
	mode := rng.pick(8)
	reverse := rng.pick(2) == 1
	path := make([][2]int, size*size)
	for index := range path {
		baseRow := index / size
		baseCol := index % size
		if baseRow%2 == 1 {
			baseCol = size - 1 - baseCol
		}
		path[index] = [2]int{baseRow, baseCol}
	}
	// A two-opt swap at a row turn changes A-B-C-D into A-C-B-D. Every new
	// edge is a king move, while the mandatory pivot prevents a plain row
	// snake from appearing for any seed.
	pivot := rng.pick(size - 1)
	for row := 0; row < size-1; row++ {
		if row == pivot || rng.pick(2) == 1 {
			left := row*size + size - 1
			path[left], path[left+1] = path[left+1], path[left]
		}
	}
	for index, point := range path {
		row, col := transform(size, point[0], point[1], mode)
		value := index + 1
		if reverse {
			value = size*size - index
		}
		grid[row][col] = value
	}
	return grid
}

func chooseClues(level, size int, grid [][]int, rng *random) [][]int {
	target := []int{12, 15, 18}[level-1]
	selected := make([]bool, size*size)
	order := permutation(rng, size*size)
	// The endpoints are part of every classic Hidato presentation. The rest
	// are a uniform, seed-stable sample of path positions.
	start, finish := 0, 0
	for row, values := range grid {
		for col, value := range values {
			if value == 1 {
				start = row*size + col
			}
			if value == size*size {
				finish = row*size + col
			}
		}
	}
	selected[start], selected[finish] = true, true
	count := 1
	if start != finish {
		count = 2
	}
	for _, index := range order {
		if count >= target {
			break
		}
		if !selected[index] {
			selected[index] = true
			count++
		}
	}
	clues := make([][]int, size)
	for row := range clues {
		clues[row] = make([]int, size)
		for col := range clues[row] {
			index := row*size + col
			if selected[index] {
				clues[row][col] = grid[row][col]
			}
		}
	}
	return clues
}

// Generate returns the public puzzle and one legal witness. The witness is
// kept separate so Verify accepts any legal solution to the same clues.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	size := sizeForLevel(level)
	if size == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	solution := buildSolution(size, &rng)
	puzzle := Puzzle{Level: level, Size: size, Clues: chooseClues(level, size, solution, &rng)}
	return puzzle, solution, nil
}

// Valid checks only the public puzzle. Clues must contain the fixed endpoints
// exactly once and may not repeat another number.
func (p Puzzle) Valid() bool {
	if p.Level < 1 || p.Level > len(Levels) || p.Size != sizeForLevel(p.Level) || len(p.Clues) != p.Size {
		return false
	}
	seen := make([]bool, p.Size*p.Size+1)
	for _, row := range p.Clues {
		if len(row) != p.Size {
			return false
		}
		for _, value := range row {
			if value < 0 || value > p.Size*p.Size {
				return false
			}
			if value != 0 {
				if seen[value] {
					return false
				}
				seen[value] = true
			}
		}
	}
	return seen[1] && seen[p.Size*p.Size]
}

// Verify independently validates a complete board against the public clues.
// It never compares the board with the generator's witness.
func Verify(p Puzzle, grid [][]int) bool {
	if !p.Valid() || len(grid) != p.Size {
		return false
	}
	total := p.Size * p.Size
	positions := make([]int, total+1)
	seen := make([]bool, total+1)
	for row, values := range grid {
		if len(values) != p.Size {
			return false
		}
		for col, value := range values {
			if value < 1 || value > total || seen[value] {
				return false
			}
			seen[value] = true
			positions[value] = row*p.Size + col
			if clue := p.Clues[row][col]; clue != 0 && clue != value {
				return false
			}
		}
	}
	for value := 1; value < total; value++ {
		a, b := positions[value], positions[value+1]
		ar, ac := a/p.Size, a%p.Size
		br, bc := b/p.Size, b%p.Size
		dr, dc := ar-br, ac-bc
		if dr < -1 || dr > 1 || dc < -1 || dc > 1 || (dr == 0 && dc == 0) {
			return false
		}
	}
	return true
}
