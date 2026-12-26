package numberlink

import "slices"

type random uint32

func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

// A spiral has a legal partition for every supported size and pair count.
// Keep it as a bounded fallback if the randomized walk cannot be split.
func spiral(n int) []int {
	order := make([]int, 0, n*n)
	for lo, hi := 0, n-1; lo < hi; lo, hi = lo+1, hi-1 {
		for c := lo; c < hi; c++ {
			order = append(order, lo*n+c)
		}
		for r := lo; r < hi; r++ {
			order = append(order, r*n+hi)
		}
		for c := hi; c > lo; c-- {
			order = append(order, hi*n+c)
		}
		for r := hi; r > lo; r-- {
			order = append(order, r*n+lo)
		}
	}
	return append(order, n*n/2)
}

// Backbite moves join one end to a grid neighbor and remove the old
// edge on that side of the neighbor. Reversing that prefix/suffix keeps
// the walk simple and Hamiltonian without a search over unvisited cells.
func (rng *random) mix(order []int, n int) {
	for range 2 * len(order) {
		end := rng.pick(2) * (len(order) - 1)
		i := order[end]
		d := rng.pick(4)
		if d == 0 && i%n == 0 || d == 1 && i%n == n-1 {
			continue
		}
		j := i + [4]int{-1, 1, -n, n}[d]
		if j < 0 || j >= len(order) {
			continue
		}
		at := slices.Index(order, j)
		if end == 0 {
			slices.Reverse(order[:at])
		} else {
			slices.Reverse(order[at+1:])
		}
	}
}

// Bit k of reachable[i] means the suffix starting at i can form k
// bent paths. Store the legal cut lengths separately for random sampling.
func (rng *random) split(order []int, n, k int) [][][2]int {
	var reachable [maxCells + 1]uint16
	var cuts [maxCells]uint32
	area := len(order)
	reachable[area] = 1
	for i := area - 3; i >= 0; i-- {
		bent := false
		for j := i + 2; j < min(area, i+2*n+3); j++ {
			bent = bent || order[j]-order[j-1] != order[j-1]-order[j-2]
			if !bent || reachable[j+1] == 0 {
				continue
			}
			a, b := order[i], order[j]
			if adjacent([2]int{a / n, a % n}, [2]int{b / n, b % n}) {
				continue
			}
			cuts[i] |= 1 << (j + 1 - i)
			reachable[i] |= reachable[j+1] << 1
		}
	}
	if reachable[0]&(1<<k) == 0 {
		return nil
	}
	paths := make([][][2]int, k)
	start := 0
	for left := k; left > 0; left-- {
		var options [2*MaxSize + 3]int
		count := 0
		for length := 3; cuts[start]>>length != 0; length++ {
			if cuts[start]&(1<<length) != 0 && reachable[start+length]&(1<<(left-1)) != 0 {
				options[count] = length
				count++
			}
		}
		length := options[rng.pick(count)]
		path := make([][2]int, length)
		for j, cell := range order[start : start+length] {
			path[j] = [2]int{cell / n, cell % n}
		}
		paths[k-left] = path
		start += length
	}
	return paths
}

func Generate(level int, seed uint32) (Puzzle, [][][2]int, error) {
	n := Size(level)
	if n == 0 {
		return Puzzle{}, nil, ErrLevel
	}
	rng := random(seed)
	rng.pick(1) // Diffuse consecutive seeds before choosing the pair count.
	bounds := pairRanges[level-1]
	k := bounds[0] + rng.pick(bounds[1]-bounds[0]+1)
	order := spiral(n)
	rng.mix(order, n)
	paths := rng.split(order, n, k)
	if paths == nil {
		paths = rng.split(spiral(n), n, k)
	}
	// Numbering must not reveal which paths were consecutive in the walk.
	for i := k - 1; i > 0; i-- {
		j := rng.pick(i + 1)
		paths[i], paths[j] = paths[j], paths[i]
	}
	p := Puzzle{Level: level, Size: n, Clues: make([][]int, n)}
	for r := range n {
		p.Clues[r] = make([]int, n)
	}
	for i, path := range paths {
		for _, cell := range [][2]int{path[0], path[len(path)-1]} {
			p.Clues[cell[0]][cell[1]] = i + 1
		}
	}
	return p, paths, nil
}
