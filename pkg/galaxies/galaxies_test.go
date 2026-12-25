package galaxies

import (
	"fmt"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGalaxiesGolden(t *testing.T) {
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture struct {
		Boards []struct {
			Seed     uint32
			Puzzle   Puzzle
			Solution [][]int
		}
	}
	require.NoError(t, common.Unmarshal(raw, &fixture))
	seeds := map[int][]uint32{}
	for _, board := range fixture.Boards {
		level := board.Puzzle.Level
		seeds[level] = append(seeds[level], board.Seed)
		t.Run(fmt.Sprintf("%d/%d", level, board.Seed), func(t *testing.T) {
			p, regions, err := Generate(level, board.Seed)
			require.NoError(t, err)
			assert.Equal(t, board.Puzzle, p)
			assert.Equal(t, board.Solution, regions)
			require.True(t, Verify(p, regions))
			assert.Equal(t, level+4, p.Size)
		})
	}
	for level := 1; level <= 3; level++ {
		assert.ElementsMatch(t, []uint32{0, 1, 21, 42, 65535, 65536, 2147483647, 2147483648, 2147483649, 4294967294, 4294967295}, seeds[level])
	}
}

func TestGalaxiesCoverageAndAnchors(t *testing.T) {
	for level := 1; level <= 3; level++ {
		types := map[int]bool{}
		for _, seed := range []uint32{0, 1, 2, 3, 4, 5, 21, 42, 99, 2147483647, 2147483648, 4294967295} {
			p, grid, err := Generate(level, seed)
			require.NoError(t, err)
			require.True(t, Verify(p, grid))
			counts := make([]int, len(p.Centers))
			for r, row := range grid {
				for c, k := range row {
					counts[k]++
					center := p.Centers[k]
					assert.Equal(t, k, grid[center[0]-r][center[1]-c])
				}
			}
			singles, anchors := 0, 0
			for k, center := range p.Centers {
				if counts[k] == 1 {
					singles++
				}
				y, x := center[0], center[1]
				types[y%2*2+x%2] = true
				for r := y / 2; r <= (y+1)/2; r++ {
					for c := x / 2; c <= (x+1)/2; c++ {
						assert.Equal(t, k, grid[r][c])
						anchors++
					}
				}
			}
			assert.GreaterOrEqual(t, len(counts), 6)
			assert.LessOrEqual(t, singles, p.Size-2)
			assert.GreaterOrEqual(t, p.Size*p.Size-anchors, 2*p.Size)
		}
		assert.Len(t, types, 4)
	}
}

func TestGalaxiesAlternatePartitions(t *testing.T) {
	p, grid, err := Generate(3, 21)
	require.NoError(t, err)
	require.True(t, Verify(p, grid))
	// Three vertical lines can become a plus flanked by two singletons.
	// Half the change is connected and covers every anchor but asymmetric.
	grid[0][4], grid[0][6] = 3, 3
	assert.False(t, Verify(p, grid))
	grid[2][4], grid[2][6] = 3, 3
	assert.True(t, Verify(p, grid))
}

func TestGalaxiesDetachedSymmetricIslands(t *testing.T) {
	// The central diagonal is invariant under a half turn. Its three
	// cells meet only diagonally. All other regions are connected rectangles.
	p := Puzzle{1, 5, [][]int{{4, 4}, {0, 4}, {2, 0}, {2, 6}, {4, 1}, {4, 7}, {6, 2}, {6, 8}, {8, 4}}}
	grid := [][]int{
		{1, 1, 1, 1, 1},
		{2, 0, 3, 3, 3},
		{4, 4, 0, 5, 5},
		{6, 6, 6, 0, 7},
		{8, 8, 8, 8, 8},
	}
	require.True(t, p.Valid())
	assert.False(t, Verify(p, grid))
}

func TestGalaxiesMissingAnchors(t *testing.T) {
	// One large square is symmetric but leaves the second star unclaimed.
	for _, center := range [][]int{{0, 0}, {0, 1}, {1, 0}, {1, 1}} {
		p := Puzzle{1, 5, [][]int{{4, 4}, center}}
		grid := make([][]int, 5)
		for i := range grid {
			grid[i] = make([]int, 5)
		}
		require.True(t, p.Valid())
		assert.False(t, Verify(p, grid))
	}
}

func TestGalaxiesEachAnchorBelongsToItsOwnRegion(t *testing.T) {
	// Four 2×2 squares, four dominoes and a single cell. Transfer one
	// anchor at a time to an adjacent galaxy, including both edge axes.
	p := Puzzle{1, 5, [][]int{{1, 1}, {1, 4}, {1, 7}, {4, 1}, {4, 4}, {4, 7}, {7, 1}, {7, 4}, {7, 7}}}
	grid := [][]int{
		{0, 0, 1, 2, 2},
		{0, 0, 1, 2, 2},
		{3, 3, 4, 5, 5},
		{6, 6, 7, 8, 8},
		{6, 6, 7, 8, 8},
	}
	require.True(t, Verify(p, grid))
	for _, change := range [][3]int{
		{0, 1, 1}, {1, 0, 3}, {1, 1, 3}, {3, 3, 5},
		{0, 2, 0}, {1, 2, 2}, {2, 0, 0}, {2, 1, 6}, {2, 2, 5},
	} {
		r, c, other := change[0], change[1], change[2]
		owner := grid[r][c]
		grid[r][c] = other
		assert.False(t, Verify(p, grid), "anchor (%d,%d)", r, c)
		grid[r][c] = owner
	}
}

func TestGalaxiesMalformedBoards(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	for _, bad := range [][][]int{nil, grid[:4], append(grid, grid[0]), append([][]int{grid[0][:4]}, grid[1:]...), append([][]int{append(grid[0], 0)}, grid[1:]...)} {
		assert.False(t, Verify(p, bad))
	}
	for _, bad := range []Puzzle{
		{0, 5, p.Centers}, {1, 6, p.Centers}, {1, 5, nil}, {1, 5, [][]int{nil}},
		{1, 5, [][]int{{1}}}, {1, 5, [][]int{{1, 1, 1}}}, {1, 5, [][]int{{-1, 2}}},
		{1, 5, [][]int{{2, 9}}}, {1, 5, [][]int{{1, 1}, {2, 2}}}, {1, 5, [][]int{{2, 1}, {2, 1}}},
	} {
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, grid))
	}
	for _, k := range []int{-1, len(p.Centers)} {
		grid[0][0] = k
		assert.False(t, Verify(p, grid))
	}
}

func BenchmarkGenerate(b *testing.B) {
	for level := 1; level <= 3; level++ {
		b.Run(fmt.Sprint(level), func(b *testing.B) {
			var seed uint32
			for b.Loop() {
				_, _, err := Generate(level, seed)
				if err != nil {
					b.Fatal(err)
				}
				seed++
			}
		})
	}
}
