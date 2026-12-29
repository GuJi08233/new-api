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

package regionalyajilin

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
			Solution Answer `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	seeds := map[int][]uint32{}
	for _, fixture := range golden.Boards {
		level := fixture.Puzzle.Level
		seeds[level] = append(seeds[level], fixture.Seed)
		p, e, err := Generate(level, fixture.Seed)
		require.NoError(t, err)
		assert.Equal(t, fixture.Puzzle, p)
		assert.Equal(t, fixture.Solution, e)
		require.True(t, Verify(p, e))
	}
	// Both implementations hash the exact JSON [puzzle,solution] stream.
	// Cover both sides of the signed boundary and the full uint32 endpoints.
	require.Len(t, golden.Sums, 3)
	require.Len(t, golden.Ranges, 4)
	for level := 1; level <= 3; level++ {
		assert.ElementsMatch(t, []uint32{0, 17, 42, 2147483648, 4294967295}, seeds[level])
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
				require.Equal(t, 4+level, p.Size)
				requireNontrivialBoard(t, p, e)
				pair, err := common.Marshal([]any{p, e})
				require.NoError(t, err)
				sum.Write(pair)
			}
		}
		assert.LessOrEqual(t, elapsed/4096, 5*time.Millisecond)
		t.Logf("level %d: %v per board over 4096 seeds", level, elapsed/4096)
		assert.Equal(t, golden.Sums[level-1], hex.EncodeToString(sum.Sum(nil)), "level %d", level)
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
}

func requireNontrivialBoard(t *testing.T, p Puzzle, a Answer) {
	t.Helper()
	require.Contains(t, p.RegionClues, -1)
	require.Contains(t, p.RegionClues, 0)
	positive := false
	for _, clue := range p.RegionClues {
		positive = positive || clue > 0
	}
	require.True(t, positive)
	bends := 0
	for r, row := range a.Shaded {
		for c := range row {
			h := c > 0 && a.HEdges[r][c-1] == 1 || c+1 < p.Size && a.HEdges[r][c] == 1
			v := r > 0 && a.VEdges[r-1][c] == 1 || r+1 < p.Size && a.VEdges[r][c] == 1
			if h && v {
				bends++
			}
		}
	}
	require.Greater(t, bends, 4)
}

func TestMultipleSolutionsAndPublicConstraints(t *testing.T) {
	p := Puzzle{Level: 1, Size: 5, Regions: matrix(5, 5), RegionClues: []int{3}}
	_, a, err := Generate(1, 0)
	require.NoError(t, err)
	_, b, err := Generate(1, 17)
	require.NoError(t, err)
	require.NotEqual(t, a.Shaded, b.Shaded)
	require.True(t, Verify(p, a))
	require.True(t, Verify(p, b))
	p.RegionClues[0] = -1
	require.True(t, Verify(p, b))
	p.RegionClues[0] = 0
	assert.False(t, Verify(p, a))
	p.RegionClues[0] = 4
	assert.False(t, Verify(p, a))
	p.RegionClues[0] = -1
	b.Shaded[0][0] = 0
	assert.False(t, Verify(p, b), "unvisited white cell")
	a.Shaded[0][0] = 1
	assert.False(t, Verify(p, a), "a shaded cell has degree two")
}

func TestDisconnectedLoopsAndAdjacentHoles(t *testing.T) {
	p := Puzzle{Level: 2, Size: 6, Regions: matrix(6, 6), RegionClues: []int{-1}}
	a := Answer{Shaded: matrix(6, 6), HEdges: matrix(6, 5), VEdges: matrix(5, 6)}
	// Cover the whole board with a perimeter and two nested cycles.
	for i := range 3 {
		last := 5 - i
		for j := i; j < last; j++ {
			a.HEdges[i][j], a.HEdges[last][j] = 1, 1
			a.VEdges[j][i], a.VEdges[j][last] = 1, 1
		}
	}
	assert.False(t, Verify(p, a))
	// Join the cycles by swapping pairs of parallel edges.
	for i := range 2 {
		a.HEdges[i][i+1], a.HEdges[i+1][i+1] = 0, 0
		a.VEdges[i][i+1], a.VEdges[i][i+2] = 1, 1
	}
	require.True(t, Verify(p, a))
	// Replace the four-cell detour through the central square by its top
	// edge. The two adjacent holes are the only remaining violation.
	a.VEdges[2][2], a.VEdges[2][3] = 0, 0
	a.HEdges[3][2], a.HEdges[2][2] = 0, 1
	a.Shaded[3][2], a.Shaded[3][3] = 1, 1
	assert.False(t, Verify(p, a))
}

func TestMalformedBoardsAndAnswers(t *testing.T) {
	for _, tc := range []struct {
		name   string
		damage func(*Puzzle, *Answer)
	}{
		{"level", func(p *Puzzle, a *Answer) { p.Level = 2 }},
		{"size", func(p *Puzzle, a *Answer) { p.Size = 0 }},
		{"missing region", func(p *Puzzle, a *Answer) { p.RegionClues = append(p.RegionClues, -1) }},
		{"split region", func(p *Puzzle, a *Answer) { p.Regions[0][0], p.Regions[4][4] = 1, 1; p.RegionClues = []int{-1, -1} }},
		{"ragged", func(p *Puzzle, a *Answer) { p.Regions[0] = nil }},
		{"unknown id", func(p *Puzzle, a *Answer) { p.Regions[0][0] = 1 }},
		{"negative id", func(p *Puzzle, a *Answer) { p.Regions[0][0] = -1 }},
		{"invalid clue", func(p *Puzzle, a *Answer) { p.RegionClues[0] = -2 }},
		{"oversized clue", func(p *Puzzle, a *Answer) { p.RegionClues[0] = 26 }},
		{"no shading", func(p *Puzzle, a *Answer) { a.Shaded = nil }},
		{"missing edge", func(p *Puzzle, a *Answer) { a.HEdges[0] = nil }},
		{"open", func(p *Puzzle, a *Answer) { a.VEdges[0][0] ^= 1 }},
		{"vertical", func(p *Puzzle, a *Answer) { a.VEdges[0][1] = -1 }},
		{"horizontal", func(p *Puzzle, a *Answer) { a.HEdges[0][0] = 2 }},
		{"shaded", func(p *Puzzle, a *Answer) { a.Shaded[0][0] = 2 }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := Puzzle{Level: 1, Size: 5, Regions: matrix(5, 5), RegionClues: []int{-1}}
			_, a, err := Generate(1, 0)
			require.NoError(t, err)
			require.True(t, Verify(p, a))
			tc.damage(&p, &a)
			assert.False(t, Verify(p, a))
		})
	}
}
func BenchmarkGenerateVerify(b *testing.B) {
	for i := 0; b.Loop(); i++ {
		p, g, err := Generate(i%3+1, uint32(i))
		if err != nil || !Verify(p, g) {
			b.Fatal(i, err)
		}
	}
}
