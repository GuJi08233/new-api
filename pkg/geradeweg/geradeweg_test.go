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

package geradeweg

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
				require.Equal(t, 5+level, p.Size)
				require.GreaterOrEqual(t, len(p.Clues), p.Size+2)
				requireIndependentLoop(t, p, e)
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

// Independent oracle for generated boards. Flood the occupied cells and
// count consecutive horizontal and vertical edges directly in the matrices.
func requireIndependentLoop(t *testing.T, p Puzzle, e Edges) {
	t.Helper()
	n := p.Size
	queue := []int{p.Clues[0].Row*n + p.Clues[0].Col}
	seen := make([]bool, n*n)
	visited := 0
	for len(queue) > 0 {
		i := queue[0]
		queue = queue[1:]
		if seen[i] {
			continue
		}
		seen[i] = true
		visited++
		r, c := i/n, i%n
		before := len(queue)
		if c > 0 && e.HEdges[r][c-1] == 1 {
			queue = append(queue, i-1)
		}
		if c < n-1 && e.HEdges[r][c] == 1 {
			queue = append(queue, i+1)
		}
		if r > 0 && e.VEdges[r-1][c] == 1 {
			queue = append(queue, i-n)
		}
		if r < n-1 && e.VEdges[r][c] == 1 {
			queue = append(queue, i+n)
		}
		if len(queue)-before != 2 {
			t.Fatalf("cell (%d,%d) has degree %d", r, c, len(queue)-before)
		}
	}
	require.GreaterOrEqual(t, visited, 4)
	require.Equal(t, e.Length(), visited)
	straight, corner := false, false
	for _, clue := range p.Clues {
		r, c := clue.Row, clue.Col
		h, v := 0, 0
		for j := c - 1; j >= 0 && e.HEdges[r][j] == 1; j-- {
			h++
		}
		for j := c; j < n-1 && e.HEdges[r][j] == 1; j++ {
			h++
		}
		for j := r - 1; j >= 0 && e.VEdges[j][c] == 1; j-- {
			v++
		}
		for j := r; j < n-1 && e.VEdges[j][c] == 1; j++ {
			v++
		}
		if !seen[r*n+c] || max(h, v) != clue.Value || (min(h, v) != 0 && h != v) {
			t.Fatalf("clue %+v has horizontal length %d and vertical length %d", clue, h, v)
		}
		if h == v {
			corner = true
		} else {
			straight = true
		}
	}
	require.True(t, straight && corner)
}

func rectangle(height, width int) Edges {
	e := Edges{matrix(6, 5), matrix(5, 6)}
	for i := range width {
		e.HEdges[0][i], e.HEdges[height][i] = 1, 1
	}
	for i := range height {
		e.VEdges[i][0], e.VEdges[i][width] = 1, 1
	}
	return e
}

func TestVerifyLoopAxioms(t *testing.T) {
	p := Puzzle{Level: 1, Size: 6, Clues: []Clue{{0, 0, 4}, {0, 1, 4}, {3, 0, 4}}}
	square := rectangle(4, 4)
	alternate := rectangle(4, 4)
	alternate.HEdges[4][2], alternate.HEdges[5][2] = 0, 1
	alternate.VEdges[4][2], alternate.VEdges[4][3] = 1, 1
	assert.True(t, Verify(p, square))
	assert.True(t, Verify(p, alternate))
	open := rectangle(4, 4)
	open.HEdges[4][2] = 0
	fork := rectangle(4, 4)
	fork.VEdges[4][2] = 1
	split := rectangle(4, 4)
	split.HEdges[1][1], split.HEdges[2][1] = 1, 1
	split.VEdges[1][1], split.VEdges[1][2] = 1, 1
	for name, e := range map[string]Edges{"empty": {matrix(6, 5), matrix(5, 6)}, "open": open, "branch": fork, "two cycles": split} {
		assert.False(t, Verify(p, e), name)
	}
	for _, tc := range []struct {
		name string
		clue Clue
		e    Edges
		want bool
	}{
		{"minimum cycle", Clue{0, 0, 1}, rectangle(1, 1), true},
		{"two-edge run", Clue{0, 1, 2}, rectangle(1, 2), true},
		{"maximum length", Clue{0, 4, 5}, rectangle(5, 5), true},
		{"omitted", Clue{1, 1, 1}, square, false},
		{"part of straight", Clue{0, 1, 3}, square, false},
		{"vertical too short", Clue{0, 0, 4}, rectangle(3, 4), false},
		{"horizontal too short", Clue{0, 0, 4}, rectangle(4, 3), false},
		{"sum of arms", Clue{0, 0, 4}, rectangle(2, 2), false},
		{"zero", Clue{0, 0, 0}, square, false},
	} {
		p.Clues = []Clue{tc.clue}
		assert.Equal(t, tc.want, Verify(p, tc.e), tc.name)
	}
	p.Clues = []Clue{{0, 0, 6}}
	assert.False(t, p.Valid())
	p.Clues = []Clue{{0, 0, 4}, {0, 0, 4}}
	assert.False(t, Verify(p, square))
}

// The 2 at the top left forces the top and left sides of a 3x3 grid.
// The top-right and bottom-left cells must turn inward. The two remaining
// endpoints can meet only via the center or via the bottom right.
func TestVerifyAllThreeByThreeSubgraphs(t *testing.T) {
	p := Puzzle{Level: 1, Size: 6, Clues: []Clue{{0, 0, 2}, {0, 1, 2}}}
	want := rectangle(2, 2)
	notch := rectangle(2, 2)
	notch.HEdges[2][1], notch.VEdges[1][2] = 0, 0
	notch.HEdges[1][1], notch.VEdges[1][1] = 1, 1
	var accepted []Edges
	// Bits 0..5 encode horizontal edges and bits 6..11 their transposes.
	for mask := range 1 << 12 {
		e := Edges{matrix(6, 5), matrix(5, 6)}
		for i := range 6 {
			e.HEdges[i/2][i%2] = (mask >> i) & 1
			e.VEdges[i%2][i/2] = (mask >> (i + 6)) & 1
		}
		if Verify(p, e) {
			accepted = append(accepted, e)
		}
	}
	require.Len(t, accepted, 2)
	assert.ElementsMatch(t, []Edges{want, notch}, accepted)
}
