// Package yajilin generates arrow puzzles and checks answers using public clues only.
package yajilin

import "errors"

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 6}, {2, 8}, {3, 10}}
var ErrLevel = errors.New("invalid yajilin level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Clue struct {
	Row   int    `json:"row"`
	Col   int    `json:"col"`
	Dir   string `json:"dir"`
	Count int    `json:"count"`
}

type Puzzle struct {
	Level int    `json:"level"`
	Size  int    `json:"size"`
	Clues []Clue `json:"clues"`
}

// H[r][c] goes right and V[r][c] goes down from the center of cell (r,c).
type Answer struct {
	Black [][]int `json:"black"`
	H     [][]int `json:"h"`
	V     [][]int `json:"v"`
}

func (a Answer) Length() int {
	total := 0
	for _, rows := range [][][]int{a.H, a.V} {
		for _, row := range rows {
			for _, edge := range row {
				total += edge
			}
		}
	}
	return total
}

type direction struct {
	name   string
	dr, dc int
}

var directions = [...]direction{{"N", -1, 0}, {"E", 0, 1}, {"S", 1, 0}, {"W", 0, -1}}

func (p Puzzle) Valid() bool {
	n := p.Size
	if n <= 0 || n != Size(p.Level) || len(p.Clues) == 0 || len(p.Clues) > n*n-4 {
		return false
	}
	seen := make([]bool, n*n)
	for _, clue := range p.Clues {
		r, c := clue.Row, clue.Col
		if r < 0 || r >= n || c < 0 || c >= n || seen[r*n+c] || clue.Count < 0 {
			return false
		}
		seen[r*n+c] = true
		var distance int
		switch clue.Dir {
		case "N":
			distance = r
		case "E":
			distance = n - 1 - c
		case "S":
			distance = n - 1 - r
		case "W":
			distance = c
		default:
			return false
		}
		if clue.Count > (distance+1)/2 {
			return false
		}
	}
	return true
}

func binary(m [][]int, rows, cols int) bool {
	if len(m) != rows {
		return false
	}
	for _, row := range m {
		if len(row) != cols {
			return false
		}
		for _, v := range row {
			if v != 0 && v != 1 {
				return false
			}
		}
	}
	return true
}

// Verify never uses the seed, a hidden solution or generator density constraints.
func Verify(p Puzzle, a Answer) bool {
	n := p.Size
	if !p.Valid() || !binary(a.Black, n, n) || !binary(a.H, n, n-1) || !binary(a.V, n-1, n) {
		return false
	}
	blocked := make([]bool, n*n)
	for _, clue := range p.Clues {
		if a.Black[clue.Row][clue.Col] != 0 {
			return false
		}
		blocked[clue.Row*n+clue.Col] = true
		count := 0
		for _, d := range directions {
			if d.name != clue.Dir {
				continue
			}
			// Other arrows on the ray are transparent.
			for r, c := clue.Row+d.dr, clue.Col+d.dc; r >= 0 && r < n && c >= 0 && c < n; r, c = r+d.dr, c+d.dc {
				count += a.Black[r][c]
			}
		}
		if count != clue.Count {
			return false
		}
	}
	neighbors := make([][2]int, n*n)
	start, remaining := -1, 0
	for i := range neighbors {
		r, c := i/n, i%n
		if a.Black[r][c] == 1 {
			if r > 0 && a.Black[r-1][c] == 1 || c > 0 && a.Black[r][c-1] == 1 {
				return false
			}
			blocked[i] = true
		}
		var next [4]int
		degree := 0
		if c > 0 && a.H[r][c-1] == 1 {
			next[degree] = i - 1
			degree++
		}
		if c+1 < n && a.H[r][c] == 1 {
			next[degree] = i + 1
			degree++
		}
		if r > 0 && a.V[r-1][c] == 1 {
			next[degree] = i - n
			degree++
		}
		if r+1 < n && a.V[r][c] == 1 {
			next[degree] = i + n
			degree++
		}
		if blocked[i] {
			if degree != 0 {
				return false
			}
			continue
		}
		if degree != 2 {
			return false
		}
		neighbors[i] = [2]int{next[0], next[1]}
		start = i
		remaining++
	}
	if start < 0 {
		return false
	}
	// Degree two makes every component a cycle. Count vertices on just one.
	prev, i := -1, start
	for {
		next := neighbors[i][0]
		if next == prev {
			next = neighbors[i][1]
		}
		prev, i = i, next
		remaining--
		if i == start {
			return remaining == 0
		}
	}
}
