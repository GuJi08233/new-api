package kurotto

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

// Count the area and touching circles of each island independently.
// A board should teach both zero and distinct multi-island sums.
func checkLayout(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size
	seen := square(n)
	contacts := square(n)
	distinct, sums := map[int]bool{}, map[int]bool{}
	black, circles, zero := 0, 0, 0
	for r, row := range grid {
		for c, v := range row {
			if v == White || seen[r][c] != 0 {
				continue
			}
			island := [][2]int{{r, c}}
			seen[r][c] = 1
			touch := map[[2]int]bool{}
			for j := 0; j < len(island); j++ {
				for _, d := range directions {
					y, x := island[j][0]+d[0], island[j][1]+d[1]
					if y < 0 || x < 0 || y >= n || x >= n {
						continue
					}
					cell := [2]int{y, x}
					if p.Clues[y][x] >= 0 {
						touch[cell] = true
					}
					if grid[y][x] == Black && seen[y][x] == 0 {
						seen[y][x] = 1
						island = append(island, cell)
					}
				}
			}
			require.NotEmpty(t, touch)
			for cell := range touch {
				contacts[cell[0]][cell[1]]++
			}
			distinct[len(island)] = true
			black += len(island)
		}
	}
	for r, row := range p.Clues {
		for c, k := range row {
			if k < 0 {
				continue
			}
			circles++
			if k == 0 {
				zero++
			}
			if contacts[r][c] >= 2 {
				sums[k] = true
			}
		}
	}
	require.GreaterOrEqual(t, black*100, 30*n*n)
	require.LessOrEqual(t, black*100, 55*n*n)
	require.GreaterOrEqual(t, circles*100, 22*n*n)
	require.LessOrEqual(t, circles*100, 38*n*n)
	require.GreaterOrEqual(t, len(distinct), 3)
	require.Positive(t, zero)
	require.LessOrEqual(t, zero, 3)
	require.GreaterOrEqual(t, len(sums), 2)
}

func TestVerifyPublicRules(t *testing.T) {
	// Around (2,2), a bent three-cell island touches twice. A separate
	// singleton touches below. A zero in the corner only forbids edge contact.
	for _, tc := range []struct {
		name  string
		clue  int
		black []int
		valid bool
	}{
		{"wrap and singleton", 4, []int{8, 9, 15, 20}, true},
		{"one island four cells", 4, []int{8, 9, 15, 10}, true},
		{"unobserved island", 4, []int{8, 9, 15, 20, 35}, true},
		{"equal areas count separately", 4, []int{8, 9, 20, 21}, true},
		{"four diagonal singletons", 4, []int{8, 13, 15, 20}, true},
		{"double counting", 7, []int{8, 9, 15, 20}, false},
		{"three contacts and singleton", 6, []int{7, 8, 9, 13, 15, 20}, true},
		{"triple counting", 16, []int{7, 8, 9, 13, 15, 20}, false},
		{"surrounded", 8, []int{7, 8, 9, 13, 15, 19, 20, 21}, true},
		{"quadruple counting", 32, []int{7, 8, 9, 13, 15, 19, 20, 21}, false},
		{"shaded circle", 4, []int{14, 8, 9, 15, 20}, false},
		{"shaded zero", 4, []int{0, 8, 9, 15, 20}, false},
		{"zero neighbor", 4, []int{1, 8, 9, 15, 20}, false},
		{"diagonal allowed", 4, []int{7, 8, 9, 15}, true},
		{"under", 5, []int{8, 9, 15, 20}, false},
		{"over", 3, []int{8, 9, 15, 20}, false},
		{"all white", 0, nil, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := Puzzle{1, 6, square(6)}
			for _, row := range p.Clues {
				for c := range row {
					row[c] = NoClue
				}
			}
			p.Clues[0][0], p.Clues[2][2] = 0, tc.clue
			grid := square(6)
			for _, i := range tc.black {
				grid[i/6][i%6] = Black
			}
			assert.Equal(t, tc.valid, Verify(p, grid))
		})
	}
}

func TestMalformed(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	for _, bad := range []Puzzle{{}, {0, 6, p.Clues}, {2, 6, p.Clues}, {1, 6, nil}, {1, 6, p.Clues[:4]}} {
		assert.False(t, Verify(bad, grid))
	}
	for _, k := range []int{-2, 36} {
		bad := Puzzle{1, 6, square(6)}
		bad.Clues[0][0] = k
		assert.False(t, bad.Valid())
	}
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, grid[:5]))
	for _, v := range []int{-1, 2, 3} {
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
