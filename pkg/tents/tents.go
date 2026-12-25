// Package tents generates and verifies Tents and Trees puzzles.
package tents

import "errors"

var ErrDifficulty = errors.New("invalid tents difficulty")

type Level struct {
	Difficulty int `json:"difficulty"`
	Size       int `json:"size"`
	Tents      int `json:"tents"`
}

var Levels = []Level{
	{Difficulty: 1, Size: 6, Tents: 7},
	{Difficulty: 2, Size: 7, Tents: 10},
	{Difficulty: 3, Size: 8, Tents: 13},
}

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

func TentCount(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Tents
}

// Puzzle contains only public clues. Trees are row-major cell indexes.
type Puzzle struct {
	Level    int   `json:"level"`
	Size     int   `json:"size"`
	Trees    []int `json:"trees"`
	RowClues []int `json:"row_clues"`
	ColClues []int `json:"col_clues"`
}

func (p Puzzle) Valid() bool {
	n := Size(p.Level)
	if n == 0 || p.Size != n || len(p.Trees) == 0 || len(p.Trees) > n*n ||
		len(p.RowClues) != n || len(p.ColClues) != n {
		return false
	}
	seen := make([]bool, n*n)
	for _, tree := range p.Trees {
		if tree < 0 || tree >= n*n || seen[tree] {
			return false
		}
		seen[tree] = true
	}
	rowTotal, colTotal := 0, 0
	for _, clue := range p.RowClues {
		if clue < 0 || clue > n {
			return false
		}
		rowTotal += clue
	}
	for _, clue := range p.ColClues {
		if clue < 0 || clue > n {
			return false
		}
		colTotal += clue
	}
	return rowTotal == len(p.Trees) && colTotal == len(p.Trees)
}

type random uint32

func (r *random) pick(n int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

func (r *random) shuffle(values []int) {
	for i := range values {
		j := r.pick(i + 1)
		values[i], values[j] = values[j], values[i]
	}
}

// Generate creates a legal witness first, then exposes only its trees and line
// clues. Candidate tents are separated by one cell in every direction, which
// makes the tree assignment and its matching proof deterministic and bounded.
func Generate(level int, seed uint32) (Puzzle, []int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrDifficulty
	}
	rng := random(seed)
	candidates := make([]int, 0, n*n/2)
	for row := 0; row < n; row += 2 {
		for col := 0; col+1 < n; col += 2 {
			candidates = append(candidates, row*n+col)
		}
	}
	// The standard checkerboard construction has enough candidates for every
	// level. Shuffle then take a prefix so every seed gives a distinct board.
	rng.shuffle(candidates)
	tents := candidates[:TentCount(level)]
	// Keep the witness in row-major order. This also makes the golden fixture
	// easy to inspect and makes the browser and Go implementations identical.
	ordered := append([]int(nil), tents...)
	for i := 1; i < len(ordered); i++ {
		for j := i; j > 0 && ordered[j] < ordered[j-1]; j-- {
			ordered[j], ordered[j-1] = ordered[j-1], ordered[j]
		}
	}
	// Choose a random orthogonal neighbour for every tent. The matching pass
	// keeps those choices distinct. Every candidate still has an eastern
	// neighbour, so this bounded Kuhn pass always finds a complete assignment.
	choices := make([][]int, len(ordered))
	tentSet := make([]bool, n*n)
	for _, tent := range ordered {
		tentSet[tent] = true
	}
	for i, tent := range ordered {
		row, col := tent/n, tent%n
		for _, delta := range [...]int{-n, n, -1, 1} {
			cell := tent + delta
			if cell < 0 || cell >= n*n || (delta == -1 && col == 0) || (delta == 1 && col == n-1) || tentSet[cell] {
				continue
			}
			if cell/n != row && cell%n != col {
				continue
			}
			choices[i] = append(choices[i], cell)
		}
		rng.shuffle(choices[i])
	}
	matchedTent := make([]int, n*n)
	for i := range matchedTent {
		matchedTent[i] = -1
	}
	var assign func(int, []bool) bool
	assign = func(tent int, seen []bool) bool {
		for _, tree := range choices[tent] {
			if seen[tree] {
				continue
			}
			seen[tree] = true
			if matchedTent[tree] < 0 || assign(matchedTent[tree], seen) {
				matchedTent[tree] = tent
				return true
			}
		}
		return false
	}
	for i := range ordered {
		if !assign(i, make([]bool, n*n)) {
			return Puzzle{}, nil, ErrDifficulty
		}
	}
	trees := make([]int, len(ordered))
	for tree, tent := range matchedTent {
		if tent >= 0 {
			trees[tent] = tree
		}
	}
	// A second deterministic shuffle changes the visible tree layout while
	// preserving the one-to-one assignment and cross-language parity.
	if len(trees) > 1 {
		order := make([]int, len(trees))
		for i := range order {
			order[i] = i
		}
		rng.shuffle(order)
		shuffled := make([]int, len(trees))
		for i, j := range order {
			shuffled[i] = trees[j]
		}
		trees = shuffled
	}
	rowClues, colClues := make([]int, n), make([]int, n)
	solution := make([]int, n*n)
	for _, tent := range ordered {
		solution[tent] = 1
		rowClues[tent/n]++
		colClues[tent%n]++
	}
	p := Puzzle{Level: level, Size: n, Trees: trees, RowClues: rowClues, ColClues: colClues}
	return p, solution, nil
}

func adjacent(a, b, n int) bool {
	ra, ca := a/n, a%n
	rb, cb := b/n, b%n
	return abs(ra-rb) <= 1 && abs(ca-cb) <= 1
}

func orthogonal(a, b, n int) bool {
	ra, ca := a/n, a%n
	rb, cb := b/n, b%n
	return abs(ra-rb)+abs(ca-cb) == 1
}

func abs(value int) int {
	if value < 0 {
		return -value
	}
	return value
}

// matching proves that every tree and tent can be paired with a distinct
// orthogonally adjacent counterpart. It intentionally does not rely on the
// generator's witness or on local-neighbour counts.
func matching(p Puzzle, tents []bool) bool {
	trees := p.Trees
	if len(trees) == 0 {
		return false
	}
	match := make([]int, len(trees))
	for i := range match {
		match[i] = -1
	}
	var visit func(int, []bool) bool
	visit = func(tent int, seen []bool) bool {
		for treeIndex, tree := range trees {
			if !orthogonal(tent, tree, p.Size) || seen[treeIndex] {
				continue
			}
			seen[treeIndex] = true
			if match[treeIndex] < 0 || visit(match[treeIndex], seen) {
				match[treeIndex] = tent
				return true
			}
		}
		return false
	}
	count := 0
	for tent, placed := range tents {
		if placed && visit(tent, make([]bool, len(trees))) {
			count++
		}
	}
	return count == len(trees)
}

// Verify accepts a binary board or a list of row-major tent cell indexes. A
// submission is checked against all four rules and never against a witness.
func Verify(p Puzzle, placed []int) bool {
	if !p.Valid() {
		return false
	}
	n := p.Size
	tents := make([]bool, n*n)
	if len(placed) == n*n {
		for i, value := range placed {
			if value != 0 && value != 1 {
				return false
			}
			tents[i] = value == 1
		}
	} else {
		if len(placed) != len(p.Trees) {
			return false
		}
		for _, cell := range placed {
			if cell < 0 || cell >= n*n || tents[cell] {
				return false
			}
			tents[cell] = true
		}
	}
	tentCount := 0
	for _, tent := range tents {
		if tent {
			tentCount++
		}
	}
	if tentCount != len(p.Trees) {
		return false
	}
	for _, tree := range p.Trees {
		if tents[tree] {
			return false
		}
	}
	rowCounts, colCounts := make([]int, n), make([]int, n)
	for cell, tent := range tents {
		if !tent {
			continue
		}
		row, col := cell/n, cell%n
		rowCounts[row]++
		colCounts[col]++
		for other, placedOther := range tents {
			if other != cell && placedOther && adjacent(cell, other, n) {
				return false
			}
		}
	}
	for i := range n {
		if rowCounts[i] != p.RowClues[i] || colCounts[i] != p.ColClues[i] {
			return false
		}
	}
	return matching(p, tents)
}
