package kurodoko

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
	for i, size := range []int{5, 7, 9} {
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

// Independent oracle: accumulate horizontal/vertical runs and flood with
// a stack. No ray or connectivity routine from the generator is used.
func checkLayout(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size
	spans := square(n)
	black, numbered, start := 0, 0, 0
	for i := range n {
		left, top := 0, 0
		for j := 0; j <= n; j++ {
			if j == n || grid[i][j] == 1 {
				for k := left; k < j; k++ {
					spans[i][k] += j - left
				}
				left = j + 1
			}
			if j == n || grid[j][i] == 1 {
				for k := top; k < j; k++ {
					spans[k][i] += j - top
				}
				top = j + 1
			}
		}
	}
	for r, row := range p.Clues {
		for c, k := range row {
			if grid[r][c] == 1 {
				black++
				require.Zero(t, k, "ink on a clue")
				require.False(t, c > 0 && grid[r][c-1] == 1 || r > 0 && grid[r-1][c] == 1, "adjacent ink")
			}
			if k != 0 {
				numbered++
				start = r*n + c
				require.Equal(t, k, spans[r][c]-1)
			}
		}
	}
	require.GreaterOrEqual(t, black, n*n/5)
	require.GreaterOrEqual(t, numbered, n*n/4)
	require.Less(t, numbered+black, n*n)
	require.False(t, Verify(p, square(n)))
	stack := []int{start}
	seen := make([]bool, n*n)
	whites := 0
	for len(stack) > 0 {
		cell := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		if cell < 0 || cell >= n*n || seen[cell] || grid[cell/n][cell%n] == 1 {
			continue
		}
		whites++
		seen[cell] = true
		stack = append(stack, cell-n, cell+n)
		if cell%n > 0 {
			stack = append(stack, cell-1)
		}
		if cell%n < n-1 {
			stack = append(stack, cell+1)
		}
	}
	require.Equal(t, n*n-black, whites)
}

func TestVerifyPublicRules(t *testing.T) {
	for _, tc := range []struct {
		name   string
		target int
		ink    []int
		valid  bool
	}{
		{"left blocker", 7, []int{11}, true},
		{"top blocker", 7, []int{7}, true},
		{"two opposite blockers", 7, []int{2, 22}, true},
		{"all white with matching clue", 9, nil, false},
		{"number shaded", 9, []int{12}, false},
		{"too few", 8, []int{11}, false},
		{"too many", 6, []int{11}, false},
		{"horizontal neighbors", 7, []int{11, 0, 1}, false},
		{"vertical neighbors", 7, []int{7, 0, 5}, false},
		{"isolated corner", 9, []int{1, 5}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := Puzzle{1, 5, square(5)}
			p.Clues[2][2] = tc.target
			grid := square(5)
			for _, i := range tc.ink {
				grid[i/5][i%5] = 1
			}
			assert.Equal(t, tc.valid, Verify(p, grid))
		})
	}
}

func TestGeneratedPuzzleAlternative(t *testing.T) {
	p, reference, err := Generate(1, 26)
	require.NoError(t, err)
	// The extra black square in row 3, column 5 lies beyond every clue's rays.
	alternative := [][]int{
		{0, 1, 0, 0, 1},
		{0, 0, 0, 0, 0},
		{0, 0, 1, 0, 1},
		{0, 0, 0, 0, 0},
		{0, 1, 0, 0, 1},
	}
	require.NotEqual(t, reference, alternative)
	checkLayout(t, p, alternative)
	assert.True(t, Verify(p, alternative))
}

func TestMalformed(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	for _, bad := range []Puzzle{{}, {0, 5, p.Clues}, {2, 5, p.Clues}, {1, 5, nil}, {1, 5, p.Clues[:4]}, {1, 5, square(5)}} {
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, grid))
	}
	for _, k := range []int{-1, 1, 10} {
		bad := Puzzle{1, 5, square(5)}
		bad.Clues[0][0], bad.Clues[1][1] = k, 7
		assert.False(t, bad.Valid())
	}
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, grid[:4]))
	for _, v := range []int{-1, 2, 3} {
		grid[0][0] = v
		assert.False(t, Verify(p, grid))
	}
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
