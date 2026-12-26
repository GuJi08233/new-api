// Package tracks generates rail puzzles and verifies routes from station A to B.
package tracks

import (
	"errors"
	"math/bits"
	"slices"
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, 10}}
var ErrLevel = errors.New("invalid tracks level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

const (
	North = 1 << iota
	East
	South
	West
)

type Station struct {
	Row  int    `json:"row"`
	Col  int    `json:"col"`
	Side string `json:"side"`
}

type Given struct {
	Row  int `json:"row"`
	Col  int `json:"col"`
	Mask int `json:"mask"`
}

type Puzzle struct {
	Level    int     `json:"level"`
	Size     int     `json:"size"`
	RowClues []int   `json:"rowClues"`
	ColClues []int   `json:"colClues"`
	Start    Station `json:"start"`
	End      Station `json:"end"`
	Givens   []Given `json:"givens"`
}

type Answer struct {
	HLinks [][]int `json:"hLinks"`
	VLinks [][]int `json:"vLinks"`
}

// Length counts the in-board edges of a verified route.
func (a Answer) Length() int {
	length := 0
	for _, rows := range [][][]int{a.HLinks, a.VLinks} {
		for _, row := range rows {
			for _, edge := range row {
				length += edge
			}
		}
	}
	return length
}

func (s Station) port(n int) int {
	switch {
	case s.Row == 0 && s.Side == "N":
		return North
	case s.Col == n-1 && s.Side == "E":
		return East
	case s.Row == n-1 && s.Side == "S":
		return South
	case s.Col == 0 && s.Side == "W":
		return West
	}
	return 0
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || len(p.RowClues) != n || len(p.ColClues) != n || len(p.Givens) > n*n {
		return false
	}
	rows, cols := 0, 0
	for i := range n {
		r, c := p.RowClues[i], p.ColClues[i]
		if r < 0 || r > n || c < 0 || c > n {
			return false
		}
		rows += r
		cols += c
	}
	if rows != cols || rows < 2 || (p.Start.Row == p.End.Row && p.Start.Col == p.End.Col) {
		return false
	}
	ports := make([]int, n*n)
	for _, s := range []Station{p.Start, p.End} {
		if s.Row < 0 || s.Row >= n || s.Col < 0 || s.Col >= n || s.port(n) == 0 || p.RowClues[s.Row] == 0 || p.ColClues[s.Col] == 0 {
			return false
		}
		ports[s.Row*n+s.Col] = s.port(n)
	}
	fixed := make([]int, n*n)
	for _, g := range p.Givens {
		r, c, m := g.Row, g.Col, g.Mask
		if r < 0 || r >= n || c < 0 || c >= n || m <= 0 || m > 15 || bits.OnesCount(uint(m)) != 2 || p.RowClues[r] == 0 || p.ColClues[c] == 0 {
			return false
		}
		i := r*n + c
		if fixed[i] != 0 || m&ports[i] != ports[i] {
			return false
		}
		inside := m &^ ports[i]
		if (r == 0 && inside&North != 0) || (r == n-1 && inside&South != 0) || (c == 0 && inside&West != 0) || (c == n-1 && inside&East != 0) {
			return false
		}
		fixed[i] = m
	}
	for _, g := range p.Givens {
		i := g.Row*n + g.Col
		if g.Col+1 < n && fixed[i+1] != 0 && (g.Mask&East != 0) != (fixed[i+1]&West != 0) {
			return false
		}
		if g.Row+1 < n && fixed[i+n] != 0 && (g.Mask&South != 0) != (fixed[i+n]&North != 0) {
			return false
		}
	}
	return true
}

func binaryMatrix(m [][]int, rows, cols int) bool {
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

func (a Answer) mask(r, c int) int {
	m := 0
	if r > 0 {
		m |= a.VLinks[r-1][c] * North
	}
	if c < len(a.HLinks[r]) {
		m |= a.HLinks[r][c] * East
	}
	if r < len(a.VLinks) {
		m |= a.VLinks[r][c] * South
	}
	if c > 0 {
		m |= a.HLinks[r][c-1] * West
	}
	return m
}

// Verify depends only on the public board. Including the two external
// half-edges makes degree two the same invariant at every occupied cell.
func Verify(p Puzzle, a Answer) bool {
	n := p.Size
	if !p.Valid() || !binaryMatrix(a.HLinks, n, n-1) || !binaryMatrix(a.VLinks, n-1, n) {
		return false
	}
	start, end := p.Start.Row*n+p.Start.Col, p.End.Row*n+p.End.Col
	masks := make([]int, n*n)
	masks[start], masks[end] = p.Start.port(n), p.End.port(n)
	rows, cols := make([]int, n), make([]int, n)
	count := 0
	for i := range masks {
		r, c := i/n, i%n
		masks[i] |= a.mask(r, c)
		if masks[i] == 0 {
			continue
		}
		if bits.OnesCount(uint(masks[i])) != 2 {
			return false
		}
		rows[r]++
		cols[c]++
		count++
	}
	if !slices.Equal(rows, p.RowClues) || !slices.Equal(cols, p.ColClues) {
		return false
	}
	for _, g := range p.Givens {
		if masks[g.Row*n+g.Col] != g.Mask {
			return false
		}
	}
	// Symmetric links and the degree check leave one possible exit at
	// each step. Any cells left after reaching B belong to detached cycles.
	i, entry := start, p.Start.port(n)
	for visited := 1; visited <= count; visited++ {
		if i == end {
			return visited == count
		}
		switch masks[i] &^ entry {
		case North:
			i, entry = i-n, South
		case East:
			i, entry = i+1, West
		case South:
			i, entry = i+n, North
		case West:
			i, entry = i-1, East
		default:
			return false
		}
	}
	return false
}
