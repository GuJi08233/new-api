/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package pentominous

import (
	"errors"
	"math/bits"
	"strings"
)

type random uint32

// Keep unsigned arithmetic and traversal order identical in engine.js.
func (rng *random) pick(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

type placement struct {
	cells, neighbors uint64
	kind             int
}

type board struct {
	all, left, right uint64
	cols             int
	first            [Area * MaxCols][]placement
}

var boards = [...]board{geometry(5), geometry(6), geometry(7)}

func geometry(cols int) board {
	b := board{cols: cols, all: 1<<(Area*cols) - 1}
	var adjacent [Area * MaxCols]uint64
	for i := range Area * cols {
		if i >= cols {
			adjacent[i] |= 1 << (i - cols)
		}
		if i+cols < Area*cols {
			adjacent[i] |= 1 << (i + cols)
		}
		if i%cols > 0 {
			b.left |= 1 << i
			adjacent[i] |= 1 << (i - 1)
		}
		if i%cols < cols-1 {
			b.right |= 1 << i
			adjacent[i] |= 1 << (i + 1)
		}
	}
	for _, s := range orientations {
		width := 0
		for _, v := range s {
			width = max(width, v%Area+1)
		}
		for r := 0; r+s[Area-1]/Area < Area; r++ {
			for c := 0; c+width <= cols; c++ {
				piece := placement{kind: strings.Index(letters, names[s])}
				for _, v := range s {
					i := (r+v/Area)*cols + c + v%Area
					piece.cells |= 1 << i
					piece.neighbors |= adjacent[i]
				}
				i := bits.TrailingZeros64(piece.cells)
				b.first[i] = append(b.first[i], piece)
			}
		}
	}
	return b
}

// Equal letters cannot share a side, so the letter at each cell uniquely
// determines every wall. One bit mask per letter describes a whole tiling.
type tiling [len(letters)]uint64

type search struct {
	board             *board
	rng               *random
	placed, forbidden tiling
	exclude           *tiling
	pieces            [MaxCols]uint64
	// At most 63 fixed orientations can begin at a given cell.
	choices  [Area * MaxCols]uint64
	filtered uint64
}

func (s *search) fill(open uint64, depth int) bool {
	if open == 0 {
		return s.exclude == nil || s.placed != *s.exclude
	}
	b := s.board
	cell := bits.TrailingZeros64(open)
	options := b.first[cell]
	choices := uint64(1)<<len(options) - 1
	start := 0
	if s.rng != nil {
		start = s.rng.pick(len(options))
		choices = bits.RotateLeft64(choices, -start)
	} else {
		// All partial tilings with this first uncovered cell share the same
		// clue restrictions. Cache their admissible orientations for this search.
		if s.filtered&(1<<cell) == 0 {
			for i, p := range options {
				if p.cells&s.forbidden[p.kind] != 0 {
					choices &^= 1 << i
				}
			}
			s.filtered |= 1 << cell
			s.choices[cell] = choices
		}
		choices = s.choices[cell]
	}
	for ; choices != 0; choices &= choices - 1 {
		p := options[(bits.TrailingZeros64(choices)+start)%64]
		if p.cells&^open != 0 || p.neighbors&s.placed[p.kind] != 0 {
			continue
		}
		// A remaining cell with no open neighbour can never be tiled.
		rest := open ^ p.cells
		if s.rng == nil && rest&^((rest&b.left)>>1|(rest&b.right)<<1|rest>>b.cols|rest<<b.cols) != 0 {
			continue
		}
		s.placed[p.kind] |= p.cells
		s.pieces[depth] = p.cells
		if s.fill(open^p.cells, depth+1) {
			return true
		}
		s.placed[p.kind] ^= p.cells
	}
	return false
}

func (t tiling) letter(i int) string {
	for k, mask := range t {
		if mask&(1<<i) != 0 {
			return letters[k : k+1]
		}
	}
	return ""
}

func Generate(level int, seed uint32) (Puzzle, Walls, error) {
	rows, cols := Size(level)
	if rows == 0 {
		return Puzzle{}, Walls{}, ErrLevel
	}
	b := &boards[level-1]
	rng := random(seed)
	solution := search{board: b, rng: &rng}
	if !solution.fill(b.all, 0) {
		return Puzzle{}, Walls{}, errors.New("no pentominous tiling")
	}
	// Select one random clue per piece, omitting one more piece at each
	// harder level. Break ambiguities with a cell that distinguishes the two
	// tilings. Each iteration fixes a previously unclued cell.
	pieces := solution.pieces[:cols]
	for i := len(pieces) - 1; i > 0; i-- {
		j := rng.pick(i + 1)
		pieces[i], pieces[j] = pieces[j], pieces[i]
	}
	var clues uint64
	for _, mask := range pieces[:cols-level+1] {
		for range rng.pick(Area) {
			mask &= mask - 1
		}
		clues |= mask & -mask
	}
	labels := solution.placed
	for {
		other := search{board: b, exclude: &labels}
		for k, mask := range labels {
			other.forbidden[k] = clues &^ mask
		}
		if !other.fill(b.all, 0) {
			break
		}
		var diff uint64
		for k, mask := range labels {
			diff |= mask ^ other.placed[k]
		}
		for range rng.pick(bits.OnesCount64(diff)) {
			diff &= diff - 1
		}
		clues |= diff & -diff
	}
	p := Puzzle{level, rows, cols, make([][]string, rows)}
	w := Walls{make([][]int, rows-1), make([][]int, rows)}
	for r := range rows {
		p.Clues[r] = make([]string, cols)
		if r < rows-1 {
			w.HWalls[r] = make([]int, cols)
		}
		w.VWalls[r] = make([]int, cols-1)
		for c := range cols {
			i := r*cols + c
			name := labels.letter(i)
			if clues&(1<<i) != 0 {
				p.Clues[r][c] = name
			}
			if r < rows-1 && name != labels.letter(i+cols) {
				w.HWalls[r][c] = 1
			}
			if c < cols-1 && name != labels.letter(i+1) {
				w.VWalls[r][c] = 1
			}
		}
	}
	return p, w, nil
}
