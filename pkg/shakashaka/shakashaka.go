// Package shakashaka contains the deterministic Shakashaka (triangular
// folding) puzzle engine.  The public puzzle deliberately contains no answer.
package shakashaka

import "errors"

const (
	// White is an empty floor cell.  PlainWall is an unnumbered black cell.
	// Numbered walls use 0 through 4, while submitted answers use -1 for every
	// wall and 0 through 4 for an empty cell or one of the four triangles.
	White     = -2
	PlainWall = -1
	Floor     = White
	Wall      = PlainWall

	NW = 1
	NE = 2
	SE = 3
	SW = 4
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, 10}}

var ErrLevel = errors.New("invalid shakashaka level")

// ErrDifficulty is kept as an alias for callers of the other logic engines.
var ErrDifficulty = ErrLevel

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Puzzle is the public wall encoding. Walls is row-major. White cells are
// White, unnumbered black cells are PlainWall, and black clues are 0..4.
type Puzzle struct {
	Level      int   `json:"level"`
	Difficulty int   `json:"-"`
	Size       int   `json:"size"`
	Walls      []int `json:"walls"`
}

// Solution is useful to generator tests and golden fixtures. A wall entry is
// -1. Floor entries are 0 for empty or 1..4 for NW, NE, SE and SW triangles.
type Solution [][]int

func (p Puzzle) level() int {
	if p.Level != 0 {
		return p.Level
	}
	return p.Difficulty
}

func (p Puzzle) Valid() bool {
	level, n := p.level(), p.Size
	if n == 0 || n != Size(level) || len(p.Walls) != n*n {
		return false
	}
	white, walls, clues := 0, 0, 0
	for i, value := range p.Walls {
		switch {
		case value == White:
			white++
		case value == PlainWall:
			walls++
		case value >= 0 && value <= 4:
			walls++
			if value > adjacentFloorCount(n, i, p.Walls) {
				return false
			}
			clues++
		default:
			return false
		}
	}
	return white > 0 && walls > 0 && clues > 0
}

func adjacentFloorCount(n, index int, walls []int) int {
	r, c := index/n, index%n
	count := 0
	for _, p := range [][2]int{{r - 1, c}, {r + 1, c}, {r, c - 1}, {r, c + 1}} {
		y, x := p[0], p[1]
		if y >= 0 && x >= 0 && y < n && x < n && walls[y*n+x] == White {
			count++
		}
	}
	return count
}

type random uint32

func (r *random) pick(n int) int {
	*r = *r*1664525 + 1013904223
	if n <= 1 {
		return 0
	}
	return int(uint64(*r) * uint64(n) >> 32)
}

// Generate partitions the board into four boxes separated by black cells.
// One contains an upright rectangle, the others contain tilted rectangles.
// In coordinates u=x+y, v=x-y a tilted rectangle has integer bounds. A
// cell whose centre is on a bound contributes exactly its inside half.
func Generate(level int, seed uint32) (Puzzle, Solution, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	walls := make([]int, n*n)
	answer := make(Solution, n)
	for i := range walls {
		walls[i] = PlainWall
	}
	for r := range answer {
		answer[r] = make([]int, n)
		for c := range answer[r] {
			answer[r][c] = PlainWall
		}
	}
	split := n/2 - 1 + rng.pick(2)
	upright := rng.pick(4)
	for band := range 2 {
		y, h := 0, split
		if band == 1 {
			y, h = split+1, n-split-1
		}
		minWidth := max(2, n/2-2)
		cut := minWidth + rng.pick(n-2*minWidth)
		for side := range 2 {
			x, w := 0, cut
			if side == 1 {
				x, w = cut+1, n-cut-1
			}
			straight := 2*band+side == upright
			width, height := w, h
			if straight {
				width = 2 + rng.pick(w-1)
				height = 2 + rng.pick(h-1)
			} else {
				width = min(w, h)
				height = width
			}
			left, top := x+rng.pick(w-width+1), y+rng.pick(h-height+1)
			b := 1 + rng.pick(width-1)
			for r := range height {
				for c := range width {
					value := 0
					if !straight {
						u, v := c+r+1, c-r
						switch {
						case u < b || u > 2*width-b || v < -b || v > b:
							continue
						case u == b:
							value = NW
						case v == b:
							value = NE
						case u == 2*width-b:
							value = SE
						case v == -b:
							value = SW
						}
					}
					walls[(top+r)*n+left+c], answer[top+r][left+c] = White, value
				}
			}
		}
	}

	// Keep positive clues and a sample of useful zeroes. Omit vacuous clues.
	for i, value := range walls {
		if value != PlainWall || adjacentFloorCount(n, i, walls) == 0 {
			continue
		}
		r, c := i/n, i%n
		count := 0
		for _, p := range [][2]int{{r - 1, c}, {r + 1, c}, {r, c - 1}, {r, c + 1}} {
			y, x := p[0], p[1]
			if y >= 0 && x >= 0 && y < n && x < n && answer[y][x] > 0 {
				count++
			}
		}
		if count > 0 || rng.pick(3) == 0 {
			walls[i] = count
		}
	}
	return Puzzle{Level: level, Size: n, Walls: walls}, answer, nil
}

type point struct{ x, y int }
type segment struct{ a, b point }

func orderedSegment(a, b point) segment {
	if a.x < b.x || (a.x == b.x && a.y <= b.y) {
		return segment{a, b}
	}
	return segment{b, a}
}

func polygon(r, c, value int) []point {
	x, y := 2*c, 2*r
	switch value {
	case 0:
		return []point{{x, y}, {x + 2, y}, {x + 2, y + 2}, {x, y + 2}}
	case NW:
		return []point{{x + 2, y}, {x, y + 2}, {x + 2, y + 2}}
	case NE:
		return []point{{x, y}, {x, y + 2}, {x + 2, y + 2}}
	case SE:
		return []point{{x, y}, {x + 2, y}, {x, y + 2}}
	case SW:
		return []point{{x, y}, {x + 2, y}, {x + 2, y + 2}}
	default:
		return nil
	}
}

type disjointSet struct{ parent, size []int }

func newDisjointSet(n int) *disjointSet {
	d := &disjointSet{parent: make([]int, n), size: make([]int, n)}
	for i := range d.parent {
		d.parent[i], d.size[i] = i, 1
	}
	return d
}
func (d *disjointSet) find(x int) int {
	for d.parent[x] != x {
		d.parent[x] = d.parent[d.parent[x]]
		x = d.parent[x]
	}
	return x
}
func (d *disjointSet) union(a, b int) {
	a, b = d.find(a), d.find(b)
	if a == b {
		return
	}
	if d.size[a] < d.size[b] {
		a, b = b, a
	}
	d.parent[b], d.size[a] = a, d.size[a]+d.size[b]
}

func normalizedAnswer(p Puzzle, submitted any) ([][]int, bool) {
	n := p.Size
	result := make([][]int, n)
	switch value := submitted.(type) {
	case [][]int:
		if len(value) != n {
			return nil, false
		}
		for r := range value {
			if len(value[r]) != n {
				return nil, false
			}
			result[r] = append([]int(nil), value[r]...)
		}
	case Solution:
		if len(value) != n {
			return nil, false
		}
		for r := range value {
			if len(value[r]) != n {
				return nil, false
			}
			result[r] = append([]int(nil), value[r]...)
		}
	case []int:
		if len(value) != n*n {
			return nil, false
		}
		for r := range result {
			result[r] = append([]int(nil), value[r*n:(r+1)*n]...)
		}
	default:
		return nil, false
	}
	return result, true
}

// Verify checks only public clues and the geometric rectangle rule. It accepts
// either a row-major []int or an n by n [][]int/Solution for convenient API and
// controller use. No generated witness is consulted.
func Verify(p Puzzle, submitted any) bool {
	if !p.Valid() {
		return false
	}
	answer, ok := normalizedAnswer(p, submitted)
	if !ok {
		return false
	}
	n := p.Size
	polys := make([][]point, 0, n*n)
	triCount := make([]int, len(p.Walls))
	for r := 0; r < n; r++ {
		for c := 0; c < n; c++ {
			idx := r*n + c
			if p.Walls[idx] != White {
				if answer[r][c] != PlainWall {
					return false
				}
				continue
			}
			value := answer[r][c]
			if value < 0 || value > SW {
				return false
			}
			if value > 0 {
				triCount[idx] = 1
			}

			polys = append(polys, polygon(r, c, value))
		}
	}
	for i, clue := range p.Walls {
		if clue < 0 {
			continue
		}
		r, c := i/n, i%n
		count := 0
		for _, q := range [][2]int{{r - 1, c}, {r + 1, c}, {r, c - 1}, {r, c + 1}} {
			y, x := q[0], q[1]
			if y >= 0 && x >= 0 && y < n && x < n && triCount[y*n+x] != 0 {
				count++
			}
		}
		if count != clue {
			return false
		}
	}
	if len(polys) == 0 {
		return false
	}
	dsu := newDisjointSet(len(polys))
	vertices := make(map[point]int)
	for id, poly := range polys {
		if len(poly) == 0 {
			return false
		}
		for _, v := range poly {
			if other, exists := vertices[v]; exists {
				dsu.union(id, other)
			} else {
				vertices[v] = id
			}
		}
	}
	components := make(map[int][]int)
	for id := range polys {
		root := dsu.find(id)
		components[root] = append(components[root], id)
	}
	for _, ids := range components {
		if !rectangleComponent(ids, polys) {
			return false
		}
	}
	return true
}

func rectangleComponent(ids []int, polys [][]point) bool {
	edges := make(map[segment]int)
	for _, id := range ids {
		poly := polys[id]
		for i, a := range poly {
			b := poly[(i+1)%len(poly)]
			key := orderedSegment(a, b)
			if edges[key] == 1 {
				delete(edges, key)
			} else {
				edges[key]++
			}
		}
	}
	if len(edges) < 4 {
		return false
	}
	adj := make(map[point][]point)
	for e, count := range edges {
		if count != 1 {
			return false
		}
		adj[e.a] = append(adj[e.a], e.b)
		adj[e.b] = append(adj[e.b], e.a)
	}
	start := point{}
	for v, next := range adj {
		if len(next) != 2 {
			return false
		}
		start = v
	}
	cycle := make([]point, 0, len(edges))
	prev, cur := point{1 << 30, 1 << 30}, start
	for {
		cycle = append(cycle, cur)
		next := adj[cur]
		var candidate point
		if next[0] != prev {
			candidate = next[0]
		} else {
			candidate = next[1]
		}
		prev, cur = cur, candidate
		if cur == start {
			break
		}
		if len(cycle) > len(edges)+1 {
			return false
		}
	}
	if len(cycle) != len(edges) {
		return false
	}
	// Remove collinear intermediate vertices, including vertices introduced by
	// an adjacent full square edge. Do this cyclically so map iteration's choice
	// of the starting vertex cannot affect the answer.
	corners := append([]point(nil), cycle...)
	for changed := true; changed && len(corners) > 2; {
		changed = false
		for i := 0; i < len(corners) && len(corners) > 2; {
			prev := corners[(i+len(corners)-1)%len(corners)]
			cur := corners[i]
			next := corners[(i+1)%len(corners)]
			if (cur.x-prev.x)*(next.y-cur.y) == (cur.y-prev.y)*(next.x-cur.x) {
				corners = append(corners[:i], corners[i+1:]...)
				changed = true
				if i >= len(corners) {
					i = 0
				}
				continue
			}
			i++
		}
	}
	if len(corners) != 4 {
		return false
	}
	lengths := make([]int, 4)
	for i := range corners {
		a, b, c := corners[i], corners[(i+1)%4], corners[(i+2)%4]
		dx, dy := b.x-a.x, b.y-a.y
		nx, ny := c.x-b.x, c.y-b.y
		if !((dx == 0 || dy == 0 || abs(dx) == abs(dy)) && dx*nx+dy*ny == 0) {
			return false
		}
		lengths[i] = dx*dx + dy*dy
	}
	return lengths[0] == lengths[2] && lengths[1] == lengths[3] && lengths[0] > 0 && lengths[1] > 0
}

func abs(v int) int {
	if v < 0 {
		return -v
	}
	return v
}
