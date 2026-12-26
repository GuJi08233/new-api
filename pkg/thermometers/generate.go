package thermometers

type random uint32

func (rng *random) pick(bound int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(bound) >> 32)
}

// Choose uniformly among lengths 2..4 that won't leave a singleton.
func (rng *random) span(remaining int) int {
	switch remaining {
	case 2, 3:
		return remaining
	case 4:
		return 2 + 2*rng.pick(2)
	case 5:
		return 2 + rng.pick(2)
	default:
		return 2 + rng.pick(3)
	}
}

// Each band contains a run of independently tiled rows. Columns on either
// side span the band. This guarantees both orientations without retries.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	if level < 1 || level > len(Levels) {
		return Puzzle{}, nil, ErrLevel
	}
	n := Levels[level-1].Size
	rng := random(seed)
	transpose := rng.pick(2) == 1
	tubes := make([]Tube, 0, n*n/2)
	for top := 0; top < n; {
		height := rng.span(n - top)
		width := 2 + rng.pick(n-2)
		left := rng.pick(n - width + 1)
		for c := 0; c < n; c++ {
			if c < left || c >= left+width {
				tubes = append(tubes, Tube{top, c, 1, 0, height})
			}
		}
		for r := top; r < top+height; r++ {
			for c := left; c < left+width; {
				length := rng.span(left + width - c)
				tubes = append(tubes, Tube{r, c, 0, 1, length})
				c += length
			}
		}
		top += height
	}
	p := Puzzle{level, n, tubes, make([]int, n), make([]int, n)}
	grid := make([][]int, n)
	for r := range grid {
		grid[r] = make([]int, n)
	}
	total := 0
	for i, tube := range tubes {
		if transpose {
			tube.Row, tube.Col = tube.Col, tube.Row
			tube.DR, tube.DC = tube.DC, tube.DR
		}
		if rng.pick(2) == 1 {
			tube.Row += (tube.Length - 1) * tube.DR
			tube.Col += (tube.Length - 1) * tube.DC
			tube.DR, tube.DC = -tube.DR, -tube.DC
		}
		tubes[i] = tube
		fill := rng.pick(tube.Length + 1)
		// Correct only a would-be all-empty or all-full board.
		if i == len(tubes)-1 && (total+fill == 0 || total+fill == n*n) {
			fill = 1
		}
		total += fill
		r, c := tube.Row, tube.Col
		for range fill {
			grid[r][c] = 1
			p.RowCounts[r]++
			p.ColCounts[c]++
			r, c = r+tube.DR, c+tube.DC
		}
	}
	return p, grid, nil
}
