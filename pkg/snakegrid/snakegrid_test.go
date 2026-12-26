// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

package snakegrid

import (
	"os"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenSample struct {
	Puzzle   Puzzle  `json:"puzzle"`
	Seed     uint32  `json:"seed"`
	Solution [][]int `json:"solution"`
}

func TestGenerateMatchesGoldenSamples(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var samples []goldenSample
	require.NoError(t, common.Unmarshal(data, &samples))
	for _, sample := range samples {
		puzzle, solution, err := Generate(sample.Puzzle.Level, sample.Seed)
		require.NoError(t, err)
		assert.Equal(t, sample.Puzzle, puzzle, "seed %d", sample.Seed)
		assert.Equal(t, sample.Solution, solution, "seed %d", sample.Seed)
		require.True(t, Verify(puzzle, solution), "seed %d", sample.Seed)
	}
}

func TestGenerateAndVerifyAcrossSeeds(t *testing.T) {
	for level := 1; level <= 3; level++ {
		n := Size(level)
		minimum := (n*n*35 + 99) / 100
		for seed := uint32(0); seed < 2048; seed++ {
			puzzle, solution, err := Generate(level, seed)
			require.NoError(t, err)
			require.True(t, Verify(puzzle, solution), "level %d seed %d", level, seed)
			count := 0
			for _, row := range solution {
				for _, value := range row {
					count += value
				}
			}
			assert.GreaterOrEqual(t, count, minimum, "level %d seed %d", level, seed)
			assert.LessOrEqual(t, count, n*n*55/100, "level %d seed %d", level, seed)
		}
	}
}

func TestVerifyRejectsBrokenSnakeRules(t *testing.T) {
	puzzle, solution, err := Generate(1, 42)
	require.NoError(t, err)
	require.True(t, Verify(puzzle, solution))

	tests := map[string]func([][]int){
		"wrong value":     func(grid [][]int) { grid[0][0] = 2 },
		"wrong row count": func(grid [][]int) { grid[0][0] = 1 },
		"head removed":    func(grid [][]int) { grid[puzzle.Head.Row][puzzle.Head.Col] = 0 },
		"tail removed":    func(grid [][]int) { grid[puzzle.Tail.Row][puzzle.Tail.Col] = 0 },
	}
	for name, mutate := range tests {
		grid := cloneGrid(solution)
		mutate(grid)
		assert.False(t, Verify(puzzle, grid), name)
	}

	badPuzzle := puzzle
	badPuzzle.RowClues = append([]int(nil), puzzle.RowClues...)
	badPuzzle.RowClues[0]++
	assert.False(t, Verify(badPuzzle, solution))
}

func TestGenerateIsFast(t *testing.T) {
	const samples = 2048
	start := time.Now()
	for seed := uint32(0); seed < samples; seed++ {
		_, _, err := Generate(3, seed)
		require.NoError(t, err)
	}
	elapsed := time.Since(start)
	t.Logf("10×10 generation: %v per board", elapsed/samples)
	assert.LessOrEqual(t, elapsed, samples*5*time.Millisecond)
}

func cloneGrid(grid [][]int) [][]int {
	clone := make([][]int, len(grid))
	for r := range grid {
		clone[r] = append([]int(nil), grid[r]...)
	}
	return clone
}

func TestVerifyAlternativePathsAndObstacles(t *testing.T) {
	// Two independently generated paths have identical endpoints and clues.
	p, first, err := Generate(1, 2366)
	require.NoError(t, err)
	other, second, err := Generate(1, 2807)
	require.NoError(t, err)
	require.Equal(t, p, other)
	require.NotEqual(t, first, second)
	points := []Point{{0, 0}, {3, 3}}
	p.Obstacles = points[:1]
	p.Blocked = []Point{{0, 1}}
	assert.True(t, Verify(p, first))
	assert.True(t, Verify(p, second))
	assert.Equal(t, Point{3, 3}, points[1], "verification must not overwrite adjacent caller data")
	p.Obstacles[0] = Point{2, 0}
	assert.True(t, Verify(p, first))
	assert.False(t, Verify(p, second))
	p.Obstacles[0], p.Blocked[0] = p.Blocked[0], p.Obstacles[0]
	assert.False(t, Verify(p, second))
}

func TestVerifyRejectsInvalidTopologyWithMatchingClues(t *testing.T) {
	for _, tc := range []struct {
		name       string
		cells      []int
		head, tail int
	}{
		{"branch", []int{0, 1, 2, 7}, 0, 2},
		{"gap", []int{0, 1, 3, 4}, 0, 4},
		{"closed ring beside path", []int{0, 1, 18, 19, 20, 24, 26, 30, 31, 32}, 0, 1},
		{"full square beside path", []int{0, 1, 18, 19, 24, 25}, 0, 1},
		{"diagonal", []int{6, 7, 1, 2, 3, 9, 15, 14, 20}, 6, 20},
		{"reflected diagonal", []int{11, 10, 4, 3, 2, 8, 14, 15, 21}, 11, 21},
		{"head is internal", []int{0, 1, 2}, 1, 2},
		{"tail absent", []int{0, 1, 2}, 0, 3},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := puzzleFromPath(1, 6, tc.cells)
			p.Head = Point{tc.head / 6, tc.head % 6}
			p.Tail = Point{tc.tail / 6, tc.tail % 6}
			require.True(t, p.Valid())
			assert.False(t, Verify(p, pathGrid(6, tc.cells)))
		})
	}
	// Keep both clue totals equal while shifting exactly one row or column.
	cells := []int{0, 1, 7}
	p := puzzleFromPath(1, 6, cells)
	grid := pathGrid(6, cells)
	require.True(t, Verify(p, grid))
	for _, clues := range [][]int{p.RowClues, p.ColClues} {
		clues[0], clues[1] = clues[1], clues[0]
		assert.False(t, Verify(p, grid))
		clues[0], clues[1] = clues[1], clues[0]
	}
}
