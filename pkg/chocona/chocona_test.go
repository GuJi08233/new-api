package chocona

import (
	"crypto/sha256"
	"fmt"
	"math/bits"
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

// Count top-left corners independently of the generator's placement
// history. Verify has already checked the components are rectangles.
func checkLayout(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size
	sizes := make([]int, len(p.Clues))
	black, pieces, chunky, bars := 0, 0, 0, 0
	for r, row := range grid {
		for c, v := range row {
			sizes[p.Regions[r][c]]++
			black += v
			if v == 0 || (c > 0 && row[c-1] == 1) || (r > 0 && grid[r-1][c] == 1) {
				continue
			}
			pieces++
			right := c+1 < n && row[c+1] == 1
			down := r+1 < n && grid[r+1][c] == 1
			if right && down {
				chunky++
			}
			if right != down {
				bars++
			}
		}
	}
	require.GreaterOrEqual(t, black*100, 30*n*n)
	require.LessOrEqual(t, black*100, 55*n*n)
	require.GreaterOrEqual(t, pieces, 4)
	require.Positive(t, chunky)
	require.Positive(t, bars)
	zeros, shown, mixed, multi := 0, 0, 0, 0
	for id, k := range p.Clues {
		require.True(t, sizes[id] >= 2 && sizes[id] <= 6, "invalid region area %d", sizes[id])
		if k < 0 {
			continue
		}
		shown++
		if k == 0 {
			zeros++
		}
		if k > 1 {
			multi++
		}
		if k > 0 && k < sizes[id] {
			mixed++
		}
	}
	require.GreaterOrEqual(t, shown*100, 65*len(sizes))
	require.LessOrEqual(t, shown*100, 85*len(sizes))
	require.Positive(t, zeros)
	require.LessOrEqual(t, zeros, 3)
	require.GreaterOrEqual(t, mixed, 3)
	require.Positive(t, multi)
}

func rowsPuzzle() Puzzle {
	p := Puzzle{1, 6, make([][]int, 6), []int{2, NoClue, NoClue, NoClue, NoClue, 0}}
	for r := range p.Regions {
		p.Regions[r] = []int{r, r, r, r, r, r}
	}
	return p
}

func TestVerifyPublicRules(t *testing.T) {
	p := rowsPuzzle()
	for _, tc := range []struct {
		name  string
		black []int
		valid bool
	}{
		{"domino", []int{0, 1}, true},
		{"disjoint", []int{0, 5}, true},
		{"cross walls and diagonal contact", []int{1, 2, 7, 8, 15, 16, 21, 22}, true},
		{"joined rectangles form one", []int{0, 1, 6, 7, 12, 13}, true},
		{"under", []int{0}, false},
		{"over", []int{0, 1, 2}, false},
		{"zero", []int{0, 1, 35}, false},
		{"L", []int{0, 1, 6}, false},
		{"T", []int{0, 5, 12, 13, 14, 19}, false},
		{"offset", []int{0, 1, 7, 8}, false},
		{"hollow", []int{0, 5, 12, 13, 14, 18, 20, 24, 25, 26}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			grid := make([][]int, 6)
			for r := range grid {
				grid[r] = make([]int, 6)
			}
			for _, i := range tc.black {
				grid[i/6][i%6] = 1
			}
			assert.Equal(t, tc.valid, Verify(p, grid))
		})
	}
}

func TestVerifyEveryThreeByThreePattern(t *testing.T) {
	// Keep the same public clues for all 512 patterns. The lower-right
	// patch crosses three regions and is separated from the fixed domino.
	p := rowsPuzzle()
	grid := make([][]int, p.Size)
	for r := range grid {
		grid[r] = make([]int, p.Size)
	}
	grid[0][0], grid[0][1] = Black, Black
	for mask := range 1 << 9 {
		for i := range 9 {
			grid[2+i/3][3+i%3] = mask >> i & 1
		}
		// In a row-major 3×3 mask, bits 0,1,3,4 form the first square.
		rectangles := true
		for _, shift := range []int{0, 1, 3, 4} {
			if bits.OnesCount(uint(mask>>shift)&0b011011) == 3 {
				rectangles = false
			}
		}
		assert.Equal(t, rectangles, Verify(p, grid), "patch %09b", mask)
	}
}

func TestMalformed(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p := rowsPuzzle()
	grid := [][]int{{1, 1, 0, 0, 0, 0}, make([]int, 6), make([]int, 6), make([]int, 6), make([]int, 6), make([]int, 6)}
	require.True(t, Verify(p, grid))
	for _, bad := range []Puzzle{{}, {0, 6, p.Regions, p.Clues}, {2, 6, p.Regions, p.Clues}, {1, 6, p.Regions[:5], p.Clues}, {1, 6, p.Regions, p.Clues[:5]}, {1, 6, p.Regions, append(p.Clues, -1)}} {
		assert.False(t, Verify(bad, grid))
	}
	for _, id := range []int{-1, 0, 6} {
		bad := rowsPuzzle()
		bad.Regions[3][1] = id
		assert.False(t, bad.Valid())
	}
	for _, k := range []int{-2, 7} {
		bad := rowsPuzzle()
		bad.Clues[2] = k
		assert.False(t, bad.Valid())
	}
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, grid[:5]))
	for _, v := range []int{-1, 2, 3} {
		grid[2][0] = v
		assert.False(t, Verify(p, grid))
	}
	grid[2] = nil
	assert.False(t, Verify(p, grid))
	p.Regions[1] = nil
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
