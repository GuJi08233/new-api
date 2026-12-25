// Package battleship generates solitaire fleet puzzles and checks their public constraints.
package battleship

import (
	"errors"
	"slices"
)

type Level struct {
	Level int   `json:"level"`
	Size  int   `json:"size"`
	Fleet []int `json:"fleet"` // One length per ship, longest first.
}

var Levels = []Level{
	{1, 6, []int{3, 2, 2, 1, 1, 1}},
	{2, 8, []int{4, 3, 3, 2, 2, 2, 1, 1, 1, 1}},
	{3, 10, []int{4, 3, 3, 2, 2, 2, 1, 1, 1, 1}},
}
var ErrLevel = errors.New("invalid battleship level")

// Directions point towards the exposed end. Coordinates are zero-based.
type Hint struct {
	Row  int    `json:"row"`
	Col  int    `json:"col"`
	Type string `json:"type"`
}

type Puzzle struct {
	Level    int    `json:"level"`
	Size     int    `json:"size"`
	Fleet    []int  `json:"fleet"`
	RowClues []int  `json:"row_clues"`
	ColClues []int  `json:"col_clues"`
	Hints    []Hint `json:"hints"`
}

func (p Puzzle) HullCells() int {
	count := 0
	for _, size := range p.Fleet {
		count += size
	}
	return count
}

func (p Puzzle) Valid() bool {
	if p.Level < 1 || p.Level > len(Levels) {
		return false
	}
	spec := Levels[p.Level-1]
	n := spec.Size
	if p.Size != n || !slices.Equal(p.Fleet, spec.Fleet) {
		return false
	}
	for _, clues := range [][]int{p.RowClues, p.ColClues} {
		if len(clues) != n {
			return false
		}
		sum := 0
		for _, value := range clues {
			if value < 0 || value > n {
				return false
			}
			sum += value
		}
		if sum != p.HullCells() {
			return false
		}
	}
	seen := make([]bool, n*n)
	for _, h := range p.Hints {
		r, c := h.Row, h.Col
		if r < 0 || c < 0 || r >= n || c >= n || seen[r*n+c] {
			return false
		}
		seen[r*n+c] = true
		switch h.Type {
		case "water", "sub", "mid", "north", "south", "east", "west":
		default:
			return false
		}
	}
	return true
}

type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

type ship struct {
	start, step, length int
}

// Place longest first. A blocked square is either occupied or in the halo
// of a previous ship. Enumerate each legal segment once, including singles.
func (rng *random) place(spec Level) []ship {
	n := spec.Size
	blocked := make([]bool, n*n)
	fleet := make([]ship, 0, len(spec.Fleet))
	options := make([]ship, 0, 2*n*n)
	for _, length := range spec.Fleet {
		options = options[:0]
		for i, unavailable := range blocked {
			if unavailable {
				continue
			}
			for _, step := range [2]int{1, n} {
				if step == 1 && i%n+length > n || step == n && (length == 1 || i/n+length > n) {
					continue
				}
				k := 1
				for k < length && !blocked[i+k*step] {
					k++
				}
				if k == length {
					options = append(options, ship{i, step, length})
				}
			}
		}
		if len(options) == 0 {
			return nil
		}
		s := options[rng.pick(len(options))]
		fleet = append(fleet, s)
		end := s.start + (length-1)*s.step
		for r := max(0, s.start/n-1); r <= min(n-1, end/n+1); r++ {
			for c := max(0, s.start%n-1); c <= min(n-1, end%n+1); c++ {
				blocked[r*n+c] = true
			}
		}
	}
	return fleet
}

// Generate returns the witness separately so it never enters session state.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	if level < 1 || level > len(Levels) {
		return Puzzle{}, nil, ErrLevel
	}
	spec := Levels[level-1]
	rng := random(seed)
	for attempt := range 65 {
		// The last attempt uses a golden seed with a first-pass fit on
		// all three sizes. This bounds restarts on the dense 8x8 board.
		if attempt == 64 {
			rng = 1
		}
		ships := rng.place(spec)
		if ships == nil {
			continue
		}
		p, grid := rng.clues(spec, ships)
		if len(p.Hints) == []int{6, 5, 3}[level-1] && p.hiddenWater() >= 2 {
			return p, grid, nil
		}
	}
	return Puzzle{}, nil, errors.New("could not place battleship fleet")
}

// After filling every line already satisfied by the hints, the remaining
// cells must still include water. Otherwise every blank is a ship.
func (p Puzzle) hiddenWater() int {
	rows, cols := slices.Clone(p.RowClues), slices.Clone(p.ColClues)
	hull := p.HullCells()
	for _, h := range p.Hints {
		if h.Type != "water" {
			rows[h.Row]--
			cols[h.Col]--
			hull--
		}
	}
	blanks := 0
	for _, row := range rows {
		if row == 0 {
			continue
		}
		for _, col := range cols {
			if col > 0 {
				blanks++
			}
		}
	}
	for _, h := range p.Hints {
		if rows[h.Row] > 0 && cols[h.Col] > 0 {
			blanks--
		}
	}
	return blanks - hull
}

func (rng *random) clues(spec Level, ships []ship) (Puzzle, [][]int) {
	n, level := spec.Size, spec.Level
	p := Puzzle{Level: level, Size: n, Fleet: slices.Clone(spec.Fleet), RowClues: make([]int, n), ColClues: make([]int, n)}
	grid := make([][]int, n)
	for r := range n {
		grid[r] = make([]int, n)
	}
	for _, s := range ships {
		for k := range s.length {
			i := s.start + k*s.step
			grid[i/n][i%n] = 1
			p.RowClues[i/n]++
			p.ColClues[i%n]++
		}
	}
	// One clue per distinct ship. Lead with a directional or middle
	// clue on a multi-cell ship to provide a deduction on every board.
	for i := range []int{3, 3, 2}[level-1] {
		last := len(ships)
		if i == 0 {
			last = slices.Index(spec.Fleet, 1)
		}
		j := i + rng.pick(last-i)
		ships[i], ships[j] = ships[j], ships[i]
		s := ships[i]
		k := rng.pick(s.length)
		cell := s.start + k*s.step
		kind := "mid"
		switch {
		case s.length == 1:
			kind = "sub"
		case k == 0 && s.step == 1:
			kind = "west"
		case k == 0:
			kind = "north"
		case k == s.length-1 && s.step == 1:
			kind = "east"
		case k == s.length-1:
			kind = "south"
		}
		p.Hints = append(p.Hints, Hint{cell / n, cell % n, kind})
	}
	// Skip water already implied by zero lines or by nearby hull clues.
	var water []Hint
	for r, row := range grid {
		for c, v := range row {
			if v != 0 || p.RowClues[r] == 0 || p.ColClues[c] == 0 {
				continue
			}
			near := false
			for _, h := range p.Hints {
				if r >= h.Row-1 && r <= h.Row+1 && c >= h.Col-1 && c <= h.Col+1 {
					near = true
					break
				}
			}
			if !near {
				water = append(water, Hint{r, c, "water"})
			}
		}
	}
	for i := range min(len(water), 4-level) {
		j := i + rng.pick(len(water)-i)
		water[i], water[j] = water[j], water[i]
		p.Hints = append(p.Hints, water[i])
	}
	return p, grid
}

func occupied(grid [][]int, r, c int) bool {
	return r >= 0 && c >= 0 && r < len(grid) && c < len(grid) && grid[r][c] == 1
}

func shape(grid [][]int, r, c int) string {
	if grid[r][c] == 0 {
		return "water"
	}
	up, down := occupied(grid, r-1, c), occupied(grid, r+1, c)
	left, right := occupied(grid, r, c-1), occupied(grid, r, c+1)
	switch {
	case up && down || left && right:
		return "mid"
	case up:
		return "south"
	case down:
		return "north"
	case left:
		return "east"
	case right:
		return "west"
	default:
		return "sub"
	}
}

// Verify uses only the clues. A bend or junction always has a diagonal
// pair around the corner. After excluding those pairs each component is
// exactly one run, counted once at its top or left endpoint.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	for _, row := range grid {
		if len(row) != n {
			return false
		}
	}
	for _, h := range p.Hints {
		if shape(grid, h.Row, h.Col) != h.Type {
			return false
		}
	}
	remaining := make([]int, n+1)
	for _, length := range p.Fleet {
		remaining[length]++
	}
	cols := make([]int, n)
	for r, row := range grid {
		count := 0
		for c, v := range row {
			if v == 0 {
				continue
			}
			if v != 1 || occupied(grid, r-1, c-1) || occupied(grid, r-1, c+1) {
				return false
			}
			count++
			cols[c]++
			if occupied(grid, r-1, c) || occupied(grid, r, c-1) {
				continue
			}
			length := 1
			dr, dc := 0, 1
			if occupied(grid, r+1, c) {
				dr, dc = 1, 0
			}
			for occupied(grid, r+length*dr, c+length*dc) {
				length++
			}
			remaining[length]--
			if remaining[length] < 0 {
				return false
			}
		}
		if count != p.RowClues[r] {
			return false
		}
	}
	for _, count := range remaining {
		if count != 0 {
			return false
		}
	}
	return slices.Equal(cols, p.ColClues)
}
