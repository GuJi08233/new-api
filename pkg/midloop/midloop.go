// Package midloop generates Mid-loop puzzles and checks public clues.
package midloop

import "errors"

const MaxSize = 10

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid midloop level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Dot uses doubled coordinates. Exactly one odd coordinate indicates
// an edge midpoint. Two even coordinates indicate a vertex.
type Dot struct {
	DR int `json:"dr"`
	DC int `json:"dc"`
}

type Puzzle struct {
	Level int   `json:"level"`
	Size  int   `json:"size"`
	Dots  []Dot `json:"dots"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || len(p.Dots) == 0 || len(p.Dots) > n*n {
		return false
	}
	width := 2*n - 1
	seen := make([]bool, width*width)
	for _, dot := range p.Dots {
		r, c := dot.DR, dot.DC
		if r < 0 || r >= width || c < 0 || c >= width || r%2+c%2 > 1 || seen[r*width+c] {
			return false
		}
		seen[r*width+c] = true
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
	// At a straight vertex the two neighbors are opposite, so their
	// flattened indices average to the vertex's own index.
	straight := func(v int) bool {
		return degree[v] == 2 && adj[v][0]+adj[v][1] == 2*v
	}
	// Measure from the clue out to the first turn on either side. The
	// middle edge of an odd run does not count towards either arm.
	for _, dot := range p.Dots {
		r, c := dot.DR/2, dot.DC/2
		a := r*n + c
		b, step := a, 0
		switch {
		case dot.DC%2 == 1:
			if e.HEdges[r][c] == 0 {
				return false
			}
			b, step = a+1, 1
		case dot.DR%2 == 1:
			if e.VEdges[r][c] == 0 {
				return false
			}
			b, step = a+n, n
		default:
			if !straight(a) {
				return false
			}
			step = adj[a][0] - a
		}
		for straight(a) && straight(b) {
			a -= step
			b += step
		}
		// If only one end reached a corner, the dot is off-center.
		if straight(a) || straight(b) {
			return false
		}
	}
	return true
}
