// Package creek generates Creek boards and checks solutions against their public clues.
package creek

import "errors"

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 5}, {2, 6}, {3, 7}}
var ErrLevel = errors.New("invalid creek level")

const MaxSize = 7

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

// Clues are indexed by vertex, including the bottom and right edges.
// A blank vertex is -1. Zero is a real clue.
type Puzzle struct {
	Level int     `json:"level"`
	Size  int     `json:"size"`
	Clues [][]int `json:"clues"`
}

func (p Puzzle) Valid() bool {
	n := Size(p.Level)
	if n == 0 || p.Size != n || len(p.Clues) != n+1 {
		return false
	}
	visible := false
	for r, row := range p.Clues {
		if len(row) != n+1 {
			return false
		}
		for c, clue := range row {
			capacity := 4
			if r == 0 || r == n {
				capacity /= 2
			}
			if c == 0 || c == n {
				capacity /= 2
			}
			if clue < -1 || clue > capacity {
				return false
			}
			visible = visible || clue >= 0
		}
	}
	return visible
}

// Verify reads the cells around each clue and floods the white cells from
// one source. Neither generation constraints nor a witness affect acceptance.
func Verify(p Puzzle, grid [][]int) bool {
	n := p.Size
	if !p.Valid() || len(grid) != n {
		return false
	}
	var queue [MaxSize * MaxSize]int
	var seen [MaxSize * MaxSize]bool
	white := 0
	for r, row := range grid {
		if len(row) != n {
			return false
		}
		for c, cell := range row {
			switch cell {
			case 0:
				queue[0] = r*n + c
				white++
			case 1:
			default:
				return false
			}
		}
	}
	if white == 0 {
		return false
	}
	for vr, row := range p.Clues {
		for vc, clue := range row {
			if clue < 0 {
				continue
			}
			count := 0
			for r := max(0, vr-1); r < min(n, vr+1); r++ {
				for c := max(0, vc-1); c < min(n, vc+1); c++ {
					count += grid[r][c]
				}
			}
			if count != clue {
				return false
			}
		}
	}
	seen[queue[0]] = true
	tail := 1
	for head := 0; head < tail; head++ {
		i := queue[head]
		for _, d := range [4][2]int{{-1, 0}, {0, 1}, {1, 0}, {0, -1}} {
			r, c := i/n+d[0], i%n+d[1]
			j := r*n + c
			if r >= 0 && r < n && c >= 0 && c < n && grid[r][c] == 0 && !seen[j] {
				seen[j] = true
				queue[tail] = j
				tail++
			}
		}
	}
	return tail == white
}
