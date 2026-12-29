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
package hotaru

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
			Seed     uint32 `json:"seed"`
			Puzzle   Puzzle `json:"puzzle"`
			Solution Edges  `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Len(t, golden.Boards, 15)
	for _, b := range golden.Boards {
		p, e, err := Generate(b.Puzzle.Level, b.Seed)
		require.NoError(t, err)
		assert.Equal(t, b.Puzzle, p)
		assert.Equal(t, b.Solution, e)
	}
	require.Len(t, golden.Sums, 3)
	require.Equal(t, []uint32{0, 2147483136, 4294966272}, golden.Ranges)
	for level := 1; level <= 3; level++ {
		sum := sha256.New()
		var elapsed time.Duration
		for _, base := range golden.Ranges {
			for offset := range uint32(1024) {
				seed := base + offset
				start := time.Now()
				p, e, err := Generate(level, seed)
				valid := Verify(p, e)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.True(t, valid, "level %d seed %d", level, seed)
				require.Equal(t, level+5, p.Size)
				var classes [4]bool
				for _, c := range p.Clues {
					classes[min(c.Turns, 3)] = true
				}
				require.Equal(t, [4]bool{true, true, true, true}, classes)
				// In a connected network, edges == occupied cells iff there
				// is one cycle. A shared beam would give a tree instead.
				occupied := make(map[int]bool)
				for axis, m := range [][][]int{e.HEdges, e.VEdges} {
					for r, row := range m {
						for col, x := range row {
							if x == 1 {
								v := r*p.Size + col
								occupied[v] = true
								occupied[v+1+axis*(p.Size-1)] = true
							}
						}
					}
				}
				require.Equal(t, len(occupied), e.Length())
				pair, err := common.Marshal([]any{p, e})
				require.NoError(t, err)
				sum.Write(pair)
			}
		}
		avg := elapsed / time.Duration(len(golden.Ranges)*1024)
		t.Logf("level %d, generate + verify: %v per puzzle", level, avg)
		assert.LessOrEqual(t, avg, 5*time.Millisecond)
		assert.Equal(t, golden.Sums[level-1], hex.EncodeToString(sum.Sum(nil)))
	}
	for _, bad := range []int{-1, 0, 4} {
		_, _, err := Generate(bad, 1)
		require.ErrorIs(t, err, ErrLevel)
	}
}

func BenchmarkGenerateAndVerify(b *testing.B) {
	for i := 0; i < b.N; i++ {
		p, e, err := Generate(i%3+1, uint32(i))
		if err != nil || !Verify(p, e) {
			b.Fatal("invalid generated puzzle", i)
		}
	}
}

// Each consecutive pair in a path is one adjacent pair of cells.
func drawn(paths ...[]int) Edges {
	e := Edges{matrix(6, 5), matrix(5, 6)}
	for _, path := range paths {
		for j := 1; j < len(path); j++ {
			e.connect(6, path[j-1], path[j])
		}
	}
	return e
}

func TestVerifyBeamRules(t *testing.T) {
	ab := []int{0, 1, 2, 3, 4}
	left := []int{24, 18, 12, 6, 7, 8, 9, 10, 4}
	right := []int{24, 18, 12, 13, 14, 15, 16, 10, 4}
	p := Puzzle{1, 6, []Clue{{0, 0, "R", 0}, {0, 4, "L", 0}, {4, 0, "U", 2}}}
	assert.True(t, Verify(p, drawn(ab, left)))
	assert.True(t, Verify(p, drawn(ab, right)))
	for _, tc := range []struct {
		name  string
		edges Edges
	}{
		{"no emission", drawn(ab)},
		{"dangling", drawn(ab, left[:6])},
		{"branch", drawn(ab, left, []int{8, 14})},
		{"cross", drawn(ab, left, []int{2, 8, 14})},
		{"stray", drawn(ab, left, []int{33, 34})},
		{"free cycle", drawn(ab, left, []int{27, 28, 34, 33, 27})},
		{"unclaimed path between lamps", drawn(ab, right, []int{0, 6, 12})},
		{"extra turns", drawn(ab, []int{24, 18, 12, 13, 14, 8, 9, 10, 4})},
	} {
		assert.False(t, Verify(p, tc.edges), tc.name)
	}
	p.Clues[2].Turns = 3
	assert.False(t, Verify(p, drawn(ab, left)))
	p.Clues[2] = Clue{4, 0, "R", 3}
	assert.False(t, Verify(p, drawn(ab, []int{24, 25, 31, 30, 24})), "self loop")
	p.Clues[2] = Clue{4, 0, "R", 0}
	p.Clues = append(p.Clues, Clue{4, 2, "L", 0})
	assert.False(t, Verify(p, drawn(ab, []int{24, 25, 26})), "split networks")
	assert.False(t, Verify(p, drawn(ab, []int{24, 25, 26}, []int{0, 6, 12, 18, 24})), "unclaimed connecting path")
	p.Clues = []Clue{{0, 0, "R", 1}, {1, 1, "U", 1}}
	assert.False(t, Verify(p, drawn([]int{0, 1, 7})), "shared bent path")
}

func TestVerifyMalformed(t *testing.T) {
	p, e, err := Generate(1, 17)
	require.NoError(t, err)
	for _, c := range []Clue{{-1, 1, "D", 0}, {0, 6, "L", 0}, {0, 0, "U", 0}, {0, 0, "X", 0}, {0, 0, "D", -1}, {0, 0, "D", 36}, p.Clues[1]} {
		p.Clues[0] = c
		assert.False(t, p.Valid())
	}
	for _, bad := range []Puzzle{{}, {1, 7, p.Clues}, {4, 0, nil}, {1, 6, nil}} {
		assert.False(t, Verify(bad, e))
	}
	p, e, err = Generate(1, 17)
	require.NoError(t, err)
	assert.False(t, Verify(p, Edges{e.HEdges[1:], e.VEdges}))
	e.VEdges[0][0] = 2
	assert.False(t, Verify(p, e))
	e.VEdges[0] = nil
	assert.False(t, Verify(p, e))
}
