package kenken

// refineClues ensures the puzzle is solvable by elimination. Keep only digits
// supported by a possible cage assignment, and remove fixed digits from peers.
// If stuck, peel off the last cell added to an unresolved cage. The remaining
// prefix is connected and its new clue plus the single imply the old clue.
func (p *Puzzle) refineClues() {
	n := p.Size
	masks := make([]int, n*n)
	for i := range masks {
		masks[i] = (1 << n) - 1
	}
	for {
		changed := false
		for i, mask := range masks {
			if mask&(mask-1) != 0 {
				continue
			}
			for j, other := range masks {
				if i != j && (i/n == j/n || i%n == j%n) && other&mask != 0 {
					masks[j] &^= mask
					changed = true
				}
			}
		}
		unresolved, mostUnknown := -1, 0
		for i, cage := range p.Cages {
			options := cage.candidates(n, masks)
			unknown := 0
			for j, cell := range cage.Cells {
				if masks[cell] != options[j] {
					masks[cell] = options[j]
					changed = true
				}
				if options[j]&(options[j]-1) != 0 {
					unknown++
				}
			}
			if unknown > mostUnknown {
				unresolved, mostUnknown = i, unknown
			}
		}
		if unresolved < 0 {
			return
		}
		if changed {
			continue
		}
		cage := &p.Cages[unresolved]
		last := len(cage.Cells) - 1
		cell := cage.Cells[last]
		cage.Cells = cage.Cells[:last]
		if last == 1 {
			cage.Op = ""
		}
		cage.Target = value(cage.Op, cage.Cells, p.Solution)
		p.Cages = append(p.Cages, Cage{Cells: []int{cell}, Target: p.Solution[cell]})
	}
}

// At most 6^4 assignments, with repeated digits in a row or column excluded.
func (c Cage) candidates(n int, masks []int) [4]int {
	var supported [4]int
	var grid [36]int
	var rows, cols [6]int
	var visit func(int)
	visit = func(pos int) {
		if pos == len(c.Cells) {
			if value(c.Op, c.Cells, grid[:]) == c.Target {
				for j, i := range c.Cells {
					supported[j] |= 1 << (grid[i] - 1)
				}
			}
			return
		}
		i := c.Cells[pos]
		r, col := i/n, i%n
		allowed := masks[i] &^ (rows[r] | cols[col])
		for digit := 1; digit <= n; digit++ {
			bit := 1 << (digit - 1)
			if allowed&bit == 0 {
				continue
			}
			grid[i] = digit
			rows[r] |= bit
			cols[col] |= bit
			visit(pos + 1)
			rows[r] &^= bit
			cols[col] &^= bit
		}
	}
	visit(0)
	return supported
}
