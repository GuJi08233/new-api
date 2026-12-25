// Package mosaic generates and verifies Fill-a-Pix puzzles.
package mosaic

import "errors"

var ErrDifficulty = errors.New("invalid mosaic difficulty")

type Level struct {
	Difficulty int `json:"difficulty"`
	Size       int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 7}, {3, 9}}

func Size(difficulty int) int {
	if difficulty < 1 || difficulty > len(Levels) {
		return 0
	}
	return Levels[difficulty-1].Size
}

// Puzzle holds only public clues in row-major order. A zero is a clue too.
type Puzzle struct {
	Difficulty int   `json:"difficulty"`
	Size       int   `json:"size"`
	Clues      []int `json:"clues"`
}

type random uint32

func (r *random) pick(n int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

// Generate constructs a deduction path, keeping the witness separate from
// the public puzzle. Each new clue forces all its still unknown cells to be
// the same colour. Players can therefore solve the board without guessing.
func Generate(difficulty int, seed uint32) (Puzzle, []int, error) {
	n := Size(difficulty)
	if n == 0 {
		return Puzzle{}, nil, ErrDifficulty
	}
	rng := random(seed)
	total := n * n
	p := Puzzle{Difficulty: difficulty, Size: n, Clues: make([]int, total)}
	grid, order := make([]int, total), make([]int, total)
	areas := make([][]int, total)
	for i := range grid {
		grid[i], p.Clues[i] = -1, -1
		j := rng.pick(i + 1)
		order[i], order[j] = order[j], i
		areas[i] = make([]int, 0, 9)
		for y := max(0, i/n-1); y <= min(n-1, i/n+1); y++ {
			for x := max(0, i%n-1); x <= min(n-1, i%n+1); x++ {
				areas[i] = append(areas[i], y*n+x)
			}
		}
	}

	filled, black, clues := 0, 0, 0
	// Start at a shuffled corner. While any cells remain unknown, a
	// neighbour of a fully resolved area can expose at most three new
	// cells. Each pass thus resolves at least one cell, with no retries.
	maxNew := 4
	for filled < total {
		for _, i := range order {
			if p.Clues[i] >= 0 {
				continue
			}
			unknown, dark := 0, 0
			for _, k := range areas[i] {
				switch grid[k] {
				case -1:
					unknown++
				case 1:
					dark++
				}
			}
			if unknown == 0 || unknown > maxNew {
				continue
			}
			// Prefer mixed clues after the opening. Reserve enough cells
			// of each colour to keep the image between 40% and 65% ink.
			colour := rng.pick(2)
			known := len(areas[i]) - unknown
			if known > 0 && dark == 0 {
				colour = 1
			} else if known > 0 && dark == known {
				colour = 0
			}
			if (black+unknown)*100 > total*65 {
				colour = 0
			} else if (filled-black+unknown)*100 > total*60 {
				colour = 1
			}
			for _, k := range areas[i] {
				if grid[k] == -1 {
					grid[k] = colour
				}
			}
			p.Clues[i] = dark + colour*unknown
			black += colour * unknown
			filled += unknown
			clues++
			maxNew = 3
			break
		}
	}

	// Extra cross-checks on smaller boards give beginners more entry points.
	minCluePercent := [...]int{56, 48, 40}[difficulty-1]
	for _, i := range order {
		if clues*100 >= total*minCluePercent {
			break
		}
		if p.Clues[i] == -1 {
			sum := 0
			for _, k := range areas[i] {
				sum += grid[k]
			}
			p.Clues[i] = sum
			clues++
		}
	}
	return p, grid, nil
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n == 0 || n != Size(p.Difficulty) || len(p.Clues) != n*n {
		return false
	}
	hasClue := false
	for i, clue := range p.Clues {
		if clue == -1 {
			continue
		}
		height, width := 3, 3
		if i/n == 0 || i/n == n-1 {
			height--
		}
		if i%n == 0 || i%n == n-1 {
			width--
		}
		if clue < 0 || clue > height*width {
			return false
		}
		hasClue = true
	}
	return hasClue
}

// Verify checks only the submitted bitmap and the published clues. Neither
// the seed, the witness nor generation constraints are part of the rules.
func Verify(p Puzzle, grid []int) bool {
	if !p.Valid() || len(grid) != len(p.Clues) {
		return false
	}
	for _, cell := range grid {
		if cell != 0 && cell != 1 {
			return false
		}
	}
	n := p.Size
	for i, clue := range p.Clues {
		if clue == -1 {
			continue
		}
		sum := 0
		for dy := -1; dy <= 1; dy++ {
			for dx := -1; dx <= 1; dx++ {
				y, x := i/n+dy, i%n+dx
				if y >= 0 && y < n && x >= 0 && x < n {
					sum += grid[y*n+x]
				}
			}
		}
		if sum != clue {
			return false
		}
	}
	return true
}
