// Package masyu generates pearl puzzles and checks loops against public clues.
package masyu

import "errors"

const (
	White = 1
	Black = 2
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, 10}}
var ErrLevel = errors.New("invalid masyu level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level  int     `json:"level"`
	Size   int     `json:"size"`
	Pearls [][]int `json:"pearls"`
}

type Edges struct {
	HEdges [][]int `json:"h_edges"`
	VEdges [][]int `json:"v_edges"`
}

// Length counts the segments in a verified loop for time-based scoring.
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

func validMatrix(m [][]int, rows, cols, limit int) bool {
	if len(m) != rows {
		return false
	}
	for _, row := range m {
		if len(row) != cols {
			return false
		}
		for _, v := range row {
			if v < 0 || v > limit {
				return false
			}
		}
	}
	return true
}

func (p Puzzle) Valid() bool {
	if p.Size <= 0 || Size(p.Level) != p.Size || !validMatrix(p.Pearls, p.Size, p.Size, Black) {
		return false
	}
	// A cleared clue matrix would turn every small rectangle into a win.
	for _, row := range p.Pearls {
		for _, pearl := range row {
			if pearl != 0 {
				return true
			}
		}
	}
	return false
}

// Verify derives the two neighbors of each visited cell from the submitted
// edges. No generator state or witness participates in adjudication.
func Verify(p Puzzle, edges Edges) bool {
	n := p.Size
	if !p.Valid() || !validMatrix(edges.HEdges, n, n-1, 1) || !validMatrix(edges.VEdges, n-1, n, 1) {
		return false
	}
	neighbors := make([][2]int, n*n)
	straight := make([]bool, n*n)
	start, remaining := -1, 0
	for i := range neighbors {
		r, c := i/n, i%n
		var adj [4]int
		d := 0
		if c > 0 && edges.HEdges[r][c-1] == 1 {
			adj[d] = i - 1
			d++
		}
		if c < n-1 && edges.HEdges[r][c] == 1 {
			adj[d] = i + 1
			d++
		}
		if r > 0 && edges.VEdges[r-1][c] == 1 {
			adj[d] = i - n
			d++
		}
		if r < n-1 && edges.VEdges[r][c] == 1 {
			adj[d] = i + n
			d++
		}
		if d == 0 && p.Pearls[r][c] == 0 {
			continue
		}
		if d != 2 {
			return false
		}
		start = i
		remaining++
		neighbors[i] = [2]int{adj[0], adj[1]}
		straight[i] = adj[0]+adj[1] == 2*i
	}
	if start < 0 {
		return false
	}
	// Every nonempty component now has degree two, hence is a cycle.
	prev, i := -1, start
	for {
		a, b := neighbors[i][0], neighbors[i][1]
		switch p.Pearls[i/n][i%n] {
		case White:
			if !straight[i] || (straight[a] && straight[b]) {
				return false
			}
		case Black:
			if straight[i] || !straight[a] || !straight[b] {
				return false
			}
		}
		if a == prev {
			a = b
		}
		prev, i = i, a
		remaining--
		if i == start {
			return remaining == 0
		}
	}
}
