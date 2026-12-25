// Package akari generates and validates Akari (Light Up) puzzles.
package akari

import "errors"

const (
	// White is the public board value for an empty floor cell. PlainWall is an
	// unnumbered black wall. Numbered walls use values 0 through 4.
	White     = -2
	PlainWall = -1
	Floor     = White
	Wall      = PlainWall
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 7}, {2, 8}, {3, 9}}

var ErrLevel = errors.New("invalid akari level")

// ErrDifficulty is retained for game packages that use the older name.
var ErrDifficulty = ErrLevel

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Puzzle contains only the public wall encoding. Walls is row-major and has
// White for floor, PlainWall for an unnumbered wall, and 0..4 for clues.
type Puzzle struct {
	Level      int   `json:"level"`
	Difficulty int   `json:"-"`
	Size       int   `json:"size"`
	Walls      []int `json:"walls"`
}

func (p Puzzle) level() int {
	if p.Level != 0 {
		return p.Level
	}
	return p.Difficulty
}

func (p Puzzle) Valid() bool {
	level, n := p.level(), p.Size
	if n == 0 || n != Size(level) || len(p.Walls) != n*n {
		return false
	}
	white, walls, clues := 0, 0, 0
	for i, value := range p.Walls {
		switch {
		case value == White:
			white++
		case value == PlainWall:
			walls++
		case value >= 0 && value <= 4:
			walls++
			if value > adjacentCount(n, i) {
				return false
			}
			clues++
		default:
			return false
		}
	}
	return white > 0 && walls > 0 && clues > 0
}

type random uint32

func (r *random) pick(n int) int {
	if n <= 1 {
		*r = *r*1664525 + 1013904223
		return 0
	}
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

func (r *random) permutation(n int) []int {
	order := make([]int, n)
	for i := range order {
		j := r.pick(i + 1)
		order[i], order[j] = order[j], i
	}
	return order
}

func adjacentCount(n, index int) int {
	r, c := index/n, index%n
	count := 0
	if r > 0 {
		count++
	}
	if r+1 < n {
		count++
	}
	if c > 0 {
		count++
	}
	if c+1 < n {
		count++
	}
	return count
}

func adjacentBulbs(n, index int, bulbs []int) int {
	r, c := index/n, index%n
	count := 0
	for _, k := range [...]int{index - n, index + n, index - 1, index + 1} {
		if k < 0 || k >= len(bulbs) || (k/n != r && k%n != c) {
			continue
		}
		if bulbs[k] == 1 {
			count++
		}
	}
	return count
}

func visibleBulb(p Puzzle, bulbs []int, index int) bool {
	if bulbs[index] == 1 {
		return true
	}
	n := p.Size
	r, c := index/n, index%n
	for rr := r - 1; rr >= 0; rr-- {
		k := rr*n + c
		if p.Walls[k] != White {
			break
		}
		if bulbs[k] == 1 {
			return true
		}
	}
	for rr := r + 1; rr < n; rr++ {
		k := rr*n + c
		if p.Walls[k] != White {
			break
		}
		if bulbs[k] == 1 {
			return true
		}
	}
	for cc := c - 1; cc >= 0; cc-- {
		k := r*n + cc
		if p.Walls[k] != White {
			break
		}
		if bulbs[k] == 1 {
			return true
		}
	}
	for cc := c + 1; cc < n; cc++ {
		k := r*n + cc
		if p.Walls[k] != White {
			break
		}
		if bulbs[k] == 1 {
			return true
		}
	}
	return false
}

// Verify independently checks all four Akari rules. Any valid solution is
// accepted, and the generated witness is never consulted.
func Verify(p Puzzle, bulbs []int) bool {
	if !p.Valid() || len(bulbs) != len(p.Walls) {
		return false
	}
	n := p.Size
	for i, value := range bulbs {
		if value != 0 && value != 1 {
			return false
		}
		if value == 1 && p.Walls[i] != White {
			return false
		}
	}
	// A bulb must not see another bulb in any of the four directions.
	for i, value := range bulbs {
		if value != 1 {
			continue
		}
		r, c := i/n, i%n
		for rr := r - 1; rr >= 0 && p.Walls[rr*n+c] == White; rr-- {
			if bulbs[rr*n+c] == 1 {
				return false
			}
		}
		for rr := r + 1; rr < n && p.Walls[rr*n+c] == White; rr++ {
			if bulbs[rr*n+c] == 1 {
				return false
			}
		}
		for cc := c - 1; cc >= 0 && p.Walls[r*n+cc] == White; cc-- {
			if bulbs[r*n+cc] == 1 {
				return false
			}
		}
		for cc := c + 1; cc < n && p.Walls[r*n+cc] == White; cc++ {
			if bulbs[r*n+cc] == 1 {
				return false
			}
		}
	}
	for i, wall := range p.Walls {
		if wall == White {
			if !visibleBulb(p, bulbs, i) {
				return false
			}
			continue
		}
		if wall >= 0 && adjacentBulbs(n, i, bulbs) != wall {
			return false
		}
	}
	return true
}

// Generate creates a deterministic board and a separate valid witness. The
// witness is deliberately not part of Puzzle and must never be sent to users.
func Generate(level int, seed uint32) (Puzzle, []int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	total := n * n
	// One bulb in every row and column gives a compact, always-coverable base.
	cols := rng.permutation(n)
	witness := make([]int, total)
	for row, col := range cols {
		witness[row*n+col] = 1
	}
	walls := make([]int, total)
	for i := range walls {
		walls[i] = White
	}
	// Add a randomized, safe wall set. A candidate is retained only when the
	// already-known witness remains a complete legal solution.
	order := rng.permutation(total)
	target := total * (18 + level*4) / 100
	added := 0
	for _, index := range order {
		if witness[index] == 1 {
			continue
		}
		walls[index] = PlainWall
		// Verify requires at least one public clue. Temporarily expose this
		// candidate's true adjacent count while deciding whether the wall is
		// safe, then turn it back into an unnumbered wall below.
		walls[index] = adjacentBulbs(n, index, witness)
		candidate := Puzzle{Level: level, Difficulty: level, Size: n, Walls: walls}
		if Verify(candidate, witness) {
			walls[index] = PlainWall
			added++
			if added >= target {
				break
			}
		} else {
			walls[index] = White
		}
	}
	// Mark a difficulty-dependent share of walls with their true adjacent count.
	wallOrder := make([]int, 0, added)
	for i, value := range walls {
		if value == PlainWall {
			wallOrder = append(wallOrder, i)
		}
	}
	for _, i := range wallOrder {
		mark := rng.pick(100) < 28+level*17
		if mark {
			walls[i] = adjacentBulbs(n, i, witness)
		}
	}
	clueCount := 0
	for _, value := range walls {
		if value >= 0 {
			clueCount++
		}
	}
	for _, i := range wallOrder {
		if clueCount >= level+1 {
			break
		}
		if walls[i] == PlainWall {
			walls[i] = adjacentBulbs(n, i, witness)
			clueCount++
		}
	}
	// Every generated puzzle has at least one clue, including the smallest
	// possible random stream. Prefer a genuine zero clue when one exists.
	hasClue := false
	for _, value := range walls {
		if value >= 0 {
			hasClue = true
			break
		}
	}
	if !hasClue && len(wallOrder) > 0 {
		walls[wallOrder[0]] = adjacentBulbs(n, wallOrder[0], witness)
	}
	p := Puzzle{Level: level, Difficulty: level, Size: n, Walls: walls}
	return p, witness, nil
}
