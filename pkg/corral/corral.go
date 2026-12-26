// Package corral implements the single-fence sightline puzzle Corral (Bag).
package corral

import "errors"

const MaxSize = 10

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, MaxSize}}
var ErrLevel = errors.New("invalid corral level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Clues [][]int `json:"clues"`
}

type Edges struct {
	HEdges [][]int `json:"hEdges"`
	VEdges [][]int `json:"vEdges"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || len(p.Clues) != n {
		return false
	}
	given := false
	for _, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for _, k := range row {
			if k != 0 {
				if k < 2 || k > 2*n-1 {
					return false
				}
				given = true
			}
		}
	}
	return given
}

func (e Edges) Length() int {
	length := 0
	for _, rows := range [][][]int{e.HEdges, e.VEdges} {
		for _, row := range rows {
			for _, v := range row {
				length += v
			}
		}
	}
	return length
}

// Verify derives everything from the submitted fence, without consulting
// the generator, session seed, or any canonical answer.
func Verify(p Puzzle, e Edges) bool {
	if !p.Valid() {
		return false
	}
	const maxVertices = (MaxSize + 1) * (MaxSize + 1)
	var degree [maxVertices]int
	var adj [maxVertices][2]int
	n := p.Size
	start, count := 0, 0
	for axis, rows := range [][][]int{e.HEdges, e.VEdges} {
		if len(rows) != n+1-axis {
			return false
		}
		for r, row := range rows {
			if len(row) != n+axis {
				return false
			}
			for c, v := range row {
				if v == 0 {
					continue
				}
				a := r*(n+1) + c
				b := a + 1 + axis*n
				if v != 1 || degree[a] == 2 || degree[b] == 2 {
					return false
				}
				adj[a][degree[a]], adj[b][degree[b]] = b, a
				degree[a]++
				degree[b]++
				count++
				start = a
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
	// Every active vertex now has degree two, so there are exactly
	// count active vertices. A BFS must reach all of them.
	var queue [maxVertices]int
	var seen [maxVertices]bool
	queue[0], seen[start] = start, true
	tail := 1
	for head := 0; head < tail; head++ {
		for _, b := range adj[queue[head]] {
			if !seen[b] {
				queue[tail], seen[b] = b, true
				tail++
			}
		}
	}
	if tail != count {
		return false
	}

	// A ray through cell centers never meets a vertex. Crossings include
	// the left border. A sightline ends at its first edge, even in a bay.
	h, v := e.HEdges, e.VEdges
	for r, row := range p.Clues {
		inside := false
		for c, k := range row {
			inside = inside != (v[r][c] == 1)
			if k == 0 {
				continue
			}
			if !inside {
				return false
			}
			visible := 1
			for i := r; i > 0 && h[i][c] == 0; i-- {
				visible++
			}
			for i := r + 1; i < n && h[i][c] == 0; i++ {
				visible++
			}
			for j := c; j > 0 && v[r][j] == 0; j-- {
				visible++
			}
			for j := c + 1; j < n && v[r][j] == 0; j++ {
				visible++
			}
			if k != visible {
				return false
			}
		}
	}
	return true
}
