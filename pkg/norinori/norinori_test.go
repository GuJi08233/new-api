package norinori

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

// Independently check that every ink square has degree one. Count edges
// only down and right to measure orientation and cross-region density.
func checkLayout(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size
	var areas, ink [maxCells / 2]int
	h, v, crossed := 0, 0, 0
	for r, row := range p.Regions {
		for c, id := range row {
			areas[id]++
			if grid[r][c] == 0 {
				continue
			}
			ink[id]++
			degree := 0
			if r > 0 {
				degree += grid[r-1][c]
			}
			if c > 0 {
				degree += grid[r][c-1]
			}
			if c+1 < n && grid[r][c+1] == 1 {
				degree++
				h++
				if row[c+1] != id {
					crossed++
				}
			}
			if r+1 < n && grid[r+1][c] == 1 {
				degree++
				v++
				if p.Regions[r+1][c] != id {
					crossed++
				}
			}
			require.Equal(t, 1, degree)
		}
	}
	require.Positive(t, h)
	require.Positive(t, v)
	require.GreaterOrEqual(t, (h+v)*6, n*n)
	require.GreaterOrEqual(t, crossed*5, (h+v)*2)
	for id, area := range areas[:h+v] {
		require.GreaterOrEqual(t, area, 2)
		require.LessOrEqual(t, area, 7)
		require.Equal(t, 2, ink[id])
	}
}

func rowPuzzle() Puzzle {
	p := Puzzle{Level: 1, Size: 6, Regions: make([][]int, 6)}
	for r := range 6 {
		p.Regions[r] = []int{r, r, r, r, r, r}
	}
	return p
}

func TestVerifyAnySolution(t *testing.T) {
	p := rowPuzzle()
	for _, tc := range []struct {
		name string
		rows [6]string
		ok   bool
	}{
		{"inside and diagonally touching", [6]string{"110000", "001100", "110000", "001100", "110000", "001100"}, true},
		{"two different dominoes per region", [6]string{"101000", "101000", "000101", "000101", "101000", "101000"}, true},
		{"singletons", [6]string{"100010", "001100", "110000", "001100", "110000", "001100"}, false},
		{"square", [6]string{"110000", "110000", "001100", "110000", "001100", "110000"}, false},
		{"bent triple", [6]string{"110000", "010001", "001100", "110000", "001100", "110000"}, false},
		{"row wrap", [6]string{"100001", "001100", "110000", "001100", "110000", "001100"}, false},
		{"four in a region, valid components", [6]string{"110011", "001100", "110000", "001100", "110000", "001100"}, false},
		{"empty region", [6]string{"000000", "001100", "110000", "001100", "110000", "001100"}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			grid := make([][]int, 6)
			for r, row := range tc.rows {
				for _, k := range row {
					grid[r] = append(grid[r], int(k-'0'))
				}
			}
			assert.Equal(t, tc.ok, Verify(p, grid))
		})
	}
}

func TestAlternativeOnGeneratedPartition(t *testing.T) {
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	require.True(t, Verify(p, grid))
	// Rotate the upper-right domino down within its region.
	require.Equal(t, 1, grid[0][5])
	require.Zero(t, grid[1][4])
	grid[0][5], grid[1][4] = 0, 1
	assert.True(t, Verify(p, grid))
}

func TestMalformedBoards(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, grid[:5]))
	grid[0] = grid[0][:5]
	assert.False(t, Verify(p, grid))
	grid[0] = grid[0][:6]
	for _, v := range []int{-1, 2, 100} {
		grid[0][0] = v
		assert.False(t, Verify(p, grid))
	}
	for _, mutate := range []func(*Puzzle){
		func(p *Puzzle) { p.Level = 2 },
		func(p *Puzzle) { p.Size = 0 },
		func(p *Puzzle) { p.Regions = p.Regions[:5] },
		func(p *Puzzle) { p.Regions[1] = nil },
		func(p *Puzzle) { p.Regions[0][0] = -1 },
		func(p *Puzzle) { p.Regions[0][0] = 100 },
		func(p *Puzzle) { p.Regions[0][0] = 6 },                    // singleton
		func(p *Puzzle) { p.Regions[0][0] = 2 },                    // disconnected
		func(p *Puzzle) { p.Regions[0] = []int{6, 6, 6, 6, 6, 6} }, // missing ID
	} {
		bad := rowPuzzle()
		mutate(&bad)
		assert.False(t, bad.Valid())
	}
}
