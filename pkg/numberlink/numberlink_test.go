package numberlink

import (
	"fmt"
	"math"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNumberlinkFallbackCoversEveryPairCount(t *testing.T) {
	var rng random
	for i, bounds := range pairRanges {
		n := Size(i + 1)
		for k := bounds[0]; k <= bounds[1]; k++ {
			paths := rng.split(spiral(n), n, k)
			require.Len(t, paths, k, "size %d", n)
			p := Puzzle{Level: i + 1, Size: n, Clues: make([][]int, n)}
			for r := range n {
				p.Clues[r] = make([]int, n)
			}
			for j, line := range paths {
				require.GreaterOrEqual(t, len(line), 3)
				for _, cell := range [][2]int{line[0], line[len(line)-1]} {
					p.Clues[cell[0]][cell[1]] = j + 1
				}
			}
			assert.True(t, Verify(p, paths), "size %d, pairs %d", n, k)
		}
	}
}

func TestNumberlinkGolden(t *testing.T) {
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixtures struct {
		Boards []struct {
			Seed     uint32
			Puzzle   Puzzle
			Solution [][][2]int
		}
	}
	require.NoError(t, common.Unmarshal(raw, &fixtures))
	seeds := map[int][]uint32{}
	for _, b := range fixtures.Boards {
		l := b.Puzzle.Level
		seeds[l] = append(seeds[l], b.Seed)
		p, paths, err := Generate(l, b.Seed)
		require.NoError(t, err)
		assert.Equal(t, b.Puzzle, p)
		assert.Equal(t, b.Solution, paths)
		assert.True(t, Verify(p, paths))
	}
	for level := 1; level <= 3; level++ {
		assert.ElementsMatch(t, []uint32{0, 1, 21, 42, 65535, 65536, 2147483647, 2147483648, 2147483649, 4294967294, 4294967295}, seeds[level])
	}
}

func TestNumberlinkGeneration(t *testing.T) {
	const samples = 2000
	for i, bounds := range [][3]int{{5, 4, 5}, {7, 6, 7}, {9, 7, 9}} {
		t.Run(fmt.Sprint(bounds[0]), func(t *testing.T) {
			var elapsed time.Duration
			seen := map[int]bool{}
			for seed := range samples {
				start := time.Now()
				p, paths, err := Generate(i+1, uint32(seed))
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.Equal(t, bounds[0], p.Size)
				require.True(t, Verify(p, paths), "seed %d", seed)
				require.True(t, len(paths) >= bounds[1] && len(paths) <= bounds[2])
				seen[len(paths)] = true
				for j, path := range paths {
					require.GreaterOrEqual(t, len(path), 3)
					a, b := path[0], path[len(path)-1]
					require.Equal(t, j+1, p.Clues[a[0]][a[1]])
					require.Equal(t, j+1, p.Clues[b[0]][b[1]])
					require.Greater(t, math.Abs(float64(a[0]-b[0]))+math.Abs(float64(a[1]-b[1])), 1.0)
					horizontal, vertical := false, false
					for m, c := range path[1:] {
						horizontal = horizontal || c[1] != path[m][1]
						vertical = vertical || c[0] != path[m][0]
					}
					require.True(t, horizontal && vertical, "straight line, seed %d pair %d", seed, j+1)
				}
			}
			assert.Len(t, seen, bounds[2]-bounds[1]+1)
			t.Logf("%d full covers with bends, mean generation %s", samples, elapsed/samples)
		})
	}
}

func TestNumberlinkMultipleSolutions(t *testing.T) {
	p, paths, err := Generate(2, 0)
	require.NoError(t, err)
	require.True(t, Verify(p, paths))
	other := [][2]int{{3, 5}, {3, 4}, {4, 4}, {5, 4}, {5, 3}, {4, 3}, {3, 3}, {3, 2}, {4, 2}, {5, 2}, {5, 1}}
	require.NotEqual(t, paths[2], other)
	paths[2] = other
	assert.True(t, Verify(p, paths))
	slices.Reverse(paths[2])
	slices.Reverse(paths)
	assert.True(t, Verify(p, paths))
}

func TestNumberlinkPathTopology(t *testing.T) {
	p, paths, err := Generate(1, 1)
	require.NoError(t, err)
	require.True(t, Verify(p, paths))
	line := paths[0]

	// Keep the same ends and total length. The spur visits (1,3) twice,
	// giving it three distinct neighbors. The swap makes two diagonal steps.
	fork := slices.Clone(line)
	fork[3] = fork[1]
	diagonal := slices.Clone(line)
	diagonal[2], diagonal[3] = diagonal[3], diagonal[2]
	bad := slices.Clone(paths)
	bad[0] = fork
	assert.False(t, Verify(p, bad), "T junction")
	bad[0] = diagonal
	assert.False(t, Verify(p, bad), "diagonal full cover")

	// All four pairs remain joined. The missing square of four cells is
	// covered by a separate cycle, which cannot be a fifth component.
	bad[0] = slices.Concat(line[:1], line[5:])
	ring := slices.Concat(line[1:5], line[1:2])
	assert.False(t, Verify(p, append(bad, ring)), "isolated closed loop")

	// Move the first terminal one step inward. A one-cell gap on the
	// original clues alone would be impossible by grid parity.
	p.Clues[2][3], p.Clues[1][3] = 0, 1
	require.True(t, p.Valid())
	bad[0] = line[1:]
	assert.False(t, Verify(p, bad), "all pairs joined, one cell empty")
	bad[0] = slices.Clone(line)
	slices.Reverse(bad[0])
	assert.False(t, Verify(p, bad), "degree two at a terminal, degree one at a blank")
}

func TestNumberlinkInvalid(t *testing.T) {
	for _, level := range []int{-1, 0, 4, math.MaxInt} {
		_, _, err := Generate(level, 42)
		assert.ErrorIs(t, err, ErrLevel)
	}
	p, paths, err := Generate(1, 0)
	require.NoError(t, err)
	for name, path := range map[string][][2]int{
		"empty":                   nil,
		"short":                   {{2, 3}, {3, 2}},
		"passes another endpoint": {{4, 2}, {4, 3}, {3, 3}, {2, 3}, {1, 3}},
		"loop":                    {{4, 2}, {4, 3}, {3, 3}, {3, 2}, {4, 2}},
		"diagonal":                {{4, 2}, {3, 3}, {2, 3}, {1, 3}},
		"overlap":                 {{4, 2}, {3, 2}, {3, 3}, {3, 4}, {2, 4}, {1, 4}, {1, 3}},
		"wrong endpoint":          {{4, 2}, {4, 1}, {4, 0}, {3, 0}},
		"revisit":                 {{4, 2}, {4, 3}, {4, 2}, {4, 3}, {4, 4}, {3, 4}, {2, 4}, {1, 4}, {1, 3}},
		"overflow":                {{4, 2}, {math.MaxInt, math.MinInt}, {1, 3}},
	} {
		bad := slices.Clone(paths)
		bad[1] = path
		assert.False(t, Verify(p, bad), name)
	}
	// Remove a U-shaped detour while keeping every endpoint matched.
	gap := slices.Clone(paths)
	gap[2] = [][2]int{{2, 2}, {1, 2}, {1, 1}, {2, 1}, {3, 1}, {3, 0}}
	assert.False(t, Verify(p, gap))
	assert.False(t, Verify(p, paths[:3]))
	assert.False(t, Verify(p, append(paths, paths[0])))
	for _, bad := range []Puzzle{{}, {1, 6, p.Clues}, {2, 5, p.Clues}, {1, 5, p.Clues[:4]}} {
		assert.False(t, Verify(bad, paths))
	}
	// Every cell still appears exactly once, but two paths now link different numbers.
	p.Clues[0][2], p.Clues[4][2] = 2, 4
	require.True(t, p.Valid())
	assert.False(t, Verify(p, paths))
	p.Clues[0][2], p.Clues[4][2] = 4, 2
	for _, value := range []int{0, -1, 1, 5, math.MaxInt} {
		p.Clues[0][2] = value
		assert.False(t, p.Valid())
	}
	p.Clues[0] = nil
	assert.False(t, p.Valid())
}
