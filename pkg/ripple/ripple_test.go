package ripple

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
	require.Len(t, fixture.Boards, 24)
	require.Len(t, fixture.SHA256, 3)
	for _, ex := range fixture.Boards {
		p, grid, err := Generate(ex.Puzzle.Level, ex.Seed)
		require.NoError(t, err)
		assert.Equal(t, ex.Puzzle, p)
		assert.Equal(t, ex.Solution, grid)
	}
	for i, n := range []int{5, 6, 7} {
		h := sha256.New()
		var total time.Duration
		const samples = 2048
		for j := range samples {
			seed := uint32(j) * 0x9e3779b9
			start := time.Now()
			p, grid, err := Generate(i+1, seed)
			total += time.Since(start)
			require.NoError(t, err)
			require.Equal(t, n, p.Size)
			require.True(t, p.Valid())
			require.True(t, Verify(p, grid), "level %d, seed %d", i+1, seed)
			checkBoard(t, p, grid)
			wire, err := common.Marshal(example{seed, p, grid})
			require.NoError(t, err)
			h.Write(wire)
		}
		assert.Equal(t, fixture.SHA256[i], fmt.Sprintf("%x", h.Sum(nil)))
		t.Logf("%dx%d: %d legal boards, mean generation %v", n, n, samples, total/samples)
		assert.Less(t, total/samples, 300*time.Microsecond)
	}
}

// Check the witness independently, using the next occurrence in each
// line and comparing each region's digit mask with its measured area.
func checkBoard(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	var areas, digits, blanks [49]int
	given, groups, large := 0, 0, 0
	for r, row := range grid {
		for c, v := range row {
			id := p.Regions[r][c]
			areas[id]++
			digits[id] |= 1 << (v - 1)
			if p.Clues[r][c] > 0 {
				given++
				require.Equal(t, v, p.Clues[r][c])
			} else {
				blanks[id]++
			}
			for k := c + 1; k < p.Size; k++ {
				if row[k] == v {
					require.Greater(t, k-c, v)
					break
				}
			}
			for k := r + 1; k < p.Size; k++ {
				if grid[k][c] == v {
					require.Greater(t, k-r, v)
					break
				}
			}
		}
	}
	for id, k := range areas {
		if k == 0 {
			continue
		}
		groups++
		if k >= 2 {
			large++
		}
		require.LessOrEqual(t, k, 5)
		require.Positive(t, blanks[id])
		require.Equal(t, (1<<k)-1, digits[id])
	}
	require.Contains(t, blanks, 1, "at least one region must give an immediate deduction")
	require.GreaterOrEqual(t, large*100, 85*groups)
	require.GreaterOrEqual(t, given*100, 25*p.Size*p.Size)
	require.LessOrEqual(t, given*100, 38*p.Size*p.Size)
}

func TestVerifyAnySolution(t *testing.T) {
	p := Puzzle{Level: 1, Size: 5}
	var first, other [][]int
	for i := range 5 {
		p.Regions = append(p.Regions, []int{i, i, i, i, i})
		p.Clues = append(p.Clues, make([]int, 5))
		var a, b []int
		for j := range 5 {
			a = append(a, 1+(i+j)%5)
			b = append(b, 1+(i+2*j)%5)
		}
		first, other = append(first, a), append(other, b)
	}
	p.Clues[0][0] = 1
	require.True(t, Verify(p, first))
	require.True(t, Verify(p, other))
	p.Clues[0][1] = 2
	assert.True(t, Verify(p, first))
	assert.False(t, Verify(p, other), "changing a fixed digit")
	assert.False(t, Verify(p, first[:4]))
	assert.False(t, Verify(p, append([][]int{first[0][:4]}, first[1:]...)))
	p.Clues[0][1] = 0
	// A repeated 1 here is far enough from every other 1 in both axes.
	for _, bad := range []int{-1, 0, 1, 6} {
		first[0][3] = bad
		assert.False(t, Verify(p, first), "invalid region digit %d", bad)
	}
	first[0][3] = 4
	// Split the last row [5,1,2,3,4] into a singleton and a group of four.
	p.Regions[4][0] = 5
	require.True(t, p.Valid())
	assert.False(t, Verify(p, first), "5 exceeds the singleton's local limit")
}

func TestVerifyCompleteRippleBoundaries(t *testing.T) {
	// Each row is one region. The two 2s in the second column are three cells
	// apart, and the 2 in the next row is diagonally adjacent.
	grid := [][]int{
		{5, 2, 1, 3, 4},
		{2, 3, 4, 5, 1},
		{3, 4, 5, 1, 2},
		{1, 2, 3, 4, 5},
		{4, 5, 1, 2, 3},
	}
	for _, vertical := range []bool{true, false} {
		p := Puzzle{Level: 1, Size: 5}
		var answer [][]int
		for r := range 5 {
			var regions, row []int
			for c := range 5 {
				y, x := r, c
				if !vertical {
					y, x = c, r
				}
				regions = append(regions, y)
				row = append(row, grid[y][x])
			}
			answer = append(answer, row)
			p.Regions = append(p.Regions, regions)
			p.Clues = append(p.Clues, make([]int, 5))
		}
		p.Clues[0][0] = 5
		require.True(t, Verify(p, answer), "distance 3 and diagonal 2s, vertical=%t", vertical)
		// Move the entire strip to preserve all region permutations.
		// The only distance violation is now a pair of 2s at distance 2.
		if vertical {
			answer[2], answer[3] = answer[3], answer[2]
		} else {
			for _, row := range answer {
				row[2], row[3] = row[3], row[2]
			}
		}
		assert.False(t, Verify(p, answer), "distance 2, vertical=%t", vertical)
	}
}

func TestRippleDistance(t *testing.T) {
	// Across different regions distance v fails, v+1 passes.
	for _, vertical := range []bool{true, false} {
		for v := 1; v <= 5; v++ {
			p := Puzzle{Level: 3, Size: 7}
			for i := range 7 {
				row := make([]int, 7)
				for j := range row {
					y, x := i, j
					if !vertical {
						y, x = x, y
					}
					row[j] = 2*y + x/5
				}
				p.Regions = append(p.Regions, row)
				p.Clues = append(p.Clues, make([]int, 7))
			}
			p.Clues[0][0] = v
			for d := v; d <= v+1; d++ {
				y, x := 0, d
				if vertical {
					y, x = x, y
				}
				p.Clues[y][x] = v
				assert.Equal(t, d > v, p.Valid(), "vertical %t v=%d d=%d", vertical, v, d)
				p.Clues[y][x] = 0
			}
		}
	}
}

func TestInvalidPuzzle(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	for _, corrupt := range []func(*Puzzle){
		func(p *Puzzle) { p.Level = 0 }, func(p *Puzzle) { p.Size = 6 },
		func(p *Puzzle) { p.Regions = nil }, func(p *Puzzle) { p.Regions[0] = nil },
		func(p *Puzzle) { p.Clues = nil }, func(p *Puzzle) { p.Clues[0] = nil },
		func(p *Puzzle) { p.Regions[0][0] = -1 }, func(p *Puzzle) { p.Regions[0][0] = 24 },
		func(p *Puzzle) { p.Regions[0][0] = p.Regions[4][4] },
		func(p *Puzzle) { p.Clues[0][0] = 6 }, func(p *Puzzle) { p.Clues[0][0] = -1 },
		func(p *Puzzle) { p.Clues[0][0], p.Clues[0][4] = 1, 1 },
	} {
		p, g, err := Generate(1, 0)
		require.NoError(t, err)
		corrupt(&p)
		assert.False(t, p.Valid())
		assert.False(t, Verify(p, g))
	}
}
