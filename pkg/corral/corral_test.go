package corral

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

func TestGolden(t *testing.T) {
	var vectors struct {
		Ranges []uint32
		SHA256 []string
		Boards []struct {
			Seed     uint32
			Puzzle   Puzzle
			Solution Edges
		}
	}
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	require.NoError(t, common.Unmarshal(raw, &vectors))
	require.Len(t, vectors.Boards, 9)
	require.Len(t, vectors.Ranges, 4)
	require.Len(t, vectors.SHA256, 3)
	for _, v := range vectors.Boards {
		p, e, err := Generate(v.Puzzle.Level, v.Seed)
		require.NoError(t, err)
		assert.Equal(t, v.Puzzle, p)
		assert.Equal(t, v.Solution, e)
	}
	for index, n := range []int{6, 8, 10} {
		level := index + 1
		digest := sha256.New()
		var elapsed time.Duration
		for _, base := range vectors.Ranges {
			for offset := range 512 {
				seed := base + uint32(offset)
				start := time.Now()
				p, e, err := Generate(level, seed)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.Equal(t, n, p.Size)
				require.True(t, Verify(p, e), "level %d seed %d", level, seed)
				area, given, turns := 0, 0, 0
				// Sweep vertically, independently of Verify's horizontal ray.
				for c := 0; c <= n; c++ {
					inside := false
					for r := 0; r <= n; r++ {
						h := c < n && e.HEdges[r][c] == 1
						v := r < n && e.VEdges[r][c] == 1
						if (h || c > 0 && e.HEdges[r][c-1] == 1) && (v || r > 0 && e.VEdges[r-1][c] == 1) {
							turns++
						}
						inside = inside != h
						if inside {
							area++
						}
						if r < n && c < n && p.Clues[r][c] != 0 {
							require.True(t, inside)
							given++
						}
					}
					require.False(t, inside)
				}
				require.GreaterOrEqual(t, turns, 8)
				require.GreaterOrEqual(t, 100*area, 40*n*n)
				require.LessOrEqual(t, 100*area, 65*n*n)
				require.GreaterOrEqual(t, 100*given, 30*area)
				require.LessOrEqual(t, 100*given, 45*area)
				data, err := common.Marshal([]any{p, e})
				require.NoError(t, err)
				digest.Write(data)
			}
		}
		assert.Equal(t, vectors.SHA256[index], fmt.Sprintf("%x", digest.Sum(nil)))
		t.Logf("%dx%d, 2048 boards, average generation %s", n, n, elapsed/2048)
	}
}

func BenchmarkGenerate(b *testing.B) {
	for _, level := range Levels {
		b.Run(fmt.Sprint(level.Size), func(b *testing.B) {
			b.ReportAllocs()
			seed := uint32(0)
			for b.Loop() {
				_, _, _ = Generate(level.Level, seed)
				seed += 2654435761
			}
		})
	}
}

// Toggling the four sides also removes shared edges.
func toggleCell(e Edges, r, c int) {
	e.HEdges[r][c] ^= 1
	e.HEdges[r+1][c] ^= 1
	e.VEdges[r][c] ^= 1
	e.VEdges[r][c+1] ^= 1
}

func TestSightlinesAndAlternativeSolutions(t *testing.T) {
	p := Puzzle{Level: 1, Size: 6, Clues: matrix(6, 6)}
	e := Edges{matrix(7, 6), matrix(6, 7)}
	// U along three board borders. The opposite arm across the bay
	// is inside as well, but must not be counted through a fence.
	for r := range 6 {
		for c := range 6 {
			if c == 0 || c == 5 || r == 5 {
				toggleCell(e, r, c)
			}
		}
	}
	p.Clues[0][0], p.Clues[5][0], p.Clues[3][5] = 6, 11, 6
	require.True(t, Verify(p, e))
	toggleCell(e, 4, 2)
	require.True(t, Verify(p, e))
	p.Clues[0][0] = 7
	assert.False(t, Verify(p, e))
	p.Clues[0][0] = 5
	assert.False(t, Verify(p, e))
	p.Clues[0][0] = 6
	p.Clues[1][1] = 8 // even a matching exterior sight count is invalid
	assert.False(t, Verify(p, e))
}

func TestInvalidFence(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(Edges)
	}{
		{"open", func(e Edges) { e.HEdges[0][1] = 0 }},
		{"branch", func(e Edges) { e.VEdges[1][1] = 1 }},
		{"double", func(e Edges) { toggleCell(e, 4, 4) }},
		{"pinched", func(e Edges) { toggleCell(e, 1, 2) }},
		{"negative", func(e Edges) { e.VEdges[3][2] = -1 }},
		{"cross", func(e Edges) { e.HEdges[0][0] = 2 }},
		{"short row", func(e Edges) { e.HEdges[6] = e.HEdges[6][:5] }},
		{"long row", func(e Edges) { e.VEdges[5] = append(e.VEdges[5], 0) }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := Puzzle{Level: 1, Size: 6, Clues: matrix(6, 6)}
			p.Clues[0][0] = 2
			e := Edges{matrix(7, 6), matrix(6, 7)}
			assert.False(t, Verify(p, e))
			toggleCell(e, 0, 0)
			toggleCell(e, 0, 1)
			require.True(t, Verify(p, e))
			tc.change(e)
			assert.False(t, Verify(p, e))
		})
	}
}

func TestEnclosedHole(t *testing.T) {
	p := Puzzle{Level: 1, Size: 6, Clues: matrix(6, 6)}
	p.Clues[0][0] = 11
	e := Edges{matrix(7, 6), matrix(6, 7)}
	for r := range 6 {
		for c := range 6 {
			toggleCell(e, r, c)
		}
	}
	require.True(t, Verify(p, e))
	// Every vertex still has degree two and the corner sees exactly 11.
	// Only the extra closed component disqualifies the answer.
	toggleCell(e, 2, 2)
	assert.False(t, Verify(p, e))
}

func TestMalformedPuzzleAndDimensions(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		assert.ErrorIs(t, err, ErrLevel)
	}
	p, e, err := Generate(1, 0)
	require.NoError(t, err)
	assert.False(t, Verify(p, Edges{e.HEdges[:6], e.VEdges}))
	assert.False(t, Verify(p, Edges{e.HEdges, e.VEdges[:5]}))
	p.Clues = matrix(6, 6)
	for _, k := range []int{0, -1, 1, 12} {
		p.Clues[0][0] = k
		assert.False(t, p.Valid())
	}
	p.Clues[0][0] = 2
	p.Clues[5] = nil
	assert.False(t, Verify(p, e))
	p.Size = 8
	assert.False(t, Verify(p, e))
}
