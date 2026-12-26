// Package compass generates and checks Compass region partitions.
package compass

const MaxSize = 10
const MaxCompasses = 15

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, 10}}
var limits = [][2]int{{5, 7}, {8, 11}, {11, MaxCompasses}}

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Compass struct {
	Row   int `json:"row"`
	Col   int `json:"col"`
	North int `json:"north"`
	South int `json:"south"`
	East  int `json:"east"`
	West  int `json:"west"`
}

type Puzzle struct {
	Level     int       `json:"level"`
	Size      int       `json:"size"`
	Compasses []Compass `json:"compasses"`
}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) {
		return false
	}
	bounds := limits[p.Level-1]
	if len(p.Compasses) < bounds[0] || len(p.Compasses) > bounds[1] {
		return false
	}
	var occupied [MaxSize * MaxSize]bool
	for _, a := range p.Compasses {
		if a.Row < 0 || a.Row >= n || a.Col < 0 || a.Col >= n || occupied[a.Row*n+a.Col] {
			return false
		}
		occupied[a.Row*n+a.Col] = true
		if a.North < -1 || a.North > a.Row*n || a.South < -1 || a.South > (n-1-a.Row)*n ||
			a.East < -1 || a.East > (n-1-a.Col)*n || a.West < -1 || a.West > a.Col*n {
			return false
		}
	}
	return true
}

// Verify uses only the public clues. Flood from each compass, counting
// both axes independently. Any island remains unvisited at the end.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	for _, row := range grid {
		if len(row) != n {
			return false
		}
		for _, id := range row {
			if id < 0 || id >= len(p.Compasses) {
				return false
			}
		}
	}
	var seen [MaxSize * MaxSize]bool
	var queue [MaxSize * MaxSize]int
	total := 0
	for id, a := range p.Compasses {
		if grid[a.Row][a.Col] != id {
			return false
		}
		queue[0] = a.Row*n + a.Col
		seen[queue[0]] = true
		length := 1
		var north, south, east, west int
		for i := 0; i < length; i++ {
			r, c := queue[i]/n, queue[i]%n
			if r < a.Row {
				north++
			} else if r > a.Row {
				south++
			}
			if c > a.Col {
				east++
			} else if c < a.Col {
				west++
			}
			for _, d := range [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}} {
				y, x := r+d[0], c+d[1]
				if y < 0 || y >= n || x < 0 || x >= n || seen[y*n+x] || grid[y][x] != id {
					continue
				}
				seen[y*n+x] = true
				queue[length] = y*n + x
				length++
			}
		}
		if a.North >= 0 && a.North != north || a.South >= 0 && a.South != south ||
			a.East >= 0 && a.East != east || a.West >= 0 && a.West != west {
			return false
		}
		total += length
	}
	return total == n*n
}
