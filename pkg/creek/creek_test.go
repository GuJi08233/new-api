package creek

import (
	"fmt"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenAndGeneratedBoards(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture struct {
		Boards []struct {
			Seed     uint32  `json:"seed"`
			Puzzle   Puzzle  `json:"puzzle"`
			Solution [][]int `json:"solution"`
		} `json:"boards"`
		Checksums []uint32 `json:"checksums"`
	}
	require.NoError(t, common.Unmarshal(data, &fixture))
	require.Len(t, fixture.Boards, 12)
	require.Len(t, fixture.Checksums, 3)
	for _, board := range fixture.Boards {
		p, grid, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, p)
		assert.Equal(t, board.Solution, grid)
		assert.True(t, Verify(p, grid))
	}
	for level, n := range []int{5, 6, 7} {
		t.Run(fmt.Sprintf("%dx%d", n, n), func(t *testing.T) {
			var checksum uint32
			var elapsed time.Duration
			for seed := range 2000 {
				start := time.Now()
				p, grid, err := Generate(level+1, uint32(seed))
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.Equal(t, n, p.Size)
				require.True(t, Verify(p, grid), "seed %d", seed)
				visible, kinds, white := 0, 0, 0
				for _, row := range p.Clues {
					for _, k := range row {
						if k >= 0 {
							visible++
							kinds |= 1 << k
						}
						checksum = checksum*31 + uint32(k+1)
					}
				}
				for _, row := range grid {
					for _, cell := range row {
						white += 1 - cell
						checksum = checksum*31 + uint32(cell+1)
					}
				}
				require.Equal(t, 15, kinds&15, "seed %d", seed)
				require.True(t, white*100 >= n*n*45 && white*100 <= n*n*65, "seed %d: %d white", seed, white)
				vertices := (n + 1) * (n + 1)
				require.True(t, visible*100 >= vertices*45 && visible*100 <= vertices*60, "seed %d: %d clues", seed, visible)
			}
			// The JS suite folds the same 2,000 clue and witness pairs in order.
			assert.Equal(t, fixture.Checksums[level], checksum)
			t.Logf("mean generation time across 2,000 seeds: %s", elapsed/2000)
		})
	}
}

func BenchmarkGenerate(b *testing.B) {
	for _, level := range Levels {
		b.Run(fmt.Sprintf("%dx%d", level.Size, level.Size), func(b *testing.B) {
			var seed uint32
			for b.Loop() {
				_, _, _ = Generate(level.Level, seed)
				seed++
			}
		})
	}
}

func TestVerifyPublicRules(t *testing.T) {
	for _, tc := range []struct {
		name      string
		vr, vc, k int
		stones    []int // 10*row + column
		want      bool
	}{
		{"zero allows all white", 0, 0, 0, nil, true},
		{"zero excludes stone", 0, 0, 0, []int{0}, false},
		{"bottom right corner", 5, 5, 1, []int{44}, true},
		{"edge sees two", 0, 2, 2, []int{1, 2}, true},
		{"outside edge pair", 0, 2, 2, []int{1, 12}, false},
		{"solid square allowed", 2, 2, 4, []int{11, 12, 21, 22}, true},
		{"extra stone", 2, 2, 3, []int{11, 12, 21, 22}, false},
		{"diagonal water cannot cross", 0, 0, 0, []int{1, 10}, false},
		{"no row wrapping", 0, 0, 0, []int{2, 12, 22, 32, 42}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := Puzzle{Level: 1, Size: 5, Clues: square(6)}
			for _, row := range p.Clues {
				for i := range row {
					row[i] = -1
				}
			}
			p.Clues[tc.vr][tc.vc] = tc.k
			grid := square(5)
			for _, i := range tc.stones {
				grid[i/10][i%10] = 1
			}
			assert.Equal(t, tc.want, Verify(p, grid))
		})
	}
	p := Puzzle{Level: 1, Size: 5, Clues: square(6)}
	for _, row := range p.Clues {
		for i := range row {
			row[i] = -1
		}
	}
	p.Clues[0][0] = 1
	grid := square(5)
	for _, row := range grid {
		for i := range row {
			row[i] = 1
		}
	}
	assert.False(t, Verify(p, grid))
	grid[4][4] = 0
	assert.True(t, Verify(p, grid))
}

func TestVerifyAlternateAndMalformedBoards(t *testing.T) {
	for _, level := range []int{0, 4} {
		_, _, err := Generate(level, 0)
		assert.ErrorIs(t, err, ErrLevel)
	}
	p, grid, err := Generate(2, 0)
	require.NoError(t, err)
	other := slices.Clone(grid)
	other[3] = slices.Clone(grid[3])
	other[3][4] ^= 1
	require.NotEqual(t, grid, other)
	assert.True(t, Verify(p, grid))
	assert.True(t, Verify(p, other))
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, grid[:5]))
	bad := slices.Clone(grid)
	bad[0] = bad[0][:5]
	assert.False(t, Verify(p, bad))
	for _, k := range []int{-1, 2, 99} {
		other[3][4] = k
		assert.False(t, Verify(p, other))
	}
	assert.False(t, Verify(Puzzle{Size: 6, Level: 1, Clues: p.Clues}, grid))
	assert.False(t, Verify(Puzzle{Size: 6, Level: 2, Clues: p.Clues[:6]}, grid))
	for _, v := range [][3]int{{0, 0, 2}, {1, 0, 3}, {1, 1, 5}, {1, 1, -2}} {
		old := p.Clues[v[0]][v[1]]
		p.Clues[v[0]][v[1]] = v[2]
		assert.False(t, p.Valid())
		p.Clues[v[0]][v[1]] = old
	}
	p.Clues[1] = nil
	assert.False(t, Verify(p, grid))
}
