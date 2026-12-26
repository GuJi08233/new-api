// Package undead generates mirror mazes and verifies answers against public clues.
package undead

import "errors"

const (
	M_SLASH = -1
	M_BACK  = -2
	Ghost   = 1
	Vampire = 2
	Zombie  = 3
	MaxSize = 6
)

type Level struct {
	Level int `json:"level"`
	Size  int `json:"size"`
}

var Levels = []Level{{1, 4}, {2, 5}, {3, MaxSize}}
var ErrLevel = errors.New("invalid undead level")

func Size(level int) int {
	if level < 1 || level > len(Levels) {
		return 0
	}
	return Levels[level-1].Size
}

type Counts struct {
	Ghost   int `json:"ghost"`
	Vampire int `json:"vampire"`
	Zombie  int `json:"zombie"`
}

type Puzzle struct {
	Level   int     `json:"level"`
	Size    int     `json:"size"`
	Mirrors [][]int `json:"mirrors"`
	Counts  Counts  `json:"counts"`
	Top     []int   `json:"top"`
	Bottom  []int   `json:"bottom"`
	Left    []int   `json:"left"`
	Right   []int   `json:"right"`
}

// Directions are clockwise from north. Both mirrors pair the four ports,
// so a path starting at an unpaired boundary port must exit at another.
// A crossing room contributes twice, possibly with different visibility.
func (p Puzzle) checkRays(grid [][]int) bool {
	n := p.Size
	steps := [4][2]int{{-1, 0}, {0, 1}, {1, 0}, {0, -1}}
	for side, clues := range [4][]int{p.Top, p.Bottom, p.Left, p.Right} {
		if len(clues) != n {
			return false
		}
		for i, want := range clues {
			r, c, d := 0, i, 2
			switch side {
			case 1:
				r, d = n-1, 0
			case 2:
				r, c, d = i, 0, 1
			case 3:
				r, c, d = i, n-1, 3
			}
			reflected, seen := false, 0
			for r >= 0 && r < n && c >= 0 && c < n {
				switch p.Mirrors[r][c] {
				case M_SLASH:
					d ^= 1
					reflected = true
				case M_BACK:
					d ^= 3
					reflected = true
				default:
					if grid == nil {
						seen++ // capacity check for stored clues
					} else if v := grid[r][c]; v == Zombie || (v == Ghost) == reflected {
						seen++
					}
				}
				r += steps[d][0]
				c += steps[d][1]
			}
			if want < 0 || want > seen || grid != nil && want != seen {
				return false
			}
		}
	}
	return true
}

func (p Puzzle) validLayout() bool {
	n := p.Size
	if n <= 0 || Size(p.Level) != n || len(p.Mirrors) != n {
		return false
	}
	rooms := 0
	for _, row := range p.Mirrors {
		if len(row) != n {
			return false
		}
		for _, v := range row {
			switch v {
			case 0:
				rooms++
			case M_SLASH, M_BACK:
			default:
				return false
			}
		}
	}
	c := p.Counts
	return c.Ghost >= 0 && c.Ghost <= rooms && c.Vampire >= 0 && c.Vampire <= rooms && c.Zombie >= 0 && c.Zombie <= rooms && c.Ghost+c.Vampire+c.Zombie == rooms
}

func (p Puzzle) Valid() bool { return p.validLayout() && p.checkRays(nil) }

// Verify uses neither the seed nor the generator's solution or ray tracer.
func Verify(p Puzzle, grid [][]int) bool {
	if !p.validLayout() || len(grid) != p.Size {
		return false
	}
	var counts Counts
	for r, row := range grid {
		if len(row) != p.Size {
			return false
		}
		for c, v := range row {
			if m := p.Mirrors[r][c]; m != 0 {
				if v != m {
					return false
				}
				continue
			}
			switch v {
			case Ghost:
				counts.Ghost++
			case Vampire:
				counts.Vampire++
			case Zombie:
				counts.Zombie++
			default:
				return false
			}
		}
	}
	return counts == p.Counts && p.checkRays(grid)
}
