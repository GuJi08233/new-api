package magnets

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGolden(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var vectors struct {
		Boards []struct {
			Seed     uint32  `json:"seed"`
			Puzzle   Puzzle  `json:"puzzle"`
			Solution [][]int `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &vectors))
	seeds := map[int][]uint32{}
	for _, b := range vectors.Boards {
		p, grid, err := Generate(b.Puzzle.Level, b.Seed)
		require.NoError(t, err)
		require.Equal(t, b.Puzzle, p)
		require.Equal(t, b.Solution, grid)
		assert.True(t, Verify(p, grid))
		seeds[p.Level] = append(seeds[p.Level], b.Seed)
	}
	for d := 1; d <= 3; d++ {
		assert.ElementsMatch(t, []uint32{0, 42, 0x80000000, 0xffffffff}, seeds[d])
	}
}

func TestGeneration(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 42)
		require.ErrorIs(t, err, ErrLevel)
	}
	for i, size := range [][2]int{{4, 6}, {6, 6}, {6, 8}} {
		rows, cols := size[0], size[1]
		for _, seed := range []uint32{0, 1, 7, 42, 100, 12345, 0x7fffffff, 0x80000000, 0x80000001, 0xfffffffe, 0xffffffff} {
			p, grid, err := Generate(i+1, seed)
			require.NoError(t, err)
			require.Equal(t, i+1, p.Level)
			require.Equal(t, rows, p.Rows)
			require.Equal(t, cols, p.Cols)
			require.True(t, Verify(p, grid), "level %d seed %d", i+1, seed)
			covered := map[int]bool{}
			active := 0
			for _, pair := range p.Dominoes {
				require.Len(t, pair, 2)
				a, b := pair[0], pair[1]
				require.True(t, b == a+cols || (b == a+1 && a/cols == b/cols))
				covered[a], covered[b] = true, true
				require.Equal(t, 0, grid[a/cols][a%cols]+grid[b/cols][b%cols])
				if grid[a/cols][a%cols] != 0 {
					active++
				}
			}
			require.Len(t, covered, rows*cols)
			require.Len(t, p.Dominoes, rows*cols/2)
			assert.GreaterOrEqual(t, active*100, 45*len(p.Dominoes))
			assert.LessOrEqual(t, active*100, 70*len(p.Dominoes))
			hidden := 0
			for _, axis := range [][2][]int{{p.RowPos, p.RowNeg}, {p.ColPos, p.ColNeg}} {
				for j, pos := range axis[0] {
					neg := axis[1][j]
					require.True(t, pos >= 0 || neg >= 0)
					if pos == -1 || neg == -1 {
						hidden++
					}
				}
			}
			assert.Equal(t, []int{0, 4, 7}[i], hidden)
		}
	}
}

func TestBroadGenerationQuality(t *testing.T) {
	for level := 1; level <= 3; level++ {
		uniqueTilings := make(map[string]struct{})
		for seed := uint32(0); seed < 1000; seed++ {
			p, grid, err := Generate(level, seed)
			require.NoError(t, err)
			require.True(t, Verify(p, grid), "level %d seed %d", level, seed)
			allZero := true
			for _, row := range grid {
				for _, pole := range row {
					allZero = allZero && pole == 0
				}
			}
			assert.False(t, allZero, "level %d seed %d generated an empty solution", level, seed)
			visible := 0
			for _, clues := range [][2][]int{{p.RowPos, p.RowNeg}, {p.ColPos, p.ColNeg}} {
				for _, side := range clues {
					for _, clue := range side {
						if clue >= 0 {
							visible++
						}
					}
				}
			}
			assert.Greater(t, visible, 0, "level %d seed %d hid every clue", level, seed)
			encoded, err := common.Marshal(p.Dominoes)
			require.NoError(t, err)
			uniqueTilings[string(encoded)] = struct{}{}
		}
		assert.Greater(t, len(uniqueTilings), 100, "level %d has a low-entropy tiling stream", level)
	}
}

func TestVerifyConstraints(t *testing.T) {
	p := Puzzle{
		Level: 1, Rows: 4, Cols: 6,
		RowPos: []int{3, 3, 3, 3}, RowNeg: []int{3, 3, 3, 3},
		ColPos: []int{2, 2, 2, 2, 2, 2}, ColNeg: []int{2, 2, 2, 2, 2, 2},
	}
	for i := 0; i < 24; i += 2 {
		p.Dominoes = append(p.Dominoes, []int{i, i + 1})
	}
	a, b := []int{1, -1, 1, -1, 1, -1}, []int{-1, 1, -1, 1, -1, 1}
	require.True(t, Verify(p, [][]int{a, b, a, b}))
	require.True(t, Verify(p, [][]int{b, a, b, a}))
	// Both boards still match every count and every domino.
	assert.False(t, Verify(p, [][]int{a, a, b, b}))
	x, y := []int{-1, 1, 1, -1, 1, -1}, []int{1, -1, -1, 1, -1, 1}
	assert.False(t, Verify(p, [][]int{x, y, x, y}))
	for _, clues := range [][]int{p.RowPos, p.RowNeg, p.ColPos, p.ColNeg} {
		clues[0]--
		assert.False(t, Verify(p, [][]int{a, b, a, b}))
		clues[0] = -1
		assert.True(t, Verify(p, [][]int{a, b, a, b}))
	}
	// Keep only the final row's + count. A lone pole must still fail.
	for _, clues := range [][]int{p.RowPos, p.RowNeg, p.ColPos, p.ColNeg} {
		for j := range clues {
			clues[j] = -1
		}
	}
	p.RowPos[3] = 0
	z := make([]int, 6)
	assert.True(t, Verify(p, [][]int{{1, -1, 0, 0, 0, 0}, z, z, z}))
	for _, row := range [][]int{nil, {}, {1, -1}, {1, -1, 0, 0, 0, 0, 0}, {1, 0, 0, 0, 0, 0}, {0, -1, 0, 0, 0, 0}, {2, -2, 0, 0, 0, 0}, {-1, -1, 0, 0, 0, 0}} {
		assert.False(t, Verify(p, [][]int{row, z, z, z}))
	}
	assert.False(t, Verify(p, [][]int{z, z, z}))
}

func TestRejectCorruptPuzzle(t *testing.T) {
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	for _, pair := range [][]int{nil, {0}, {0, 1, 2}, {-1, 0}, {0, 24}, {1, 1}, {0, 2}, {0, 7}, p.Dominoes[1]} {
		bad := p
		bad.Dominoes = slices.Clone(p.Dominoes)
		bad.Dominoes[0] = pair
		assert.False(t, Verify(bad, grid))
	}
	// Consecutive indices cannot wrap to a new row.
	p.Dominoes = [][]int{{5, 6}, {11, 12}, {0, 1}, {3, 4}, {2, 8}, {9, 10}, {7, 13}, {14, 15}, {16, 17}, {18, 19}, {20, 21}, {22, 23}}
	assert.False(t, p.Valid())
	for _, clues := range [][]int{nil, {0, 0, 0}, {-2, 0, 0, 0}, {4, 0, 0, 0}} {
		bad, _, err := Generate(1, 0)
		require.NoError(t, err)
		bad.RowNeg = clues
		assert.False(t, bad.Valid())
	}
}

func BenchmarkGenerateChallenge(b *testing.B) {
	for b.Loop() {
		_, _, err := Generate(3, 42)
		if err != nil {
			b.Fatal(err)
		}
	}
}
