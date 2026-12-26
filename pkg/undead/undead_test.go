package undead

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
	for i, size := range []int{4, 5, 6} {
		digest := sha256.New()
		puzzles := make(map[string]struct{})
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
			puzzles[fmt.Sprint(p.Mirrors)] = struct{}{}
		}
		assert.Greater(t, len(puzzles), samples*3/4, "distinct public boards")
		assert.Equal(t, fixture.SHA256[i], fmt.Sprintf("%x", digest.Sum(nil)))
		t.Logf("level %d: %d valid boards, mean generation %v", i+1, samples, duration/samples)
		assert.LessOrEqual(t, duration/samples, 5*time.Millisecond)
	}
}

func checkLayout(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	var slopes [2]int
	var counts [4]int
	for r, row := range grid {
		for c, v := range row {
			if v < 0 {
				slopes[-1-v]++
			} else {
				counts[v]++
			}
			if v < 0 {
				require.Equal(t, v, p.Mirrors[r][c])
			}
		}
	}
	area := p.Size * p.Size
	mirrors := slopes[0] + slopes[1]
	require.Positive(t, min(slopes[0], slopes[1]))
	require.GreaterOrEqual(t, 100*mirrors, 28*area)
	require.LessOrEqual(t, 100*mirrors, 42*area)
	require.GreaterOrEqual(t, min(counts[Ghost], counts[Vampire], counts[Zombie]), 2)
	assert.Equal(t, Counts{counts[Ghost], counts[Vampire], counts[Zombie]}, p.Counts)
}

func TestRevisitedRoom(t *testing.T) {
	// Top 0 sees the corner zombie directly and again after three mirrors,
	// plus (0,1). From left 0 the direct vampire at (0,2) is also visible.
	p := Puzzle{Level: 1, Size: 4, Mirrors: [][]int{
		{0, 0, 0, M_BACK}, {M_BACK, 0, 0, M_SLASH}, {0, M_SLASH, 0, 0}, {M_BACK, 0, 0, 0},
	}, Counts: Counts{3, 4, 4}, Top: []int{3, 3, 4, 0}, Bottom: []int{0, 1, 4, 0},
		Left: []int{4, 4, 2, 0}, Right: []int{0, 2, 2, 2}}
	grid := [][]int{{3, 3, 2, -2}, {-2, 2, 2, -1}, {3, -1, 2, 1}, {-2, 1, 3, 1}}
	require.True(t, Verify(p, grid))
	for _, edge := range [][]int{p.Top, p.Bottom, p.Left, p.Right} {
		for i := range edge {
			edge[i] ^= 1
			assert.False(t, Verify(p, grid))
			edge[i] ^= 1
		}
	}
	// The vampire and ghost exchange places without changing totals.
	grid[0][2], grid[2][3] = 1, 2
	assert.False(t, Verify(p, grid))
}

func TestAlternateSolutions(t *testing.T) {
	p, grid, err := Generate(2, 0)
	require.NoError(t, err)
	require.True(t, Verify(p, grid))
	require.NotEqual(t, grid[2][0], grid[3][0])
	grid[2][0], grid[3][0] = grid[3][0], grid[2][0]
	require.True(t, Verify(p, grid))
	p.Counts.Ghost++
	p.Counts.Vampire--
	require.True(t, p.Valid())
	assert.False(t, Verify(p, grid))
}

func TestMalformed(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 7)
		require.ErrorIs(t, err, ErrLevel)
	}
	for _, corrupt := range []func(*Puzzle){
		func(p *Puzzle) { p.Level++ },
		func(p *Puzzle) { p.Size = 0 },
		func(p *Puzzle) { p.Mirrors = p.Mirrors[:3] },
		func(p *Puzzle) { p.Mirrors[0] = nil },
		func(p *Puzzle) { p.Mirrors[0][0] = -3 },
		func(p *Puzzle) { p.Mirrors[0][0] = Ghost },
		func(p *Puzzle) { p.Counts.Zombie-- },
		func(p *Puzzle) { p.Counts.Ghost = -1; p.Counts.Vampire += 4 },
		func(p *Puzzle) { p.Left = nil },
		func(p *Puzzle) { p.Top[3] = 1 },
		func(p *Puzzle) { p.Right[0] = -1 },
		func(p *Puzzle) { p.Bottom = append(p.Bottom, 0) },
	} {
		p, grid, err := Generate(1, 7)
		require.NoError(t, err)
		corrupt(&p)
		assert.False(t, p.Valid())
		assert.False(t, Verify(p, grid))
	}
	p, grid, err := Generate(1, 7)
	require.NoError(t, err)
	for _, v := range []int{0, -1, -2, 4, 99} {
		grid[0][0] = v
		assert.False(t, Verify(p, grid))
	}
	grid[0][0] = Zombie
	for _, v := range []int{M_SLASH, 0, Ghost} {
		grid[0][3] = v
		assert.False(t, Verify(p, grid))
	}
	grid[0][3] = M_BACK
	assert.False(t, Verify(p, grid[:3]))
	grid[1] = grid[1][:3]
	assert.False(t, Verify(p, grid))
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
