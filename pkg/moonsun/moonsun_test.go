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

package moonsun

import (
	"os"
	"strconv"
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
		Boards []struct {
			Seed     uint32
			Puzzle   Puzzle
			Solution Edges
		}
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.NotEmpty(t, golden.Boards)
	for _, board := range golden.Boards {
		p, e, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, p)
		assert.Equal(t, board.Solution, e)
		require.True(t, Verify(p, e))
	}
}

func TestSeededBoards(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		assert.ErrorIs(t, err, ErrLevel)
	}
	const samples = 2048
	for _, spec := range Levels {
		t.Run(strconv.Itoa(spec.Size), func(t *testing.T) {
			shapes := make(map[string]bool)
			var total time.Duration
			for i := range samples {
				// Evenly spaced across the full uint32 range, including both endpoints.
				seed := uint32(uint64(i) * 0xffffffff / (samples - 1))
				start := time.Now()
				p, e, err := Generate(spec.Level, seed)
				ok := Verify(p, e)
				total += time.Since(start)
				require.NoError(t, err)
				require.True(t, ok, "seed %d", seed)
				require.Equal(t, spec.Size, p.Size)
				// Normalize labels so permuting IDs alone cannot pass as variety.
				var labels [MaxSize * MaxSize]byte
				var shape []byte
				var rooms byte
				for _, row := range p.Regions {
					for _, id := range row {
						if labels[id] == 0 {
							rooms++
							labels[id] = rooms
						}
						shape = append(shape, labels[id])
					}
				}
				shapes[string(shape)] = true
			}
			assert.Greater(t, len(shapes), samples*95/100)
			t.Logf("%d seeds, %d distinct partitions, generate + verify mean %s", samples, len(shapes), total/samples)
			assert.LessOrEqual(t, total/samples, 5*time.Millisecond)
		})
	}
}

func twoRooms() (Puzzle, Edges) {
	p := Puzzle{1, 6, matrix(6, 6), matrix(6, 6)}
	e := Edges{matrix(6, 5), matrix(5, 6)}
	for r := range 6 {
		for c := 3; c < 6; c++ {
			p.Regions[r][c] = 1
		}
	}
	for i := range 5 {
		e.HEdges[0][i], e.HEdges[5][i] = 1, 1
		e.VEdges[i][0], e.VEdges[i][5] = 1, 1
	}
	p.Symbols[0][0], p.Symbols[0][5] = Moon, Sun
	return p, e
}

func TestPublicClues(t *testing.T) {
	p, e := twoRooms()
	require.True(t, Verify(p, e))
	// A second solution skips the bottom two rows.
	e.HEdges[3], e.HEdges[5] = e.HEdges[5], e.HEdges[3]
	for r := 3; r < 5; r++ {
		e.VEdges[r][0], e.VEdges[r][5] = 0, 0
	}
	require.True(t, Verify(p, e))
	p.Symbols[5][2], p.Symbols[5][4] = Sun, Moon
	assert.True(t, Verify(p, e))
	// The same board also admits the opposite pair of phases.
	e.HEdges[0], e.HEdges[5] = e.HEdges[5], e.HEdges[0]
	for r := range 3 {
		e.VEdges[r][0], e.VEdges[r][5] = 0, 0
	}
	for r := 3; r < 5; r++ {
		e.VEdges[r][0], e.VEdges[r][5] = 1, 1
	}
	assert.True(t, Verify(p, e))
}

func TestFourRoomCycles(t *testing.T) {
	// Enumerate the 12 edges in the top-left 3x3 square. Label its
	// vertices ABC / DEF / GHI. B, F, I, H are the alternating clues.
	// I forces F-I-H. The only legal paths back from H to F are
	// G-D-A-B-E, G-D-A-B-C, G-D-E-B-C, E-D-A-B-C and E-B-C.
	p := Puzzle{1, 6, matrix(6, 6), matrix(6, 6)}
	for r := range 6 {
		for c := range 6 {
			if r < 2 && c >= 2 {
				p.Regions[r][c] = 1
			} else if r >= 2 && c >= 2 {
				p.Regions[r][c] = 2
			} else if r >= 2 {
				p.Regions[r][c] = 3
			}
		}
	}
	p.Symbols[0][1], p.Symbols[1][2], p.Symbols[2][2], p.Symbols[2][1] = Moon, Sun, Moon, Sun
	require.True(t, p.Valid())
	e := Edges{matrix(6, 5), matrix(5, 6)}
	// Bits from low to high: AB BC DE EF GH HI AD BE CF DG EH FI.
	var accepted []int
	for mask := range 1 << 12 {
		for i := range 6 {
			e.HEdges[i/2][i%2] = (mask >> i) & 1
			e.VEdges[i/3][i%3] = (mask >> (6 + i)) & 1
		}
		if Verify(p, e) {
			accepted = append(accepted, mask)
		}
	}
	assert.Equal(t, []int{0xaf9, 0xb73, 0xbb6, 0xd67, 0xda2}, accepted)
}

func TestInvalidSolutions(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*Puzzle, *Edges)
	}{
		{"open", func(_ *Puzzle, e *Edges) { e.HEdges[0][0] = 0 }},
		{"branch", func(_ *Puzzle, e *Edges) { e.VEdges[0][1] = 1 }},
		{"second loop in one room", func(_ *Puzzle, e *Edges) {
			e.HEdges[1][1], e.HEdges[2][1], e.VEdges[1][1], e.VEdges[1][2] = 1, 1, 1, 1
		}},
		{"reentry with alternating phases", func(_ *Puzzle, e *Edges) {
			e.VEdges[2][5], e.VEdges[2][2] = 0, 1
			for c := 2; c < 5; c++ {
				e.HEdges[2][c], e.HEdges[3][c] = 1, 1
			}
		}},
		{"mixed", func(p *Puzzle, _ *Edges) { p.Symbols[5][1] = Sun }},
		{"missed moon", func(p *Puzzle, _ *Edges) { p.Symbols[2][1] = Moon }},
		{"no visited symbol", func(p *Puzzle, _ *Edges) { p.Symbols[0][5], p.Symbols[1][4] = 0, Sun }},
		{"equal phases", func(p *Puzzle, _ *Edges) { p.Symbols[0][5] = Moon }},
		{"wrong width", func(_ *Puzzle, e *Edges) { e.HEdges[3] = e.HEdges[3][:4] }},
		{"wrong height", func(_ *Puzzle, e *Edges) { e.VEdges = e.VEdges[:4] }},
		{"not binary", func(_ *Puzzle, e *Edges) { e.HEdges[0][1] = 2 }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, e := twoRooms()
			tc.change(&p, &e)
			require.True(t, p.Valid())
			assert.False(t, Verify(p, e))
		})
	}
}

func TestInvalidBoards(t *testing.T) {
	for _, change := range []func(*Puzzle){
		func(p *Puzzle) { p.Size = 7 },
		func(p *Puzzle) { p.Symbols[0] = nil },
		func(p *Puzzle) { p.Symbols[0][0] = 0 },
		func(p *Puzzle) { p.Symbols[1][1] = -1 },
		func(p *Puzzle) { p.Symbols[1][1] = 3 },
		func(p *Puzzle) { p.Regions[1][1] = -1 },
		func(p *Puzzle) { p.Regions[1][1] = 36 },
		func(p *Puzzle) { p.Regions[5][5], p.Symbols[5][5] = 2, Moon },
		func(p *Puzzle) { p.Regions[0][1] = 1 },
		func(p *Puzzle) {
			for _, row := range p.Regions {
				for c := 3; c < 6; c++ {
					row[c] = 2
				}
			}
		},
	} {
		p, e := twoRooms()
		change(&p)
		assert.False(t, p.Valid())
		assert.False(t, Verify(p, e))
	}
}

func BenchmarkGenerateAndVerify(b *testing.B) {
	for _, spec := range Levels {
		b.Run(strconv.Itoa(spec.Size), func(b *testing.B) {
			var seed uint32
			for b.Loop() {
				p, e, err := Generate(spec.Level, seed)
				if err != nil || !Verify(p, e) {
					b.Fatal(seed, err)
				}
				seed++
			}
		})
	}
}
