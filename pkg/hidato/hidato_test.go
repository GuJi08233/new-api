package hidato

import (
	"crypto/sha256"
	"fmt"
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenBoard struct {
	Seed     uint32  `json:"seed"`
	Puzzle   Puzzle  `json:"puzzle"`
	Solution [][]int `json:"solution"`
}

// Both implementations compare the same boundary examples and the SHA-256
// of the concatenated compact JSON boards in seed order.
func TestGenerateGoldenBoards(t *testing.T) {
	var golden struct {
		Boards  []goldenBoard `json:"boards"`
		Digests []string      `json:"sha256"`
	}
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Len(t, golden.Boards, 18)
	require.Len(t, golden.Digests, 3)
	for _, board := range golden.Boards {
		p, solution, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, p)
		assert.Equal(t, board.Solution, solution)
	}
	for index, size := range []int{5, 6, 7} {
		hash := sha256.New()
		for i := 0; i < 2048; i++ {
			seed := uint32(i) * 0x9e3779b9
			p, solution, err := Generate(index+1, seed)
			require.NoError(t, err)
			require.Equal(t, size, p.Size)
			require.True(t, Verify(p, solution), "level %d seed %d", index+1, seed)
			encoded, err := common.Marshal(goldenBoard{seed, p, solution})
			require.NoError(t, err)
			hash.Write(encoded)
		}
		assert.Equal(t, golden.Digests[index], fmt.Sprintf("%x", hash.Sum(nil)))
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		assert.ErrorIs(t, err, ErrLevel)
	}
}

func TestVerifierAcceptsAlternateLegalPathAndRejectsInvalidBoards(t *testing.T) {
	puzzle, grid, err := Generate(1, 0)
	require.NoError(t, err)
	require.True(t, Verify(puzzle, grid))
	// These two consecutive numbers can trade places at an unmarked turn.
	alternate := slices.Clone(grid)
	alternate[0] = slices.Clone(grid[0])
	alternate[0][0], alternate[0][1] = grid[0][1], grid[0][0]
	require.NotEqual(t, grid, alternate)
	assert.True(t, Verify(puzzle, alternate))
	puzzle.Clues[0][0] = grid[0][0]
	assert.False(t, Verify(puzzle, alternate), "the extra clue must be respected")
	puzzle.Clues[0][0] = 0
	alternate[0][0], alternate[0][1] = grid[1][1], grid[0][1]
	alternate[1] = slices.Clone(grid[1])
	alternate[1][1] = grid[0][0]
	assert.False(t, Verify(puzzle, alternate), "a permutation with a gap in the chain")
	for _, bad := range []int{-1, 0, 26, grid[0][1]} {
		alternate[0][0] = bad
		alternate[1][1] = grid[1][1]
		assert.False(t, Verify(puzzle, alternate))
	}
	assert.False(t, Verify(puzzle, grid[:4]))
	alternate[0] = grid[0][:4]
	assert.False(t, Verify(puzzle, alternate))
	assert.False(t, Verify(Puzzle{}, grid))
}

func TestPuzzleValidationRejectsMalformedClues(t *testing.T) {
	puzzle, _, err := Generate(2, 17)
	require.NoError(t, err)
	for name, mutate := range map[string]func(*Puzzle){
		"missing start": func(p *Puzzle) {
			for row := range p.Clues {
				for col := range p.Clues[row] {
					if p.Clues[row][col] == 1 {
						p.Clues[row][col] = 0
						return
					}
				}
			}
		},
		"duplicate clue": func(p *Puzzle) {
			for row := range p.Clues {
				for col := range p.Clues[row] {
					if p.Clues[row][col] != 0 && p.Clues[row][col] != 1 {
						p.Clues[row][col] = 1
						return
					}
				}
			}
		},
		"wrong range": func(p *Puzzle) { p.Clues[0][0] = p.Size*p.Size + 1 },
		"ragged":      func(p *Puzzle) { p.Clues[0] = p.Clues[0][:1] },
	} {
		t.Run(name, func(t *testing.T) {
			copy := Puzzle{Level: puzzle.Level, Size: puzzle.Size, Clues: make([][]int, len(puzzle.Clues))}
			for row := range puzzle.Clues {
				copy.Clues[row] = append([]int(nil), puzzle.Clues[row]...)
			}
			mutate(&copy)
			assert.False(t, copy.Valid())
		})
	}
}
