// Package bridges generates and checks Hashiwokakero puzzles.
package bridges

import (
	"errors"
	"slices"
)

type Island struct {
	X      int `json:"x"`
	Y      int `json:"y"`
	Degree int `json:"degree"`
}

type Puzzle struct {
	Size    int      `json:"size"`
	Islands []Island `json:"islands"`
}

// From and To index the public island list. A double bridge is a single entry.
type Bridge struct {
	From  int `json:"from"`
	To    int `json:"to"`
	Count int `json:"count"`
}

type lane struct {
	from, to int
	cells    []int // water only, excluding both endpoints
}

// Scan right and down, stopping at the first island. This enumerates each
// legal pair exactly once, even if the island list isn't in reading order.
func (p Puzzle) lanes() []lane {
	grid := make([]int, p.Size*p.Size)
	for i, island := range p.Islands {
		if island.X < 0 || island.X >= p.Size || island.Y < 0 || island.Y >= p.Size {
			return nil
		}
		cell := island.Y*p.Size + island.X
		if grid[cell] != 0 {
			return nil
		}
		grid[cell] = i + 1
	}
	var lanes []lane
	for i, island := range p.Islands {
		start := island.Y*p.Size + island.X
		for _, step := range []int{1, p.Size} {
			next := lane{from: i}
			for cell := start + step; cell < len(grid); cell += step {
				if step == 1 && cell%p.Size == 0 {
					break
				}
				if grid[cell] != 0 {
					next.to = grid[cell] - 1
					lanes = append(lanes, next)
					break
				}
				next.cells = append(next.cells, cell)
			}
		}
	}
	return lanes
}

type network struct {
	group      []int
	occupied   []bool
	components int
}

func newNetwork(p Puzzle) *network {
	g := make([]int, len(p.Islands))
	for i := range g {
		g[i] = i
	}
	return &network{group: g, occupied: make([]bool, p.Size*p.Size), components: len(g)}
}

// Two distinct lanes can share an island but never a water cell.
func (n *network) connect(l lane) bool {
	for _, cell := range l.cells {
		if n.occupied[cell] {
			return false
		}
	}
	for _, cell := range l.cells {
		n.occupied[cell] = true
	}
	a, b := n.group[l.from], n.group[l.to]
	if a != b {
		for i, id := range n.group {
			if id == b {
				n.group[i] = a
			}
		}
		n.components--
	}
	return true
}

// Verify accepts any solution, including cycles and reversed endpoints.
func Verify(p Puzzle, bridges []Bridge) bool {
	n := len(p.Islands)
	if p.Size < 2 || p.Size > 11 || n < 2 || n > p.Size*p.Size || len(bridges) < n-1 || len(bridges) > 2*n {
		return false
	}
	available := make(map[[2]int]lane)
	for _, l := range p.lanes() {
		available[[2]int{min(l.from, l.to), max(l.from, l.to)}] = l
	}
	net := newNetwork(p)
	degrees := make([]int, n)
	for _, bridge := range bridges {
		pair := [2]int{min(bridge.From, bridge.To), max(bridge.From, bridge.To)}
		l, ok := available[pair]
		if !ok || bridge.Count < 1 || bridge.Count > 2 || !net.connect(l) {
			return false
		}
		delete(available, pair)
		degrees[l.from] += bridge.Count
		degrees[l.to] += bridge.Count
	}
	for i, island := range p.Islands {
		if island.Degree < 1 || island.Degree > 8 || island.Degree != degrees[i] {
			return false
		}
	}
	return net.components == 1
}

// The JS engine uses Math.imul and unsigned shifts for this same 32-bit LCG.
type random uint32

func (r *random) pick(limit int) int {
	*r = *r*1664525 + 1013904223
	return int(uint64(*r) * uint64(limit) >> 32)
}

func shuffle[T any](r *random, items []T) {
	for i := len(items) - 1; i > 0; i-- {
		j := r.pick(i + 1)
		items[i], items[j] = items[j], items[i]
	}
}

// Generate plants islands with at least one water cell between them. A
// randomized Kruskal pass skips crossings. If a gap isolates a component,
// restore one island and retry. On the full lattice every lane is disjoint
// from all other lanes, so the last pass always spans the board.
// The seed and witness must stay on the server during play.
func Generate(difficulty int, seed uint32) (Puzzle, []Bridge, error) {
	if difficulty < 1 || difficulty > 3 {
		return Puzzle{}, nil, errors.New("invalid bridges difficulty")
	}
	size := 5 + 2*difficulty
	rng := random(seed)
	var sites []int
	for y := 0; y < size; y += 2 {
		for x := 0; x < size; x += 2 {
			sites = append(sites, y*size+x)
		}
	}
	shuffle(&rng, sites)
	for count := len(sites) * 3 / 4; ; count++ {
		positions := slices.Clone(sites[:count])
		slices.Sort(positions)
		p := Puzzle{Size: size, Islands: make([]Island, count)}
		for i, cell := range positions {
			p.Islands[i] = Island{X: cell % size, Y: cell / size}
		}
		lanes := p.lanes()
		shuffle(&rng, lanes)
		net := newNetwork(p)
		edges := make([]Bridge, 0, count-1)
		for _, l := range lanes {
			if net.group[l.from] == net.group[l.to] || !net.connect(l) {
				continue
			}
			width := 1 + rng.pick(2)
			p.Islands[l.from].Degree += width
			p.Islands[l.to].Degree += width
			edges = append(edges, Bridge{From: l.from, To: l.to, Count: width})
			if net.components == 1 {
				return p, edges, nil
			}
		}
	}
}
