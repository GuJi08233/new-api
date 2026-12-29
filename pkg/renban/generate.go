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

package renban

import "errors"

type random uint32

func (r *random) next(n int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(n) >> 32)
}

func (r *random) shuffle(values []int) {
	for i := len(values) - 1; i > 0; i-- {
		j := r.next(i + 1)
		values[i], values[j] = values[j], values[i]
	}
}

func permutation(r *random, n int) []int {
	values := make([]int, n)
	for i := range values {
		values[i] = i
	}
	r.shuffle(values)
	return values
}

func neighbors(cell, n int) [4]int {
	r, c := cell/n, cell%n
	result := [4]int{cell - n, cell + n, cell - 1, cell + 1}
	if r == 0 {
		result[0] = -1
	}
	if r == n-1 {
		result[1] = -1
	}
	if c == 0 {
		result[2] = -1
	}
	if c == n-1 {
		result[3] = -1
	}
	return result
}

func cageCanAdd(cage []int, cell int, solution []int) bool {
	value := solution[cell]
	values := make(map[int]bool, len(cage)+1)
	minValue, maxValue := value, value
	for _, index := range cage {
		v := solution[index]
		if values[v] {
			return false
		}
		values[v] = true
		if v < minValue {
			minValue = v
		}
		if v > maxValue {
			maxValue = v
		}
	}
	if values[value] || maxValue-minValue >= 4 {
		return false
	}
	for v := minValue; v <= maxValue; v++ {
		if !values[v] && v != value {
			// The existing cage is already non-contiguous.
			return false
		}
	}
	return maxValue-minValue == len(cage)
}

func partition(r *random, n int, solution []int) []Cage {
	assigned := make([]bool, n*n)
	cages := make([]Cage, 0, n*n/2)
	order := permutation(r, n*n)
	for _, start := range order {
		if assigned[start] {
			continue
		}
		cage := []int{start}
		assigned[start] = true
		// At most three expansions keep all cages within the public limit.
		for len(cage) < 4 {
			candidates := make([]int, 0, 4)
			for _, cell := range cage {
				for _, next := range neighbors(cell, n) {
					if next >= 0 && !assigned[next] && cageCanAdd(cage, next, solution) {
						candidates = append(candidates, next)
					}
				}
			}
			if len(candidates) == 0 || r.next(3) == 0 {
				break
			}
			cell := candidates[r.next(len(candidates))]
			assigned[cell] = true
			cage = append(cage, cell)
		}
		cages = append(cages, Cage{Cells: cage})
	}
	return cages
}

func Generate(difficulty int, seed uint32) (Puzzle, []int, error) {
	n := Size(difficulty)
	if n == 0 {
		return Puzzle{}, nil, ErrDifficulty
	}
	rng := random(seed)
	// Shuffle rows within bands and columns within stacks so every
	// box stays a permutation. The jigsaw fits a row offset of three.
	rows, cols := make([]int, n), make([]int, n)
	for i := range rows {
		rows[i], cols[i] = i%2*(n/2)+i/2, i
		if n == 5 {
			rows[i] = 3 * i
		}
	}
	if n != 5 {
		for i := 0; i < n; i += 2 {
			rng.shuffle(rows[i : i+2])
		}
		rng.shuffle(cols[:n/2])
		rng.shuffle(cols[n/2:])
	}
	solution := make([]int, n*n)
	var cages []Cage
	for attempt := 0; attempt < 16; attempt++ {
		digits := permutation(&rng, n)
		for i := range solution {
			solution[i] = 1 + digits[(rows[i/n]+cols[i%n])%n]
		}
		cages = partition(&rng, n, solution)
		groups := 0
		hasShortGroup := false
		for _, cage := range cages {
			if len(cage.Cells) > 1 {
				groups++
				hasShortGroup = hasShortGroup || len(cage.Cells) < n
			}
		}
		// A group of N cells can simply repeat a whole row, column or box.
		// Require a group whose digits must form a proper subrange of 1..N.
		if groups >= n-1 && hasShortGroup {
			break
		}
		cages = nil
	}
	if cages == nil {
		// If all partitions were too sparse, pair consecutive neighbours
		// in the unpermuted columns, splitting at the wrap from n to 1.
		for i := range solution {
			solution[i] = 1 + (rows[i/n]+i%n)%n
			if i%n == 0 || solution[i] == 1 || len(cages[len(cages)-1].Cells) == 2 {
				cages = append(cages, Cage{Cells: []int{i}})
				continue
			}
			last := &cages[len(cages)-1]
			last.Cells = append(last.Cells, i)
		}
	}
	givens := make([]int, n*n)
	// Leave at least one cell open in every nontrivial group.
	remaining := n + n/2 - 1
	for _, index := range permutation(&rng, len(cages)) {
		cells := cages[index].Cells
		cell := cells[rng.next(len(cells))]
		givens[cell] = solution[cell]
		remaining--
		if remaining == 0 {
			break
		}
	}
	puzzle := Puzzle{Difficulty: difficulty, Size: n, Givens: givens, Cages: cages}
	if !Verify(puzzle, solution) {
		return Puzzle{}, nil, errors.New("generated invalid renban solution")
	}
	return puzzle, solution, nil
}
