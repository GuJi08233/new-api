package tetrominous

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGolden(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Ranges []uint32 `json:"ranges"`
		Sums   []string `json:"sha256"`
		Boards []struct {
			Seed     uint32  `json:"seed"`
			Puzzle   Puzzle  `json:"puzzle"`
			Solution [][]int `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Equal(t, []uint32{0, 2147482624, 2147483648, 4294966272}, golden.Ranges)
	require.Len(t, golden.Sums, 3)
	require.Len(t, golden.Boards, 15)
	for _, fixture := range golden.Boards {
		p, grid, err := Generate(fixture.Puzzle.Level, fixture.Seed)
		require.NoError(t, err)
		assert.Equal(t, fixture.Puzzle, p)
		assert.Equal(t, fixture.Solution, grid)
	}
	for level := 1; level <= 3; level++ {
		hash := sha256.New()
		var elapsed time.Duration
		distinct := map[string]bool{}
		for _, base := range golden.Ranges {
			for i := range uint32(1024) {
				seed := base + i
				start := time.Now()
				p, grid, err := Generate(level, seed)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.True(t, Verify(p, grid), "level %d seed %d", level, seed)
				require.Equal(t, level, p.Level)
				require.Equal(t, 4+level*2, p.Size)
				checkClueDistribution(t, p, grid)
				pair, err := common.Marshal([]any{p, grid})
				require.NoError(t, err)
				hash.Write(pair)
				raw, err := common.Marshal(grid)
				require.NoError(t, err)
				distinct[string(raw)] = true
			}
		}
		assert.Equal(t, golden.Sums[level-1], hex.EncodeToString(hash.Sum(nil)))
		assert.Greater(t, len(distinct), 200)
		t.Logf("level %d: %v per board, %d distinct tilings over 4096 seeds", level, elapsed/4096, len(distinct))
		// Leave headroom for race instrumentation and noisy CI workers.
		assert.Less(t, elapsed/4096, 5*time.Millisecond)
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
}

func checkClueDistribution(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size
	seen := make([]bool, n*n)
	letters := map[int]bool{}
	pieces, total := 0, 0
	for i := range n * n {
		if seen[i] {
			continue
		}
		pieces++
		v := grid[i/n][i%n]
		letters[v] = true
		queue := []int{i}
		seen[i] = true
		hints := 0
		for head := 0; head < len(queue); head++ {
			j := queue[head]
			if p.Clues[j/n][j%n] != 0 {
				hints++
			}
			for _, k := range []int{j - 1, j + 1, j - n, j + n} {
				if k < 0 || k >= n*n || seen[k] || (j/n != k/n && j%n != k%n) || grid[k/n][k%n] != v {
					continue
				}
				seen[k] = true
				queue = append(queue, k)
			}
		}
		require.True(t, len(queue) == 4 && (hints == 1 || hints == 2), "piece %v has %d clues", queue, hints)
		total += hints
	}
	require.Equal(t, n*n/4, pieces)
	require.GreaterOrEqual(t, len(letters), 4)
	require.True(t, total*100 >= n*n*32 && total*100 <= n*n*45)
}

func TestVerifyPublicRules(t *testing.T) {
	// A horizontal reflection gives a second legal solution while preserving
	// both I clues. The verifier must not require the generator's clue density.
	grid := [][]int{
		{5, 1, 1, 1, 1, 5},
		{5, 5, 2, 2, 5, 5},
		{3, 5, 2, 2, 5, 1},
		{3, 3, 4, 4, 4, 1},
		{3, 5, 5, 3, 4, 1},
		{5, 5, 3, 3, 3, 1},
	}
	clues := make([][]int, 6)
	reflection := make([][]int, 6)
	for r, row := range grid {
		clues[r] = make([]int, 6)
		reflection[r] = slices.Clone(row)
		slices.Reverse(reflection[r])
	}
	clues[0][1], clues[0][4] = 1, 1
	p := Puzzle{1, 6, clues}
	require.True(t, Verify(p, grid))
	require.True(t, Verify(p, reflection))
	clues[2][0] = 3
	assert.True(t, Verify(p, grid))
	assert.False(t, Verify(p, reflection))
	for _, v := range []int{-1, 6} {
		clues[2][0] = v
		assert.False(t, p.Valid())
		assert.False(t, Verify(p, grid))
	}
	clues[2][0] = 0
	for _, bad := range []Puzzle{{}, {2, 6, clues}, {1, 8, clues}, {1, 6, clues[:5]}, {1, 6, append(slices.Clone(clues[:5]), nil)}} {
		assert.False(t, Verify(bad, grid))
	}
	for _, bad := range [][][]int{nil, grid[:5], append(slices.Clone(grid[:5]), nil)} {
		assert.False(t, Verify(p, bad))
	}
	for _, v := range []int{-1, 0, 6, 1, 2, 3, 4} {
		bad := slices.Clone(grid)
		bad[5] = slices.Clone(grid[5])
		bad[5][0] = v
		assert.False(t, Verify(p, bad))
	}
	// Permuting whole labels preserves every component's size and adjacency.
	clues[0][1], clues[0][4] = 0, 0
	for v := 1; v <= 5; v++ {
		for r, row := range grid {
			reflection[r] = slices.Clone(row)
			for c, d := range row {
				if d == v {
					reflection[r][c] = v%5 + 1
				} else if d == v%5+1 {
					reflection[r][c] = v
				}
			}
		}
		assert.False(t, Verify(p, reflection))
	}
	// All nine pieces individually match their letters. Only the two
	// upper-left squares break the rules, forming a single 8-cell O.
	touching := [][]int{
		{2, 2, 2, 2, 4, 4},
		{2, 2, 2, 2, 4, 1},
		{1, 1, 1, 1, 4, 1},
		{3, 3, 3, 5, 5, 1},
		{4, 3, 5, 5, 3, 1},
		{4, 4, 4, 3, 3, 3},
	}
	assert.False(t, Verify(p, touching))
}

func BenchmarkGenerate(b *testing.B) {
	for _, spec := range Levels {
		b.Run([]string{"6x6", "8x8", "10x10"}[spec.Level-1], func(b *testing.B) {
			var seed uint32
			for b.Loop() {
				_, _, _ = Generate(spec.Level, seed)
				seed++
			}
		})
	}
}
