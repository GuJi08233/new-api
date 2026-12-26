// Package shingoki generates numbered signal loops and checks public clues.
package shingoki

import "errors"

const (
	MaxSize = 7
	White   = 1
	Black   = 2
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, MaxSize}}
var ErrLevel = errors.New("invalid shingoki level")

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
	Value int `json:"value"`
}

type Puzzle struct {
	Level int    `json:"level"`
	Size  int    `json:"size"` // Cell count per side. Vertex coordinates include Size.
	Clues []Clue `json:"clues"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || len(p.Clues) == 0 || len(p.Clues) > (n+1)*(n+1) {
		return false
	}
	seen := make([]bool, (n+1)*(n+1))
	for _, clue := range p.Clues {
		r, c := clue.Row, clue.Col
		if r < 0 || r > n || c < 0 || c > n || seen[r*(n+1)+c] || clue.Value < 2 {
			return false
		}
		seen[r*(n+1)+c] = true
		switch clue.Color {
		case White:
			if clue.Value > n || (r == 0 || r == n) && (c == 0 || c == n) {
				return false
			}
		case Black:
			if clue.Value > max(r, n-r)+max(c, n-c) {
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
	n, w := p.Size, p.Size+1
	if !p.Valid() || !binary(e.HEdges, w, n) || !binary(e.VEdges, n, w) {
		return false
	}
	adj := make([][2]int, w*w)
	degree := make([]int, w*w)
	start, count := -1, 0
	for axis, rows := range [][][]int{e.HEdges, e.VEdges} {
		step := []int{1, w}[axis]
		for r, row := range rows {
			for c, edge := range row {
				if edge == 0 {
					continue
				}
				a := r*w + c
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
	for _, clue := range p.Clues {
		center := clue.Row*w + clue.Col
		pair := adj[center]
		if degree[center] != 2 || (pair[0]+pair[1] == 2*center) != (clue.Color == White) {
			return false
		}
		length := 0
		for _, next := range pair {
			step := next - center
			length++
			// At a straight vertex the edge opposite the incoming one
			// necessarily continues by the same signed step.
			for adj[next][0]+adj[next][1] == 2*next {
				next += step
				length++
			}
		}
		if length != clue.Value {
			return false
		}
	}
	return true
}
