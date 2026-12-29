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
package reflectlink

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
			Seed     uint32 `json:"seed"`
			Puzzle   Puzzle `json:"puzzle"`
			Solution Edges  `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Len(t, golden.Boards, 15)
	for _, b := range golden.Boards {
		p, e, err := Generate(b.Puzzle.Level, b.Seed)
		require.NoError(t, err)
		assert.Equal(t, b.Puzzle, p)
		assert.Equal(t, b.Solution, e)
		require.True(t, Verify(p, e))
		mirrors, numbers, crossings := 0, 0, 0
		net := e.network()
		for r, row := range p.Mirrors {
			for c, mirror := range row {
				mask := net[r][c]
				if mask == crossing {
					crossings++
				}
				turn := mask != 0 && mask != north|south && mask != east|west && mask != crossing
				assert.Equal(t, turn, mirror != 0)
				if mirror != 0 {
					mirrors++
				}
				if p.Clues[r][c] != -1 {
					numbers++
				}
			}
		}
		assert.Greater(t, mirrors, 4)
		assert.Positive(t, numbers)
		assert.Less(t, numbers, mirrors)
		if p.Level == 3 {
			assert.Positive(t, crossings)
		}
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 42)
		assert.ErrorIs(t, err, ErrLevel)
	}
}

func blankPuzzle() Puzzle {
	p := Puzzle{Level: 1, Size: 5, Mirrors: matrix(5, 5), Clues: matrix(5, 5)}
	for _, row := range p.Clues {
		for i := range row {
			row[i] = -1
		}
	}
	return p
}

// Each path lists the endpoints of straight segments, using row*5+column.
func drawn(paths ...[]int) Edges {
	e := Edges{HEdges: matrix(5, 4), VEdges: matrix(4, 5)}
	for _, path := range paths {
		for i, a := range path[:len(path)-1] {
			b := path[i+1]
			step := 1
			if a/5 != b/5 {
				step = 5
			}
			for v := min(a, b); v < max(a, b); v += step {
				e.connect(5, v, v+step)
			}
		}
	}
	return e
}

func TestMirrorArmsAndAlternateSolutions(t *testing.T) {
	p := blankPuzzle()
	p.Mirrors[2][0], p.Mirrors[2][1], p.Mirrors[3][1], p.Mirrors[0][0] = 1, 4, 1, 3
	// NE at cell 10 runs one edge right and two up: 1 + 2 + 1 = 4.
	p.Clues[2][0] = 4
	a := drawn([]int{0, 3, 18, 16, 11, 10, 0})
	b := drawn([]int{0, 4, 19, 16, 11, 10, 0})
	assert.True(t, Verify(p, a))
	assert.True(t, Verify(p, b))
	for _, wrong := range []int{3, 5} {
		p.Clues[2][0] = wrong
		assert.False(t, Verify(p, a))
	}
	p.Clues[2][0] = -1
	p.Mirrors[2][1] = 2
	assert.False(t, Verify(p, a))
	p.Mirrors[2][1] = 4
	p.Mirrors[4][4] = 2
	assert.False(t, Verify(p, a))
}

func TestStraightThroughCrossings(t *testing.T) {
	p := blankPuzzle()
	// This circuit visits cell 12 twice. Its horizontal arm spans four edges.
	eight := drawn([]int{10, 14, 24, 22, 2, 0, 10})
	p.Mirrors[2][0], p.Clues[2][0] = 1, 7
	assert.True(t, Verify(p, eight))
	p.Clues[2][0] = 5
	assert.False(t, Verify(p, eight))
	p.Clues[2][0] = -1
	p.Mirrors[2][2] = 3
	assert.False(t, Verify(p, eight))
	p = blankPuzzle()
	for name, e := range map[string]Edges{
		"empty":              drawn(),
		"open":               drawn([]int{0, 1}),
		"branch":             drawn([]int{0, 2, 12, 10, 0}, []int{11, 16}),
		"disjoint":           drawn([]int{0, 1, 6, 5, 0}, []int{18, 19, 24, 23, 18}),
		"two crossings":      drawn([]int{0, 3, 13, 10, 0}, []int{6, 9, 24, 21, 6}),
		"intersecting rings": drawn([]int{5, 9, 19, 15, 5}, []int{1, 3, 23, 21, 1}),
	} {
		assert.False(t, Verify(p, e), name)
	}
}

func TestMalformedBoardAndEdges(t *testing.T) {
	for name, change := range map[string]func(*Puzzle, *Edges){
		"unrecognized level": func(p *Puzzle, e *Edges) { p.Level = 0 },
		"wrong size":         func(p *Puzzle, e *Edges) { p.Size = 7 },
		"missing mirrors":    func(p *Puzzle, e *Edges) { p.Mirrors = nil },
		"bad mirror":         func(p *Puzzle, e *Edges) { p.Mirrors[0][0] = 5 },
		"off board":          func(p *Puzzle, e *Edges) { p.Mirrors[0][0] = 1 },
		"extra row":          func(p *Puzzle, e *Edges) { p.Clues = append(p.Clues, nil) },
		"unsigned blank":     func(p *Puzzle, e *Edges) { p.Clues[0][0] = 0 },
		"number on blank":    func(p *Puzzle, e *Edges) { p.Clues[1][1] = 3 },
		"short clue":         func(p *Puzzle, e *Edges) { p.Clues[0][0] = 2 },
		"ragged H":           func(p *Puzzle, e *Edges) { e.HEdges[0] = nil },
		"missing V":          func(p *Puzzle, e *Edges) { e.VEdges = nil },
		"cross mark":         func(p *Puzzle, e *Edges) { e.HEdges[4][1] = 2 },
		"negative":           func(p *Puzzle, e *Edges) { e.VEdges[3][1] = -1 },
	} {
		p := blankPuzzle()
		p.Mirrors[0][0] = 3
		e := drawn([]int{0, 1, 6, 5, 0})
		require.True(t, Verify(p, e))
		change(&p, &e)
		assert.False(t, Verify(p, e), name)
	}
}

func BenchmarkGenerateAndVerify(b *testing.B) {
	for i := 0; i < b.N; i++ {
		p, e, err := Generate(i%3+1, uint32(i))
		if err != nil || !Verify(p, e) {
			b.Fatal("invalid generated puzzle", i)
		}
	}
}
