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

package pentominous

import (
	"crypto/sha256"
	"encoding/hex"
	"math/bits"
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
			Seed     uint32 `json:"seed"`
			Puzzle   Puzzle `json:"puzzle"`
			Solution Walls  `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Len(t, golden.Boards, 15)
	require.Len(t, golden.Sums, 3)
	require.Equal(t, []uint32{0, 2147483136, 2147483648, 4294966784}, golden.Ranges)
	for _, tc := range golden.Boards {
		p, w, err := Generate(tc.Puzzle.Level, tc.Seed)
		require.NoError(t, err)
		assert.Equal(t, tc.Puzzle, p)
		assert.Equal(t, tc.Solution, w)
	}
	for level := 1; level <= 3; level++ {
		sum := sha256.New()
		var elapsed time.Duration
		different := map[string]bool{}
		for _, base := range golden.Ranges {
			for offset := range uint32(512) {
				seed := base + offset
				start := time.Now()
				p, w, err := Generate(level, seed)
				ok := Verify(p, w)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.True(t, ok, "level %d seed %d", level, seed)
				require.Equal(t, level, p.Level)
				require.Equal(t, 5, p.Rows)
				require.Equal(t, 4+level, p.Cols)
				pair, err := common.Marshal([]any{p, w})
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
}

// Construct constraints from the public clues alone and search for a
// second completion, independent of the generator's chosen placements.
func TestGeneratedCluesDeterminePartition(t *testing.T) {
	for level, b := range boards {
		for _, seed := range []uint32{0, 1, 42, 12345, 0x80000000, 0xffffffff} {
			p, _, err := Generate(level+1, seed)
			require.NoError(t, err)
			solver := search{board: &b}
			count := 0
			for r, row := range p.Clues {
				for c, clue := range row {
					if clue == "" {
						continue
					}
					count++
					for k := range letters {
						if letters[k:k+1] != clue {
							solver.forbidden[k] |= 1 << (r*p.Cols + c)
						}
					}
				}
			}
			require.GreaterOrEqual(t, count, 5)
			require.Less(t, count, p.Rows*p.Cols/2)
			require.True(t, solver.fill(b.all, 0))
			alternative := search{board: &b, forbidden: solver.forbidden, exclude: &solver.placed}
			assert.False(t, alternative.fill(b.all, 0))
		}
	}
}

func TestFreePentominoes(t *testing.T) {
	// Independent examples use different rotations and reflections.
	cases := map[string]shape{
		"F": {1, 5, 6, 7, 12}, "I": {0, 5, 10, 15, 20}, "L": {0, 1, 2, 3, 8},
		"N": {1, 2, 3, 5, 6}, "P": {0, 1, 2, 6, 7}, "T": {0, 5, 6, 7, 10},
		"U": {0, 1, 5, 10, 11}, "V": {0, 1, 2, 7, 12}, "W": {0, 1, 6, 7, 12},
		"X": {1, 5, 6, 7, 11}, "Y": {0, 1, 2, 3, 7}, "Z": {0, 5, 6, 7, 12},
	}
	// Enumerate all connected five-cell masks in a 5x5 box.
	fixed := map[shape]bool{}
	for mask := uint32(31); mask < 1<<25; {
		var s shape
		m := mask
		for i := range s {
			s[i] = bits.TrailingZeros32(m)
			m &= m - 1
		}
		low := mask & -mask
		next := mask + low
		mask = next | ((next^mask)>>2)/low
		if s[0] >= 5 {
			continue
		}
		joined := map[int]bool{s[0]: true}
		for range 4 {
			for _, v := range s {
				if joined[v-5] || joined[v+5] || v%5 > 0 && joined[v-1] || v%5 < 4 && joined[v+1] {
					joined[v] = true
				}
			}
		}
		if len(joined) == 5 {
			fixed[normalized(s, 5)] = true
		}
	}
	require.Len(t, fixed, 63)
	for s := range fixed {
		assert.Contains(t, cases, names[s], s)
	}
	for letter, s := range cases {
		assert.Equal(t, letter, names[s])
	}
}

func TestVerifyAlternativePartitions(t *testing.T) {
	p := Puzzle{1, 5, 5, make([][]string, 5)}
	for r := range p.Clues {
		p.Clues[r] = make([]string, 5)
	}
	p.Clues[4][0] = "I"
	_, a, err := Generate(1, 0)
	require.NoError(t, err)
	_, b, err := Generate(1, 1)
	require.NoError(t, err)
	require.NotEqual(t, a, b)
	assert.True(t, Verify(p, a))
	assert.True(t, Verify(p, b))
	p.Clues[0][2] = "N"
	assert.True(t, Verify(p, a))
	assert.False(t, Verify(p, b))
	p.Clues[0][2] = ""
	a.HWalls[2][1] = 1
	assert.False(t, Verify(p, a), "wall inside a P")
	for _, row := range b.HWalls {
		for c := range row {
			row[c] = 1
		}
	}
	for _, row := range b.VWalls {
		clear(row)
	}
	assert.False(t, Verify(p, b), "five adjacent I pieces")
}

func TestMalformedBoards(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		assert.ErrorIs(t, err, ErrLevel)
	}
	p, w, err := Generate(3, 42)
	require.NoError(t, err)
	for _, bad := range []Puzzle{{}, {2, 5, 7, p.Clues}, {3, 7, 5, p.Clues}, {3, 5, 7, p.Clues[:4]}} {
		assert.False(t, Verify(bad, w))
	}
	for _, clue := range []string{"Q", "i", "FI", " ", "Ｘ"} {
		p.Clues[0][0] = clue
		assert.False(t, p.Valid())
	}
	p.Clues[0][0] = ""
	for _, bad := range []Walls{{}, {w.HWalls[:3], w.VWalls}, {w.VWalls, w.HWalls}} {
		assert.False(t, Verify(p, bad))
	}
	for _, n := range []int{-1, 2, 1 << 30} {
		w.HWalls[0][1] = n
		assert.False(t, Verify(p, w))
	}
	p.Clues[0] = nil
	assert.False(t, p.Valid())
}

func BenchmarkGenerateVerify(b *testing.B) {
	for i := 0; b.Loop(); i++ {
		p, w, err := Generate(i%3+1, uint32(i))
		if err != nil || !Verify(p, w) {
			b.Fatal(i, err)
		}
	}
}
