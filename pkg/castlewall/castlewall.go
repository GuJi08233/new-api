// Package castlewall generates Castle Wall puzzles and verifies arbitrary loops
// against the public clues. Coordinates identify cell centers, starting at zero.
package castlewall

import "errors"

const (
	MaxSize = 10
	White   = 1
	Black   = 2
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid castlewall level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Clue struct {
	Row   int `json:"row"`
	Col   int `json:"col"`
	Color int `json:"color"`
	Dir   int `json:"dir"` // 0 for a plain wall, then up, right, down, left.
	Value int `json:"value"`
}

type Puzzle struct {
	Level int    `json:"level"`
	Size  int    `json:"size"`
	Clues []Clue `json:"clues"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || len(p.Clues) == 0 || len(p.Clues) > n*n-4 {
		return false
	}
	var seen [MaxSize * MaxSize]bool
	for _, w := range p.Clues {
		r, c := w.Row, w.Col
		if r < 0 || r >= n || c < 0 || c >= n || seen[r*n+c] || (w.Color != White && w.Color != Black) {
			return false
		}
		seen[r*n+c] = true
		if w.Color == White && (r == 0 || c == 0 || r == n-1 || c == n-1) {
			return false
		}
		// The edge touching the wall can never contribute.
		distance := [5]int{0, r, n - 1 - c, n - 1 - r, c}
		if w.Dir < 0 || w.Dir > 4 || w.Value < 0 || w.Value > max(0, distance[w.Dir]-1) {
			return false
		}
	}
	return true
}

type Answer struct {
	HLinks [][]int `json:"hLinks"`
	VLinks [][]int `json:"vLinks"`
}

func (a Answer) Length() int {
	count := 0
	for _, rows := range [][][]int{a.HLinks, a.VLinks} {
		for _, row := range rows {
			for _, v := range row {
				count += v
			}
		}
	}
	return count
}

func validLinks(m [][]int, rows, cols int) bool {
	if len(m) != rows {
		return false
	}
	for _, row := range m {
		if len(row) != cols {
			return false
		}
		for _, v := range row {
			if v != 0 && v != 1 {
				return false
			}
		}
	}
	return true
}

// Verify checks a connected 2-regular graph, then checks each wall. It does
// not require full coverage, a particular traversal order or a generator seed.
func Verify(p Puzzle, a Answer) bool {
	n := p.Size
	if !p.Valid() || !validLinks(a.HLinks, n, n-1) || !validLinks(a.VLinks, n-1, n) {
		return false
	}
	var neighbors [MaxSize * MaxSize][2]int
	var degree [MaxSize * MaxSize]int
	start, count := 0, 0
	for i := 0; i < n*n; i++ {
		r, c := i/n, i%n
		for d, linked := range [4]bool{
			r > 0 && a.VLinks[r-1][c] == 1, c+1 < n && a.HLinks[r][c] == 1,
			r+1 < n && a.VLinks[r][c] == 1, c > 0 && a.HLinks[r][c-1] == 1,
		} {
			if !linked {
				continue
			}
			if degree[i] == 2 {
				return false
			}
			neighbors[i][degree[i]] = i + [4]int{-n, 1, n, -1}[d]
			degree[i]++
		}
		if degree[i] == 1 {
			return false
		}
		if degree[i] == 2 {
			start = i
			count++
		}
	}
	if count < 4 {
		return false
	} // Each visited vertex accounts for one edge.
	for _, w := range p.Clues {
		if degree[w.Row*n+w.Col] != 0 {
			return false
		}
	}
	queue := make([]int, 1, count)
	queue[0] = start
	degree[start] = 0
	for head := 0; head < len(queue); head++ {
		for _, j := range neighbors[queue[head]] {
			if degree[j] != 0 {
				degree[j] = 0
				queue = append(queue, j)
			}
		}
	}
	if len(queue) != count {
		return false
	}
	for _, w := range p.Clues {
		r, c := w.Row, w.Col
		// Ray upwards at column c + epsilon. At the last column this
		// lies outside the board. No ray intersects a loop vertex.
		parity := 0
		if c < n-1 {
			for y := 0; y < r; y++ {
				parity ^= a.HLinks[y][c]
			}
		}
		if (parity == 1) != (w.Color == White) {
			return false
		}
		total := 0
		switch w.Dir {
		case 1:
			for y := 0; y < r; y++ {
				total += a.VLinks[y][c]
			}
		case 2:
			for _, edge := range a.HLinks[r][c:] {
				total += edge
			}
		case 3:
			for y := r; y < n-1; y++ {
				total += a.VLinks[y][c]
			}
		case 4:
			for _, edge := range a.HLinks[r][:c] {
				total += edge
			}
		}
		if total != w.Value {
			return false
		}
	}
	return true
}
