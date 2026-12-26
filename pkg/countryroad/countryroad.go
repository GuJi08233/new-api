// Package countryroad generates village puzzles and verifies player-drawn loops.
package countryroad

import "errors"

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, 10}}
var ErrLevel = errors.New("invalid countryroad level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Puzzle struct {
	Level   int     `json:"level"`
	Size    int     `json:"size"`
	Regions [][]int `json:"regions"`
	Clues   []int   `json:"clues"`
}

type Answer struct {
	HLinks [][]int `json:"hLinks"`
	VLinks [][]int `json:"vLinks"`
}

// Length counts edges after verification for the server's time bounds.
func (a Answer) Length() int {
	length := 0
	for _, rows := range [][][]int{a.HLinks, a.VLinks} {
		for _, row := range rows {
			for _, edge := range row {
				length += edge
			}
		}
	}
	return length
}

func validMatrix(m [][]int, rows, cols, limit int) bool {
	if len(m) != rows {
		return false
	}
	for _, row := range m {
		if len(row) != cols {
			return false
		}
		for _, v := range row {
			if v < 0 || v > limit {
				return false
			}
		}
	}
	return true
}

// Orthogonal neighbors, with -1 for an off-board step.
func adjacent(i, n int) [4]int {
	a := [4]int{i - n, i + n, i - 1, i + 1}
	if i < n {
		a[0] = -1
	}
	if i >= n*(n-1) {
		a[1] = -1
	}
	if i%n == 0 {
		a[2] = -1
	}
	if i%n == n-1 {
		a[3] = -1
	}
	return a
}

func (p Puzzle) Valid() bool {
	n, k := p.Size, len(p.Clues)
	if n <= 0 || n != Size(p.Level) || k < 2 || k > n*n || !validMatrix(p.Regions, n, n, k-1) {
		return false
	}
	seen := make([]bool, n*n)
	found := make([]bool, k)
	queue := make([]int, 0, n*n)
	rooms := 0
	for i := range seen {
		if seen[i] {
			continue
		}
		id := p.Regions[i/n][i%n]
		if found[id] {
			return false // A second disconnected piece of the same village.
		}
		found[id] = true
		rooms++
		queue = append(queue[:0], i)
		seen[i] = true
		for head := 0; head < len(queue); head++ {
			for _, j := range adjacent(queue[head], n) {
				if j >= 0 && !seen[j] && p.Regions[j/n][j%n] == id {
					seen[j] = true
					queue = append(queue, j)
				}
			}
		}
		if p.Clues[id] < 0 || p.Clues[id] > len(queue) {
			return false
		}
	}
	return rooms == k
}

// Verify uses only public clues and the supplied links. In a connected
// 2-regular graph each visit to a room has two boundary edges. Exactly
// two crossings therefore also prove the visited cells form one path
// within that room, including the case of a single visited cell.
func Verify(p Puzzle, a Answer) bool {
	n, k := p.Size, len(p.Clues)
	if !p.Valid() || !validMatrix(a.HLinks, n, n-1, 1) || !validMatrix(a.VLinks, n-1, n, 1) {
		return false
	}
	neighbors := make([][2]int, n*n)
	degrees := make([]int, n*n)
	visits, crossings := make([]int, k), make([]int, k)
	start, count := -1, 0
	for i := range degrees {
		r, c := i/n, i%n
		id := p.Regions[r][c]
		for _, j := range adjacent(i, n) {
			if j < 0 {
				continue
			}
			top := min(i, j)
			if r == j/n {
				if a.HLinks[r][top%n] == 0 {
					continue
				}
			} else if a.VLinks[top/n][c] == 0 {
				continue
			}
			if degrees[i] == 2 {
				return false
			}
			neighbors[i][degrees[i]] = j
			degrees[i]++
			if p.Regions[j/n][j%n] != id {
				crossings[id]++
			}
		}
		if degrees[i] == 1 {
			return false
		}
		if degrees[i] == 2 {
			visits[id]++
			start = i
			count++
			continue
		}
		// Check each empty pair once, after both degrees are known.
		if (r > 0 && degrees[i-n] == 0 && p.Regions[r-1][c] != id) ||
			(c > 0 && degrees[i-1] == 0 && p.Regions[r][c-1] != id) {
			return false
		}
	}
	if count < 4 {
		return false
	}
	for id, clue := range p.Clues {
		if visits[id] == 0 || crossings[id] != 2 || (clue != 0 && visits[id] != clue) {
			return false
		}
	}
	queue := make([]int, 1, count)
	queue[0] = start
	degrees[start] = 0
	for head := 0; head < len(queue); head++ {
		for _, j := range neighbors[queue[head]] {
			if degrees[j] != 0 {
				degrees[j] = 0
				queue = append(queue, j)
			}
		}
	}
	return len(queue) == count
}
