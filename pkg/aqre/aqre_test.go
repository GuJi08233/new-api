package aqre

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
	Seed     uint32  `json:"seed"`
	Puzzle   Puzzle  `json:"puzzle"`
	Solution [][]int `json:"solution"`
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
		p, grid, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, p)
		assert.Equal(t, board.Solution, grid)
		assert.True(t, Verify(p, grid))
	}
	const samples = 2048
	for i, size := range []int{6, 8, 10} {
		level := i + 1
		digest := sha256.New()
		var elapsed time.Duration
		for seed := uint32(0); seed < samples; seed++ {
			start := time.Now()
			p, grid, err := Generate(level, seed)
			elapsed += time.Since(start)
			require.NoError(t, err)
			require.Truef(t, Verify(p, grid), "level %d, seed %d", level, seed)
			require.Equal(t, size, p.Size)
			require.Contains(t, p.RegionClues, 0)
			require.Contains(t, p.RegionClues, NoClue)
			wire, err := common.Marshal(goldenBoard{seed, p, grid})
			require.NoError(t, err)
			digest.Write(wire)
		}
		assert.Equal(t, fixture.SHA256[level-1], fmt.Sprintf("%x", digest.Sum(nil)))
		t.Logf("level %d, %d seeds, mean generation wall time %s", level, samples, elapsed/samples)
		assert.LessOrEqual(t, elapsed, samples*5*time.Millisecond)
	}
}

func TestVerifyAxioms(t *testing.T) {
	// Ignore counts to exercise each shape constraint independently.
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	for i := range p.RegionClues {
		p.RegionClues[i] = NoClue
	}
	require.True(t, Verify(p, grid))
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, make([][]int, 6)))
	for _, tc := range []struct {
		name            string
		row, col, value int
	}{
		{"four black", 0, 1, Black},
		{"four white", 2, 0, White},
		{"disconnected black", 0, 2, White},
		{"non-binary mark", 0, 0, 2},
	} {
		old := grid[tc.row][tc.col]
		grid[tc.row][tc.col] = tc.value
		assert.False(t, Verify(p, grid), tc.name)
		grid[tc.row][tc.col] = old
	}
	p.RegionClues[0] = 0
	require.True(t, Verify(p, grid))
	grid[0][0] = Black
	assert.False(t, Verify(p, grid), "a zero clue still forbids black cells")
	p.RegionClues[0] = NoClue
	assert.True(t, Verify(p, grid), "a different legal solution is accepted")
}

func TestMalformedPuzzle(t *testing.T) {
	p, grid, err := Generate(2, 7)
	require.NoError(t, err)
	for _, bad := range []Puzzle{{}, {0, p.Size, p.Regions, p.RegionClues}, {p.Level, p.Size, p.Regions[:p.Size-1], p.RegionClues}} {
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, grid))
	}
}
