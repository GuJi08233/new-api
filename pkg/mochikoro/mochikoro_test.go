package mochikoro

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

type example struct {
	Seed     uint32  `json:"seed"`
	Puzzle   Puzzle  `json:"puzzle"`
	Solution [][]int `json:"solution"`
}

func TestGolden(t *testing.T) {
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture struct {
		Boards []example
		SHA256 []string
	}
	require.NoError(t, common.Unmarshal(raw, &fixture))
	require.Len(t, fixture.SHA256, 3)
	require.Len(t, fixture.Boards, 24)
	for _, board := range fixture.Boards {
		p, grid, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, p)
		assert.Equal(t, board.Solution, grid)
		assert.True(t, Verify(p, grid))
	}
	for i, size := range []int{6, 8, 10} {
		digest := sha256.New()
		var duration time.Duration
		const samples = 2048
		for j := range samples {
			seed := uint32(j) * 0x9e3779b9
			start := time.Now()
			p, grid, err := Generate(i+1, seed)
			duration += time.Since(start)
			require.NoError(t, err)
			require.Equal(t, size, p.Size)
			require.True(t, Verify(p, grid), "level %d seed %d", i+1, seed)
			checkLayout(t, p, grid)
			wire, err := common.Marshal(example{seed, p, grid})
			require.NoError(t, err)
			digest.Write(wire)
		}
		assert.Equal(t, fixture.SHA256[i], fmt.Sprintf("%x", digest.Sum(nil)))
		t.Logf("level %d: %d valid boards, mean generation %v", i+1, samples, duration/samples)
		assert.LessOrEqual(t, duration/samples, 5*time.Millisecond)
	}
}

func BenchmarkGenerate(b *testing.B) {
	for level := 1; level <= 3; level++ {
		b.Run(fmt.Sprint(level), func(b *testing.B) {
			var seed uint32
			for b.Loop() {
				if _, _, err := Generate(level, seed); err != nil {
					b.Fatal(err)
				}
				seed++
			}
		})
	}
}

// Count rectangles by their top-left cells, independently of how they grew.
func checkLayout(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size
	white, islands, shown, bars, boxes := 0, 0, 0, 0, 0
	sizes := map[int]bool{}
	for r, row := range grid {
		for c, v := range row {
			if v != White {
				continue
			}
			white++
			if p.Clues[r][c] > 0 {
				shown++
				sizes[p.Clues[r][c]] = true
			}
			if r > 0 && grid[r-1][c] == White || c > 0 && row[c-1] == White {
				continue
			}
			islands++
			right := c+1 < n && row[c+1] == White
			down := r+1 < n && grid[r+1][c] == White
			if right && down {
				boxes++
			} else if right != down {
				bars++
			}
		}
	}
	require.GreaterOrEqual(t, white*100, 45*n*n)
	require.LessOrEqual(t, white*100, 65*n*n)
	require.GreaterOrEqual(t, islands, 5)
	require.Positive(t, bars)
	require.Positive(t, boxes)
	require.GreaterOrEqual(t, len(sizes), 2)
	require.GreaterOrEqual(t, shown*100, 65*islands)
	require.LessOrEqual(t, shown*100, 85*islands)
}

func TestVerifyPublicRules(t *testing.T) {
	p := Puzzle{Level: 1, Size: 6, Clues: square(6)}
	p.Clues[0][0] = 2
	horizontal, vertical, check := square(6), square(6), square(6)
	for r := range 6 {
		for c := range 6 {
			horizontal[r][c] = (r + c/2) % 2
			vertical[r][c] = (r/2 + c) % 2
			check[r][c] = (r + c) % 2
		}
	}
	assert.True(t, Verify(p, horizontal))
	assert.True(t, Verify(p, vertical))
	p.Clues[0][1] = 2
	assert.False(t, Verify(p, horizontal), "duplicate number on one rectangle")
	assert.False(t, Verify(p, vertical), "shaded clue")
	p.Clues[0][1] = 0
	for _, k := range []int{1, 3, 36} {
		p.Clues[0][0] = k
		assert.False(t, Verify(p, horizontal), "wrong area %d", k)
	}
	assert.True(t, Verify(p, square(6)), "one solid rectangle")
	p.Clues[0][0] = 0
	assert.True(t, Verify(p, check), "unnumbered islands")
	check[0][1] = White
	assert.False(t, Verify(p, check), "concave island")
	check[0][1] = Black
	check[1][1] = Black
	assert.False(t, Verify(p, check), "isolated corner with no black pool")
	check[0][0] = Black
	assert.False(t, Verify(p, check), "remaining islands are connected but a pool formed")
	for r := range 6 {
		for c := range 6 {
			check[r][c] = Black
		}
	}
	assert.False(t, Verify(p, check), "no white")
	hole := square(6)
	hole[3][3] = Black
	assert.False(t, Verify(p, hole), "hollow rectangle")
}

func TestGeneratedPuzzleAlternativeBridges(t *testing.T) {
	// The numbered singleton at (3,1) needs at least one unnumbered
	// diagonal neighbor on the left edge. Neither neighbor is mandatory.
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	for _, tc := range []struct {
		upper, lower int
		valid        bool
	}{
		{White, White, true},
		{Black, White, true},
		{White, Black, true},
		{Black, Black, false},
	} {
		grid[2][0], grid[4][0] = tc.upper, tc.lower
		assert.Equal(t, tc.valid, Verify(p, grid), "upper=%d lower=%d", tc.upper, tc.lower)
	}
}

func TestMalformed(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 1)
		require.ErrorIs(t, err, ErrLevel)
	}
	p := Puzzle{1, 6, square(6)}
	grid := square(6)
	require.True(t, Verify(p, grid))
	for _, bad := range []Puzzle{{}, {2, 6, p.Clues}, {1, 6, p.Clues[:5]}, {1, 6, append(p.Clues, nil)}} {
		assert.False(t, Verify(bad, grid))
	}
	for _, value := range []int{-1, 2, 3} {
		grid[2][0] = value
		assert.False(t, Verify(p, grid))
	}
	grid[2][0] = 0
	for _, value := range []int{-1, 37} {
		p.Clues[0][0] = value
		assert.False(t, p.Valid())
	}
	p.Clues[0][0] = 0
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, grid[:5]))
	grid[3] = nil
	assert.False(t, Verify(p, grid))
	p.Clues[2] = nil
	assert.False(t, p.Valid())
}
