package shikaku

// The high word is exact for the small multipliers used by both engines.
type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

// Prefer cuts across the longer dimension. The middle third keeps large
// pieces balanced. Small pieces can shed a strip but never a single cell.
func (rng *random) split(box Rect, out []Rect) []Rect {
	h, w := box.H, box.W
	area := h * w
	if area <= 4 || (area <= 12 && min(w, h) > 1 && rng.pick(10) >= area-4) {
		return append(out, box)
	}
	long := max(h, w)
	margin := long / 3
	if min(w, h) == 1 {
		margin = max(2, margin)
	}
	cut := margin + rng.pick(long-2*margin+1)
	a, b := box, box
	if h > w || (h == w && rng.pick(2) == 0) {
		a.H, b.H, b.R = cut, h-cut, box.R+cut
	} else {
		a.W, b.W, b.C = cut, w-cut, box.C+cut
	}
	out = rng.split(a, out)
	return rng.split(b, out)
}

func Generate(level int, seed uint32) (Puzzle, []Rect, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	rects := make([]Rect, 0, n*n/2)
	for attempt := 0; ; attempt++ {
		// Bound retries with a known mixed partition for each size. Keep
		// the original stream for clue placement even on the fallback.
		layout := rng
		if attempt == 32 {
			layout = 17
		}
		rects = layout.split(Rect{H: n, W: n}, rects[:0])
		if attempt == 32 {
			break
		}
		rng = layout
		var seen [13]bool
		var distinct, solid int
		for _, box := range rects {
			area := box.H * box.W
			if !seen[area] {
				seen[area] = true
				distinct++
			}
			if min(box.W, box.H) > 1 {
				solid += area
			}
		}
		if len(rects) >= (n*n+6)/7 && distinct >= 3 && solid*2 >= n*n && solid < n*n {
			break
		}
	}
	p := Puzzle{Level: level, Size: n, Clues: make([][]int, n)}
	for r := range n {
		p.Clues[r] = make([]int, n)
	}
	for _, box := range rects {
		area := box.H * box.W
		i := rng.pick(area)
		p.Clues[box.R+i/box.W][box.C+i%box.W] = area
	}
	return p, rects, nil
}
