package yinyang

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

type example struct {
	Seed     uint32  `json:"seed"`
	Puzzle   Puzzle  `json:"puzzle"`
	Solution [][]int `json:"solution"`
}

func TestGolden(t *testing.T) {
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture struct {
		Boards []example
		SHA256 []string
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
	for i, n := range []int{6, 8, 10} {
		hash := sha256.New()
		var elapsed time.Duration
		layouts := map[string]bool{}
		for j := range samples {
			seed := uint32(j) * 0x9e3779b9
			start := time.Now()
			p, grid, err := Generate(i+1, seed)
			elapsed += time.Since(start)
			require.NoError(t, err)
			require.Equal(t, n, p.Size)
			require.True(t, Verify(p, grid), "level %d seed %d", i+1, seed)
			checkLayout(t, p, grid)
			layouts[fmt.Sprint(grid)] = true
			wire, err := common.Marshal(example{seed, p, grid})
			require.NoError(t, err)
			hash.Write(wire)
		}
		assert.Equal(t, fixture.SHA256[i], fmt.Sprintf("%x", hash.Sum(nil)))
		assert.Greater(t, len(layouts), samples/3)
		// -race instrumentation adds ~10-20x overhead on busy CI runners; keep a
		// generous ceiling here while BenchmarkGenerate measures raw latency.
		assert.Less(t, elapsed/samples, 5*time.Millisecond)
		t.Logf("level %d: %d legal boards, %d distinct solutions, mean %v", i+1, samples, len(layouts), elapsed/samples)
	}
}

// Independent oracle: mark both colors with a stack. Count connected
// components and check every block, including those straddling two tiles.
func checkLayout(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size
	var counts, clues, components [3]int
	seen := make([]bool, n*n)
	for r, row := range grid {
		for c, v := range row {
			require.True(t, v == 1 || v == 2)
			counts[v]++
			k := p.Clues[r][c]
			require.True(t, k == 0 || k == v)
			clues[k]++
			if r+1 < n && c+1 < n {
				require.False(t, row[c+1] == v && grid[r+1][c] == v && grid[r+1][c+1] == v)
				if r%2 == 0 && c%2 == 0 {
					require.NotZero(t, k+p.Clues[r][c+1]+p.Clues[r+1][c]+p.Clues[r+1][c+1])
				}
			}
			if seen[r*n+c] {
				continue
			}
			components[v]++
			stack := []int{r*n + c}
			for len(stack) > 0 {
				i := stack[len(stack)-1]
				stack = stack[:len(stack)-1]
				if i < 0 || i >= n*n || seen[i] || grid[i/n][i%n] != v {
					continue
				}
				seen[i] = true
				stack = append(stack, i-n, i+n)
				if i%n > 0 {
					stack = append(stack, i-1)
				}
				if i%n < n-1 {
					stack = append(stack, i+1)
				}
			}
		}
	}
	require.Equal(t, [3]int{0, 1, 1}, components)
	require.GreaterOrEqual(t, 5*min(counts[1], counts[2]), 2*n*n)
	require.Equal(t, clues[1], clues[2])
	require.GreaterOrEqual(t, 100*(clues[1]+clues[2]), 30*n*n)
	require.LessOrEqual(t, 100*(clues[1]+clues[2]), 42*n*n)
}

func TestAlternativeSolutions(t *testing.T) {
	for i, corner := range [][2]int{{5, 0}, {7, 7}, {0, 0}} {
		p, grid, err := Generate(i+1, 3)
		require.NoError(t, err)
		require.True(t, Verify(p, grid))
		r, c := corner[0], corner[1]
		require.Zero(t, p.Clues[r][c])
		grid[r][c] = 3 - grid[r][c]
		assert.True(t, Verify(p, grid))
	}
}

func TestVerifyPublicRules(t *testing.T) {
	p := Puzzle{1, 6, square(6)}
	p.Clues[0][0], p.Clues[0][5] = 1, 2
	for _, tc := range []struct {
		name    string
		r, c, v int
		valid   bool
	}{
		{"complete", 0, 0, 1, true},
		{"other corner", 5, 0, 2, true},
		{"changed clue", 0, 5, 1, false},
		{"white disconnected", 2, 2, 2, false},
		{"black disconnected", 3, 3, 1, false},
		{"white square at top left", 1, 1, 1, false},
		{"black square at bottom right", 4, 4, 2, false},
		{"unfinished", 2, 2, 0, false},
		{"negative", 2, 2, -1, false},
		{"invalid", 2, 2, 3, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			grid := square(6)
			for r, row := range grid {
				for c := range row {
					row[c] = 1 + r%2
				}
				row[0], row[5] = 1, 2
			}
			grid[tc.r][tc.c] = tc.v
			assert.Equal(t, tc.valid, Verify(p, grid))
		})
	}
}

func TestMalformed(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	for _, bad := range []Puzzle{{}, {0, 6, p.Clues}, {2, 6, p.Clues}, {1, 6, nil}, {1, 6, p.Clues[:5]}, {1, 6, square(6)}} {
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, grid))
	}
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, grid[:5]))
	grid[5] = nil
	assert.False(t, Verify(p, grid))
	for _, v := range []int{-1, 3} {
		p.Clues[5][5] = v
		assert.False(t, p.Valid())
	}
	p.Clues[5] = nil
	assert.False(t, p.Valid())
}

func BenchmarkGenerate(b *testing.B) {
	for level := 1; level <= 3; level++ {
		b.Run(fmt.Sprint(level), func(b *testing.B) {
			var seed uint32
			for b.Loop() {
				if _, _, err := Generate(level, seed); err != nil {
					b.Fatal(err)
				}
				seed++
			}
		})
	}
}
