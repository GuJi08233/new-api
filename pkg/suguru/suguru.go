// Package suguru generates and verifies classic Suguru (Tectonic) puzzles.
package suguru

import "errors"

const (
	MaxSize       = 10
	MaxRegionSize = 5
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{Level: 1, Size: 6}, {Level: 2, Size: 8}, {Level: 3, Size: 10}}
var ErrLevel = errors.New("invalid suguru level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level   int     `json:"level"`
	Size    int     `json:"size"`
	Regions [][]int `json:"regions"`
	Clues   [][]int `json:"clues"`
}

func square(rows [][]int, n int) bool {
	if len(rows) != n {
		return false
	}
	for _, row := range rows {
		if len(row) != n {
			return false
		}
	}
	return true
}

// areas independently flood-fills every label. A label may have one connected
// component only and labels are dense, which rejects forged or duplicated walls.
func (p Puzzle) areas() *[MaxSize * MaxSize]int {
	n := p.Size
	if n <= 0 || Size(p.Level) != n || !square(p.Regions, n) || !square(p.Clues, n) {
		return nil
	}
	var seen [MaxSize * MaxSize]bool
	var area [MaxSize * MaxSize]int
	count, largest := 0, -1
	for i := 0; i < n*n; i++ {
		if seen[i] {
			continue
		}
		id := p.Regions[i/n][i%n]
		if id < 0 || id >= n*n || area[id] != 0 {
			return nil
		}
		count++
		if id > largest {
			largest = id
		}
		queue := make([]int, 0, MaxRegionSize)
		queue = append(queue, i)
		seen[i] = true
		for head := 0; head < len(queue); head++ {
			r, c := queue[head]/n, queue[head]%n
			for _, point := range [][2]int{{r - 1, c}, {r + 1, c}, {r, c - 1}, {r, c + 1}} {
				y, x := point[0], point[1]
				if y < 0 || y >= n || x < 0 || x >= n {
					continue
				}
				j := y*n + x
				if seen[j] || p.Regions[y][x] != id {
					continue
				}
				if len(queue) == MaxRegionSize {
					return nil
				}
				seen[j] = true
				queue = append(queue, j)
			}
		}
		area[id] = len(queue)
	}
	if largest+1 != count {
		return nil
	}
	return &area
}

// consistent validates either the clues as a partial board or a complete
// candidate. Every region is a permutation of 1..S, and the king graph has no
// repeated digit on any of its eight edges.
func (p Puzzle) consistent(area *[MaxSize * MaxSize]int, grid [][]int, partial bool) bool {
	n := p.Size
	if !square(grid, n) {
		return false
	}
	var used [MaxSize * MaxSize]int
	for r, row := range grid {
		for c, v := range row {
			if partial && v == 0 {
				continue
			}
			id := p.Regions[r][c]
			if v < 1 || v > area[id] || used[id]&(1<<v) != 0 {
				return false
			}
			used[id] |= 1 << v
			if clue := p.Clues[r][c]; clue != 0 && v != clue {
				return false
			}
			// Check each horizontal, vertical and diagonal pair once.
			if c > 0 && row[c-1] == v {
				return false
			}
			if r > 0 {
				for x := max(0, c-1); x <= min(n-1, c+1); x++ {
					if grid[r-1][x] == v {
						return false
					}
				}
			}
		}
	}
	return true
}

func (p Puzzle) Valid() bool {
	area := p.areas()
	if area == nil {
		return false
	}
	return p.consistent(area, p.Clues, true)
}

// Verify accepts every legal completion of the public clues. It deliberately
// never compares against the generator's private witness.
func Verify(p Puzzle, grid [][]int) bool {
	area := p.areas()
	return area != nil && p.consistent(area, grid, false)
}

type random uint32

func (r *random) next(n int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

func matrix(n int) [][]int {
	m := make([][]int, n)
	cells := make([]int, n*n)
	for i := range m {
		m[i] = cells[i*n : (i+1)*n]
	}
	return m
}

func (r *random) shuffle(values []int) {
	for i := len(values) - 1; i > 0; i-- {
		j := r.next(i + 1)
		values[i], values[j] = values[j], values[i]
	}
}

// Generate starts each row with one of two disjoint pairs of digits,
// alternating the pair by row and choosing its phase independently.
// Every 2×2 therefore has all four digits, even across block boundaries.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	digits := []int{1, 2, 3, 4}
	rng.shuffle(digits)
	transpose := rng.next(2) == 1
	regions, grid := matrix(n), matrix(n)
	fours := make([]int, 0, n*n/4)
	for r := 0; r < n; r++ {
		phase := rng.next(2)
		for c := 0; c < n; c++ {
			y, x := r, c
			if transpose {
				y, x = c, r
			}
			regions[y][x] = (y/2)*(n/2) + x/2
			grid[y][x] = digits[(r%2)*2+(c+phase)%2]
			if grid[y][x] == 4 {
				fours = append(fours, y*n+x)
			}
		}
	}

	// Pair untouched blocks across a random edge of the 4. Moving that
	// corner leaves a connected 1..3 and extends its neighbour to 1..5.
	// Only former 4s become 5s, so no two of them can touch.
	rng.shuffle(fours)
	var paired [MaxSize * MaxSize / 4]bool
	for _, index := range fours {
		r, c := index/n, index%n
		from := regions[r][c]
		if paired[from] {
			continue
		}
		edges := [2][2]int{{r + 2*(r%2) - 1, c}, {r, c + 2*(c%2) - 1}}
		first := rng.next(2)
		for k := 0; k < 2; k++ {
			y, x := edges[first^k][0], edges[first^k][1]
			if y < 0 || y >= n || x < 0 || x >= n {
				continue
			}
			to := regions[y][x]
			if paired[to] {
				continue
			}
			paired[from], paired[to] = true, true
			regions[r][c], grid[r][c] = to, 5
			break
		}
	}

	clues := matrix(n)
	count := n * n * (35 + rng.next(14)) / 100
	order := make([]int, n*n)
	for i := range order {
		order[i] = i
	}
	rng.shuffle(order)
	for _, index := range order[:count] {
		clues[index/n][index%n] = grid[index/n][index%n]
	}
	p := Puzzle{Level: level, Size: n, Regions: regions, Clues: clues}
	if !Verify(p, grid) {
		return Puzzle{}, nil, errors.New("generated invalid suguru solution")
	}
	return p, grid, nil
}
