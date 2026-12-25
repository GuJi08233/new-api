// Package kakuro implements deterministic Kakuro cross-sums puzzles.
package kakuro

import (
	"errors"
	"slices"
)

var ErrDifficulty = errors.New("invalid kakuro difficulty")

// Levels lists the public board size for each difficulty.
var Levels = []Level{{Difficulty: 1, Size: 6}, {Difficulty: 2, Size: 7}, {Difficulty: 3, Size: 8}}

// A dot is a fillable cell. Each connected layout has only runs of two or
// more cells, so no clue gives away a single white square.
var layouts = [][]string{
	{
		"######",
		"#..###",
		"#...##",
		"##...#",
		"###...",
		"####..",
	},
	{
		"#######",
		"#...###",
		"#...###",
		"##....#",
		"##....#",
		"####...",
		"####...",
	},
	{
		"########",
		"#..##..#",
		"#..#...#",
		"#.....##",
		"###...##",
		"###.....",
		"##...#..",
		"##..##..",
	},
}

type Level struct {
	Difficulty int `json:"difficulty"`
	Size       int `json:"size"`
}

// Cell is one public square. Black cells are structural separators. Clue cells
// may carry an across sum, a down sum, or both. White cells are fillable.
// Across and Down are zero for directions that do not start a run.
type Cell struct {
	Kind   string `json:"kind"`
	Across int    `json:"across,omitempty"`
	Down   int    `json:"down,omitempty"`
}

type Puzzle struct {
	Difficulty int    `json:"difficulty"`
	Size       int    `json:"size"`
	Cells      []Cell `json:"cells"`
	Solution   []int  `json:"-"`
}

type random uint32

func (r *random) index(n int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

func (r *random) permutation(n int) []int {
	p := make([]int, n)
	for i := range p {
		j := r.index(i + 1)
		p[i], p[j] = p[j], i
	}
	return p
}

func Size(difficulty int) int {
	if difficulty < 1 || difficulty > len(Levels) {
		return 0
	}
	return Levels[difficulty-1].Size
}

// Generate fills a layout from a permuted Latin square. Each row and column
// uses distinct offsets modulo 9, so the resulting digits never repeat in a
// run, for any seed. Only their sums are copied to the public cells.
func Generate(difficulty int, seed uint32) (*Puzzle, error) {
	n := Size(difficulty)
	if n == 0 {
		return nil, ErrDifficulty
	}
	rng := random(seed)
	rows, cols, digits := rng.permutation(n), rng.permutation(n), rng.permutation(9)
	white := make([]bool, n*n)
	grid := make([]int, n*n)
	for row, line := range layouts[difficulty-1] {
		for col := range len(line) {
			if line[col] == '.' {
				white[row*n+col] = true
				grid[row*n+col] = digits[(rows[row]+cols[col])%9] + 1
			}
		}
	}
	cells := make([]Cell, n*n)
	for i := range cells {
		cells[i] = Cell{Kind: "black"}
		if white[i] {
			cells[i].Kind = "white"
		}
	}
	for row := 0; row < n; row++ {
		for col := 0; col < n; col++ {
			i := row*n + col
			if white[i] {
				continue
			}
			if col+1 < n && white[i+1] {
				cells[i].Kind = "clue"
				cells[i].Across = runSum(row, col+1, n, white, grid, false)
			}
			if row+1 < n && white[i+n] {
				cells[i].Kind = "clue"
				cells[i].Down = runSum(row+1, col, n, white, grid, true)
			}
		}
	}
	puzzle := &Puzzle{Difficulty: difficulty, Size: n, Cells: cells, Solution: grid}
	if !Verify(*puzzle, grid) {
		return nil, errors.New("generated invalid kakuro puzzle")
	}
	return puzzle, nil
}

func runSum(row, col, n int, white []bool, grid []int, vertical bool) int {
	total := 0
	for row >= 0 && row < n && col >= 0 && col < n && white[row*n+col] {
		total += grid[row*n+col]
		if vertical {
			row++
		} else {
			col++
		}
	}
	return total
}

// Valid checks the public layout and all clue/run relationships. It never
// relies on Solution, so a serialized puzzle remains safe to expose.
func (p Puzzle) Valid() bool {
	n := Size(p.Difficulty)
	if n == 0 || p.Size != n || len(p.Cells) != n*n {
		return false
	}
	hasWhite := false
	for i, cell := range p.Cells {
		row, col := i/n, i%n
		switch cell.Kind {
		case "white":
			if row == 0 || col == 0 || cell.Across != 0 || cell.Down != 0 {
				return false
			}
			hasWhite = true
			continue
		case "black":
			if cell.Across != 0 || cell.Down != 0 {
				return false
			}
		case "clue":
			if cell.Across == 0 && cell.Down == 0 {
				return false
			}
		default:
			return false
		}
		// Every maximal run starts after a non-white square. Check both
		// directions even when a clue is missing or the square is black.
		across, down := 0, 0
		for x := col + 1; x < n && p.Cells[row*n+x].Kind == "white"; x++ {
			across++
		}
		for y := row + 1; y < n && p.Cells[y*n+col].Kind == "white"; y++ {
			down++
		}
		if !validRunTarget(cell.Across, across) || !validRunTarget(cell.Down, down) {
			return false
		}
	}
	return hasWhite
}

func validRunTarget(target, length int) bool {
	if length == 0 {
		return target == 0
	}
	if length < 2 || length > 9 {
		return false
	}
	minimum, maximum := length*(length+1)/2, length*(19-length)/2
	return target >= minimum && target <= maximum
}

// Verify independently checks every submitted cell, including that structural
// black and clue squares were not edited.
func Verify(p Puzzle, grid []int) bool {
	if !p.Valid() || len(grid) != p.Size*p.Size {
		return false
	}
	n := p.Size
	for i, value := range grid {
		if p.Cells[i].Kind != "white" {
			if value != 0 {
				return false
			}
			continue
		}
		if value < 1 || value > 9 {
			return false
		}
	}
	for row := 0; row < n; row++ {
		for col := 0; col < n; col++ {
			i := row*n + col
			cell := p.Cells[i]
			if cell.Kind != "clue" {
				continue
			}
			if cell.Across > 0 {
				sum, seen := 0, 0
				for next := col + 1; next < n && p.Cells[row*n+next].Kind == "white"; next++ {
					value := grid[row*n+next]
					bit := 1 << value
					if seen&bit != 0 {
						return false
					}
					seen |= bit
					sum += value
				}
				if sum != cell.Across {
					return false
				}
			}
			if cell.Down > 0 {
				sum, seen := 0, 0
				for next := row + 1; next < n && p.Cells[next*n+col].Kind == "white"; next++ {
					value := grid[next*n+col]
					bit := 1 << value
					if seen&bit != 0 {
						return false
					}
					seen |= bit
					sum += value
				}
				if sum != cell.Down {
					return false
				}
			}
		}
	}
	return true
}

// WhiteCells returns fillable indices in row-major order.
func (p Puzzle) WhiteCells() []int {
	indices := make([]int, 0)
	for i, cell := range p.Cells {
		if cell.Kind == "white" {
			indices = append(indices, i)
		}
	}
	return indices
}

// Public returns a copy without any private answer data.
func (p Puzzle) Public() Puzzle {
	p.Solution = nil
	p.Cells = slices.Clone(p.Cells)
	return p
}
