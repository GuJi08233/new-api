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

package lighthouses

import "errors"

// random mirrors the small unsigned generator used by the browser engine.
type random uint32

func (r *random) pick(limit int) int {
	*r = *r*1664525 + 1013904223
	if limit <= 1 {
		return 0
	}
	return int(uint64(*r) * uint64(limit) >> 32)
}

func (r *random) shuffle(values []int) {
	for i := len(values) - 1; i > 0; i-- {
		j := r.pick(i + 1)
		values[i], values[j] = values[j], values[i]
	}
}

// Generate first places a non-empty independent witness, then chooses public
// lighthouse cells away from it and computes their row-plus-column clues.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	total := n * n
	order := make([]int, total)
	for i := range order {
		order[i] = i
	}
	rng.shuffle(order)
	ships := make([][]int, n)
	for r := range ships {
		ships[r] = make([]int, n)
	}
	// The target leaves enough empty sea for clues at all three sizes while
	// still producing a visibly non-trivial board.
	target := level + 2
	for _, index := range order {
		if target == 0 {
			break
		}
		r, c := index/n, index%n
		ok := true
		for _, other := range adjacent8(n, index) {
			if ships[other/n][other%n] == 1 {
				ok = false
				break
			}
		}
		if ok {
			ships[r][c] = 1
			target--
		}
	}
	if target != 0 {
		return Puzzle{}, nil, errors.New("unable to place lighthouses ships")
	}
	// Only a 6x6 board can be covered by four disjoint 3x3 exclusion
	// zones. Move the northwest ship to the corner to free five clue cells.
	if n == 6 && ships[1][1] == 1 && ships[1][4] == 1 && ships[4][1] == 1 && ships[4][4] == 1 {
		ships[1][1], ships[0][0] = 0, 1
	}
	eligible := make([]int, 0, total)
	for index := 0; index < total; index++ {
		r, c := index/n, index%n
		if ships[r][c] == 1 {
			continue
		}
		nearShip := false
		for _, other := range adjacent8(n, index) {
			if ships[other/n][other%n] == 1 {
				nearShip = true
				break
			}
		}
		if !nearShip {
			eligible = append(eligible, index)
		}
	}
	rng.shuffle(eligible)
	clues := make([][]int, n)
	for r := range clues {
		clues[r] = make([]int, n)
		for c := range clues[r] {
			clues[r][c] = -1
		}
	}
	p := Puzzle{Level: level, Size: n, Clues: clues}
	// Keep zero clues, but reserve the last slot for a visible ship if
	// all earlier clues were zero. An empty grid must not win at launch.
	remaining := level + 1
	positive := false
	for _, index := range eligible {
		count := sightCount(p, ships, index)
		if count > 0 {
			positive = true
		}
		if remaining == 1 && !positive {
			continue
		}
		clues[index/n][index%n] = count
		remaining--
		if remaining == 0 {
			break
		}
	}
	if remaining != 0 || !Verify(p, ships) {
		return Puzzle{}, nil, errors.New("invalid generated lighthouses board")
	}
	return p, ships, nil
}
