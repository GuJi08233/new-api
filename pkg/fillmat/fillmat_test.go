/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package fillmat

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenBoards(t *testing.T) {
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
	require.Len(t, golden.Boards, 15)
	require.Len(t, golden.Sums, 3)
	require.Equal(t, []uint32{0, 2147483136, 2147483648, 4294966784}, golden.Ranges)
	for _, fixture := range golden.Boards {
		p, g, err := Generate(fixture.Puzzle.Level, fixture.Seed)
		require.NoError(t, err)
		assert.Equal(t, fixture.Puzzle, p)
		assert.Equal(t, fixture.Solution, g)
	}
	for level := 1; level <= 3; level++ {
		sum := sha256.New()
		var elapsed time.Duration
		different := map[string]bool{}
		for _, base := range golden.Ranges {
			for offset := range uint32(512) {
				seed := base + offset
				start := time.Now()
				p, grid, err := Generate(level, seed)
				ok := Verify(p, grid)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.True(t, ok, "level %d seed %d", level, seed)
				require.Equal(t, 4+level, p.Size)
				require.Equal(t, level, p.Level)
				var digits, blanks int
				for _, row := range p.Clues {
					for _, d := range row {
						if d == 0 {
							blanks++
						} else {
							digits |= 1 << d
						}
					}
				}
				require.Equal(t, 0b11110, digits)
				require.Equal(t, []int{12, 20, 30}[level-1], blanks)
				pair, err := common.Marshal([]any{p, grid})
				require.NoError(t, err)
				sum.Write(pair)
				different[string(pair)] = true
			}
		}
		assert.Greater(t, len(different), 2000)
		assert.Equal(t, golden.Sums[level-1], hex.EncodeToString(sum.Sum(nil)))
		t.Logf("level %d generation + verification mean over 2048 seeds: %v", level, elapsed/2048)
		assert.LessOrEqual(t, elapsed/2048, 5*time.Millisecond)
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 42)
		assert.ErrorIs(t, err, ErrLevel)
	}
}

func board5(rows ...string) [][]int {
	grid := make([][]int, len(rows))
	for r, row := range rows {
		for _, d := range row {
			grid[r] = append(grid[r], int(d-'0'))
		}
	}
	return grid
}

func TestVerifyAnyTiling(t *testing.T) {

	for _, tc := range []struct {
		name string
		clue int
		grid [][]int
		want bool
	}{
		{"solid squares, strips and diagonal ones", 2, board5("44122", "44214", "21234", "24434", "14434"), true},
		{"transposed solution", 2, board5("44221", "44144", "12244", "21333", "24444"), true},
		{"three cells but L shaped", 2, board5("33122", "31214", "44234", "44134", "12234"), false},
		{"four cells but L shaped", 3, board5("44412", "41342", "22341", "44342", "44142"), false},
		{"two singletons sharing a side", 2, board5("11221", "22132", "13232", "23231", "23122"), false},
		{"valid tiling changes clue", 2, board5("22122", "13331", "22122", "13331", "22122"), false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := Puzzle{1, 5, board5("00000", "00000", "00000", "00000", "00000")}
			p.Clues[2][2] = tc.clue
			assert.Equal(t, tc.want, Verify(p, tc.grid))
		})
	}
}

func TestMalformedBoards(t *testing.T) {
	p, grid, err := Generate(1, 42)
	require.NoError(t, err)
	for _, bad := range []Puzzle{
		{}, {0, 5, p.Clues}, {2, 5, p.Clues}, {1, 6, p.Clues}, {1, 5, p.Clues[:4]},
		{1, 5, board5("00000", "00000", "00000", "00000", "00000")},
		{1, 5, grid},
	} {
		assert.False(t, Verify(bad, grid))
	}
	for _, d := range []int{-1, 5, 1 << 30} {
		p.Clues[0][0] = d
		assert.False(t, p.Valid())
	}
	p.Clues[0][0] = 0
	require.True(t, Verify(p, grid))
	for _, d := range []int{-1, 0, 5, 1 << 30} {
		grid[0][0] = d
		assert.False(t, Verify(p, grid))
	}
	assert.False(t, Verify(p, grid[:4]))
	grid[4] = nil
	assert.False(t, Verify(p, grid))
	p.Clues[4] = nil
	assert.False(t, p.Valid())
}

func BenchmarkGenerateVerify(b *testing.B) {
	for i := 0; b.Loop(); i++ {
		p, g, err := Generate(i%3+1, uint32(i))
		if err != nil || !Verify(p, g) {
			b.Fatal(i, err)
		}
	}
}
