package nurimisaki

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
		assert.Less(t, duration/samples, 300*time.Microsecond)
	}
}

// A cape lies in one run of length 1 and one longer run. Count row
// and column spans independently of the generator and verifier's rays.
func checkLayout(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size
	spans := square(n)
	for i := range n {
		left, top := 0, 0
		for j := 0; j <= n; j++ {
			if j == n || grid[i][j] == Black {
				for k := left; k < j; k++ {
					spans[i][k] += j - left - 1
				}
				left = j + 1
			}
			if j == n || grid[j][i] == Black {
				for k := top; k < j; k++ {
					spans[k][i] += j - top - 1
				}
				top = j + 1
			}
		}
	}
	black, numbered, circles := 0, 0, 0
	for r, row := range grid {
		for c, v := range row {
			k := p.Clues[r][c]
			if v == Black {
				black++
				require.Zero(t, k)
				continue
			}
			neighbors := 0
			for _, i := range []int{r*n + c - n, r*n + c + n, r*n + c - 1, r*n + c + 1} {
				if i >= 0 && i < n*n && (i/n == r || i%n == c) && grid[i/n][i%n] == White {
					neighbors++
				}
			}
			require.Equal(t, neighbors == 1, k != 0)
			if k != 0 {
				circles++
			}
			if k > 0 {
				numbered++
				require.Equal(t, spans[r][c]+1, k)
			}
		}
	}
	require.GreaterOrEqual(t, black*4, n*n)
	require.LessOrEqual(t, black*100, 45*n*n)
	require.GreaterOrEqual(t, circles, n-2)
	require.GreaterOrEqual(t, numbered*100, circles*60)
	require.LessOrEqual(t, numbered*100, circles*75)
	require.GreaterOrEqual(t, circles-numbered, 2)
}

func TestVerifyPublicRules(t *testing.T) {
	// Each invalid edit isolates a different rule on the same public clues.
	for _, tc := range []struct {
		name  string
		flip  []int
		valid bool
	}{
		{"original tree", nil, true},
		{"alternative with a loop", []int{28}, true},
		{"separate seas", []int{9}, false},
		{"white square", []int{25}, false},
		{"black square", []int{23, 29, 34}, false},
		{"unmarked cape", []int{29, 34}, false},
		{"empty circle with two neighbors", []int{19}, false},
		{"shaded circle", []int{0}, false},
		{"long ray", []int{16, 22}, false},
		{"short ray", []int{23, 28}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, grid, err := Generate(1, 0)
			require.NoError(t, err)
			for _, i := range tc.flip {
				grid[i/6][i%6] = 3 - grid[i/6][i%6]
			}
			assert.Equal(t, tc.valid, Verify(p, grid))
		})
	}
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	// Numbers are optional, but both directions of the circle rule hold.
	for r, row := range p.Clues {
		for c, k := range row {
			if k != 0 {
				p.Clues[r][c] = -1
			}
		}
	}
	assert.True(t, Verify(p, grid))
	p.Clues[5][5] = 0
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
	for _, k := range []int{-2, 1, 7} {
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
