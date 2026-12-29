// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published
// by the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

package dbchoco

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
			Puzzle   Puzzle
			Seed     uint32
			Solution Walls
		}
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	layouts := make(map[int]map[string]bool)
	for _, b := range golden.Boards {
		p, w, err := Generate(b.Puzzle.Level, b.Seed)
		require.NoError(t, err)
		assert.Equal(t, b.Puzzle, p)
		assert.Equal(t, b.Solution, w)
		require.True(t, Verify(p, w))
		areas := map[int]bool{}
		for _, row := range p.Clues {
			for _, clue := range row {
				if clue != 0 {
					areas[clue] = true
				}
			}
		}
		assert.GreaterOrEqual(t, len(areas), 2)
		encoded, err := common.Marshal(w)
		require.NoError(t, err)
		if layouts[p.Level] == nil {
			layouts[p.Level] = map[string]bool{}
		}
		layouts[p.Level][string(encoded)] = true
	}
	for _, l := range Levels {
		assert.Greater(t, len(layouts[l.Level]), 1)
	}
}

func TestVerifyRegionRules(t *testing.T) {
	p := Puzzle{Level: 1, Rows: 4, Cols: 4, Colors: [][]int{{0, 0, 1, 1}, {0, 0, 1, 1}, {0, 0, 1, 1}, {0, 1, 0, 1}},
		Clues: [][]int{{4, 0, 0, 4}, {0, 2, 0, 0}, {0, 0, 0, 0}, {1, 0, 0, 1}}}
	// Two reflected L tetrominoes meet across the top of the board.
	w := Walls{HWalls: [][]int{{0, 1, 1, 0}, {0, 0, 0, 0}, {1, 1, 1, 1}}, VWalls: [][]int{{0, 0, 0}, {1, 0, 1}, {1, 0, 1}, {0, 1, 0}}}
	require.True(t, Verify(p, w))
	p.Clues[0][3] = 8
	assert.False(t, Verify(p, w), "total area and conflicting clues")
	p.Clues[0][0] = 8
	assert.False(t, Verify(p, w), "even matching clues must give half area")
	p.Clues[0][0], p.Clues[0][3] = 4, 4
	w.VWalls[1][1] = 1
	assert.False(t, Verify(p, w), "dangling wall")
	w.VWalls[1][1] = -1
	assert.False(t, Verify(p, w), "non-binary edge")
	w.VWalls[1] = nil
	assert.False(t, Verify(p, w), "ragged walls")
	p.Clues = [][]int{{0, 0, 0, 0}, {0, 0, 0, 0}, {0, 0, 0, 0}, {0, 0, 0, 0}}
	open := Walls{HWalls: p.Clues[:3], VWalls: [][]int{{0, 0, 0}, {0, 0, 0}, {0, 0, 0}, {0, 0, 0}}}
	p.Colors = [][]int{{0, 0, 0, 0}, {0, 0, 0, 1}, {1, 0, 1, 1}, {1, 1, 1, 1}}
	assert.False(t, Verify(p, open), "connected, equal area, incongruent")
	p.Colors = [][]int{{0, 1, 0, 1}, {1, 0, 1, 0}, {0, 1, 0, 1}, {1, 0, 1, 0}}
	assert.False(t, Verify(p, open), "congruent but disconnected")
	horizontal := Walls{HWalls: [][]int{{1, 1, 1, 1}, {1, 1, 1, 1}, {1, 1, 1, 1}}, VWalls: [][]int{{0, 1, 0}, {0, 1, 0}, {0, 1, 0}, {0, 1, 0}}}
	vertical := Walls{HWalls: [][]int{{0, 0, 0, 0}, {1, 1, 1, 1}, {0, 0, 0, 0}}, VWalls: [][]int{{1, 1, 1}, {1, 1, 1}, {1, 1, 1}, {1, 1, 1}}}
	assert.True(t, Verify(p, horizontal))
	assert.True(t, Verify(p, vertical))
}

func BenchmarkVerify(b *testing.B) {
	p, w, err := Generate(3, 7)
	require.NoError(b, err)
	b.ResetTimer()
	for range b.N {
		if !Verify(p, w) {
			b.Fatal("generated answer rejected")
		}
	}
}
