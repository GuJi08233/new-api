/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

// Package lighthouses generates and independently verifies Lighthouses puzzles.
package lighthouses

import "errors"

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, 7}}
var ErrLevel = errors.New("invalid lighthouses level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Puzzle contains only public lighthouse clues. -1 is an empty sea cell and
// non-negative values are lighthouse sight counts.
type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Clues [][]int `json:"clues"`
}

func square(grid [][]int, n int) bool {
	if len(grid) != n {
		return false
	}
	for _, row := range grid {
		if len(row) != n {
			return false
		}
	}
	return true
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || !square(p.Clues, n) {
		return false
	}
	clues := 0
	for r, row := range p.Clues {
		for c, value := range row {
			// Each ray starts with a forbidden neighbor. Beyond it ships
			// must be separated, so a ray of length d fits at most d/2.
			limit := r/2 + (n-1-r)/2 + c/2 + (n-1-c)/2
			if value < -1 || value > limit {
				return false
			}
			if value >= 0 {
				clues++
			}
		}
	}
	return clues > 0
}

func inBounds(n, r, c int) bool { return r >= 0 && r < n && c >= 0 && c < n }

func adjacent8(n, index int) []int {
	r, c := index/n, index%n
	result := make([]int, 0, 8)
	for dr := -1; dr <= 1; dr++ {
		for dc := -1; dc <= 1; dc++ {
			if dr == 0 && dc == 0 {
				continue
			}
			if inBounds(n, r+dr, c+dc) {
				result = append(result, (r+dr)*n+c+dc)
			}
		}
	}
	return result
}

func sightCount(p Puzzle, ships [][]int, index int) int {
	n := p.Size
	r, c := index/n, index%n
	count := 0
	for cc := 0; cc < n; cc++ {
		if cc != c && ships[r][cc] == 1 {
			count++
		}
	}
	for rr := 0; rr < n; rr++ {
		if rr != r && ships[rr][c] == 1 {
			count++
		}
	}
	return count
}

// Verify checks the public rules only. The generator's witness is deliberately
// not consulted, so every legal placement is accepted.
func Verify(p Puzzle, ships [][]int) bool {
	n := p.Size
	if !p.Valid() || !square(ships, n) {
		return false
	}
	for r, row := range ships {
		for c, value := range row {
			if value != 0 && value != 1 || value == 1 && p.Clues[r][c] >= 0 {
				return false
			}
		}
	}
	for r, row := range ships {
		for c, value := range row {
			if value != 1 {
				continue
			}
			index := r*n + c
			for _, other := range adjacent8(n, index) {
				or, oc := other/n, other%n
				if ships[or][oc] == 1 || p.Clues[or][oc] >= 0 {
					return false
				}
			}
		}
	}
	for r, row := range p.Clues {
		for c, clue := range row {
			if clue >= 0 && sightCount(p, ships, r*n+c) != clue {
				return false
			}
		}
	}
	return true
}
