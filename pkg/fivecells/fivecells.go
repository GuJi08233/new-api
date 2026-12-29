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

// Package fivecells generates and verifies Five Cells partitions.
package fivecells

import "errors"

const (
	NoClue  = -1
	Area    = 5
	MaxCols = 8
)

type Level struct {
	Level int `json:"level"`
	Rows  int `json:"rows"`
	Cols  int `json:"cols"`
}

var Levels = []Level{{1, 5, 5}, {2, 5, 6}, {3, 5, 8}}
var ErrLevel = errors.New("invalid fivecells level")

func Size(level int) (rows, cols int) {
	if level < 1 || level > len(Levels) {
		return 0, 0
	}
	l := Levels[level-1]
	return l.Rows, l.Cols
}

// Clues count boundary sides, including the outer frame (计入棋盘外框边界).
// Zero is a clue. Only -1 is blank.
type Puzzle struct {
	Level int     `json:"level"`
	Rows  int     `json:"rows"`
	Cols  int     `json:"cols"`
	Clues [][]int `json:"clues"`
}

// HEdges[r][c] is below cell (r,c), VEdges[r][c] is to its right.
// The fixed outer frame is never sent.
type Edges struct {
	HEdges [][]int `json:"hEdges"`
	VEdges [][]int `json:"vEdges"`
}

func validMatrix(m [][]int, rows, cols, low, high int) bool {
	if len(m) != rows {
		return false
	}
	for _, row := range m {
		if len(row) != cols {
			return false
		}
		for _, value := range row {
			if value < low || value > high {
				return false
			}
		}
	}
	return true
}

func (p Puzzle) Valid() bool {
	rows, cols := Size(p.Level)
	return rows > 0 && p.Rows == rows && p.Cols == cols && validMatrix(p.Clues, rows, cols, NoClue, 4)
}

// Verify reconstructs components independently of the generator. A drawn
// segment is a boundary only if it actually separates two different regions.
func Verify(p Puzzle, e Edges) bool {
	rows, cols := p.Rows, p.Cols
	if !p.Valid() || !validMatrix(e.HEdges, rows-1, cols, 0, 1) || !validMatrix(e.VEdges, rows, cols-1, 0, 1) {
		return false
	}
	region := make([]int, rows*cols)
	var queue [Area]int
	for i := range region {
		if region[i] != 0 {
			continue
		}
		region[i], queue[0] = i+1, i
		tail := 1
		for head := 0; head < tail; head++ {
			j := queue[head]
			r, c := j/cols, j%cols
			open := [4]bool{r > 0 && e.HEdges[r-1][c] == 0, r+1 < rows && e.HEdges[r][c] == 0,
				c > 0 && e.VEdges[r][c-1] == 0, c+1 < cols && e.VEdges[r][c] == 0}
			for d, step := range [4]int{-cols, cols, -1, 1} {
				k := j + step
				if !open[d] || region[k] != 0 {
					continue
				}
				if tail == Area {
					return false
				}
				region[k], queue[tail] = i+1, k
				tail++
			}
		}
		if tail != Area {
			return false
		}
	}
	for i, id := range region {
		r, c := i/cols, i%cols
		if r+1 < rows && e.HEdges[r][c] == 1 && id == region[i+cols] ||
			c+1 < cols && e.VEdges[r][c] == 1 && id == region[i+1] {
			return false
		}
		n := 4
		if r > 0 && id == region[i-cols] {
			n--
		}
		if r+1 < rows && id == region[i+cols] {
			n--
		}
		if c > 0 && id == region[i-1] {
			n--
		}
		if c+1 < cols && id == region[i+1] {
			n--
		}
		if clue := p.Clues[r][c]; clue != NoClue && n != clue {
			return false
		}
	}
	return true
}
