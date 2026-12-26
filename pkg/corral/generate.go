package corral

func matrix(rows, cols int) [][]int {
	result := make([][]int, rows)
	data := make([]int, rows*cols)
	for i := range result {
		result[i] = data[i*cols : (i+1)*cols : (i+1)*cols]
	}
	return result
}

type random uint32

func (s *random) pick(limit int) int {
	*s = *s*1664525 + 1013904223
	return int(uint64(*s) * uint64(limit) >> 32)
}

// A one-cell empty border makes both the growth and sight tests local.
const stride = MaxSize + 2

type region [stride * stride]bool

// Attach along exactly one unbroken arc of the current boundary. Opposite
// sides alone would close a hole. An isolated diagonal contact would pinch
// the loop. Replacing one arc preserves a simple Jordan curve by induction.
func (in *region) canJoin(i int) bool {
	u, d, l, r := in[i-stride], in[i+stride], in[i-1], in[i+1]
	if (u && d && l == r) || (l && r && u == d) {
		return false
	}
	return !(!u && !l && in[i-stride-1] || !u && !r && in[i-stride+1] ||
		!d && !l && in[i+stride-1] || !d && !r && in[i+stride+1])
}

var directions = [...]int{-stride, stride, -1, 1}

func (s *random) grow(n int, cells []int) region {
	var in, queued region
	var frontier [MaxSize * MaxSize]int
	frontier[0] = (n/2+s.pick(2))*stride + n/2 + s.pick(2)
	end := 1
	for filled := 0; filled < len(cells) && end > 0; {
		idx := s.pick(end)
		i := frontier[idx]
		end--
		frontier[idx], queued[i] = frontier[end], false
		if filled > 0 && !in.canJoin(i) {
			continue
		}
		in[i], cells[filled] = true, i
		filled++
		// Only a new shared side can make a rejected candidate legal again.
		for _, step := range directions {
			j := i + step
			if !in[j] && !queued[j] && j/stride >= 1 && j/stride <= n && j%stride >= 1 && j%stride <= n {
				frontier[end], queued[j] = j, true
				end++
			}
		}
	}
	return in
}

// Generate mirrors engine.js, including the order of frontier swaps and
// tie-breaking. No search for a unique solution is needed.
func Generate(level int, seed uint32) (Puzzle, Edges, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Edges{}, ErrLevel
	}
	rng := random(seed)
	minArea := (40*n*n + 99) / 100
	area := minArea + rng.pick(65*n*n/100-minArea+1)
	var cells [MaxSize * MaxSize]int
	var in region
	for attempt := 0; ; attempt++ {
		if attempt == 4 {
			// A bounded fallback with a connected spine and separated teeth.
			in, area = region{}, 0
			for r := 1; r < n; r++ {
				for c := 1; c <= n; c++ {
					if r == 1 || c%2 == 1 {
						i := r*stride + c
						in[i], cells[area] = true, i
						area++
					}
				}
			}
			break
		}
		clear(cells[:area])
		in = rng.grow(n, cells[:area])
		if cells[area-1] == 0 {
			continue
		}
		// Require at least two concave corners, excluding rectangles and Ls.
		bends := 0
		for _, i := range cells[:area] {
			if in[i-1] && in[i-stride] && !in[i-stride-1] {
				bends++
			}
			if in[i+1] && in[i-stride] && !in[i-stride+1] {
				bends++
			}
			if in[i-1] && in[i+stride] && !in[i+stride-1] {
				bends++
			}
			if in[i+1] && in[i+stride] && !in[i+stride+1] {
				bends++
			}
			if bends >= 2 {
				break
			}
		}
		if bends >= 2 {
			break
		}
	}

	e := Edges{HEdges: matrix(n+1, n), VEdges: matrix(n, n+1)}
	p := Puzzle{Level: level, Size: n, Clues: matrix(n, n)}
	var distance, visibility [MaxSize * MaxSize]int
	for j, i := range cells[:area] {
		r, c := i/stride-1, i%stride-1
		if !in[i-stride] {
			e.HEdges[r][c] = 1
		}
		if !in[i+stride] {
			e.HEdges[r+1][c] = 1
		}
		if !in[i-1] {
			e.VEdges[r][c] = 1
		}
		if !in[i+1] {
			e.VEdges[r][c+1] = 1
		}
		visibility[j] = 1
		for _, step := range directions {
			for k := i + step; in[k]; k += step {
				visibility[j]++
			}
		}
		distance[j] = 2 * n * n
	}
	// Farthest-point sampling covers extremities before filling gaps.
	// The minimum squared distance only needs updating for the new clue.
	givens := min(area*45/100, (area*(50-6*level)+50)/100)
	next := rng.pick(area)
	for range givens {
		i := cells[next]
		r, c := i/stride, i%stride
		p.Clues[r-1][c-1] = visibility[next]
		distance[next] = 0
		for j, k := range cells[:area] {
			dr, dc := k/stride-r, k%stride-c
			distance[j] = min(distance[j], dr*dr+dc*dc)
			if distance[j] > distance[next] {
				next = j
			}
		}
	}
	return p, e, nil
}
