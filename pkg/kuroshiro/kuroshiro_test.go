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

package kuroshiro

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenBoards(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Ranges []uint32 `json:"ranges"`
		Sums   []string `json:"sha256"`
		Boards []struct {
			Seed     uint32 `json:"seed"`
			Puzzle   Puzzle `json:"puzzle"`
			Solution Edges  `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	seeds := map[int][]uint32{}
	for _, fixture := range golden.Boards {
		level := fixture.Puzzle.Level
		seeds[level] = append(seeds[level], fixture.Seed)
		p, e, err := Generate(level, fixture.Seed)
		require.NoError(t, err)
		assert.Equal(t, fixture.Puzzle, p)
		assert.Equal(t, fixture.Solution, e)
		require.True(t, Verify(p, e))
	}
	// Both implementations hash the exact JSON [puzzle,solution] stream.
	// Cover both sides of the signed boundary and the full uint32 endpoints.
	require.Len(t, golden.Sums, 3)
	require.Len(t, golden.Ranges, 4)
	for level := 1; level <= 3; level++ {
		assert.ElementsMatch(t, []uint32{0, 17, 42, 2147483648, 4294967295}, seeds[level])
		sum := sha256.New()
		var elapsed time.Duration
		for _, base := range golden.Ranges {
			for offset := range uint32(1024) {
				seed := base + offset
				start := time.Now()
				p, e, err := Generate(level, seed)
				valid := Verify(p, e)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.True(t, valid, "level %d seed %d", level, seed)
				require.Equal(t, 4+level, p.Size)
				requireNontrivialBends(t, p, e)
				pair, err := common.Marshal([]any{p, e})
				require.NoError(t, err)
				sum.Write(pair)
			}
		}
		assert.LessOrEqual(t, elapsed/4096, 5*time.Millisecond)
		t.Logf("level %d: %v per board over 4096 seeds", level, elapsed/4096)
		assert.Equal(t, golden.Sums[level-1], hex.EncodeToString(sum.Sum(nil)), "level %d", level)
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
}

// In a degree-two graph, a bend has both a horizontal and a vertical
// edge. Count these independently of the verifier's traversal.
func requireNontrivialBends(t *testing.T, p Puzzle, e Edges) {
	t.Helper()
	bends, freeBends, circles := 0, 0, 0
	for r, row := range p.Clues {
		for c, color := range row {
			if color != 0 {
				circles++
			}
			h := c > 0 && e.HEdges[r][c-1] == 1 || c+1 < p.Size && e.HEdges[r][c] == 1
			v := r > 0 && e.VEdges[r-1][c] == 1 || r+1 < p.Size && e.VEdges[r][c] == 1
			if h && v {
				bends++
				if color == 0 {
					freeBends++
				}
			}
		}
	}
	require.Greater(t, bends, 4)
	require.GreaterOrEqual(t, freeBends, 2)
	require.Less(t, freeBends, circles)
}

// The two left corners are circles. Bends there do not count, while
// both empty right corners switch colour. The top-right arc can go
// through the centre instead, leaving the puzzle unchanged.
func cornerPuzzle() (Puzzle, Edges) {
	p := Puzzle{Level: 1, Size: 5, Clues: matrix(5, 5)}
	p.Clues[0][0], p.Clues[0][2], p.Clues[2][4], p.Clues[4][2], p.Clues[4][0] = 1, 1, 2, 1, 1
	e := Edges{HEdges: matrix(5, 4), VEdges: matrix(4, 5)}
	for i := range 4 {
		e.HEdges[0][i], e.HEdges[4][i], e.VEdges[i][0], e.VEdges[i][4] = 1, 1, 1, 1
	}
	return p, e
}

func TestCircleEndpointsAndAlternateLoop(t *testing.T) {
	p, e := cornerPuzzle()
	require.True(t, Verify(p, e))
	for j := range 2 {
		e.HEdges[0][j+2], e.VEdges[j][4] = 0, 0
		e.HEdges[2][j+2], e.VEdges[j][2] = 1, 1
	}
	assert.True(t, Verify(p, e))
	// Every marked cell is still visited, but we now have two equal
	// colours around an empty bend and different colours on a straight.
	p.Clues[0][2] = 2
	assert.False(t, Verify(p, e))
}

func TestRejectInvalidLoops(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*Puzzle, *Edges)
	}{
		{"same colour two bends", func(p *Puzzle, e *Edges) {
			p.Clues[2][4] = 0
			p.Clues[0][0], p.Clues[4][0] = 0, 0
			p.Clues[1][0], p.Clues[3][0] = 2, 2
		}},
		{"different colours three bends", func(p *Puzzle, e *Edges) {
			p.Clues = matrix(5, 5)
			p.Clues[0][1], p.Clues[0][2] = 1, 1
			p.Clues[1][0], p.Clues[2][0] = 2, 2
		}},
		{"different colours straight", func(p *Puzzle, e *Edges) { p.Clues[0][1] = 2 }},
		{"unvisited circle", func(p *Puzzle, e *Edges) { p.Clues[2][2] = 1 }},
		{"empty", func(p *Puzzle, e *Edges) { e.HEdges = matrix(5, 4); e.VEdges = matrix(4, 5) }},
		{"open", func(p *Puzzle, e *Edges) { e.HEdges[0][1] = 0 }},
		{"branch", func(p *Puzzle, e *Edges) { e.VEdges[0][1] = 1 }},
		{"second cycle", func(p *Puzzle, e *Edges) { e.HEdges[1][1], e.HEdges[2][1], e.VEdges[1][1], e.VEdges[1][2] = 1, 1, 1, 1 }},
		{"invalid level", func(p *Puzzle, e *Edges) { p.Level = 0 }},
		{"wrong size", func(p *Puzzle, e *Edges) { p.Size = 6 }},
		{"ragged clues", func(p *Puzzle, e *Edges) { p.Clues[2] = nil }},
		{"unknown colour", func(p *Puzzle, e *Edges) { p.Clues[2][4] = 3 }},
		{"monochrome", func(p *Puzzle, e *Edges) {
			p.Clues = matrix(5, 5)
			p.Clues[0][0], p.Clues[0][4], p.Clues[4][0], p.Clues[4][4] = 1, 1, 1, 1
		}},
		{"three circles", func(p *Puzzle, e *Edges) { p.Clues[0][2], p.Clues[4][2] = 0, 0 }},
		{"wrong height", func(p *Puzzle, e *Edges) { e.VEdges = e.VEdges[:3] }},
		{"ragged edges", func(p *Puzzle, e *Edges) { e.HEdges[4] = nil }},
		{"cross in answer", func(p *Puzzle, e *Edges) { e.VEdges[0][3] = 2 }},
		{"negative edge", func(p *Puzzle, e *Edges) { e.HEdges[0][0] = -1 }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, e := cornerPuzzle()
			tc.change(&p, &e)
			assert.False(t, Verify(p, e))
		})
	}
}

func TestAllCyclesThroughAlternatingMidpoints(t *testing.T) {
	p := Puzzle{Level: 1, Size: 5, Clues: matrix(5, 5)}
	p.Clues[0][1], p.Clues[2][1], p.Clues[1][0], p.Clues[1][2] = 1, 1, 2, 2
	e := Edges{HEdges: matrix(5, 4), VEdges: matrix(4, 5)}
	var accepted []int
	// Exhaust all subsets of the 12 edges of the upper-left 3×3 patch.
	// Low six bits are horizontal in row order, high six vertical in column order.
	for mask := range 1 << 12 {
		for i := range 6 {
			e.HEdges[i/2][i%2] = (mask >> i) & 1
			e.VEdges[i%2][i/2] = (mask >> (i + 6)) & 1
		}
		if Verify(p, e) {
			accepted = append(accepted, mask)
		}
	}
	// At most one outer corner may be replaced by a turn at the centre.
	const outer = 0b110011_110011
	assert.ElementsMatch(t, []int{
		outer, outer ^ 0b000101_000101, outer ^ 0b010100_001010,
		outer ^ 0b001010_010100, outer ^ 0b101000_101000,
	}, accepted)
}

func BenchmarkGenerateVerify(b *testing.B) {
	for i := 0; b.Loop(); i++ {
		p, g, err := Generate(i%3+1, uint32(i))
		if err != nil || !Verify(p, g) {
			b.Fatal(i, err)
		}
	}
}
