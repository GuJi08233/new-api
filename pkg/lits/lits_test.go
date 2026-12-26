package lits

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
	require.Len(t, fixture.Boards, 33)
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
			checkSkeleton(t, p, grid)
			wire, err := common.Marshal(example{seed, p, grid})
			require.NoError(t, err)
			digest.Write(wire)
		}
		assert.Equal(t, fixture.SHA256[i], fmt.Sprintf("%x", digest.Sum(nil)))
		t.Logf("%dx%d: %d legal, non-degenerate boards, mean generation %v", size, size, samples, duration/samples)
		assert.Less(t, duration/samples, 500*time.Microsecond)
	}
}

// Independent of the masks, classify each tree by its degree-three
// vertex (T) or the number of right turns (I, L, S).
func checkSkeleton(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size
	var areas, leaves, bends [MaxSize * MaxSize / 4]int
	edges, black := 0, 0
	for r, row := range p.Regions {
		for c, id := range row {
			areas[id]++
			if grid[r][c] == 0 {
				continue
			}
			black++
			degree, vertical := 0, 0
			for _, d := range [4][2]int{{0, -1}, {0, 1}, {-1, 0}, {1, 0}} {
				y, x := r+d[0], c+d[1]
				if y >= 0 && x >= 0 && y < n && x < n && grid[y][x] == 1 {
					edges++
					if p.Regions[y][x] == id {
						degree++
						if y != r {
							vertical++
						}
					}
				}
			}
			if degree == 1 {
				leaves[id]++
			}
			if degree == 2 && vertical == 1 {
				bends[id]++
			}
		}
	}
	require.Equal(t, black-1, edges/2, "skeleton is a tree")
	kinds := map[int]bool{}
	for id, area := range areas {
		if area == 0 {
			continue
		}
		require.True(t, area >= 5 && area <= 10, "region %d area %d", id, area)
		if leaves[id] == 3 {
			kinds[3] = true
			continue
		}
		require.Equal(t, 2, leaves[id])
		kinds[bends[id]] = true
	}
	require.GreaterOrEqual(t, len(kinds), 3)
}

func TestVerifyPublicRules(t *testing.T) {
	// Two regions split across the middle of the board. The area and
	// diversity constraints of the generator do not constrain the player.
	p := Puzzle{1, 6, make([][]int, 6)}
	for r := range 6 {
		p.Regions[r] = make([]int, 6)
		for c := range 6 {
			p.Regions[r][c] = r / 3
		}
	}
	for _, tc := range []struct {
		name  string
		black []int
		want  bool
	}{
		{"T and L", []int{6, 7, 8, 13, 19, 25, 31, 32}, true},
		{"another solution with an I", []int{12, 13, 14, 15, 19, 25, 31, 32}, true},
		{"reflected S", []int{6, 7, 13, 14, 19, 25, 31, 32}, true},
		{"rotated L touches L", []int{8, 12, 13, 14, 19, 25, 31, 32}, false},
		{"mirrored L touches L", []int{6, 12, 13, 14, 19, 25, 31, 32}, false},
		{"opposite Ts share an edge", []int{6, 7, 8, 13, 19, 24, 25, 26}, false},
		{"reflected S touches S", []int{6, 7, 13, 14, 20, 21, 25, 26}, false},
		{"cross-border square", []int{8, 12, 13, 14, 18, 19, 25, 26}, false},
		{"diagonal is not connected", []int{6, 7, 8, 13, 20, 26, 32, 33}, false},
		{"O", []int{6, 7, 12, 13, 19, 25, 31, 32}, false},
		{"disjoint in one region", []int{12, 14, 7, 8, 18, 19, 20, 21}, false},
		{"too few", []int{6, 7, 13, 19, 25, 31, 32}, false},
		{"too many", []int{1, 6, 7, 8, 13, 19, 25, 31, 32}, false},
	} {
		grid := make([][]int, 6)
		for r := range grid {
			grid[r] = make([]int, 6)
		}
		for _, i := range tc.black {
			grid[i/6][i%6] = 1
		}
		assert.Equal(t, tc.want, Verify(p, grid), tc.name)
	}
}

func TestVerifyContacts(t *testing.T) {
	// Both Ls touch a common I. They share a corner with each other.
	p := Puzzle{1, 6, make([][]int, 6)}
	grid := make([][]int, 6)
	for r := range 6 {
		p.Regions[r] = make([]int, 6)
		grid[r] = make([]int, 6)
		for c := range 6 {
			p.Regions[r][c] = c / 3
			if r >= 3 {
				p.Regions[r][c] = 2
			}
		}
	}
	for _, i := range []int{1, 7, 13, 2, 9, 10, 11, 15, 18, 19, 20, 21} {
		grid[i/6][i%6] = 1
	}
	assert.True(t, Verify(p, grid))
	// The same two Ls now share a horizontal edge. Neither the bridge
	// nor the two shapes change, and no solid square is introduced.
	grid[1][4], grid[1][5] = 0, 0
	grid[0][3], grid[0][4] = 1, 1
	assert.False(t, Verify(p, grid))
	// A loop around two white cells is legal. Tree growth is only a
	// construction strategy, never a condition for accepting an answer.
	for r := range 6 {
		clear(grid[r])
		for c := range 6 {
			switch {
			case r == 0:
				p.Regions[r][c] = 0
			case c < 2:
				p.Regions[r][c] = 1
			default:
				p.Regions[r][c] = 2
			}
		}
	}
	for _, i := range []int{0, 1, 2, 3, 6, 12, 18, 13, 9, 15, 14, 20} {
		grid[i/6][i%6] = 1
	}
	assert.True(t, Verify(p, grid))
}

func TestMalformed(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	for _, bad := range []Puzzle{{}, {0, 6, p.Regions}, {2, 6, p.Regions}, {1, 8, p.Regions}, {1, 6, nil}} {
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, grid))
	}
	for _, matrix := range [][][]int{p.Regions, grid} {
		for _, bad := range [][][]int{nil, matrix[:5], append(matrix, matrix[0]), append([][]int{nil}, matrix[1:]...), append([][]int{matrix[0][:5]}, matrix[1:]...), append([][]int{append(matrix[0], 0)}, matrix[1:]...)} {
			assert.False(t, Verify(p, bad))
			assert.False(t, Puzzle{1, 6, bad}.Valid())
		}
	}
	for _, v := range []int{-1, 2, 100} {
		grid[0][0] = v
		assert.False(t, Verify(p, grid))
	}
	// Break coverage, split a label in two, or leave a region too small.
	for _, v := range []int{-1, 100, 0, 5} {
		p.Regions[0][0] = v
		assert.False(t, p.Valid())
	}
	for r := range 6 {
		for c := range 6 {
			p.Regions[r][c] = r / 3 * 2
		}
	}
	assert.False(t, p.Valid(), "missing label")
}
