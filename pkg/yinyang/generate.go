package yinyang

import (
	"bytes"
	"slices"
)

type random uint32

func (rng *random) draw(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

func square(n int) [][]int {
	rows := make([][]int, n)
	cells := make([]int, n*n)
	for r := range rows {
		rows[r] = cells[r*n : (r+1)*n : (r+1)*n]
	}
	return rows
}

// Exit positions run clockwise along the 4n outer edges. At a corner
// either exit is possible. Interior vertices cannot terminate a divider.
func (rng *random) exit(vertex, n int) int {
	r, c := vertex/(n-1)+1, vertex%(n-1)+1
	pos := -1
	if r == 1 {
		pos = c
	} else if r == n-1 {
		pos = 3*n - c
	}
	if (c == 1 || c == n-1) && (pos < 0 || rng.draw(2) == 0) {
		if c == 1 {
			return 4*n - r
		}
		return n + r
	}
	return pos
}

// A single simple path from edge to edge separates two connected colors.
// Visiting every interior grid vertex once also splits every 2x2. Start with
// a snake, join a random end to a neighbor and reverse the intervening path
// (a backbite move). This preserves the Hamiltonian path even if its ends
// temporarily leave the boundary.
func (rng *random) divider(n int) ([]byte, [2]int) {
	m := n - 1
	last := m*m - 1
	path := make([]byte, last+1)
	for i := 0; i <= last; i++ {
		v := i
		if (i/m)%2 == 1 {
			v += m - 1 - 2*(i%m)
		}
		path[i] = byte(v)
	}
	best := slices.Clone(path)
	exits := [2]int{1, 2*n + 1}
	for range 2 * m * m {
		move := rng.draw(8)
		end := int(path[(move/4)*last])
		d := directions[move%4]
		r, c := end/m+d[0], end%m+d[1]
		if r < 0 || r >= m || c < 0 || c >= m {
			continue
		}
		j := bytes.IndexByte(path, byte(r*m+c))
		lo, hi := 0, j-1
		if move >= 4 {
			lo, hi = j+1, last
		}
		if lo >= hi {
			continue
		}
		slices.Reverse(path[lo : hi+1])
		a, b := rng.exit(int(path[0]), n), rng.exit(int(path[last]), n)
		if a < 0 || b < 0 {
			continue
		}
		// Each side is a tree. Counting exposed edges gives
		// 2*area = n*n - 2*n + boundary length on that side.
		length := max(a, b) - min(a, b)
		if length >= 2*n-n*n/5 && length <= 2*n+n*n/5 {
			copy(best, path)
			exits = [2]int{a, b}
		}
	}
	return best, exits
}

// Only flip a leaf into an adjacent opposite color: removing one leaf
// cannot split its tree, and adding a neighbor keeps the other connected.
// The only squares that can change are those touching the leaf.
func safeFlip(grid [][]int, r, c int) bool {
	n := len(grid)
	old := grid[r][c]
	same := 0
	for _, d := range directions {
		y, x := r+d[0], c+d[1]
		if y >= 0 && y < n && x >= 0 && x < n && grid[y][x] == old {
			same++
		}
	}
	if same != 1 {
		return false
	}
	for _, y := range [2]int{r - 1, r + 1} {
		for _, x := range [2]int{c - 1, c + 1} {
			if y >= 0 && y < n && x >= 0 && x < n && grid[y][c] != old && grid[r][x] != old && grid[y][x] != old {
				return false
			}
		}
	}
	grid[r][c] = 3 - old
	return true
}

func (rng *random) layout(n int) [][]int {
	path, exits := rng.divider(n)
	grid := square(n)
	m := n - 1
	// Mark crossings on the top row and down each column, then toggle
	// color at each crossing. Bottom exits are outside this scan.
	for _, pos := range exits {
		switch pos / n {
		case 0:
			grid[0][pos] = 1
		case 1:
			grid[pos-n][n-1] = 1
		case 3:
			grid[4*n-pos][0] = 1
		}
	}
	for i, vertex := range path[1:] {
		a, b := int(vertex), int(path[i])
		if a/m == b/m {
			grid[a/m+1][max(a, b)%m] = 1
		}
	}
	white := 0
	for r, row := range grid {
		for c, wall := range row {
			var color int
			switch {
			case r > 0:
				color = grid[r-1][c]
			case c > 0:
				color = row[c-1]
			default:
				color = rng.draw(2) + 1
			}
			if wall == 1 {
				color = 3 - color
			}
			row[c] = color
			if color == 1 {
				white++
			}
		}
	}
	// Try both sides of each exit in random order. A leaf flip moves
	// the interface along the perimeter by one cell.
	for _, pos := range exits {
		first := rng.draw(2)
		for step := range 2 {
			side := pos%n - (first ^ step)
			r, c := 0, side
			switch pos / n {
			case 1:
				r, c = side, n-1
			case 2:
				r, c = n-1, n-1-side
			case 3:
				r, c = n-1-side, 0
			}
			next := white + 2*grid[r][c] - 3
			if 5*next >= 2*n*n && 5*next <= 3*n*n && safeFlip(grid, r, c) {
				white = next
				break
			}
		}
	}
	if rng.draw(2) == 1 {
		for r, row := range grid {
			for c := range r {
				row[c], grid[c][r] = grid[c][r], row[c]
			}
		}
	}
	return grid
}

// Generate reveals one or two clues per disjoint 2x2 tile, in shuffled
// order. Every tile contains both colors, so exact quotas need no retries.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	grid := rng.layout(n)
	clues := square(n)
	tiles := n * n / 4
	var order [MaxSize * MaxSize / 4]int
	for i := range tiles {
		j := rng.draw(i + 1)
		order[i], order[j] = order[j], i
	}
	count := [...]int{14, 24, 32}[level-1]
	first := rng.draw(2)
	for i := range count {
		tile := order[i%tiles]
		r, c := tile/(n/2)*2, tile%(n/2)*2
		color := 1 + ((i + first) % 2)
		if i >= tiles {
			// The second clue in a tile always has the other color.
			color = 2 - ((i - tiles + first) % 2)
		}
		start := rng.draw(4)
		for k := range 4 {
			j := (start + k) % 4
			y, x := r+j/2, c+j%2
			if grid[y][x] == color {
				clues[y][x] = color
				break
			}
		}
	}
	return Puzzle{Level: level, Size: n, Clues: clues}, grid, nil
}
