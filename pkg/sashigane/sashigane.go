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

// Package sashigane implements partitions into one-cell-wide L shapes.
package sashigane

import "errors"

const MaxSize = 8

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 7}, {3, 8}}
var ErrLevel = errors.New("invalid sashigane level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Clue struct {
	R      int    `json:"r"`
	C      int    `json:"c"`
	Type   string `json:"type"`
	Number int    `json:"number,omitempty"`
	Dir    string `json:"dir,omitempty"`
}
type Puzzle struct {
	Level int    `json:"level"`
	Size  int    `json:"size"`
	Clues []Clue `json:"clues"`
}

// Edges contains internal walls only. HEdges[r][c] is below (r,c),
// VEdges[r][c] is to its right. A one denotes a wall.
type Edges struct {
	HEdges [][]int `json:"hEdges"`
	VEdges [][]int `json:"vEdges"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || len(p.Clues) > n*n {
		return false
	}
	var seen [MaxSize * MaxSize]bool
	for _, q := range p.Clues {
		if q.R < 0 || q.R >= n || q.C < 0 || q.C >= n || seen[q.R*n+q.C] {
			return false
		}
		seen[q.R*n+q.C] = true
		switch q.Type {
		case "circle":
			maxArea := 1 + max(q.R, n-1-q.R) + max(q.C, n-1-q.C)
			if q.Dir != "" || q.Number != 0 && (q.Number < 3 || q.Number > maxArea) {
				return false
			}
		case "arrow":
			if q.Number != 0 || !(q.Dir == "U" && q.R > 0 || q.Dir == "D" && q.R < n-1 || q.Dir == "L" && q.C > 0 || q.Dir == "R" && q.C < n-1) {
				return false
			}
		default:
			return false
		}
	}
	return true
}

func binary(rows [][]int, height, width int) bool {
	if len(rows) != height {
		return false
	}
	for _, row := range rows {
		if len(row) != width {
			return false
		}
		for _, wall := range row {
			if wall != 0 && wall != 1 {
				return false
			}
		}
	}
	return true
}

// Verify reconstructs components from open edges without consulting the generator.
// An L must occupy exactly a full outer row and outer column of its bounding box.
func Verify(p Puzzle, e Edges) bool {
	n := p.Size
	if !p.Valid() || !binary(e.HEdges, n-1, n) || !binary(e.VEdges, n, n-1) {
		return false
	}
	var owner, queue, bend, area [MaxSize * MaxSize]int
	for first := range n * n {
		if owner[first] != 0 {
			continue
		}
		id := first + 1
		owner[first] = id
		queue[0] = first
		tail := 1
		top, left, bottom, right := n, n, 0, 0
		for head := 0; head < tail; head++ {
			i := queue[head]
			r, c := i/n, i%n
			top, left, bottom, right = min(top, r), min(left, c), max(bottom, r), max(right, c)
			open := [4]bool{r > 0 && e.HEdges[r-1][c] == 0, r+1 < n && e.HEdges[r][c] == 0, c > 0 && e.VEdges[r][c-1] == 0, c+1 < n && e.VEdges[r][c] == 0}
			for k, j := range [4]int{i - n, i + n, i - 1, i + 1} {
				if open[k] && owner[j] == 0 {
					owner[j] = id
					queue[tail] = j
					tail++
				}
			}
		}
		if top == bottom || left == right || tail != 1+bottom-top+right-left {
			return false
		}
		br, bc := top, left
		if owner[top*n+left] != id || owner[top*n+right] != id {
			br = bottom
		}
		if owner[top*n+left] != id || owner[bottom*n+left] != id {
			bc = right
		}
		for _, i := range queue[:tail] {
			r, c := i/n, i%n
			if r != br && c != bc {
				return false
			}
			// No wall may separate two neighbours in the same component.
			if r+1 < n && owner[i+n] == id && e.HEdges[r][c] != 0 || c+1 < n && owner[i+1] == id && e.VEdges[r][c] != 0 {
				return false
			}
			bend[i], area[i] = br*n+bc, tail
		}
	}
	for _, q := range p.Clues {
		i := q.R*n + q.C
		br, bc := bend[i]/n, bend[i]%n
		if q.Type == "circle" {
			if i != bend[i] || q.Number != 0 && q.Number != area[i] {
				return false
			}
			continue
		}
		if !(q.Dir == "U" && bc == q.C && br < q.R || q.Dir == "D" && bc == q.C && br > q.R ||
			q.Dir == "L" && br == q.R && bc < q.C || q.Dir == "R" && br == q.R && bc > q.C) {
			return false
		}
	}
	return true
}
