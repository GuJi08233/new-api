package tapa

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGenerateAndVerifyAcrossSeeds(t *testing.T) {
	for _, level := range []int{1, 2, 3} {
		for seed := uint32(0); seed < 2000; seed++ {
			puzzle, solution, err := Generate(level, seed)
			require.NoError(t, err, "level %d seed %d", level, seed)
			require.True(t, Verify(puzzle, solution), "level %d seed %d", level, seed)
			black := 0
			for _, row := range solution {
				for _, cell := range row {
					black += cell
				}
			}
			require.Positive(t, black)
			require.Less(t, black, puzzle.Size*puzzle.Size)
			composite := 0
			for _, row := range puzzle.Clues {
				for _, clue := range row {
					if len(clue) > 1 {
						composite++
					}
				}
			}
			require.GreaterOrEqual(t, composite, 2, "level %d seed %d", level, seed)
		}
	}
}

func TestVerifyWallAndCircularClues(t *testing.T) {
	// Each rejection violates one rule. Coordinates are zero-based, encoded
	// as 10*row + column, with the only clue at (2,2).
	bridge := []int{11, 21, 1, 2, 3, 4, 14, 24, 23}
	for _, tc := range []struct {
		name        string
		clue, black []int
		want        bool
	}{
		{"white with zero clue", []int{0}, nil, false},
		{"distant wall", []int{0}, []int{0, 1}, true},
		{"ink on clue", []int{0}, []int{22}, false},
		{"diagonal islands", []int{0}, []int{3, 4, 15, 25}, false},
		{"solid square", []int{0}, []int{44, 45, 54, 55}, false},
		{"first and last are one run", []int{2}, []int{11, 21}, true},
		{"split across origin", []int{1, 1}, []int{11, 21}, false},
		{"compound unordered", []int{2, 1}, bridge, true},
		{"one short", []int{1, 1}, bridge, false},
		{"one extra", []int{2, 2}, bridge, false},
		{"same total different runs", []int{3}, bridge, false},
		{"closed ring", []int{8}, []int{11, 12, 13, 23, 33, 32, 31, 21}, true},
		{"almost closed", []int{7}, []int{11, 12, 13, 23, 33, 32, 31, 21}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := Puzzle{Level: 1, Size: 6, Clues: make([][][]int, 6)}
			for r := range p.Clues {
				p.Clues[r] = make([][]int, 6)
			}
			p.Clues[2][2] = tc.clue
			grid := matrix(6, 6)
			for _, i := range tc.black {
				grid[i/10][i%10] = 1
			}
			assert.Equal(t, tc.want, Verify(p, grid))
		})
	}
}

func TestVerifyAcceptsDifferentSolutionToGeneratedClues(t *testing.T) {
	p, original, err := Generate(2, 0)
	require.NoError(t, err)
	other := slices.Clone(original)
	other[2] = slices.Clone(original[2])
	other[2][4] ^= 1
	require.NotEqual(t, original, other)
	assert.True(t, Verify(p, original))
	assert.True(t, Verify(p, other))
}

func TestGoldenBoardsAreValid(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture struct {
		Boards []struct {
			Seed     uint32  `json:"seed"`
			Puzzle   Puzzle  `json:"puzzle"`
			Solution [][]int `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &fixture))
	require.Len(t, fixture.Boards, 12)
	for _, board := range fixture.Boards {
		require.True(t, Verify(board.Puzzle, board.Solution))
		generated, solution, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		require.Equal(t, board.Puzzle, generated)
		require.Equal(t, board.Solution, solution)
	}
}
