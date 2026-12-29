// Copyright (C) 2025 QuantumNous
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU Affero General Public License for more details.

package sashigane

import (
	"crypto/sha256"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenBoard struct {
	Seed     uint32 `json:"seed"`
	Puzzle   Puzzle `json:"puzzle"`
	Solution Edges  `json:"solution"`
}
type fixture struct {
	Boards []goldenBoard `json:"boards"`
	SHA256 []string      `json:"sha256"`
}

func TestGolden(t *testing.T) {
	var got fixture
	const samples = 2048
	for i, n := range []int{6, 7, 8} {
		level := i + 1
		digest := sha256.New()
		var elapsed time.Duration
		covers := make(map[string]bool)
		for seed := uint32(0); seed < samples; seed++ {
			start := time.Now()
			p, e, err := Generate(level, seed)
			valid := Verify(p, e)
			elapsed += time.Since(start)
			require.NoError(t, err)
			require.Truef(t, valid, "level %d seed %d", level, seed)
			require.Equal(t, n, p.Size)
			var arrow, bare, number bool
			for _, q := range p.Clues {
				arrow = arrow || q.Type == "arrow"
				bare = bare || q.Type == "circle" && q.Number == 0
				number = number || q.Number > 0
			}
			require.True(t, arrow && bare && number)
			board := goldenBoard{seed, p, e}
			if seed < 8 {
				got.Boards = append(got.Boards, board)
			}
			wire, err := common.Marshal(board)
			require.NoError(t, err)
			digest.Write(wire)
			walls, err := common.Marshal(e)
			require.NoError(t, err)
			covers[string(walls)] = true
		}
		got.SHA256 = append(got.SHA256, fmt.Sprintf("%x", digest.Sum(nil)))
		t.Logf("%dx%d: %d seeds, %d distinct tilings, mean generation + verification %s", n, n, samples, len(covers), elapsed/samples)
		assert.Greater(t, len(covers), samples*9/10)
		assert.LessOrEqual(t, elapsed, samples*5*time.Millisecond)
	}
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var want fixture
	require.NoError(t, common.Unmarshal(raw, &want))
	assert.Equal(t, want.SHA256, got.SHA256)
	require.Len(t, want.Boards, len(got.Boards))
	for i, board := range want.Boards {
		assert.Equal(t, board, got.Boards[i])
	}
}

func walls(rows ...string) Edges {
	n := len(rows)
	e := Edges{HEdges: make([][]int, n-1), VEdges: make([][]int, n)}
	for r, row := range rows {
		if r < n-1 {
			e.HEdges[r] = make([]int, n)
		}
		e.VEdges[r] = make([]int, n-1)
		for c := range row {
			if r < n-1 && row[c] != rows[r+1][c] {
				e.HEdges[r][c] = 1
			}
			if c < n-1 && row[c] != row[c+1] {
				e.VEdges[r][c] = 1
			}
		}
	}
	return e
}

func TestVerify(t *testing.T) {
	p := Puzzle{Level: 1, Size: 6, Clues: []Clue{{0, 0, "circle", 4, ""}, {0, 1, "arrow", 0, "L"}, {0, 2, "arrow", 0, "L"}, {1, 0, "arrow", 0, "U"}, {1, 3, "circle", 0, ""}}}
	// The bottom 2x4 block can be flipped while the clues stay fixed.
	a := walls("aaabcc", "abbbcd", "eeefdd", "efffgg", "hhhjig", "hjjjii")
	b := walls("aaabcc", "abbbcd", "eeefdd", "efffgg", "hjjjig", "hhhjii")
	require.True(t, Verify(p, a))
	require.True(t, Verify(p, b))
	for _, q := range []Clue{{0, 0, "circle", 3, ""}, {0, 1, "circle", 0, ""}, {0, 0, "arrow", 0, "R"}, {0, 1, "arrow", 0, "R"}, {0, 2, "arrow", 0, "D"}, {1, 0, "arrow", 0, "D"}} {
		p.Clues = []Clue{q}
		require.True(t, p.Valid())
		assert.False(t, Verify(p, a), q)
	}
	p.Clues = nil
	for _, bad := range []Edges{
		{}, {a.HEdges[:4], a.VEdges}, {a.HEdges, a.VEdges[:5]},
		walls("aaabcc", "abbbcd", "eeefdd", "efffgg", "iiijhh", "iiijjj"),
		walls("aaabcc", "abbbcd", "eeefdd", "efffgg", "iiijhh", "kijjjj"),
		walls("aaabcc", "abbbcd", "eeefdd", "efffgg", "iiiihh", "jjjjjj"),
		walls("aaabcc", "abbbcd", "eeefdd", "efffgg", "iijjhh", "ijjjjj"),
	} {
		assert.False(t, Verify(p, bad))
	}
	a.HEdges[0][0] = 1
	assert.False(t, Verify(p, a))
	a.HEdges[0][0] = -1
	assert.False(t, Verify(p, a))
	b.VEdges[0][2] = 2
	assert.False(t, Verify(p, b))
}

func TestClueDomain(t *testing.T) {
	_, _, err := Generate(4, 1)
	require.ErrorIs(t, err, ErrLevel)
	for _, clues := range [][]Clue{
		{{0, 0, "circle", 0, ""}, {0, 0, "arrow", 0, "D"}},
		{{0, 0, "arrow", 0, "U"}}, {{0, 1, "arrow", 3, "D"}}, {{0, 0, "circle", 0, "R"}},
		{{-1, 0, "circle", 0, ""}}, {{0, 6, "circle", 0, ""}}, {{0, 0, "circle", 2, ""}}, {{3, 3, "circle", 8, ""}}, {{1, 1, "other", 0, ""}},
	} {
		assert.False(t, (Puzzle{1, 6, clues}).Valid())
	}
}

// In a 2×4 rectangle each L uses both rows. Its vertical arm consumes
// an entire column, so the two bends must be in opposite outer corners.
// This gives exactly two covers among all 2^10 internal wall patterns.
func TestVerifyAllTwoByFourPartitions(t *testing.T) {
	p := Puzzle{Level: 1, Size: 6}
	e := walls("aaabcc", "abbbcd", "eeefdd", "efffgg", "hhhhig", "hhhhii")
	for mask := range 1 << 10 {
		for c := range 4 {
			e.HEdges[4][c] = mask >> c & 1
		}
		for c := range 3 {
			e.VEdges[4][c] = mask >> (4 + c) & 1
			e.VEdges[5][c] = mask >> (7 + c) & 1
		}
		// Only the two middle horizontal edges and opposite outside
		// vertical edges separate the Ls. Any extra wall is invalid.
		want := mask == 0b001_100_0110 || mask == 0b100_001_0110
		require.Equalf(t, want, Verify(p, e), "walls %010b", mask)
	}
}
