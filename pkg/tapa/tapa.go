// Package tapa contains the deterministic Tapa puzzle generator and the
// independent board verifier used by the game server.
package tapa

import (
	"errors"
	"slices"
)

// Levels are the three boards offered by the game.
var Levels = []Level{{Level: 1, Size: 6}, {Level: 2, Size: 8}, {Level: 3, Size: 10}}

var ErrLevel = errors.New("invalid tapa level")

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Puzzle contains public clues. A nil slice is an unnumbered cell.
// The explicit [0] clue requires all neighbors to be white.
type Puzzle struct {
	Level int       `json:"level"`
	Size  int       `json:"size"`
	Clues [][][]int `json:"clues"`
}

type random uint32

// pick deliberately mirrors engine.js. Board dimensions are small enough that
// the 64-bit product is exactly representable in JavaScript's safe integer
// range.
func (r *random) pick(n int) int {
	if n <= 0 {
		return 0
	}
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

func matrix(rows, cols int) [][]int {
	result := make([][]int, rows)
	for i := range result {
		result[i] = make([]int, cols)
	}
	return result
}

func validClues(clues [][][]int, n int) bool {
	if len(clues) != n {
		return false
	}
	visible := false
	for _, row := range clues {
		if len(row) != n {
			return false
		}
		for _, clue := range row {
			if clue == nil {
				continue
			}
			visible = true
			if len(clue) == 0 || len(clue) > 4 {
				return false
			}
			if len(clue) == 1 && clue[0] == 0 {
				continue
			}
			cells := 0
			for _, value := range clue {
				if value < 1 || value > 8 {
					return false
				}
				cells += value
			}
			// Distinct runs need at least one separator each on the ring.
			if len(clue) > 1 && cells+len(clue) > 8 {
				return false
			}
		}
	}
	return visible
}

func (p Puzzle) Valid() bool {
	return p.Level >= 1 && p.Level <= len(Levels) && p.Size == Size(p.Level) && validClues(p.Clues, p.Size)
}

var ringDirections = [8][2]int{
	{-1, -1}, {-1, 0}, {-1, 1}, {0, 1},
	{1, 1}, {1, 0}, {1, -1}, {0, -1},
}

func ring(grid [][]int, row, col int) []int {
	values := [8]int{}
	black := 0
	for i, direction := range ringDirections {
		r, c := row+direction[0], col+direction[1]
		if r >= 0 && r < len(grid) && c >= 0 && c < len(grid) && grid[r][c] == 1 {
			values[i] = 1
			black++
		}
	}
	if black == 0 || black == len(values) {
		return []int{black}
	}
	// Start at a white-to-black transition so the last and first positions
	// of the ring belong to the same run when both are black.
	result := make([]int, 0, 4)
	for i, value := range values {
		if value == 0 || values[(i+7)%8] != 0 {
			continue
		}
		length := 0
		for length < 8 && values[(i+length)%8] != 0 {
			length++
		}
		result = append(result, length)
	}
	slices.Sort(result)
	return result
}

func validGrid(grid [][]int, n int) bool {
	if len(grid) != n {
		return false
	}
	for _, row := range grid {
		if len(row) != n {
			return false
		}
		for _, value := range row {
			if value != 0 && value != 1 {
				return false
			}
		}
	}
	return true
}

// Verify accepts every legal solution to a public clue set. It never compares
// against generator state, so a different solution to an under-constrained
// board is accepted as well.
func Verify(p Puzzle, grid [][]int) bool {
	if !p.Valid() || !validGrid(grid, p.Size) {
		return false
	}
	n := p.Size
	black := 0
	for r := 0; r < n; r++ {
		for c := 0; c < n; c++ {
			if p.Clues[r][c] != nil && grid[r][c] != 0 {
				return false
			}
			if grid[r][c] == 1 {
				black++
			}
		}
	}
	if black == 0 {
		return false
	}
	for r := 0; r < n-1; r++ {
		for c := 0; c < n-1; c++ {
			if grid[r][c] == 1 && grid[r+1][c] == 1 && grid[r][c+1] == 1 && grid[r+1][c+1] == 1 {
				return false
			}
		}
	}
	seen := make([]bool, n*n)
	queue := make([]int, 0, black)
	for i := 0; i < n*n; i++ {
		if grid[i/n][i%n] == 1 {
			seen[i] = true
			queue = append(queue, i)
			break
		}
	}
	for head := 0; head < len(queue); head++ {
		i := queue[head]
		r, c := i/n, i%n
		for _, direction := range [4][2]int{{-1, 0}, {0, 1}, {1, 0}, {0, -1}} {
			r2, c2 := r+direction[0], c+direction[1]
			if r2 < 0 || r2 >= n || c2 < 0 || c2 >= n {
				continue
			}
			j := r2*n + c2
			if grid[r2][c2] == 1 && !seen[j] {
				seen[j] = true
				queue = append(queue, j)
			}
		}
	}
	if len(queue) != black {
		return false
	}
	for r := 0; r < n; r++ {
		for c := 0; c < n; c++ {
			clue := p.Clues[r][c]
			if clue == nil {
				continue
			}
			want := slices.Clone(clue)
			slices.Sort(want)
			if !slices.Equal(want, ring(grid, r, c)) {
				return false
			}
		}
	}
	return true
}

func hasNeighbor(grid [][]int, r, c int) bool {
	for _, direction := range [4][2]int{{-1, 0}, {0, 1}, {1, 0}, {0, -1}} {
		r2, c2 := r+direction[0], c+direction[1]
		if r2 >= 0 && r2 < len(grid) && c2 >= 0 && c2 < len(grid) && grid[r2][c2] == 1 {
			return true
		}
	}
	return false
}

func canAdd(grid [][]int, r, c int) bool {
	if grid[r][c] == 1 || !hasNeighbor(grid, r, c) {
		return false
	}
	grid[r][c] = 1
	defer func() { grid[r][c] = 0 }()
	for r0 := max(0, r-1); r0 < min(len(grid)-1, r+1); r0++ {
		for c0 := max(0, c-1); c0 < min(len(grid)-1, c+1); c0++ {
			if grid[r0][c0] == 1 && grid[r0+1][c0] == 1 && grid[r0][c0+1] == 1 && grid[r0+1][c0+1] == 1 {
				return false
			}
		}
	}
	return true
}

func clueCandidates(grid [][]int, n int) (all, composite []int) {
	for r := 0; r < n; r++ {
		for c := 0; c < n; c++ {
			if grid[r][c] == 1 {
				continue
			}
			values := ring(grid, r, c)
			i := r*n + c
			all = append(all, i)
			if len(values) > 1 {
				composite = append(composite, i)
			}
		}
	}
	return all, composite
}

func build(level int, seed uint32) (Puzzle, [][]int, bool) {
	n := Size(level)
	rng := random(seed)
	grid := matrix(n, n)
	start := rng.pick(n * n)
	grid[start/n][start%n] = 1
	target := n * n * (30 + rng.pick(21)) / 100
	for count := 1; count < target; {
		candidates := make([]int, 0, n*n)
		for r := 0; r < n; r++ {
			for c := 0; c < n; c++ {
				if canAdd(grid, r, c) {
					candidates = append(candidates, r*n+c)
				}
			}
		}
		if len(candidates) == 0 {
			break
		}
		i := candidates[rng.pick(len(candidates))]
		grid[i/n][i%n] = 1
		count++
	}
	all, composite := clueCandidates(grid, n)
	if len(composite) < 2 || len(all) == 0 {
		return Puzzle{}, nil, false
	}
	// Shuffle with the same PRNG used by the board growth, then force two
	// compound clues and fill a stable moderate fraction of the board.
	for i := len(all) - 1; i > 0; i-- {
		j := rng.pick(i + 1)
		all[i], all[j] = all[j], all[i]
	}
	targetClues := max(4, n*n/3)
	targetClues = min(targetClues, len(all))
	selected := make(map[int]bool, targetClues)
	for _, index := range composite {
		if len(selected) == 2 {
			break
		}
		selected[index] = true
	}
	for _, index := range all {
		if len(selected) >= targetClues {
			break
		}
		selected[index] = true
	}
	clues := make([][][]int, n)
	for r := range clues {
		clues[r] = make([][]int, n)
	}
	for index := range selected {
		r, c := index/n, index%n
		clues[r][c] = append([]int(nil), ring(grid, r, c)...)
	}
	p := Puzzle{Level: level, Size: n, Clues: clues}
	return p, grid, Verify(p, grid)
}

// Generate uses a bounded deterministic retry sequence. The retries are only
// for selecting a wall with useful compound clues, never for solving a board.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	if Size(level) == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	for attempt := uint32(0); attempt < 64; attempt++ {
		candidateSeed := seed + attempt*0x9e3779b9
		if p, solution, ok := build(level, candidateSeed); ok {
			return p, solution, nil
		}
	}
	return Puzzle{}, nil, errors.New("tapa: no eligible wall")
}
