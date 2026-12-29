package aqre

type random uint32

func (r *random) next(limit int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(limit) >> 32)
}

func (r *random) shuffle(values []int) {
	for i := len(values) - 1; i > 0; i-- {
		j := r.next(i + 1)
		values[i], values[j] = values[j], values[i]
	}
}

// These verified, connected bases have exactly half black cells. Local swaps
// below provide seed-dependent variety while preserving the public axioms.
var baseBoards = map[int]string{
	6:  "..#..." + "###..." + "#.##.#" + "##.###" + "..###." + ".##...",
	8:  "..###..." + "...##..." + "..#.###." + "###...##" + "#.#..##." + "##.###.." + ".###.##." + ".##...##",
	10: "...##..#.." + "...#..##.." + "..###..##." + "###.###.##" + "...###.###" + ".###.###.." + ".#.#...##." + "###.#.#.##" + "..#.###..." + "..###.#...",
}

func connected(grid [][]int, n int) bool {
	start := -1
	count := 0
	for r := range n {
		for c := range n {
			if grid[r][c] == Black {
				count++
				if start < 0 {
					start = r*n + c
				}
			}
		}
	}
	if start < 0 {
		return false
	}
	seen := make([]bool, n*n)
	queue := make([]int, n*n)
	queue[0], seen[start] = start, true
	tail := 1
	for head := 0; head < tail; head++ {
		r, c := queue[head]/n, queue[head]%n
		for _, d := range directions {
			y, x := r+d[0], c+d[1]
			if y < 0 || y >= n || x < 0 || x >= n {
				continue
			}
			j := y*n + x
			if !seen[j] && grid[y][x] == Black {
				seen[j] = true
				queue[tail] = j
				tail++
			}
		}
	}
	return tail == count
}

func transform(grid [][]int, n, turn int) [][]int {
	out := make([][]int, n)
	for r := range out {
		out[r] = make([]int, n)
	}
	for r := range n {
		for c := range n {
			y, x := r, c
			switch turn {
			case 1:
				y, x = c, n-1-r
			case 2:
				y, x = n-1-r, n-1-c
			case 3:
				y, x = n-1-c, r
			case 4:
				y, x = r, n-1-c
			case 5:
				y, x = n-1-r, c
			case 6:
				y, x = c, r
			case 7:
				y, x = n-1-c, n-1-r
			}
			out[y][x] = grid[r][c]
		}
	}
	return out
}

func makeBase(n int, seed uint32) ([][]int, random, bool) {
	rng := random(seed)
	grid := make([][]int, n)
	pattern := baseBoards[n]
	for r := range n {
		grid[r] = make([]int, n)
		for c := range n {
			if pattern[r*n+c] == '#' {
				grid[r][c] = Black
			}
		}
	}
	grid = transform(grid, n, rng.next(8))
	// Preserve the 50% density and all three axioms while making nearby seeds
	// produce different layouts. Every rejected swap leaves the previous grid.
	for attempt := 0; attempt < 28; attempt++ {
		r1, c1 := rng.next(n), rng.next(n)
		r2, c2 := rng.next(n), rng.next(n)
		if grid[r1][c1] == grid[r2][c2] {
			continue
		}
		grid[r1][c1], grid[r2][c2] = grid[r2][c2], grid[r1][c1]
		if hasLongRun(grid, n) || !connected(grid, n) {
			grid[r1][c1], grid[r2][c2] = grid[r2][c2], grid[r1][c1]
		}
	}
	return grid, rng, true
}

func makeRegions(grid [][]int, n int, rng *random) ([]int, []int, bool) {
	path := make([]int, 0, n*n)
	for r := range n {
		if r%2 == 0 {
			for c := range n {
				path = append(path, r*n+c)
			}
		} else {
			for c := n - 1; c >= 0; c-- {
				path = append(path, r*n+c)
			}
		}
	}
	for retry := 0; retry < 64; retry++ {
		owner := make([]int, n*n)
		sizes := make([]int, 0, n*n/2)
		at := 0
		for remaining := n * n; remaining > 0; {
			length := 2 + rng.next(5)
			if remaining <= 6 {
				length = remaining
			} else if remaining-length == 1 {
				length--
			}
			id := len(sizes)
			for _, cell := range path[at : at+length] {
				owner[cell] = id
			}
			sizes = append(sizes, length)
			at += length
			remaining -= length
		}
		counts := make([]int, len(sizes))
		for i, id := range owner {
			counts[id] += grid[i/n][i%n]
		}
		zeroID := -1
		for id, count := range counts {
			if count == 0 {
				zeroID = id
				break
			}
		}
		if zeroID < 0 {
			continue
		}
		ids := make([]int, len(sizes))
		for i := range ids {
			ids[i] = i
		}
		rng.shuffle(ids)
		clues := make([]int, len(sizes))
		for i := range clues {
			clues[i] = NoClue
		}
		shown := (len(ids)*(60+rng.next(19)) + 99) / 100
		clues[zeroID] = 0
		shown--
		for _, id := range ids {
			if shown == 0 {
				break
			}
			if id == zeroID {
				continue
			}
			clues[id] = counts[id]
			shown--
		}
		return owner, clues, true
	}
	return nil, nil, false
}

func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	for attempt := 0; attempt < 64; attempt++ {
		grid, rng, _ := makeBase(n, seed+uint32(attempt)*0x9e3779b9)
		regions, clues, ok := makeRegions(grid, n, &rng)
		if !ok {
			continue
		}
		rows := make([][]int, n)
		for r := range rows {
			rows[r] = regions[r*n : (r+1)*n]
		}
		p := Puzzle{Level: level, Size: n, Regions: rows, RegionClues: clues}
		if p.Valid() && Verify(p, grid) {
			return p, grid, nil
		}
	}
	return Puzzle{}, nil, ErrLevel
}
