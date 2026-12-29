/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package herugolf

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenBoards(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Boards []struct {
			Puzzle   Puzzle    `json:"puzzle"`
			Seed     uint32    `json:"seed"`
			Solution [][][]int `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Len(t, golden.Boards, 15)
	for _, fixture := range golden.Boards {
		p, paths, err := Generate(fixture.Puzzle.Level, fixture.Seed)
		require.NoError(t, err)
		assert.Equal(t, fixture.Puzzle, p)
		assert.Equal(t, fixture.Solution, paths)
		require.True(t, Verify(p, paths))
		var bent, overWater bool
		for _, path := range paths {
			for s, to := range path[1:] {
				r, c := path[s][0], path[s][1]
				if s > 0 && (path[s-1][0] == r) != (r == to[0]) {
					bent = true
				}
				for y := min(r, to[0]); y <= max(r, to[0]); y++ {
					for x := min(c, to[1]); x <= max(c, to[1]); x++ {
						overWater = overWater || p.Water[y][x] == 1
					}
				}
			}
		}
		assert.True(t, bent)
		assert.True(t, overWater)
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
}

func course(balls []Ball, holes []Cell) Puzzle {
	p := Puzzle{Level: 1, Size: 5, Balls: balls, Holes: holes}
	for range p.Size {
		p.Water = append(p.Water, make([]int, p.Size))
	}
	return p
}

func TestAlternatePairingsAndEarlyFinish(t *testing.T) {
	p := course([]Ball{{0, 0, 3}, {3, 3, 3}}, []Cell{{3, 0}, {0, 3}})
	p.Water[0][1] = 1
	assert.True(t, Verify(p, [][][]int{{{0, 0}, {3, 0}}, {{3, 3}, {0, 3}}}))
	assert.True(t, Verify(p, [][][]int{{{0, 0}, {0, 3}}, {{3, 3}, {3, 0}}}))
	assert.False(t, Verify(p, [][][]int{{{0, 0}, {3, 0}}, {{3, 3}, {3, 0}}}))
	assert.False(t, Verify(p, [][][]int{{{3, 3}, {3, 0}}, {{0, 0}, {0, 3}}}))
}

func TestStrokeRules(t *testing.T) {
	p := course([]Ball{{0, 0, 3}}, []Cell{{2, 2}})
	valid := [][][]int{{{0, 0}, {0, 3}, {2, 3}, {2, 2}}}
	p.Water[0][2] = 1
	require.True(t, Verify(p, valid))
	p.Water[0][3] = 1
	assert.False(t, Verify(p, valid), "cannot stop on water")
	p.Water[0][3] = 0
	for name, path := range map[string][][]int{
		"no stroke":          {{0, 0}},
		"tee":                {{1, 0}, {0, 3}, {2, 3}, {2, 2}},
		"diagonal":           {{0, 0}, {1, 2}, {3, 2}, {2, 2}},
		"wrong distance":     {{0, 0}, {0, 2}, {2, 2}},
		"not decreasing":     {{0, 0}, {0, 3}, {1, 3}, {1, 2}, {2, 2}},
		"not a hole":         {{0, 0}, {0, 3}},
		"zero length":        {{0, 0}, {0, 3}, {2, 3}, {2, 2}, {2, 2}},
		"off course":         {{0, 0}, {-3, 0}, {-3, 2}, {2, 2}},
		"extra coordinate":   {{0, 0}, {0, 3, 1}, {2, 3}, {2, 2}},
		"missing coordinate": {{0}, {0, 3}, {2, 3}, {2, 2}},
	} {
		assert.False(t, Verify(p, [][][]int{path}), name)
	}
	assert.False(t, Verify(p, nil))
	p.Holes[0] = Cell{1, 1}
	assert.False(t, Verify(p, [][][]int{{{0, 0}, {0, 3}, {0, 1}, {1, 1}}}), "cannot reuse a flight cell, even over water")
	p.Holes[0] = Cell{0, 1}
	assert.False(t, Verify(p, [][][]int{{{0, 0}, {0, 3}, {0, 1}}}), "cannot fly over the destination hole")
	p = course([]Ball{{0, 0, 3}}, []Cell{{0, 4}})
	assert.False(t, Verify(p, [][][]int{{{0, 0}, {0, 3}, {0, 4}}}), "second stroke must be two")
	p = course([]Ball{{0, 0, 2}}, []Cell{{0, 3}})
	assert.True(t, Verify(p, [][][]int{{{0, 0}, {0, 2}, {0, 3}}}), "straight continuation")
}

func TestBlockedFlights(t *testing.T) {
	for _, tc := range []struct {
		name   string
		second Ball
		hole   Cell
		path   [][]int
	}{
		{"crossing", Ball{0, 1, 3}, Cell{3, 1}, [][]int{{0, 1}, {3, 1}}},
		{"over tee", Ball{1, 1, 2}, Cell{3, 1}, [][]int{{1, 1}, {3, 1}}},
		{"over hole", Ball{3, 1, 2}, Cell{1, 1}, [][]int{{3, 1}, {1, 1}}},
		{"stop at hole then leave", Ball{0, 3, 1}, Cell{1, 3}, [][]int{{0, 3}, {1, 3}}},
	} {
		p := course([]Ball{{1, 0, 3}, tc.second}, []Cell{{3, 3}, tc.hole})
		if tc.name == "crossing" {
			p.Water[1][1] = 1
		}
		// End at a separate hole via a turn, with the obstacle on the first stroke.
		require.True(t, p.Valid(), tc.name)
		assert.False(t, Verify(p, [][][]int{{{1, 0}, {1, 3}, {3, 3}}, tc.path}), tc.name)
	}
}

func TestInvalidCourse(t *testing.T) {
	for name, change := range map[string]func(*Puzzle){
		"level":           func(p *Puzzle) { p.Level = 2 },
		"size":            func(p *Puzzle) { p.Size = 0 },
		"empty":           func(p *Puzzle) { p.Balls = nil; p.Holes = nil },
		"hole count":      func(p *Puzzle) { p.Holes = nil },
		"zero":            func(p *Puzzle) { p.Balls[0].Value = 0 },
		"too far":         func(p *Puzzle) { p.Balls[0].Value = 5 },
		"outside":         func(p *Puzzle) { p.Holes[0].R = 5 },
		"overlap":         func(p *Puzzle) { p.Holes[0] = Cell{0, 0} },
		"wet tee":         func(p *Puzzle) { p.Water[0][0] = 1 },
		"wet cup":         func(p *Puzzle) { p.Water[0][1] = 1 },
		"bad terrain":     func(p *Puzzle) { p.Water[2][0] = 2 },
		"short row":       func(p *Puzzle) { p.Water[1] = nil },
		"duplicate holes": func(p *Puzzle) { p.Holes = append(p.Holes, p.Holes[0]); p.Balls = append(p.Balls, Ball{2, 2, 1}) },
		"duplicate tees":  func(p *Puzzle) { p.Holes = append(p.Holes, Cell{2, 2}); p.Balls = append(p.Balls, p.Balls[0]) },
	} {
		p := course([]Ball{{0, 0, 1}}, []Cell{{0, 1}})
		change(&p)
		assert.False(t, p.Valid(), name)
		assert.False(t, Verify(p, [][][]int{{{0, 0}, {0, 1}}}), name)
	}
}

func BenchmarkGenerateVerify(b *testing.B) {
	for i := 0; b.Loop(); i++ {
		p, paths, err := Generate(i%3+1, uint32(i))
		if err != nil || !Verify(p, paths) {
			b.Fatal(i, err)
		}
	}
}
