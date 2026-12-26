package compass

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
			Solution [][]int
		}
	}
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	require.NoError(t, common.Unmarshal(raw, &vectors))
	require.Len(t, vectors.Ranges, 4)
	require.Len(t, vectors.Boards, 6)
	require.Len(t, vectors.SHA256, 3)
	for _, v := range vectors.Boards {
		p, grid, err := Generate(v.Puzzle.Level, v.Seed)
		require.NoError(t, err)
		assert.Equal(t, v.Puzzle, p)
		assert.Equal(t, v.Solution, grid)
	}
	for index, n := range []int{6, 8, 10} {
		level := index + 1
		hash := sha256.New()
		var elapsed time.Duration
		for _, base := range vectors.Ranges {
			for i := range 512 {
				seed := base + uint32(i)
				start := time.Now()
				p, grid, err := Generate(level, seed)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.Equal(t, n, p.Size)
				require.True(t, Verify(p, grid), "level %d seed %d", level, seed)
				k := len(p.Compasses)
				require.GreaterOrEqual(t, k, []int{5, 8, 11}[index])
				require.LessOrEqual(t, k, []int{7, 11, 15}[index])
				odd, visible, zeros := 0, 0, 0
				for id, a := range p.Compasses {
					top, bottom, left, right, area := n, 0, n, 0, 0
					for r, row := range grid {
						for c, v := range row {
							if id == v {
								top, bottom = min(top, r), max(bottom, r)
								left, right = min(left, c), max(right, c)
								area++
							}
						}
					}
					require.GreaterOrEqual(t, area, 3)
					if (bottom-top+1)*(right-left+1) > area {
						odd++
					}
					given := 0
					for _, value := range []int{a.North, a.South, a.East, a.West} {
						if value >= 0 {
							given++
						}
						if value == 0 {
							zeros++
						}
					}
					require.GreaterOrEqual(t, given, 2)
					visible += given
				}
				require.GreaterOrEqual(t, 2*odd, k)
				require.Positive(t, zeros)
				require.GreaterOrEqual(t, visible*100, 65*4*k)
				require.LessOrEqual(t, visible*100, 85*4*k)
				data, err := common.Marshal(map[string]any{"puzzle": p, "solution": grid})
				require.NoError(t, err)
				hash.Write(data)
			}
		}
		assert.Equal(t, vectors.SHA256[index], fmt.Sprintf("%x", hash.Sum(nil)))
		t.Logf("%dx%d average generation over 2048 seeds: %v", n, n, elapsed/2048)
		assert.LessOrEqual(t, elapsed/2048, 5*time.Millisecond)
	}
}

func TestDirectionalCountsAndAlternativePartitions(t *testing.T) {
	p := Puzzle{1, 6, []Compass{
		{1, 1, 3, 0, 2, 2}, {0, 4, 0, 3, 2, 2},
		{2, 0, 0, -1, -1, 0}, {3, 0, 0, -1, -1, 0},
		{4, 0, 0, -1, -1, 0}, {5, 0, 0, -1, -1, 0},
	}}
	grid := [][]int{
		{0, 0, 0, 1, 1, 1}, {0, 0, 0, 1, 1, 1},
		{2, 2, 2, 2, 2, 2}, {3, 3, 3, 3, 3, 3},
		{4, 4, 4, 4, 4, 4}, {5, 5, 5, 5, 5, 5},
	}
	// Top corners contribute to north AND east/west. Neither axis
	// includes the compass itself. A zero is an exact constraint.
	require.True(t, Verify(p, grid))
	for _, target := range []*int{&p.Compasses[0].North, &p.Compasses[0].South, &p.Compasses[0].East, &p.Compasses[0].West} {
		*target++
		assert.False(t, Verify(p, grid))
		*target--
	}
	grid[3][5] = 2
	require.True(t, Verify(p, grid))
	grid[4][4] = 2 // diagonal contact only
	assert.False(t, Verify(p, grid))
	grid[4][4] = 4
	for _, id := range []int{-1, 6, 100} {
		grid[3][5] = id
		assert.False(t, Verify(p, grid))
	}
	grid[3][5] = 3
	grid[3][0] = 2
	assert.False(t, Verify(p, grid))
	grid[3][0] = 3
	assert.False(t, Verify(p, grid[:5]))
	grid[0] = grid[0][:5]
	assert.False(t, Verify(p, grid))
	p.Compasses[0] = p.Compasses[1]
	assert.False(t, p.Valid())
	_, _, err := Generate(4, 1)
	assert.ErrorIs(t, err, ErrLevel)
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
