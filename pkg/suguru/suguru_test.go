package suguru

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
					groups[p.Regions[r][c]] = append(groups[p.Regions[r][c]], v)
				}
			}
			layouts[walls] = struct{}{}
			for _, values := range groups {
				require.LessOrEqual(t, len(values), MaxRegionSize)
				for i := 1; i <= len(values); i++ {
					require.Contains(t, values, i)
				}
			}
			wire, err := common.Marshal(goldenBoard{seed, p, grid})
			require.NoError(t, err)
			digest.Write(wire)
		}
		assert.Equal(t, fixture.SHA256[level], fmt.Sprintf("%x", digest.Sum(nil)))
		assert.GreaterOrEqual(t, len(layouts), 8)
		t.Logf("%dx%d: %d layouts, mean generation %v", size, size, len(layouts), elapsed/2048)
		assert.LessOrEqual(t, elapsed, 2048*5*time.Millisecond)
	}
}

// An existing pre-update board must remain playable from its public state,
// independently of the new generator or its seed.
func classicBoard() (Puzzle, [][]int) {
	p := Puzzle{Level: 1, Size: 6, Regions: matrix(6), Clues: matrix(6)}
	grid := matrix(6)
	for r := range grid {
		for c := range grid[r] {
			p.Regions[r][c] = r/2*3 + c/2
			grid[r][c] = (r%2)*2 + c%2 + 1
		}
	}
	p.Regions[4][4] = 7
	grid[4][4], grid[4][5], grid[5][5] = 5, 1, 2
	p.Clues[0][1] = 2
	return p, grid
}

func TestVerifyAcceptsMultipleSolutionsAndRejectsTampering(t *testing.T) {
	p, solution := classicBoard()
	require.True(t, Verify(p, solution))
	// These three corner digits can be rearranged without changing any clue.
	other := cloneGrid(solution)
	other[4][5], other[5][4], other[5][5] = 2, 1, 3
	require.True(t, Verify(p, other))
	p.Clues[4][5] = 1
	assert.True(t, Verify(p, solution))
	assert.False(t, Verify(p, other))

	for _, v := range []int{0, -1, 5} {
		bad := cloneGrid(solution)
		bad[0][0] = v
		assert.False(t, Verify(p, bad))
	}
	// Duplicate 5s two cells apart in the same region, no touching pair.
	bad := cloneGrid(solution)
	bad[4][2] = 5
	assert.False(t, Verify(p, bad))
	// Each swap keeps all regions complete, with only diagonal collisions.
	for _, c := range []int{0, 5} {
		bad = cloneGrid(solution)
		bad[0][c], bad[1][c^1] = bad[1][c^1], bad[0][c]
		assert.False(t, Verify(p, bad))
	}
	for _, mutate := range []func(*Puzzle){
		func(q *Puzzle) { q.Size = 5 },
		func(q *Puzzle) { q.Regions[0][0] = q.Regions[len(q.Regions)-1][len(q.Regions)-1] },
		func(q *Puzzle) { q.Clues[0][0] = MaxRegionSize + 1 },
	} {
		q := p
		q.Regions = cloneGrid(p.Regions)
		q.Clues = cloneGrid(p.Clues)
		mutate(&q)
		assert.False(t, Verify(q, solution))
	}
}

func cloneGrid(grid [][]int) [][]int {
	out := make([][]int, len(grid))
	for i := range grid {
		out[i] = append([]int(nil), grid[i]...)
	}
	return out
}

func TestCluesAcrossRegionBoundaries(t *testing.T) {
	p, _ := classicBoard()
	for _, tc := range []struct {
		row, col int
		valid    bool
	}{
		{0, 2, false}, {1, 2, false}, {2, 2, false}, {2, 1, false}, {2, 0, false}, {1, 3, true},
	} {
		p.Clues = matrix(p.Size)
		p.Clues[1][1], p.Clues[tc.row][tc.col] = 1, 1
		assert.Equal(t, tc.valid, p.Valid(), "second clue at %d,%d", tc.row, tc.col)
	}
}
