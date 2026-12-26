// Package balanceloop generates Balance Loop puzzles and checks public clues.
package balanceloop

import "errors"

const (
	MaxSize = 10
	White   = "white"
	Black   = "black"
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid balanceloop level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Pearl struct {
	Row   int    `json:"row"`
	Col   int    `json:"col"`
	Color string `json:"color"`
	Num   int    `json:"num"` // Zero denotes an unnumbered pearl.
}

type Puzzle struct {
	Level  int     `json:"level"`
	Size   int     `json:"size"` // Number of nodes along each axis.
	Pearls []Pearl `json:"pearls"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || len(p.Pearls) == 0 || len(p.Pearls) > n*n {
		return false
	}
	seen := make([]bool, n*n)
	for _, pearl := range p.Pearls {
		r, c, num := pearl.Row, pearl.Col, pearl.Num
		if r < 0 || r >= n || c < 0 || c >= n || seen[r*n+c] || num < 0 {
			return false
		}
		seen[r*n+c] = true
		vertical, horizontal := max(r, n-1-r), max(c, n-1-c)
		switch pearl.Color {
		case White:
			if num%2 != 0 || num > 2*min(vertical, horizontal) {
				return false
			}
		case Black:
			if num != 0 && (num < 3 || num > vertical+horizontal || vertical == horizontal && num == 2*vertical) {
				return false
			}
		default:
			return false
		}
	}
	return true
}

// HEdges[r][c] goes right and VEdges[r][c] goes down from vertex (r,c).
type Edges struct {
	HEdges [][]int `json:"hEdges"`
	VEdges [][]int `json:"vEdges"`
}

func (e Edges) Length() int {
	total := 0
	for _, rows := range [][][]int{e.HEdges, e.VEdges} {
		for _, row := range rows {
			for _, edge := range row {
				total += edge
			}
		}
	}
	return total
}

func binary(rows [][]int, height, width int) bool {
	if len(rows) != height {
		return false
	}
	for _, row := range rows {
		if len(row) != width {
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

// Verify builds a graph from the submitted matrices alone. Once every
// occupied vertex has degree two, each component must be a simple cycle.
func Verify(p Puzzle, e Edges) bool {
	n := p.Size
	if !p.Valid() || !binary(e.HEdges, n, n-1) || !binary(e.VEdges, n-1, n) {
		return false
	}
	adj := make([][2]int, n*n)
	degree := make([]int, n*n)
	start, count := -1, 0
	for axis, rows := range [][][]int{e.HEdges, e.VEdges} {
		step := []int{1, n}[axis]
		for r, row := range rows {
			for c, edge := range row {
				if edge == 0 {
					continue
				}
				a := r*n + c
				b := a + step
				if degree[a] == 2 || degree[b] == 2 {
					return false
				}
				adj[a][degree[a]], adj[b][degree[b]] = b, a
				degree[a]++
				degree[b]++
				start = a
				count++
			}
		}
	}
	if count < 4 {
		return false
	}
	for _, d := range degree {
		if d == 1 {
			return false
		}
	}
	prev, v := -1, start
	for {
		next := adj[v][0]
		if next == prev {
			next = adj[v][1]
		}
		prev, v = v, next
		count--
		if v == start {
			break
		}
	}
	if count != 0 {
		return false
	}
	for _, pearl := range p.Pearls {
		center := pearl.Row*n + pearl.Col
		if degree[center] != 2 {
			return false
		}
		var arms [2]int
		for i, next := range adj[center] {
			step := next - center
			arms[i] = 1
			// Only opposite neighbors can continue a straight run. This also
			// counts both directions independently when the pearl is a turn.
			for adj[next][0]+adj[next][1] == 2*next {
				next += step
				arms[i]++
			}
		}
		if (arms[0] == arms[1]) != (pearl.Color == White) || pearl.Num > 0 && arms[0]+arms[1] != pearl.Num {
			return false
		}
	}
	return true
}
