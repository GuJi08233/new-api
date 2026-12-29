// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published
// by the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

package dbchoco

// Each tile pairs two congruent polyominoes. Dots are left for adjacent
// regions. Anchor the top-left cell at the first uncovered board position.
var tiles = [][]string{
	{"001", "011"}, {"00", "01", "11"}, {"0001", "0111"},
	{"00.", "011", "..1"}, {"000", "011", "..1", "..1"},
	{"0011"}, {"00", "11"}, {"01", "01"}, {"0", "0", "1", "1"},
	{"01"}, {"0", "1"},
}

// Generate creates a deterministic playable board and a witness. The witness
// is deliberately not part of Puzzle and is never needed by Verify.
func Generate(level int, seed uint32) (Puzzle, Walls, error) {
	rows, cols := Size(level)
	if rows == 0 {
		return Puzzle{}, Walls{}, ErrLevel
	}
	state := seed
	draw := func(n uint32) uint32 {
		state = state*1664525 + 1013904223
		return uint32((uint64(state) * uint64(n)) >> 32)
	}
	p := Puzzle{Level: level, Rows: rows, Cols: cols, Colors: make([][]int, rows), Clues: make([][]int, rows)}
	for r := 0; r < rows; r++ {
		p.Colors[r] = make([]int, cols)
		p.Clues[r] = make([]int, cols)
	}
	w := Walls{HWalls: make([][]int, rows-1), VWalls: make([][]int, rows)}
	for r := range w.HWalls {
		w.HWalls[r] = make([]int, cols)
	}
	for r := range w.VWalls {
		w.VWalls[r] = make([]int, cols-1)
	}
	// Mirror the tiling independently of its colors. A large first pair and
	// a smaller second pair prevent both all-domino and uniform-size boards.
	flipR, flipC := draw(2) == 1, draw(2) == 1
	owner := make([]int, rows*cols)
	layout := make([]int, rows*cols)
	var cover func(int) bool
	cover = func(id int) bool {
		first := 0
		for first < len(owner) && owner[first] != 0 {
			first++
		}
		if first == len(owner) {
			return true
		}
		choices := tiles
		if id == 1 {
			choices = tiles[:5]
		} else if id == 2 {
			choices = tiles[5:]
		}
		offset := int(draw(uint32(len(choices))))
		for k := range choices {
			tile := choices[(offset+k)%len(choices)]
			r, c := first/cols, first%cols
			if r+len(tile) > rows || c+len(tile[0]) > cols {
				continue
			}
			var cells []int
			fits := true
			for y, line := range tile {
				for x, ch := range line {
					if ch == '.' {
						continue
					}
					i := (r+y)*cols + c + x
					if owner[i] != 0 {
						fits = false
					}
					cells = append(cells, i)
				}
			}
			if !fits {
				continue
			}
			for _, i := range cells {
				owner[i] = id
			}
			if !cover(id + 1) {
				for _, i := range cells {
					owner[i] = 0
				}
				continue
			}
			color := int(draw(2))
			clue := int(draw(uint32(len(cells))))
			show := id <= 2 || draw(4) >= uint32(level-1)
			for j, i := range cells {
				y, x := i/cols, i%cols
				value := int(tile[y-r][x-c]-'0') ^ color
				if flipR {
					y = rows - 1 - y
				}
				if flipC {
					x = cols - 1 - x
				}
				layout[y*cols+x] = id
				p.Colors[y][x] = value
				if show && j == clue {
					p.Clues[y][x] = len(cells) / 2
				}
			}
			return true
		}
		return false
	}
	if !cover(1) {
		return Puzzle{}, Walls{}, ErrLevel
	}
	for i, id := range layout {
		r, c := i/cols, i%cols
		if r+1 < rows && layout[i+cols] != id {
			w.HWalls[r][c] = 1
		}
		if c+1 < cols && layout[i+1] != id {
			w.VWalls[r][c] = 1
		}
	}
	return p, w, nil
}
