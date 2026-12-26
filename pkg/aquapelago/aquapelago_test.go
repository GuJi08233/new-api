package aquapelago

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
			puzzles[fmt.Sprint(p.Clues)] = struct{}{}
		}
		assert.Greater(t, len(puzzles), samples*3/4, "distinct public boards")
		assert.Equal(t, fixture.SHA256[i], fmt.Sprintf("%x", digest.Sum(nil)))
		t.Logf("level %d: %d valid boards, mean generation %v", i+1, samples, duration/samples)
		assert.LessOrEqual(t, duration/samples, 5*time.Millisecond)
	}
}

// Walk from each number and consume its entire archipelago. This proves
// every island is covered by exactly one clue, including singleton chains.
func checkLayout(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size
	var visited [MaxSize * MaxSize]bool
	var sizes [6]int
	black, numbered := 0, 0
	for r, row := range p.Clues {
		for c, k := range row {
			if grid[r][c] == Black {
				black++
			}
			if k == 0 {
				continue
			}
			require.True(t, k > 0 && k <= 5 && grid[r][c] == Black && !visited[r*n+c])
			sizes[k]++
			numbered++
			q := []int{r*n + c}
			visited[r*n+c] = true
			for i := 0; i < len(q); i++ {
				for _, y := range []int{q[i]/n - 1, q[i]/n + 1} {
					for _, x := range []int{q[i]%n - 1, q[i]%n + 1} {
						if y >= 0 && y < n && x >= 0 && x < n && grid[y][x] == Black && !visited[y*n+x] {
							visited[y*n+x] = true
							q = append(q, y*n+x)
						}
					}
				}
			}
			require.Equal(t, k, len(q))
		}
	}
	require.Equal(t, black, sizes[1]+2*sizes[2]+3*sizes[3]+4*sizes[4]+5*sizes[5])
	require.Positive(t, sizes[1])
	require.Positive(t, sizes[2])
	require.Positive(t, sizes[3]+sizes[4]+sizes[5])
	require.GreaterOrEqual(t, numbered, n-1)
	require.GreaterOrEqual(t, (black-numbered)*10, n*n)
}

func TestVerifyPublicRules(t *testing.T) {
	// Each edit in this table violates just the named rule.
	for _, tc := range []struct {
		name string
		flip []int
	}{
		{"orthogonal neighbors", []int{9}},
		{"white square", []int{5, 18}},
		{"white clue", []int{2, 8}},
		{"wrong chain size", []int{15, 21}},
		{"separate seas", []int{3, 10, 11}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, grid, err := Generate(1, 42)
			require.NoError(t, err)
			for _, i := range tc.flip {
				grid[i/6][i%6] = 3 - grid[i/6][i%6]
			}
			assert.False(t, Verify(p, grid))
		})
	}

	p, grid, err := Generate(2, 42)
	require.NoError(t, err)
	require.True(t, Verify(p, grid))
	grid[0][1], grid[1][0] = White, Black
	require.True(t, Verify(p, grid), "alternative end of the same five-island chain")
	p.Clues[1][4] = 0
	p.Clues[1][0] = 5
	assert.True(t, Verify(p, grid), "unnumbered chains and repeated correct sizes are legal")
	p.Clues[1][0] = 4
	assert.False(t, Verify(p, grid), "every number must match")
}

func TestVerifyLongArchipelago(t *testing.T) {
	// A public puzzle can have longer chains than the generator selects.
	p := Puzzle{Level: 1, Size: 6, Clues: square(6)}
	p.Clues[4][3] = 6
	grid := [][]int{
		{2, 1, 1, 1, 1, 2},
		{1, 1, 2, 1, 2, 1},
		{1, 2, 1, 1, 1, 1},
		{1, 1, 2, 1, 2, 1},
		{2, 1, 1, 2, 1, 1},
		{1, 1, 2, 1, 1, 2},
	}
	assert.True(t, Verify(p, grid))
	p.Clues[4][3] = 5
	assert.False(t, Verify(p, grid))
}

func TestMalformed(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	for _, bad := range []Puzzle{{}, {0, 6, p.Clues}, {2, 6, p.Clues}, {1, 6, nil}, {1, 6, p.Clues[:4]}, {1, 6, square(6)}} {
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, grid))
	}
	for _, k := range []int{-2, -1, 19} {
		bad := Puzzle{1, 6, square(6)}
		bad.Clues[0][0], bad.Clues[1][1] = k, 3
		assert.False(t, bad.Valid())
	}
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, grid[:4]))
	for _, v := range []int{-1, 0, 3} {
		grid[0][0] = v
		assert.False(t, Verify(p, grid))
	}
	grid[0][0] = White
	grid[4] = nil
	assert.False(t, Verify(p, grid))
	p.Clues[4] = nil
	assert.False(t, p.Valid())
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
