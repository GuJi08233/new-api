package doubleback

import "errors"

type random uint32

func (rng *random) pick(limit int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(limit) >> 32)
}

func matrix(rows, cols int) [][]int {
	data := make([]int, rows*cols)
	m := make([][]int, rows)
	for i := range m {
		m[i] = data[i*cols : (i+1)*cols : (i+1)*cols]
	}
	return m
}

const (
	right = 1 << iota
	down
	left
	up
)

// A mask stores the two incident directions. Flipping the four sides
// exchanges parallel edges without changing any vertex degree.
type cycle [maxCells]int

func (g *cycle) parallel(v, n int) bool {
	a, b := g[v]&(right|down), g[v+n+1]&(left|up)
	return a == right && b == left || a == down && b == up
}

func (g *cycle) flip(v, n int) {
	g[v] ^= right | down
	g[v+1] ^= left | down
	g[v+n] ^= right | up
	g[v+n+1] ^= left | up
}

// Trace from start in direction dir. At each new cell remove the
// incoming direction to get the unique outgoing one.
func (g *cycle) trace(n, start, dir int, path *[maxCells]int) int {
	step := [9]int{right: 1, down: n, left: -1, up: -n}
	back := [9]int{right: left, down: up, left: right, up: down}
	v := start
	for i := 0; ; i++ {
		path[i] = v
		v += step[dir]
		if v == start {
			return i + 1
		}
		dir = g[v] ^ back[dir]
	}
}

// Leave column zero for the return trip of a horizontal snake. A single
// flip splits a planar cycle. Rejoin it at another square whose opposite
// edges lie in different components, or undo the cut if there is none.
func (rng *random) loop(n int, path *[maxCells]int) cycle {
	m := n * n
	var g cycle
	for v := range m {
		r, c := v/n, v%n
		if c < n-1 && (c > 0 || r == 0 || r == n-1) {
			g[v] |= right
			g[v+1] |= left
		}
		if r < n-1 && (c == 0 || c == n-1 && r%2 == 0 || c == 1 && r%2 == 1) {
			g[v] |= down
			g[v+n] |= up
		}
	}
	faces := (n - 1) * (n - 1)
	// Duplicate the row-major list of square corners for wraparound
	// scans. Each flip can now scan from any offset without division.
	var corners [2 * (MaxSize - 1) * (MaxSize - 1)]int
	for i := range faces {
		v := i + i/(n-1)
		corners[i], corners[i+faces] = v, v
	}
	var component [maxCells]int
	for round := 1; round <= m/2; round++ {
		// The previous flip always leaves at least one parallel pair.
		i := rng.pick(faces)
		for !g.parallel(corners[i], n) {
			i++
		}
		v := corners[i]
		g.flip(v, n)
		size := g.trace(n, v, g[v]&(right|down), path)
		for _, cell := range path[:size] {
			component[cell] = round
		}
		j := rng.pick(faces)
		for _, u := range corners[j : j+faces] {
			if u != v && (component[u] == round) != (component[u+n+1] == round) && g.parallel(u, n) {
				v = u
				break
			}
		}
		g.flip(v, n)
	}
	g.trace(n, 0, right, path)
	return g
}

type bridge struct{ a, b int }

// Pick disjoint unused grid edges as bridges between arcs. Reading their
// endpoints in cycle order, cancel consecutive mates (including across
// the seam). The remaining word contains each label twice, separated on
// both sides. A random cut in each gap gives two nonempty arcs per label.
func (rng *random) partition(n int, g *cycle, path *[maxCells]int, regions [][]int) bool {
	m := n * n
	var pool [maxCells]bridge
	total := 0
	for v := range m {
		if v%n != n-1 && g[v]&right == 0 {
			pool[total] = bridge{v, v + 1}
			total++
		}
		if v < m-n && g[v]&down == 0 {
			pool[total] = bridge{v, v + n}
			total++
		}
	}
	limit := [MaxSize + 1]int{6: 9, 8: 12, 10: 16}[n]
	for range 8 {
		var label [maxCells]int
		want := limit + rng.pick(n/2)
		count := 0
		for i := 0; i < total && count < want; i++ {
			j := i + rng.pick(total-i)
			pool[i], pool[j] = pool[j], pool[i]
			e := pool[i]
			if label[e.a] != 0 || label[e.b] != 0 {
				continue
			}
			count++
			label[e.a], label[e.b] = count, count
		}
		var stack [maxCells]int
		anchors := stack[:0]
		for i, v := range path[:m] {
			if label[v] == 0 {
				continue
			}
			if len(anchors) > 0 && label[path[anchors[len(anchors)-1]]] == label[v] {
				anchors = anchors[:len(anchors)-1]
			} else {
				anchors = append(anchors, i)
			}
		}
		for len(anchors) > 0 && label[path[anchors[0]]] == label[path[anchors[len(anchors)-1]]] {
			anchors = anchors[1 : len(anchors)-1]
		}
		if len(anchors) < 2*n || len(anchors) > 2*limit {
			continue
		}
		for i, a := range anchors {
			b := anchors[(i+1)%len(anchors)]
			if b < a {
				b += m
			}
			first, second := label[path[a]], label[path[b%m]]
			cut := a + 1 + rng.pick(b-a)
			for j := a; j < b; j++ {
				v := path[j%m]
				id := first
				if j >= cut {
					id = second
				}
				regions[v/n][v%n] = id
			}
		}
		// Canonical row-major IDs reveal no order along the hidden loop.
		var ids [maxCells]int
		nextID := 0
		for _, row := range regions {
			for c, id := range row {
				if ids[id] == 0 {
					nextID++
					ids[id] = nextID
				}
				row[c] = ids[id] - 1
			}
		}
		return true
	}
	return false
}

func Generate(level int, seed uint32) (Puzzle, Edges, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, Edges{}, ErrLevel
	}
	rng := random(seed)
	p := Puzzle{level, n, matrix(n, n)}
	var path [maxCells]int
	for attempt := 0; attempt <= 16; attempt++ {
		// Seed zero passes the turn and partition checks on the first
		// attempt for all three sizes (covered by the golden boards).
		if attempt == 16 {
			rng = 0
		}
		g := rng.loop(n, &path)
		turns := 0
		for _, mask := range g[:n*n] {
			if mask != left|right && mask != up|down {
				turns++
			}
		}
		if turns < n*n*2/5 || !rng.partition(n, &g, &path, p.Regions) {
			continue
		}
		e := Edges{matrix(n, n-1), matrix(n-1, n)}
		for v, mask := range g[:n*n] {
			if mask&right != 0 {
				e.HEdges[v/n][v%n] = 1
			}
			if mask&down != 0 {
				e.VEdges[v/n][v%n] = 1
			}
		}
		return p, e, nil
	}
	return Puzzle{}, Edges{}, errors.New("cannot partition doubleback cycle")
}
