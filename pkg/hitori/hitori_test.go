package hitori

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenBoards(t *testing.T) {
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture struct {
		Boards []struct {
			Seed     uint32 `json:"seed"`
			Puzzle   Puzzle `json:"puzzle"`
			Solution []int  `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(raw, &fixture))
	seeds := map[int][]uint32{}
	for _, b := range fixture.Boards {
		d := b.Puzzle.Difficulty
		p, mask, err := Generate(d, b.Seed)
		require.NoError(t, err)
		assert.Equal(t, b.Puzzle, p)
		assert.Equal(t, b.Solution, mask)
		assert.True(t, Verify(b.Puzzle, b.Solution))
		var rowRepeat, colRepeat bool
		for i, v := range mask {
			if v == 0 {
				continue
			}
			for j, w := range mask {
				if w == 0 && p.Grid[i] == p.Grid[j] {
					rowRepeat = rowRepeat || i/p.Size == j/p.Size
					colRepeat = colRepeat || i%p.Size == j%p.Size
				}
			}
		}
		assert.True(t, rowRepeat && colRepeat, "difficulty %d, seed %d", d, b.Seed)
		seeds[d] = append(seeds[d], b.Seed)
	}
	// Include sparse placements at each size and the two one-axis cases.
	assert.ElementsMatch(t, []uint32{0, 42, 0xffffffff, 209, 219917, 1287919}, seeds[1])
	assert.ElementsMatch(t, []uint32{0, 42, 0xffffffff, 164}, seeds[2])
	assert.ElementsMatch(t, []uint32{0, 42, 0xffffffff, 2319}, seeds[3])
}

func TestGeneratedBoardsAlwaysHaveRealConflictsAndAValidWitness(t *testing.T) {
	for d, n := range map[int]int{1: 5, 2: 6, 3: 7} {
		blank := make([]int, n*n)
		for seed := range uint32(1024) {
			p, mask, err := Generate(d, seed)
			require.NoError(t, err)
			require.Equal(t, n, p.Size)
			require.True(t, Verify(p, mask), "difficulty %d, seed %d", d, seed)
			require.False(t, Verify(p, blank), "already solved at seed %d", seed)

			// Compare every cell with its white peers independently of Verify.
			black := 0
			for i, v := range mask {
				matches := false
				for j, w := range mask {
					if i == j || (i/n != j/n && i%n != j%n) {
						continue
					}
					if w == 0 && p.Grid[i] == p.Grid[j] {
						matches = true
					}
					if v == 1 && w == 1 {
						require.NotContains(t, []int{i + 1, i + n}, j)
					}
				}
				require.Equal(t, v == 1, matches, "difficulty %d, seed %d, cell %d", d, seed, i)
				black += v
			}
			require.GreaterOrEqual(t, black*10, n*n*2)
			require.LessOrEqual(t, black*10, n*n*3)

			// Independently erase the white component reachable from one cell.
			remaining := slices.Clone(mask)
			var visit func(int, int)
			visit = func(r, c int) {
				if r < 0 || c < 0 || r >= n || c >= n || remaining[r*n+c] != 0 {
					return
				}
				remaining[r*n+c] = 1
				visit(r+1, c)
				visit(r-1, c)
				visit(r, c+1)
				visit(r, c-1)
			}
			start := slices.Index(mask, 0)
			visit(start/n, start%n)
			require.NotContains(t, remaining, 0)
		}
	}
}

func TestVerifyIndependentRulesAndAlternateSolutions(t *testing.T) {
	// The 2 in the upper left duplicates its right and bottom neighbors.
	p := Puzzle{Difficulty: 1, Size: 5, Grid: []int{
		2, 2, 3, 4, 5,
		2, 3, 4, 5, 1,
		3, 4, 5, 1, 2,
		4, 5, 1, 2, 3,
		5, 1, 2, 3, 4,
	}}
	for _, tc := range []struct {
		name  string
		black []int
		valid bool
	}{
		{"one black", []int{0}, true},
		{"diagonals", []int{0, 6}, true},
		{"no row wrap", []int{0, 9, 10}, true},
		{"duplicate row", []int{5}, false},
		{"duplicate column", []int{1}, false},
		{"touch horizontally", []int{0, 1}, false},
		{"touch vertically", []int{0, 5}, false},
		{"isolated white corner", []int{1, 5}, false},
		{"diagonal wall", []int{0, 4, 8, 12, 16, 20}, false},
	} {
		mask := make([]int, 25)
		for _, i := range tc.black {
			mask[i] = 1
		}
		assert.Equal(t, tc.valid, Verify(p, mask), tc.name)
	}
}

func TestInvalidBoardsAndMasks(t *testing.T) {
	for _, d := range []int{-1, 0, 4} {
		_, _, err := Generate(d, 42)
		require.ErrorIs(t, err, ErrDifficulty)
	}
	p, mask, err := Generate(1, 42)
	require.NoError(t, err)
	allBlack := make([]int, len(mask))
	for i := range allBlack {
		allBlack[i] = 1
	}
	assert.False(t, whiteConnected(allBlack, p.Size), "an empty white region is not connected")
	assert.False(t, Verify(p, allBlack))
	for _, invalid := range [][]int{nil, mask[1:], append(slices.Clone(mask), 0)} {
		assert.False(t, Verify(p, invalid))
	}
	for _, value := range []int{-1, 2} {
		bad := slices.Clone(mask)
		bad[0] = value
		assert.False(t, Verify(p, bad))
	}
	for _, value := range []int{0, -1, 6} {
		bad := Puzzle{1, 5, slices.Clone(p.Grid)}
		bad.Grid[slices.Index(mask, 1)] = value
		assert.False(t, Verify(bad, mask))
	}
	for _, bad := range []Puzzle{{}, {2, 5, p.Grid}, {1, 6, p.Grid}, {1, 5, p.Grid[1:]}} {
		assert.False(t, Verify(bad, mask))
	}
}
