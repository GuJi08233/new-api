// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU Affero General Public License for more details.

// Package snakegrid generates and verifies WPC Snake grid puzzles.
package snakegrid

import "errors"

const (
	MaxSize = 10
	White   = 0
	Black   = 1
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{Level: 1, Size: 6}, {Level: 2, Size: 8}, {Level: 3, Size: 10}}
var ErrLevel = errors.New("invalid snakegrid level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Point struct {
	Row int `json:"row"`
	Col int `json:"col"`
}

// Puzzle is the public part of a Snake round. Obstacles is optional and is
// intentionally represented as a list so a sparse board stays small on the
// wire. Blocked is retained as a compatibility alias for callers that used
// the earlier terminology. Generated puzzles use Obstacles only.
type Puzzle struct {
	Level     int     `json:"level"`
	Size      int     `json:"size"`
	RowClues  []int   `json:"row_clues"`
	ColClues  []int   `json:"col_clues"`
	Head      Point   `json:"head"`
	Tail      Point   `json:"tail"`
	Obstacles []Point `json:"obstacles"`
	Blocked   []Point `json:"blocked,omitempty"`
}

func (p Puzzle) Valid() bool {
	return p.valid(&[MaxSize * MaxSize]bool{})
}

// Build the obstacle mask without appending into either caller-owned slice.
func (p Puzzle) valid(blocked *[MaxSize * MaxSize]bool) bool {
	n := p.Size
	if n <= 0 || n > MaxSize || Size(p.Level) != n || len(p.RowClues) != n || len(p.ColClues) != n {
		return false
	}
	if !pointInRange(p.Head, n) || !pointInRange(p.Tail, n) || p.Head == p.Tail {
		return false
	}
	for _, clues := range [][]int{p.RowClues, p.ColClues} {
		for _, clue := range clues {
			if clue < 0 || clue > n {
				return false
			}
		}
	}
	for _, points := range [][]Point{p.Obstacles, p.Blocked} {
		for _, point := range points {
			if !pointInRange(point, n) || point == p.Head || point == p.Tail {
				return false
			}
			key := point.Row*n + point.Col
			if blocked[key] {
				return false
			}
			blocked[key] = true
		}
	}
	rowTotal, colTotal := 0, 0
	for _, clue := range p.RowClues {
		rowTotal += clue
	}
	for _, clue := range p.ColClues {
		colTotal += clue
	}
	return rowTotal == colTotal && rowTotal >= 2 && rowTotal <= n*n-len(p.Obstacles)-len(p.Blocked)
}

func pointInRange(point Point, n int) bool {
	return point.Row >= 0 && point.Row < n && point.Col >= 0 && point.Col < n
}

var directions = [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}

// Verify accepts every valid path with the same public clues. It does not
// compare against a hidden generated answer, so alternative Snake solutions
// remain legal.
func Verify(p Puzzle, grid [][]int) bool {
	var blocked [MaxSize * MaxSize]bool
	if !p.valid(&blocked) || len(grid) != p.Size {
		return false
	}
	n := p.Size
	var columns [MaxSize]int
	blackCount := 0
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		count := 0
		for c, value := range row {
			if value == White {
				continue
			}
			if value != Black || blocked[r*n+c] {
				return false
			}
			count++
			columns[c]++
		}
		if count != p.RowClues[r] {
			return false
		}
		blackCount += count
	}
	if grid[p.Head.Row][p.Head.Col] != Black || grid[p.Tail.Row][p.Tail.Col] != Black {
		return false
	}
	for c, clue := range p.ColClues {
		if columns[c] != clue {
			return false
		}
	}

	for r := 0; r < n; r++ {
		for c := 0; c < n; c++ {
			if grid[r][c] == White {
				continue
			}
			degree := 0
			for _, direction := range directions {
				rr, cc := r+direction[0], c+direction[1]
				if rr >= 0 && rr < n && cc >= 0 && cc < n && grid[rr][cc] == Black {
					degree++
				}
			}
			if (r == p.Head.Row && c == p.Head.Col) || (r == p.Tail.Row && c == p.Tail.Col) {
				if degree != 1 {
					return false
				}
			} else if degree != 2 {
				return false
			}
		}
	}
	// A diagonal pair must have exactly one orthogonal bridge. Zero means
	// self-contact, two form a loop, and one is an ordinary 90-degree bend.
	for r := 0; r+1 < n; r++ {
		for c := 0; c+1 < n; c++ {
			a, b := grid[r][c], grid[r][c+1]
			cc, d := grid[r+1][c], grid[r+1][c+1]
			if (a == Black && d == Black && b == cc) || (b == Black && cc == Black && a == d) {
				return false
			}
		}
	}

	seen := make([]bool, n*n)
	queue := make([]int, 0, blackCount)
	start := p.Head.Row*n + p.Head.Col
	seen[start] = true
	queue = append(queue, start)
	for index := 0; index < len(queue); index++ {
		cell := queue[index]
		r, c := cell/n, cell%n
		for _, direction := range directions {
			rr, cc := r+direction[0], c+direction[1]
			if rr < 0 || rr >= n || cc < 0 || cc >= n || grid[rr][cc] != Black {
				continue
			}
			next := rr*n + cc
			if !seen[next] {
				seen[next] = true
				queue = append(queue, next)
			}
		}
	}
	return len(queue) == blackCount && seen[p.Tail.Row*n+p.Tail.Col]
}
