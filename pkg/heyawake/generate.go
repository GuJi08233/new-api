package heyawake

type random uint32

// Take the high word of the product, matching Math.imul and unsigned
// conversion in the browser even for seeds above 2^31.
func (rng *random) pick(n int) int {
	*rng = *rng*1664525 + 1013904223
	return int(uint64(*rng) * uint64(n) >> 32)
}

func (rng *random) shading(n int) [][]int {
	grid := make([][]int, n)
	for r := range grid {
		grid[r] = make([]int, n)
	}
	order := make([]int, n*n)
	for i := range order {
		order[i] = i
	}
	blacks := 0
	for left := len(order); left > 0 && blacks < n*n*28/100; left-- {
		k := rng.pick(left)
		r, c := order[k]/n, order[k]%n
		order[k] = order[left-1]
		if r > 0 && grid[r-1][c] == 1 || r+1 < n && grid[r+1][c] == 1 ||
			c > 0 && grid[r][c-1] == 1 || c+1 < n && grid[r][c+1] == 1 {
			continue
		}
		grid[r][c] = 1
		if !connected(grid, n*n-blacks-1) {
			grid[r][c] = 0
			continue
		}
		blacks++
	}
	return grid
}

// Each prospective wall crosses a set of horizontal or vertical white
// runs. A run can be crossed once. Edges touching black have ID zero and
// place no restriction on subsequent cuts.
type cut struct {
	vertical                      bool
	offset, first, stride, length int
}

func (rng *random) partition(grid [][]int) []Room {
	n := len(grid)
	var runs [2 * maxSize * maxSize]int
	var used [2*maxSize*maxSize + 1]bool
	id := 0
	for axis, step := range []int{1, n} {
		for line := range n {
			prevWhite := false
			for k := range n {
				i := line*(n/step) + k*step
				white := grid[i/n][i%n] == 0
				if white && !prevWhite {
					id++
				} else if white {
					runs[axis*n*n+i] = id
				}
				prevWhite = white
			}
		}
	}
	rooms := []Room{{Height: n, Width: n}}
	var options [2 * (maxSize - 1)]cut
	for i := 0; i < len(rooms); {
		room := rooms[i]
		if room.Width*room.Height <= 4 {
			i++
			continue
		}
		top := room.Row*n + room.Col
		count := 0
		for axis, extent := range []int{room.Width, room.Height} {
		nextCut:
			for d := 1; d < extent; d++ {
				wall := cut{true, d, top + d, n, room.Height}
				if axis == 1 {
					wall = cut{false, d, n*n + top + d*n, 1, room.Width}
				}
				if min(d, extent-d)*wall.length < 2 {
					continue
				}
				for k := range wall.length {
					if used[runs[wall.first+k*wall.stride]] {
						continue nextCut
					}
				}
				options[count] = wall
				count++
			}
		}
		if count == 0 {
			i++
			continue
		}
		wall := options[rng.pick(count)]
		for k := range wall.length {
			if run := runs[wall.first+k*wall.stride]; run != 0 {
				used[run] = true
			}
		}
		other := room
		if wall.vertical {
			rooms[i].Width = wall.offset
			other.Col += wall.offset
			other.Width -= wall.offset
		} else {
			rooms[i].Height = wall.offset
			other.Row += wall.offset
			other.Height -= wall.offset
		}
		rooms = append(rooms, other)
	}
	return rooms
}

// Generate always has a witness. The first black is always legal and
// each child of the first split can still be cut on the other axis.
// Reserve one positive clue, then hide a sample of the remaining rooms.
func Generate(level int, seed uint32) (Puzzle, [][]int, error) {
	if level < 1 || level > len(Levels) {
		return Puzzle{}, nil, ErrLevel
	}
	n := Levels[level-1].Size
	rng := random(seed)
	grid := rng.shading(n)
	// Prefer more small rooms to a single oversized, ambiguous clue.
	// Only the cuts are retried, never the shading.
	var rooms []Room
	best := 0
	for range 8 {
		candidate := rng.partition(grid)
		largest := 0
		for _, r := range candidate {
			largest = max(largest, r.Height*r.Width)
		}
		cost := max(0, largest-2*n) + n*max(0, n+1-len(candidate))
		if rooms == nil || cost < best {
			rooms, best = candidate, cost
		}
		if best == 0 {
			break
		}
	}
	reserved := -1
	for i, room := range rooms {
		for r := room.Row; r < room.Row+room.Height; r++ {
			for c := room.Col; c < room.Col+room.Width; c++ {
				rooms[i].Clue += grid[r][c]
			}
		}
		if rooms[i].Clue > 0 && reserved < 0 {
			reserved = i
		}
	}
	choices := make([]int, 0, len(rooms)-1)
	for i := range rooms {
		if i != reserved {
			choices = append(choices, i)
		}
	}
	for range max(1, len(rooms)*(level+1)/12) {
		k := rng.pick(len(choices))
		rooms[choices[k]].Clue = -1
		choices[k] = choices[len(choices)-1]
		choices = choices[:len(choices)-1]
	}
	return Puzzle{Level: level, Size: n, Rooms: rooms}, grid, nil
}
