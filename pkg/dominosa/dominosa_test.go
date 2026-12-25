package dominosa

import (
	"fmt"
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDominosaGolden(t *testing.T) {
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
			p, pairs, err := Generate(level, board.Seed)
			require.NoError(t, err)
			assert.Equal(t, board.Puzzle, p)
			assert.Equal(t, board.Solution, pairs)
			require.True(t, Verify(p, pairs))
			assert.Equal(t, level+2, p.N)
			assert.Equal(t, level+3, p.Rows)
			assert.Equal(t, level+4, p.Cols)
		})
	}
	for level := 1; level <= 3; level++ {
		assert.ElementsMatch(t, []uint32{0, 42, 2147483648, 4294967295}, seeds[level])
	}
}

// Check both axioms independently of the production validator. Rectangular
// boards have a parity constraint, so the two orientations need not be equal.
func TestDominosaDeckAndCoverage(t *testing.T) {
	for level := 1; level <= 3; level++ {
		horizontal, total := 0, 0
		for seed := uint32(0); seed < 1000; seed++ {
			p, pairs, err := Generate(level, seed)
			require.NoError(t, err)
			require.True(t, Verify(p, pairs), "level %d seed %d", level, seed)
			var cells [42]bool
			var tiles [6][6]bool
			across := 0
			for _, pair := range pairs {
				r, c, y, x := pair[0], pair[1], pair[2], pair[3]
				if r == y {
					across++
					require.Equal(t, c+1, x)
				} else {
					require.Equal(t, c, x)
					require.Equal(t, r+1, y)
				}
				cells[r*p.Cols+c], cells[y*p.Cols+x] = true, true
				a, b := p.Grid[r][c], p.Grid[y][x]
				tiles[min(a, b)][max(a, b)] = true
			}
			n := level + 2
			require.Len(t, pairs, (n+1)*(n+2)/2)
			require.NotContains(t, cells[:len(pairs)*2], false)
			for i := 0; i <= n; i++ {
				require.NotContains(t, tiles[i][i:n+1], false)
			}
			require.Positive(t, across, "level %d seed %d", level, seed)
			require.Less(t, across, len(pairs), "level %d seed %d", level, seed)
			horizontal += across
			total += len(pairs)
		}
		fraction := float64(horizontal) / float64(total)
		t.Logf("level %d: %d horizontal, %d vertical (%.2f%% horizontal)", level, horizontal, total-horizontal, 100*fraction)
		assert.InDelta(t, 0.5, fraction, 0.05)
	}
}

func TestDominosaEdgesWithIdenticalDeck(t *testing.T) {
	p, pairs, err := Generate(2, 0)
	require.NoError(t, err)
	reversed := make([][]int, len(pairs))
	for i, pair := range pairs {
		reversed[i] = []int{pair[2], pair[3], pair[0], pair[1]}
	}
	slices.Reverse(reversed)
	assert.True(t, Verify(p, reversed))
	// Swapping equal values keeps the entire deck intact. Only geometry
	// or cell coverage can distinguish these answers from a valid tiling.
	for _, tc := range []struct {
		name          string
		i, j          int
		first, second []int
	}{
		{"diagonals", 4, 5, []int{1, 1, 2, 0}, []int{1, 0, 2, 1}},
		{"distant cells", 0, 2, []int{0, 0, 0, 3}, []int{0, 1, 1, 3}},
		{"reused cell and orphan", 4, 5, pairs[4], []int{1, 1, 0, 1}},
	} {
		wrong := slices.Clone(pairs)
		wrong[tc.i], wrong[tc.j] = tc.first, tc.second
		assert.False(t, Verify(p, wrong), tc.name)
	}
}

func TestDominosaAcceptsAlternateTilings(t *testing.T) {
	p, pairs, err := Generate(2, 0)
	require.NoError(t, err)
	// The 3 3 / 3 4 square has the same unordered tiles either way.
	pairs[4], pairs[5] = []int{1, 1, 1, 0}, []int{2, 0, 2, 1}
	slices.Reverse(pairs)
	require.True(t, Verify(p, pairs))
	slices.Reverse(pairs)
	// A different flip covers the board but repeats 1-1 and 3-4.
	pairs[7], pairs[8] = []int{2, 2, 2, 3}, []int{3, 2, 3, 3}
	assert.False(t, Verify(p, pairs))
}

func TestDominosaRejectsMalformedBoardsAndEdges(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p, pairs, err := Generate(2, 0)
	require.NoError(t, err)
	assert.False(t, Verify(p, pairs[1:]))
	assert.False(t, Verify(p, append(pairs, pairs[0])))
	for _, edge := range [][]int{nil, {0, 0, 0}, {0, 0, 0, 1, 1}, {0, 0, 0, 0}, {0, 0, 1, 1}, {0, 0, 0, 2}, {0, -1, 0, 0}, {0, 5, 0, 6}, {4, 0, 5, 0}, {0, 5, 1, 0}, pairs[1]} {
		assert.False(t, Verify(p, append([][]int{edge}, pairs[1:]...)), "%v", edge)
	}
	for _, change := range []func(*Puzzle){
		func(p *Puzzle) { p.Level = 0 }, func(p *Puzzle) { p.N++ },
		func(p *Puzzle) { p.Rows-- }, func(p *Puzzle) { p.Cols++ },
		func(p *Puzzle) { p.Grid = nil }, func(p *Puzzle) { p.Grid[2] = nil },
		func(p *Puzzle) { p.Grid[0][0] = -1 }, func(p *Puzzle) { p.Grid[0][0] = 5 },
		func(p *Puzzle) { p.Grid[0][0] = 0 },
	} {
		p, pairs, err := Generate(2, 0)
		require.NoError(t, err)
		change(&p)
		assert.False(t, p.Valid())
		assert.False(t, Verify(p, pairs))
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
