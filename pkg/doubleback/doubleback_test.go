package doubleback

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
				elapsed += time.Since(start)
				require.NoError(t, err)
				requirePlayableBoard(t, level, seed, p, e)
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

func requirePlayableBoard(t *testing.T, level int, seed uint32, p Puzzle, e Edges) {
	t.Helper()
	require.True(t, Verify(p, e), "level %d seed %d", level, seed)
	n := 4 + 2*level
	require.Equal(t, n, p.Size)
	var turns int
	for r := range n {
		for c := range n {
			h := c > 0 && e.HEdges[r][c-1] == 1 || c < n-1 && e.HEdges[r][c] == 1
			v := r > 0 && e.VEdges[r-1][c] == 1 || r < n-1 && e.VEdges[r][c] == 1
			if h && v {
				turns++
			}
		}
	}
	require.GreaterOrEqual(t, turns, n*n*2/5)
	require.GreaterOrEqual(t, p.regionCount(), n)
	require.LessOrEqual(t, p.regionCount(), []int{9, 12, 16}[level-1])
}

func TestVerifyAlternativeAndInvalidLoops(t *testing.T) {
	p, e, err := Generate(1, 0)
	require.NoError(t, err)
	require.True(t, Verify(p, e))
	// Reroute the two strands through the central 2x3 block.
	for _, c := range []int{1, 2} {
		e.HEdges[2][c] ^= 1
		e.HEdges[3][c] ^= 1
		e.VEdges[2][c] ^= 1
		e.VEdges[2][c+1] ^= 1
	}
	require.True(t, Verify(p, e))
	// All degrees remain two on this different Hamiltonian cycle,
	// but it crosses the wrong walls.
	_, other, err := Generate(1, 42)
	require.NoError(t, err)
	assert.False(t, Verify(p, other))
	e.HEdges[0][0] = 0
	assert.False(t, Verify(p, e))
	e.HEdges[0][0] = 1
	e.HEdges[0][1] = 1
	assert.False(t, Verify(p, e))
}

func TestVerifyRejectsTwoCyclesWithFourCrossingsPerRegion(t *testing.T) {
	p, e, err := Generate(1, 0)
	require.NoError(t, err)
	// Flipping opposite sides entirely inside region 1 preserves
	// all crossing counts and every degree, but splits the cycle.
	e.HEdges[0][3], e.HEdges[1][3] = 0, 0
	e.VEdges[0][3], e.VEdges[0][4] = 1, 1
	assert.False(t, Verify(p, e))
}

func TestVerifyRejectsSingleLoopSkippingCells(t *testing.T) {
	p, e, err := Generate(1, ^uint32(0))
	require.NoError(t, err)
	require.True(t, Verify(p, e))
	require.Equal(t, []int{1, 1, 1, 0}, []int{e.HEdges[0][4], e.HEdges[1][4], e.VEdges[0][5], e.VEdges[0][4]})
	// Shortcut the upper right corner inside one region. Every boundary
	// still has four crossings, but two cells now have degree zero.
	e.HEdges[0][4], e.HEdges[1][4] = 0, 0
	e.VEdges[0][5], e.VEdges[0][4] = 0, 1
	assert.False(t, Verify(p, e))
}

func TestRejectMalformedInputs(t *testing.T) {
	for name, mutate := range map[string]func(*Puzzle, *Edges){
		"no boundary":    func(p *Puzzle, e *Edges) { p.Regions = matrix(6, 6) },
		"empty":          func(p *Puzzle, e *Edges) { p.Regions = nil },
		"level":          func(p *Puzzle, e *Edges) { p.Level = 2 },
		"wrong size":     func(p *Puzzle, e *Edges) { p.Size = 0 },
		"ragged":         func(p *Puzzle, e *Edges) { p.Regions[0] = nil },
		"negative label": func(p *Puzzle, e *Edges) { p.Regions[0][0] = -1 },
		"out of range":   func(p *Puzzle, e *Edges) { p.Regions[0][0] = 18 },
		"disconnected":   func(p *Puzzle, e *Edges) { p.Regions[0][0] = 6 },
		"singleton":      func(p *Puzzle, e *Edges) { p.Regions[1][1] = 0 },
		"missing label":  func(p *Puzzle, e *Edges) { p.Regions[1][1] = 10; p.Regions[1][2] = 10 },
		"negative":       func(p *Puzzle, e *Edges) { e.HEdges[0][0] = -1 },
		"cross":          func(p *Puzzle, e *Edges) { e.VEdges[0][0] = 2 },
		"short row":      func(p *Puzzle, e *Edges) { e.VEdges[0] = e.VEdges[0][:5] },
		"long row":       func(p *Puzzle, e *Edges) { e.HEdges[0] = append(e.HEdges[0], 0) },
		"extra row":      func(p *Puzzle, e *Edges) { e.HEdges = append(e.HEdges, []int{}) },
		"missing row":    func(p *Puzzle, e *Edges) { e.VEdges = e.VEdges[:4] },
	} {
		t.Run(name, func(t *testing.T) {
			p, e, err := Generate(1, 0)
			require.NoError(t, err)
			mutate(&p, &e)
			assert.False(t, Verify(p, e))
		})
	}
}
