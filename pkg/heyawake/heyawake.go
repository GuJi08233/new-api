// Package heyawake generates and checks rectangular room shading puzzles.
package heyawake

import "errors"

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

const maxSize = 10

var Levels = []Level{{1, 6}, {2, 8}, {3, maxSize}}
var ErrLevel = errors.New("invalid heyawake level")

// Room starts at the zero-based upper left cell. A clue of -1 is hidden.
type Room struct {
	Row    int `json:"row"`
	Col    int `json:"col"`
	Height int `json:"height"`
	Width  int `json:"width"`
	Clue   int `json:"clue"`
}

type Puzzle struct {
	Level int    `json:"level"`
	Size  int    `json:"size"`
	Rooms []Room `json:"rooms"`
}

// One-based room numbers leave zero for unclaimed cells.
func (p Puzzle) owners() []int {
	n := p.Size
	if p.Level < 1 || p.Level > len(Levels) || n != Levels[p.Level-1].Size || len(p.Rooms) < 2 || len(p.Rooms) > n*n {
		return nil
	}
	cells := make([]int, n*n)
	covered := 0
	for i, room := range p.Rooms {
		if room.Row < 0 || room.Col < 0 || room.Height < 1 || room.Width < 1 ||
			room.Row > n-room.Height || room.Col > n-room.Width ||
			room.Clue < -1 || room.Clue > (room.Height*room.Width+1)/2 {
			return nil
		}
		for r := room.Row; r < room.Row+room.Height; r++ {
			for c := room.Col; c < room.Col+room.Width; c++ {
				if cells[r*n+c] != 0 {
					return nil
				}
				cells[r*n+c] = i + 1
				covered++
			}
		}
	}
	if covered != n*n {
		return nil
	}
	return cells
}

func (p Puzzle) Valid() bool { return p.owners() != nil }

// Flood the first white component. Each cell is enqueued at most once.
func connected(grid [][]int, white int) bool {
	n := len(grid)
	var seen [maxSize * maxSize]bool
	var queue [maxSize * maxSize]int
	first := 0
	for first < n*n && grid[first/n][first%n] == 1 {
		first++
	}
	if first == n*n {
		return false
	}
	queue[0], seen[first] = first, true
	tail := 1
	for head := 0; head < tail; head++ {
		i := queue[head]
		r, c := i/n, i%n
		for _, next := range [4][2]int{{r - 1, c}, {r + 1, c}, {r, c - 1}, {r, c + 1}} {
			y, x := next[0], next[1]
			j := y*n + x
			if y >= 0 && y < n && x >= 0 && x < n && !seen[j] && grid[y][x] == 0 {
				seen[j] = true
				queue[tail] = j
				tail++
			}
		}
	}
	return tail == white
}

// Verify uses only the submitted cells and public clues. Any legal shading
// is accepted, including a different number of blacks in unnumbered rooms.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	rooms := p.owners()
	if rooms == nil || len(grid) != n {
		return false
	}
	counts := make([]int, len(p.Rooms))
	white := n * n
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, v := range row {
			if v == 0 {
				continue
			}
			if v != 1 || (r > 0 && grid[r-1][c] == 1) || (c > 0 && row[c-1] == 1) {
				return false
			}
			counts[rooms[r*n+c]-1]++
			white--
		}
	}
	for i, room := range p.Rooms {
		if room.Clue >= 0 && room.Clue != counts[i] {
			return false
		}
	}
	for line := range n {
		for _, step := range []int{1, n} {
			previous, spans := 0, 0
			for k := range n {
				i := line*(n/step) + k*step
				if grid[i/n][i%n] == 1 {
					previous, spans = 0, 0
				} else if rooms[i] != previous {
					previous = rooms[i]
					spans++
					if spans > 2 {
						return false
					}
				}
			}
		}
	}
	return connected(grid, white)
}
