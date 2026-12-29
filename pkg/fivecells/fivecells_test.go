// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU Affero General Public License for more details.

package fivecells

import (
	"crypto/sha256"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenBoard struct {
	Seed     uint32 `json:"seed"`
	Puzzle   Puzzle `json:"puzzle"`
	Solution Edges  `json:"solution"`
}

func TestGolden(t *testing.T) {
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture struct {
		Boards []goldenBoard `json:"boards"`
		SHA256 []string      `json:"sha256"`
	}
	require.NoError(t, common.Unmarshal(raw, &fixture))
	require.Len(t, fixture.Boards, 24)
	require.Len(t, fixture.SHA256, 3)
	for _, board := range fixture.Boards {
		p, edges, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, p)
		assert.Equal(t, board.Solution, edges)
		assert.True(t, Verify(p, edges))
	}
	const samples = 2048
	for i, cols := range []int{5, 6, 8} {
		level := i + 1
		digest := sha256.New()
		var elapsed time.Duration
		distinct := map[string]bool{}
		for seed := uint32(0); seed < samples; seed++ {
			start := time.Now()
			p, edges, err := Generate(level, seed)
			valid := Verify(p, edges)
			elapsed += time.Since(start)
			require.NoError(t, err)
			require.Truef(t, valid, "level %d, seed %d", level, seed)
			require.Equal(t, 5, p.Rows)
			require.Equal(t, cols, p.Cols)
			clues := 0
			for _, row := range p.Clues {
				for _, v := range row {
					if v != NoClue {
						clues++
					}
				}
			}
			require.GreaterOrEqual(t, clues, 2*cols)
			require.LessOrEqual(t, clues, p.Rows*p.Cols*2/3)
			solution, err := common.Marshal(edges)
			require.NoError(t, err)
			distinct[string(solution)] = true
			wire, err := common.Marshal(goldenBoard{seed, p, edges})
			require.NoError(t, err)
			digest.Write(wire)
		}
		assert.Equal(t, fixture.SHA256[level-1], fmt.Sprintf("%x", digest.Sum(nil)))
		assert.Greater(t, len(distinct), samples/3)
		t.Logf("level %d, %d seeds, %d distinct partitions, mean generation + verification %s", level, samples, len(distinct), elapsed/samples)
		assert.LessOrEqual(t, elapsed, samples*5*time.Millisecond)
	}
}

func TestVerifyAxioms(t *testing.T) {
	p, edges, err := Generate(1, 0)
	require.NoError(t, err)
	for _, row := range p.Clues {
		for c := range row {
			row[c] = NoClue
		}
	}
	p.Clues[0][0] = 3
	require.True(t, Verify(p, edges))
	// The 2x2 square spanning rows 1 and 2 stays connected around this
	// spur. No clue touches it, so counts alone would miss the extra wall.
	edges.VEdges[1][0] = 1
	assert.False(t, Verify(p, edges))
	edges.VEdges[1][0] = 0
	edges.HEdges[0][1] = 0
	assert.False(t, Verify(p, edges), "merged regions")
	edges.HEdges[0][1] = 1
	for _, clue := range []int{0, 1, 2, 4} {
		p.Clues[0][0] = clue
		assert.True(t, p.Valid())
		assert.False(t, Verify(p, edges))
	}
	p.Clues[0][0] = 3
	_, other, err := Generate(1, 1)
	require.NoError(t, err)
	require.NotEqual(t, edges, other)
	assert.True(t, Verify(p, other), "any legal partition is accepted")
	edges.VEdges[0][0] = 1
	assert.False(t, Verify(p, edges), "isolated corner")
}

// Use labels independent of Generate and Verify. Each partition has a
// four-neighbour centre (clue zero) and a 2x2 block where a cut can leave
// the entire region connected. The top-left corner also fits column strips.
func TestVerifyLabelledPartitions(t *testing.T) {
	raw, err := os.ReadFile("testdata/partitions.json")
	require.NoError(t, err)
	var boards [][]string
	require.NoError(t, common.Unmarshal(raw, &boards))
	require.Len(t, boards, 3)
	for i, labels := range boards {
		rows, cols := len(labels), len(labels[0])
		p := Puzzle{i + 1, rows, cols, make([][]int, rows)}
		e := Edges{make([][]int, rows-1), make([][]int, rows)}
		for r, line := range labels {
			p.Clues[r] = make([]int, cols)
			e.VEdges[r] = make([]int, cols-1)
			if r+1 < rows {
				e.HEdges[r] = make([]int, cols)
			}
			for c := range cols {
				if r+1 < rows && line[c] != labels[r+1][c] {
					e.HEdges[r][c] = 1
				}
				if c+1 < cols && line[c] != line[c+1] {
					e.VEdges[r][c] = 1
				}
				for _, d := range [][2]int{{0, 1}, {0, -1}, {1, 0}, {-1, 0}} {
					y, x := r+d[0], c+d[1]
					if y < 0 || y >= rows || x < 0 || x >= cols || labels[y][x] != line[c] {
						p.Clues[r][c]++
					}
				}
			}
		}
		require.True(t, Verify(p, e))
		for r, line := range p.Clues {
			for c, want := range line {
				for n := 0; n <= 4; n++ {
					line[c] = n
					assert.Equalf(t, n == want, Verify(p, e), "5x%d clue (%d,%d) = %d", cols, r, c, n)
				}
				line[c] = NoClue
			}
		}

		// No clue can mask a missed split, merge or internal spur.
		require.True(t, Verify(p, e))
		for axis, matrix := range [][][]int{e.HEdges, e.VEdges} {
			for r, line := range matrix {
				for c := range line {
					line[c] ^= 1
					assert.Falsef(t, Verify(p, e), "5x%d axis %d at (%d,%d)", cols, axis, r, c)
					line[c] ^= 1
				}
			}
		}
		p.Clues[0][0] = 3
		require.True(t, Verify(p, e))
		for _, line := range e.HEdges {
			clear(line)
		}
		for _, line := range e.VEdges {
			for c := range line {
				line[c] = 1
			}
		}
		assert.True(t, Verify(p, e))
	}
}

func TestInvalidDimensionsAndValues(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p, e, err := Generate(3, 42)
	require.NoError(t, err)
	for _, bad := range []Puzzle{{}, {1, 5, 8, p.Clues}, {3, 8, 5, p.Clues}, {3, 5, 8, p.Clues[:4]}} {
		assert.False(t, Verify(bad, e))
	}
	for _, bad := range []Edges{{}, {e.VEdges, e.HEdges}, {e.HEdges[:3], e.VEdges}, {e.HEdges, e.VEdges[:4]}} {
		assert.False(t, Verify(p, bad))
	}
	for _, m := range [][][]int{p.Clues, e.HEdges, e.VEdges} {
		row := m[0]
		m[0] = row[:len(row)-1]
		assert.False(t, Verify(p, e))
		m[0] = row
		old := row[0]
		for _, bad := range []int{-2, 5} {
			row[0] = bad
			assert.False(t, Verify(p, e))
		}
		row[0] = old
	}
}

func BenchmarkGenerateVerify(b *testing.B) {
	for _, level := range Levels {
		b.Run(fmt.Sprintf("%dx%d", level.Rows, level.Cols), func(b *testing.B) {
			var seed uint32
			for b.Loop() {
				p, e, err := Generate(level.Level, seed)
				if err != nil || !Verify(p, e) {
					b.Fatalf("invalid board at seed %d: %v", seed, err)
				}
				seed++
			}
		})
	}
}
