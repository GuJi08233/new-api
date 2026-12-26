package nuribou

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

// Measure each straight run directly from the output, independently of the
// generator's placement masks and the verifier's connected-component labels.
func checkLayout(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size
	islands, black, largest := 0, 0, 0
	lengths := square(n)
	var present [5]bool
	horizontal, vertical := false, false
	for r, row := range grid {
		for c, v := range row {
			if k := p.Clues[r][c]; k > 0 {
				islands++
				largest = max(largest, k)
			}
			if v == White {
				continue
			}
			black++
			size := 1
			for _, d := range directions {
				y, x := r+d[0], c+d[1]
				for y >= 0 && y < n && x >= 0 && x < n && grid[y][x] == Black {
					size++
					horizontal = horizontal || d[1] != 0
					vertical = vertical || d[0] != 0
					y, x = y+d[0], x+d[1]
				}
			}
			require.LessOrEqual(t, size, 4)
			lengths[r][c] = size
			present[size] = true
		}
	}
	assert.True(t, horizontal && vertical)
	assert.Equal(t, [5]bool{false, true, true, true, true}, present)
	assert.GreaterOrEqual(t, black*100, 35*n*n)
	assert.LessOrEqual(t, black*100, 55*n*n)
	assert.GreaterOrEqual(t, islands, 4*p.Level)
	assert.LessOrEqual(t, largest, 12)
	pairs := map[[2]int]bool{}
	for r := 1; r < n; r++ {
		for c, k := range lengths[r] {
			if k == 0 {
				continue
			}
			for _, x := range []int{c - 1, c + 1} {
				if x < 0 || x >= n {
					continue
				}
				if other := lengths[r-1][x]; other != 0 {
					require.NotEqual(t, k, other)
					pairs[[2]int{min(k, other), max(k, other)}] = true
				}
			}
		}
	}
	assert.GreaterOrEqual(t, len(pairs), 3)
}

func TestBarRules(t *testing.T) {
	// In every case the white complement is a single island of the exact
	// stated area. The two domino answers have the very same clue.
	for _, tc := range []struct {
		name  string
		cells []int
		valid bool
	}{
		{"singleton", []int{14}, true},
		{"horizontal", []int{14, 15}, true},
		{"vertical", []int{14, 20}, true},
		{"equal separated", []int{14, 16}, true},
		{"unequal diagonal", []int{7, 14, 15}, true},
		{"diagonal singles", []int{7, 14}, false},
		{"other diagonal", []int{10, 15}, false},
		{"equal diagonal dominoes", []int{7, 8, 15, 21}, false},
		{"bend", []int{7, 8, 14}, false},
		{"tee", []int{7, 8, 9, 14}, false},
		{"cross", []int{8, 13, 14, 15, 20}, false},
		{"square", []int{7, 8, 13, 14}, false},
		{"covered clue", []int{0}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := Puzzle{1, 6, square(6)}
			p.Clues[0][0] = 36 - len(tc.cells)
			grid := square(6)
			for _, i := range tc.cells {
				grid[i/6][i%6] = Black
			}
			assert.Equal(t, tc.valid, Verify(p, grid))
		})
	}
}

func TestWhiteIslands(t *testing.T) {
	p := Puzzle{1, 6, square(6)}
	grid := square(6)
	for c := range grid[2] {
		grid[2][c] = Black
	}
	p.Clues[0][0], p.Clues[5][0] = 12, 18
	require.True(t, Verify(p, grid), "a player's straight bar can exceed length four")
	p.Clues[5][0] = 0
	assert.False(t, Verify(p, grid), "island without a clue")
	p.Clues[5][0], p.Clues[5][1] = 18, 1
	assert.False(t, Verify(p, grid), "two clues")
	p.Clues[0][0], p.Clues[5][0], p.Clues[5][1] = 18, 12, 0
	assert.False(t, Verify(p, grid), "correct total but wrong local areas")
}

func TestInvalidInput(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, grid[:5]))
	assert.False(t, Verify(Puzzle{2, 6, p.Clues}, grid))
	assert.False(t, Verify(Puzzle{1, 6, p.Clues[:5]}, grid))
	assert.False(t, Verify(Puzzle{1, 6, square(6)}, grid))
	for _, v := range []int{-1, 2} {
		grid[0][0] = v
		assert.False(t, Verify(p, grid))
	}
	grid[0][0] = White
	grid[0] = grid[0][:5]
	assert.False(t, Verify(p, grid))
	for _, k := range []int{-1, 37} {
		p.Clues[0][0] = k
		assert.False(t, p.Valid())
	}
	p.Clues[0][0] = NoClue
	p.Clues[0] = nil
	assert.False(t, p.Valid())
}
