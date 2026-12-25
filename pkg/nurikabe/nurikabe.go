// Package nurikabe implements the Nurikabe island-and-sea logic puzzle.
package nurikabe

import "errors"

var ErrDifficulty = errors.New("invalid nurikabe difficulty")

// Puzzle is the public part of a Nurikabe board. Clues are row-major and -1
// denotes a cell without a number. The private answer is deliberately not a
// field of this type, so serialising a puzzle cannot disclose it.
type Puzzle struct {
	Difficulty int   `json:"difficulty"`
	Size       int   `json:"size"`
	Clues      []int `json:"clues"`
}

// Solution is used by the generator tests and golden fixtures. true means the
// cell belongs to an island. Controllers never send this value to clients.
type Solution struct {
	Cells []bool `json:"cells"`
}

func Size(difficulty int) int {
	if difficulty < 1 || difficulty > 3 {
		return 0
	}
	return 3 + 2*difficulty
}

func (p Puzzle) Valid() bool {
	if p.Size == 0 || p.Size != Size(p.Difficulty) || len(p.Clues) != p.Size*p.Size {
		return false
	}
	hasClue := false
	for _, clue := range p.Clues {
		if clue == 0 || clue < -1 || clue > p.Size*p.Size {
			return false
		}
		if clue > 0 {
			hasClue = true
		}
	}
	return hasClue
}

// These compact, hand-checked templates have connected seas, no 2×2 sea
// pools, and several islands of different sizes. They are deliberately kept
// small and immutable so generation has no retry loop or hidden answer state.
var templates = map[int]string{
	5: ".###." +
		"...#." +
		".#..." +
		".#.#." +
		".#.#.",
	7: "#..#.#." +
		".#...#." +
		"...###." +
		"#.#..#." +
		"...#..." +
		".#.#.#." +
		".#...##",
	9: "........." +
		".#.#.#.#." +
		".#..##..." +
		"#.#....#." +
		"#.#.#.#.." +
		".......#." +
		"#.#.##..." +
		"#......#." +
		"##.###...",
}

func transformCell(size, transform, row, col int) (int, int) {
	switch transform {
	case 1:
		return col, size - 1 - row
	case 2:
		return size - 1 - row, size - 1 - col
	case 3:
		return size - 1 - col, row
	case 4:
		return row, size - 1 - col
	case 5:
		return size - 1 - row, col
	case 6:
		return col, row
	case 7:
		return size - 1 - col, size - 1 - row
	default:
		return row, col
	}
}

func transformedCells(difficulty int, seed uint32) ([]bool, error) {
	size := Size(difficulty)
	pattern, ok := templates[size]
	if !ok {
		return nil, ErrDifficulty
	}
	transform := int(seed % 8)
	cells := make([]bool, size*size)
	for index, mark := range pattern {
		if mark != '#' {
			continue
		}
		row, col := index/size, index%size
		row, col = transformCell(size, transform, row, col)
		cells[row*size+col] = true
	}
	return cells, nil
}

func islandClues(cells []bool, size int) []int {
	clues := make([]int, size*size)
	for i := range clues {
		clues[i] = -1
	}
	seen := make([]bool, len(cells))
	for start, white := range cells {
		if !white || seen[start] {
			continue
		}
		queue := []int{start}
		seen[start] = true
		component := make([]int, 0, 4)
		for head := 0; head < len(queue); head++ {
			cell := queue[head]
			component = append(component, cell)
			row, col := cell/size, cell%size
			for _, next := range [][2]int{{row - 1, col}, {row + 1, col}, {row, col - 1}, {row, col + 1}} {
				nr, nc := next[0], next[1]
				if nr < 0 || nr >= size || nc < 0 || nc >= size {
					continue
				}
				index := nr*size + nc
				if cells[index] && !seen[index] {
					seen[index] = true
					queue = append(queue, index)
				}
			}
		}
		clues[component[0]] = len(component)
	}
	return clues
}

// Generate deterministically reconstructs one of the verified templates and
// applies one of the eight board symmetries. The returned solution is for
// server-side tests only.
func Generate(difficulty int, seed uint32) (Puzzle, Solution, error) {
	if Size(difficulty) == 0 {
		return Puzzle{}, Solution{}, ErrDifficulty
	}
	solution, err := transformedCells(difficulty, seed)
	if err != nil {
		return Puzzle{}, Solution{}, err
	}
	clues := islandClues(solution, Size(difficulty))
	// Every island keeps its one number. Blank cells are still useful as the
	// sea and as unnumbered island cells, while removing an island's only clue
	// would violate the Nurikabe rules themselves.
	return Puzzle{Difficulty: difficulty, Size: Size(difficulty), Clues: clues}, Solution{Cells: solution}, nil
}

func adjacent(size, cell int) []int {
	row, col := cell/size, cell%size
	result := make([]int, 0, 4)
	for _, next := range [][2]int{{row - 1, col}, {row + 1, col}, {row, col - 1}, {row, col + 1}} {
		if next[0] >= 0 && next[0] < size && next[1] >= 0 && next[1] < size {
			result = append(result, next[0]*size+next[1])
		}
	}
	return result
}

// Verify checks all four Nurikabe axioms independently of the generator.
// Every white island must have exactly one clue of its exact size, the sea
// must be one orthogonally connected component, and no 2×2 sea pool is legal.
func Verify(p Puzzle, cells []bool) bool {
	if !p.Valid() || len(cells) != p.Size*p.Size {
		return false
	}
	size := p.Size
	clueCount := 0
	for i, clue := range p.Clues {
		if clue > 0 {
			clueCount++
			if !cells[i] {
				return false
			}
		}
	}
	if clueCount == 0 {
		return false
	}

	seenWhite := make([]bool, len(cells))
	for start, white := range cells {
		if !white || seenWhite[start] {
			continue
		}
		queue := []int{start}
		seenWhite[start] = true
		cluesInIsland := 0
		islandSize := 0
		clueValue := 0
		for head := 0; head < len(queue); head++ {
			cell := queue[head]
			islandSize++
			if p.Clues[cell] > 0 {
				cluesInIsland++
				clueValue = p.Clues[cell]
			}
			for _, next := range adjacent(size, cell) {
				if cells[next] && !seenWhite[next] {
					seenWhite[next] = true
					queue = append(queue, next)
				}
			}
		}
		if cluesInIsland != 1 || clueValue != islandSize {
			return false
		}
	}

	seaStart := -1
	seaCount := 0
	for i, white := range cells {
		if !white {
			seaCount++
			if seaStart < 0 {
				seaStart = i
			}
		}
	}
	if seaStart < 0 {
		return false
	}
	for row := 0; row < size-1; row++ {
		for col := 0; col < size-1; col++ {
			if !cells[row*size+col] && !cells[row*size+col+1] &&
				!cells[(row+1)*size+col] && !cells[(row+1)*size+col+1] {
				return false
			}
		}
	}
	seenSea := make([]bool, len(cells))
	queue := []int{seaStart}
	seenSea[seaStart] = true
	connected := 0
	for head := 0; head < len(queue); head++ {
		cell := queue[head]
		connected++
		for _, next := range adjacent(size, cell) {
			if !cells[next] && !seenSea[next] {
				seenSea[next] = true
				queue = append(queue, next)
			}
		}
	}
	return connected == seaCount
}
