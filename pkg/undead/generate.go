package undead

type random uint32

func (rng *random) draw(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

// The boundary rays collectively visit all four directed ports of every
// square unless an internal loop is hidden from every clue. Also require
// at least one room beyond a second reflection.
func (p Puzzle) setClues(solution [][]int) bool {
	n := p.Size
	visits, deep := 0, false
	for side, clues := range [4][]int{p.Top, p.Bottom, p.Left, p.Right} {
		for i := range clues {
			r, c, dr, dc := 0, i, 1, 0
			switch side {
			case 1:
				r, dr = n-1, -1
			case 2:
				r, c, dr, dc = i, 0, 0, 1
			case 3:
				r, c, dr, dc = i, n-1, 0, -1
			}
			turns, visible := 0, 0
			for r >= 0 && r < n && c >= 0 && c < n {
				visits++
				switch v := solution[r][c]; v {
				case M_SLASH:
					dr, dc = -dc, -dr
					turns++
				case M_BACK:
					dr, dc = dc, dr
					turns++
				default:
					if turns >= 2 {
						deep = true
					}
					if v == Zombie || v == Ghost && turns > 0 || v == Vampire && turns == 0 {
						visible++
					}
				}
				r, c = r+dr, c+dc
			}
			clues[i] = visible
		}
	}
	return deep && visits == 4*n*n
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	area := n * n
	cells := make([]int, 2*area+4*n)
	grid := make([][]int, 2*n)
	for r := range grid {
		grid[r] = cells[r*n : (r+1)*n : (r+1)*n]
	}
	edges := cells[2*area:]
	p := Puzzle{
		Level: level, Size: n, Mirrors: grid[:n:n],
		Top: edges[:n:n], Bottom: edges[n : 2*n : 2*n],
		Left: edges[2*n : 3*n : 3*n], Right: edges[3*n:],
	}
	solution := grid[n:]
	rng := random(seed)
	var order [MaxSize * MaxSize]int
	low := (area*28 + 99) / 100
	for {
		mirrors := low + rng.draw(area*42/100-low+1)
		for i := 0; i < area; i++ {
			j := rng.draw(i + 1)
			order[i], order[j] = order[j], i
		}
		// Reserve both slopes and two of each creature before random fills.
		var totals [4]int
		for i, k := range order[:area] {
			if i < mirrors {
				v := -1 - i
				if i >= 2 {
					v = -1 - rng.draw(2)
				}
				cells[k], cells[area+k] = v, v
				continue
			}
			v := 1 + (i-mirrors)%3
			if i >= mirrors+6 {
				v = 1 + rng.draw(3)
			}
			cells[k], cells[area+k] = 0, v
			totals[v]++
		}
		if p.setClues(solution) {
			p.Counts = Counts{totals[Ghost], totals[Vampire], totals[Zombie]}
			return p, solution, nil
		}
	}
}
