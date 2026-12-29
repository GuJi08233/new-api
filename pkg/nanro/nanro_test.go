package nanro

import (
	"crypto/sha256"
	"fmt"
	"os"
	"slices"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenBoard struct {
	Seed     uint32  `json:"seed"`
	Puzzle   Puzzle  `json:"puzzle"`
	Solution [][]int `json:"solution"`
}

type goldenFile struct {
	Boards []goldenBoard `json:"boards"`
	SHA256 []string      `json:"sha256"`
}

func TestGoldenAndCrossLanguageCorpus(t *testing.T) {
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture goldenFile
	require.NoError(t, common.Unmarshal(raw, &fixture))
	require.NotEmpty(t, fixture.Boards)
	for _, board := range fixture.Boards {
		p, grid, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, p)
		assert.Equal(t, board.Solution, grid)
		assert.True(t, Verify(p, grid))
	}
	for level, size := range []int{6, 8, 10} {
		digest := sha256.New()
		layouts := make(map[[MaxSize * MaxSize]byte]struct{})
		var elapsed time.Duration
		for j := 0; j < 2048; j++ {
			seed := uint32(j) * 0x9e3779b9
			started := time.Now()
			p, grid, err := Generate(level+1, seed)
			elapsed += time.Since(started)
			require.NoError(t, err)
			require.Equal(t, size, p.Size)
			require.True(t, p.Valid())
			require.True(t, Verify(p, grid))
			groups := make(map[int][]int)
			var digits [maxCells]int
			clues := map[int]int{}
			// Count physical walls independently of region numbering.
			var walls [MaxSize * MaxSize]byte
			for r := range grid {
				for c, v := range grid[r] {
					id := p.Regions[r][c]
					if r > 0 && p.Regions[r-1][c] != id {
						walls[r*size+c] |= 1
					}
					if c > 0 && p.Regions[r][c-1] != id {
						walls[r*size+c] |= 2
					}
					groups[id] = append(groups[id], r*size+c)
					if v > 0 {
						digits[id] = v
					}
					if p.Clues[r][c] != 0 {
						clues[id]++
					}
				}
			}
			layouts[walls] = struct{}{}
			for id, values := range groups {
				require.GreaterOrEqual(t, len(values), 2)
				require.LessOrEqual(t, len(values), []int{5, 6, 6}[level])
				require.LessOrEqual(t, clues[id], 1)
				require.LessOrEqual(t, digits[id], 5)
				// The private witness has a connected subset in each room.
				// This extra generation constraint must not restrict players.
				var component []int
				for _, i := range values {
					if grid[i/size][i%size] > 0 {
						component = append(component, i)
						break
					}
				}
				for head := 0; head < len(component); head++ {
					i := component[head]
					for _, j := range values {
						if grid[j/size][j%size] == 0 || slices.Contains(component, j) {
							continue
						}
						if i-size == j || i+size == j || (i/size == j/size && (j == i+1 || j == i-1)) {
							component = append(component, j)
						}
					}
				}
				require.Len(t, component, digits[id])
			}
			if level == 0 {
				require.Len(t, clues, len(groups))
			} else {
				require.GreaterOrEqual(t, 100*len(clues), 65*len(groups))
				require.LessOrEqual(t, 100*len(clues), 85*len(groups))
			}
			require.False(t, Verify(p, p.Clues))
			wire, err := common.Marshal(goldenBoard{seed, p, grid})
			require.NoError(t, err)
			digest.Write(wire)
		}
		assert.Equal(t, fixture.SHA256[level], fmt.Sprintf("%x", digest.Sum(nil)))
		assert.GreaterOrEqual(t, len(layouts), 2048*9/10)
		t.Logf("%dx%d: %d layouts, mean generation %v", size, size, len(layouts), elapsed/2048)
		assert.LessOrEqual(t, elapsed, 2048*5*time.Millisecond)
	}
}

func TestVerifyPublicBoard(t *testing.T) {
	p := Puzzle{Level: 1, Size: 6, Regions: matrix(6), Clues: matrix(6)}
	for r, row := range p.Regions {
		for c := range row {
			row[c] = r/2*3 + c/2
		}
	}
	p.Clues[0][1] = 2
	g := [][]int{
		{2, 2, 3, 3, 2, 2},
		{0, 0, 3, 0, 0, 0},
		{3, 3, 2, 2, 3, 3},
		{3, 0, 0, 0, 3, 0},
		{2, 2, 3, 3, 2, 2},
		{0, 0, 3, 0, 0, 0},
	}
	require.True(t, Verify(p, g))
	g[1][2], g[1][3] = 0, 3
	require.True(t, Verify(p, g))
	p.Clues[1][2] = 3
	require.True(t, p.Valid())
	assert.False(t, Verify(p, g))
	p.Clues[1][2] = 0

	for name, change := range map[string]func([][]int){
		"negative":          func(a [][]int) { a[1][0] = -1 },
		"overflow":          func(a [][]int) { a[1][0] = 10 },
		"empty region":      func(a [][]int) { a[4][4], a[4][5] = 0, 0 },
		"mixed":             func(a [][]int) { a[4][5] = 1 },
		"too few":           func(a [][]int) { a[4][5] = 0 },
		"too many":          func(a [][]int) { a[5][5] = 2 },
		"equal across wall": func(a [][]int) { a[4][4], a[4][5], a[5][5] = 3, 3, 3 },
		"disconnected":      func(a [][]int) { a[4][4], a[4][5], a[5][4], a[5][5] = 0, 0, 2, 2 },
		"solid square":      func(a [][]int) { a[4][0], a[4][1], a[5][0], a[5][1] = 4, 4, 4, 4 },
		"ragged":            func(a [][]int) { a[0] = a[0][:5] },
	} {
		grid := matrix(6)
		for r := range g {
			copy(grid[r], g[r])
		}
		change(grid)
		assert.False(t, Verify(p, grid), name)
	}
	assert.False(t, Verify(p, g[:5]))
	assert.False(t, Verify(p, nil))
	for _, bad := range []int{-1, 100, 10, 8} {
		p.Regions[0][0] = bad
		assert.False(t, p.Valid())
		assert.False(t, Verify(p, g))
	}
	_, _, err := Generate(0, 0)
	assert.ErrorIs(t, err, ErrLevel)
}

func TestFallbackNetworks(t *testing.T) {
	for _, level := range Levels {
		for seed := range 2 {
			n := level.Size
			var b network
			rng := random(seed << 31)
			b.bands(n, &rng)
			p := Puzzle{Level: level.Level, Size: n, Regions: matrix(n), Clues: matrix(n)}
			grid := matrix(n)
			for i := range n * n {
				p.Regions[i/n][i%n] = b.region[i]
				grid[i/n][i%n] = b.digit[i]
			}
			assert.True(t, Verify(p, grid))
		}
	}
}
