package kenken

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
	var vectors []struct {
		Seed       uint32 `json:"seed"`
		Puzzle     Puzzle `json:"puzzle"`
		Solution   []int  `json:"solution"`
		WrongCages []int  `json:"wrong_cages"`
	}
	require.NoError(t, common.Unmarshal(data, &vectors))
	sizes := map[int]int{}
	operators := map[string]bool{}
	for _, v := range vectors {
		p, err := Generate(v.Puzzle.Difficulty, v.Seed)
		require.NoError(t, err)
		require.Equal(t, v.Puzzle.Cages, p.Cages, "seed %d", v.Seed)
		require.Equal(t, v.Puzzle.Size, p.Size)
		require.Equal(t, v.Solution, p.Solution)
		assert.True(t, Verify(&v.Puzzle, v.Solution))
		assert.False(t, Verify(&v.Puzzle, v.WrongCages), "Latin square with wrong clues")
		sizes[p.Difficulty] = p.Size

		for index, c := range p.Cages {
			// Keep the Latin square unchanged and invalidate just this clue.
			p.Cages[index].Target++
			assert.False(t, Verify(p, v.Solution), "seed %d, cage %v", v.Seed, c)
			p.Cages[index] = c
			require.NotEmpty(t, c.Cells)
			require.LessOrEqual(t, len(c.Cells), 4)
			operators[c.Op] = true
			assert.Equal(t, len(c.Cells) == 1, c.Op == "")
			if c.Op == "−" || c.Op == "÷" {
				require.Len(t, c.Cells, 2)
			}
			// Traverse only orthogonal edges, including bent and branched cages.
			visited := []int{c.Cells[0]}
			for i := 0; i < len(visited); i++ {
				a := visited[i]
				for _, b := range c.Cells {
					dx := a%p.Size - b%p.Size
					dy := a/p.Size - b/p.Size
					if dx*dx+dy*dy == 1 && !slices.Contains(visited, b) {
						visited = append(visited, b)
					}
				}
			}
			assert.ElementsMatch(t, c.Cells, visited)
		}
	}
	assert.Equal(t, map[int]int{1: 4, 2: 5, 3: 6}, sizes)
	assert.Equal(t, map[string]bool{"": true, "+": true, "−": true, "×": true, "÷": true}, operators)
	for _, difficulty := range []int{0, 4} {
		_, err := Generate(difficulty, 0)
		assert.ErrorIs(t, err, ErrDifficulty)
	}
}

func TestVerifyRequiresLatinSquareEvenWhenCagesMatch(t *testing.T) {
	p := &Puzzle{Size: 4}
	for i := 0; i < 16; i += 4 {
		p.Cages = append(p.Cages, Cage{[]int{i, i + 1, i + 2, i + 3}, "+", 10})
	}
	grid := []int{1, 2, 3, 4, 2, 3, 4, 1, 3, 4, 1, 2, 4, 1, 2, 3}
	require.True(t, Verify(p, grid))
	assert.False(t, Verify(p, grid[:15]))
	assert.False(t, Verify(p, append(grid, 1)))
	assert.False(t, Verify(p, slices.Repeat([]int{1, 2, 3, 4}, 4)))
	assert.False(t, Verify(p, []int{1, 1, 4, 4, 2, 2, 3, 3, 3, 3, 2, 2, 4, 4, 1, 1}))
	assert.False(t, Verify(p, []int{0, 2, 3, 5, 2, 3, 5, 0, 3, 5, 0, 2, 5, 0, 2, 3}))

	p.Cages = append(p.Cages[1:], Cage{[]int{0, 1}, "÷", 2}, Cage{[]int{2, 3}, "÷", 1})
	assert.False(t, Verify(p, grid), "4/3 must not truncate to 1")
	p.Cages[4].Op = "−"
	assert.True(t, Verify(p, grid))
	p.Cages[4].Cells = []int{0, 1}
	assert.False(t, Verify(p, grid), "cannot cover a cell twice")
	p.Cages[4].Cells = []int{2, 16}
	assert.False(t, Verify(p, grid))
}

func TestVerifyRejectsInvalidCageLayout(t *testing.T) {
	grid := []int{1, 2, 3, 4, 2, 3, 4, 1, 3, 4, 1, 2, 4, 1, 2, 3}
	for _, tc := range []struct {
		name  string
		cages []Cage
	}{
		{"disconnected", []Cage{{[]int{0, 2}, "+", 4}, {[]int{1, 3}, "+", 6}}},
		{"row wrap", []Cage{{[]int{0, 1, 2}, "+", 6}, {[]int{3, 4}, "+", 6}, {[]int{5, 6, 7}, "+", 8}}},
		{"three-cell subtraction", []Cage{{[]int{0, 1, 2}, "−", 1}, {[]int{3}, "", 4}}},
		{"three-cell division", []Cage{{[]int{0, 1, 2}, "÷", 2}, {[]int{3}, "", 4}}},
		{"missing cells", []Cage{{[]int{0, 1}, "+", 3}}},
		{"unknown operation", []Cage{{[]int{0, 1, 2, 3}, "?", 10}}},
	} {
		p := &Puzzle{Size: 4, Cages: tc.cages}
		for i := 4; i < len(grid); i++ {
			if slices.ContainsFunc(tc.cages, func(c Cage) bool { return slices.Contains(c.Cells, i) }) {
				continue
			}
			p.Cages = append(p.Cages, Cage{Cells: []int{i}, Target: grid[i]})
		}
		assert.False(t, Verify(p, grid), tc.name)
	}
}
