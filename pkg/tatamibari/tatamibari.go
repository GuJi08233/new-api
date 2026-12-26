// Package tatamibari generates and verifies Nikoli Tatamibari rectangle partitions.
package tatamibari

import "errors"

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, 10}}
var ErrLevel = errors.New("invalid tatamibari level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level int        `json:"level"`
	Size  int        `json:"size"`
	Clues [][]string `json:"clues"` // Empty strings denote blank cells.
}

type Rect struct {
	R int `json:"r"`
	C int `json:"c"`
	H int `json:"h"`
	W int `json:"w"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || Size(p.Level) != n || len(p.Clues) != n {
		return false
	}
	count := 0
	for _, row := range p.Clues {
		if len(row) != n {
			return false
		}
		for _, clue := range row {
			switch clue {
			case "":
			case "+":
				count++
			case "-":
				count++
			case "|":
				count++
			default:
				return false
			}
		}
	}
	return count > 0
}

// Verify accepts every legal exact cover for the public clue board. The
// generated solution is only one possible answer.
func Verify(p Puzzle, rects []Rect) bool {
	if !p.Valid() {
		return false
	}
	n := p.Size
	clues := 0
	for _, row := range p.Clues {
		for _, clue := range row {
			if clue != "" {
				clues++
			}
		}
	}
	if len(rects) == 0 || len(rects) != clues || len(rects) > n*n {
		return false
	}
	owners := make([]int, n*n)
	for i := range owners {
		owners[i] = -1
	}
	for id, box := range rects {
		if box.R < 0 || box.C < 0 || box.H <= 0 || box.W <= 0 ||
			box.R >= n || box.C >= n || box.H > n-box.R || box.W > n-box.C {
			return false
		}
		found := ""
		for r := box.R; r < box.R+box.H; r++ {
			for c := box.C; c < box.C+box.W; c++ {
				index := r*n + c
				if owners[index] != -1 {
					return false
				}
				owners[index] = id
				clue := p.Clues[r][c]
				if clue == "" {
					continue
				}
				if found != "" {
					return false
				}
				found = clue
			}
		}
		if found == "" || !shapeMatches(found, box.H, box.W) {
			return false
		}
	}
	for _, owner := range owners {
		if owner < 0 {
			return false
		}
	}
	for vr := 1; vr < n; vr++ {
		for vc := 1; vc < n; vc++ {
			ids := [4]int{
				owners[(vr-1)*n+vc-1], owners[(vr-1)*n+vc],
				owners[vr*n+vc-1], owners[vr*n+vc],
			}
			unique := 0
			for i, id := range ids {
				seen := false
				for j := 0; j < i; j++ {
					if ids[j] == id {
						seen = true
						break
					}
				}
				if !seen {
					unique++
				}
			}
			if unique > 3 {
				return false
			}
		}
	}
	return true
}

func shapeMatches(shape string, h, w int) bool {
	switch shape {
	case "+":
		return h == w
	case "-":
		return w > h
	case "|":
		return h > w
	default:
		return false
	}
}

type random struct{ state uint32 }

func newRandom(seed uint32) *random { return &random{state: seed} }

func (r *random) pick(n int) int {
	if n <= 1 {
		r.state = r.state*1664525 + 1013904223
		return 0
	}
	r.state = r.state*1664525 + 1013904223
	return int((uint64(r.state) * uint64(n)) >> 32)
}

// Generate uses an edge-carving partition. Every new cut spans the current
// remainder, so no interior vertex can have four different rectangle owners.
func Generate(level int, seed uint32) (Puzzle, []Rect, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := newRandom(seed)
	// A one-cell edge strip keeps the generated areas compact while still
	// giving the board all three clue orientations.
	thickness := 1
	inner := n - thickness
	// Keep the split row and its short run away from the edge cases. This also
	// bounds the generated rectangle count to the promised 6..18 range.
	k := 1 + rng.pick(inner-1)
	if k >= inner-1 {
		k = inner - 2
	}
	splitRow := rng.pick(inner)
	rects := make([]Rect, 0, inner+k+2)
	rects = append(rects, Rect{R: 0, C: 0, H: thickness, W: n})
	rects = append(rects, Rect{R: thickness, C: 0, H: inner, W: thickness})
	for row := 0; row < inner; row++ {
		r := thickness + row
		if row != splitRow {
			rects = append(rects, Rect{R: r, C: thickness, H: 1, W: inner})
			continue
		}
		for col := 0; col < k; col++ {
			rects = append(rects, Rect{R: r, C: thickness + col, H: 1, W: 1})
		}
		if k < inner {
			rects = append(rects, Rect{R: r, C: thickness + k, H: 1, W: inner - k})
		}
	}
	p := Puzzle{Level: level, Size: n, Clues: make([][]string, n)}
	for r := range p.Clues {
		p.Clues[r] = make([]string, n)
	}
	for _, box := range rects {
		index := rng.pick(box.H * box.W)
		r := box.R + index/box.W
		c := box.C + index%box.W
		shape := "+"
		if box.W > box.H {
			shape = "-"
		} else if box.H > box.W {
			shape = "|"
		}
		p.Clues[r][c] = shape
	}
	return p, rects, nil
}
