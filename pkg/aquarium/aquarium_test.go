package aquarium

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGolden(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Boards []struct {
			Seed     uint32  `json:"seed"`
			Puzzle   Puzzle  `json:"puzzle"`
			Solution [][]int `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	seen := map[int][]uint32{}
	for _, b := range golden.Boards {
		d := b.Puzzle.Difficulty
		p, grid, err := Generate(d, b.Seed)
		require.NoError(t, err)
		require.Equal(t, b.Puzzle, p)
		require.Equal(t, b.Solution, grid)
		assert.True(t, Verify(p, b.Solution))
		seen[d] = append(seen[d], b.Seed)
	}
	for d := 1; d <= 3; d++ {
		assert.ElementsMatch(t, []uint32{0, 42, 0xffffffff}, seen[d])
	}
}

func TestGeneratedTanksAndWaterlines(t *testing.T) {
	for d, n := range []int{5, 6, 7} {
		// Spread the deterministic sample across the uint32 domain.
		for i := range 1024 {
			seed := uint32(i) * 0x9e3779b9
			p, grid, err := Generate(d+1, seed)
			require.NoError(t, err)
			require.Equal(t, n, p.Size)
			require.True(t, Verify(p, grid), "level %d seed %d", d+1, seed)
			rows, cols := make([]int, n), make([]int, n)
			groups := make(map[int][]int)
			total := 0
			for r, row := range grid {
				for c, value := range row {
					id := p.Tanks[r][c]
					groups[id] = append(groups[id], r*n+c)
					rows[r] += value
					cols[c] += value
					total += value
				}
			}
			require.Equal(t, rows, p.RowClues)
			require.Equal(t, cols, p.ColClues)
			require.GreaterOrEqual(t, total*100, 35*n*n)
			require.LessOrEqual(t, total*100, 65*n*n)
			for _, axis := range [][]int{rows, cols} {
				mixed := 0
				for _, count := range axis {
					if count > 0 && count < n {
						mixed++
					}
				}
				require.GreaterOrEqual(t, mixed, 3, "trivial clues at seed %d", seed)
			}
			partial := 0
			// Check every wet/dry pair directly. For connectivity, grow a
			// component using Manhattan distance, independently of Valid.
			for id, cells := range groups {
				connected := map[int]bool{cells[0]: true}
				water := 0
				for _, a := range cells {
					water += grid[a/n][a%n]
					for _, b := range cells {
						if grid[a/n][a%n] == 1 && b/n >= a/n {
							require.Equal(t, 1, grid[b/n][b%n], "tank %d seed %d", id, seed)
						}
					}
				}
				if water > 0 && water < len(cells) {
					partial++
				}
				for len(connected) < len(cells) {
					before := len(connected)
					for _, a := range cells {
						for b := range connected {
							dx, dy := a%n-b%n, a/n-b/n
							if dx*dx+dy*dy == 1 {
								connected[a] = true
								break
							}
						}
					}
					require.Greater(t, len(connected), before, "disconnected tank %d seed %d", id, seed)
				}
			}
			require.GreaterOrEqual(t, partial, d+2, "too few intermediate waterlines at seed %d", seed)
		}
	}
}

func TestVerifyUsesCluesAndGravity(t *testing.T) {
	p := Puzzle{
		Difficulty: 1, Size: 5,
		Tanks: [][]int{
			{0, 1, 0, 2, 3}, {0, 0, 0, 4, 5}, {6, 7, 8, 9, 10},
			{11, 12, 13, 14, 15}, {16, 17, 13, 18, 19},
		},
		RowClues: []int{2, 3, 2, 2, 2}, ColClues: []int{2, 3, 2, 2, 2},
	}
	grid := [][]int{
		{0, 1, 0, 1, 0}, {1, 1, 1, 0, 0}, {1, 0, 0, 0, 1},
		{0, 1, 0, 0, 1}, {0, 0, 1, 1, 0},
	}
	require.True(t, Verify(p, grid))
	assert.True(t, Verify(p, [][]int{grid[0], grid[1], grid[3], grid[2], grid[4]}))
	for name, bad := range map[string][][]int{
		"split row across a gap": {{1, 0, 0, 1, 0}, grid[1], grid[3], grid[3], grid[4]},
		"water above air":        {grid[0], grid[1], grid[2], grid[4], grid[3]},
		"wrong column only":      {grid[0], grid[1], grid[3], grid[3], grid[4]},
		"wrong row only":         {grid[0], grid[1], {0, 0, 0, 0, 1}, {1, 1, 0, 0, 1}, grid[4]},
		"missing":                nil, "short": grid[:4], "long": append(slices.Clone(grid), grid[0]),
		"ragged":    {grid[0][:4], grid[1], grid[2], grid[3], grid[4]},
		"nonbinary": {grid[0], grid[1], {2, -1, 0, 0, 1}, {-1, 2, 0, 0, 1}, grid[4]},
	} {
		assert.False(t, Verify(p, bad), name)
	}
}

func TestInvalidPuzzles(t *testing.T) {
	for _, d := range []int{-1, 0, 4} {
		_, _, err := Generate(d, 42)
		require.ErrorIs(t, err, ErrDifficulty)
	}
	for name, edit := range map[string]func(*Puzzle){
		"disconnected":  func(p *Puzzle) { p.Tanks[4][4] = p.Tanks[0][0] },
		"negative tank": func(p *Puzzle) { p.Tanks[0][0] = -1 },
		"ragged":        func(p *Puzzle) { p.Tanks[1] = nil },
		"size":          func(p *Puzzle) { p.Size++ },
		"level":         func(p *Puzzle) { p.Difficulty++ },
		"missing clues": func(p *Puzzle) { p.ColClues = nil },
		"clue range":    func(p *Puzzle) { p.RowClues[0] = 6 },
		"clue totals":   func(p *Puzzle) { p.RowClues[0]-- },
	} {
		p, grid, err := Generate(1, 42)
		require.NoError(t, err)
		edit(&p)
		assert.False(t, p.Valid(), name)
		assert.False(t, Verify(p, grid), name)
	}
}

func TestVerifyRequiresWaterBelowAcrossSeparateLegs(t *testing.T) {
	// Water in the left leg forces the bottom of the right leg to fill,
	// even when the entire layer connecting the two legs stays dry.
	p := Puzzle{
		Difficulty: 1, Size: 5,
		Tanks: [][]int{
			{0, 0, 0, 2, 3}, {0, 1, 0, 4, 5}, {6, 7, 0, 9, 10},
			{11, 12, 13, 14, 15}, {16, 17, 13, 18, 19},
		},
		RowClues: []int{2, 2, 3, 2, 2}, ColClues: []int{2, 2, 3, 2, 2},
	}
	grid := [][]int{
		{0, 0, 0, 1, 1}, {1, 0, 1, 0, 0}, {0, 1, 1, 1, 0},
		{1, 1, 0, 0, 0}, {0, 0, 1, 0, 1},
	}
	require.True(t, Verify(p, grid))
	// A 2x2 exchange preserves both clue vectors and leaves the wet cells
	// in each tank row at the same height, but now there is air below them.
	grid[2], grid[3] = []int{1, 1, 0, 1, 0}, []int{0, 1, 1, 0, 0}
	assert.False(t, Verify(p, grid))
}
