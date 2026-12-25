package mosaic

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestMosaicGolden(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Boards []struct {
			Seed     uint32 `json:"seed"`
			Puzzle   Puzzle `json:"puzzle"`
			Solution []int  `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	seeds := map[int][]uint32{}
	for _, b := range golden.Boards {
		d := b.Puzzle.Difficulty
		p, solution, err := Generate(d, b.Seed)
		require.NoError(t, err)
		assert.Equal(t, b.Puzzle, p)
		assert.Equal(t, b.Solution, solution)
		require.True(t, Verify(b.Puzzle, b.Solution))
		// Every square of a generated board is constrained, including
		// unnumbered edges and corners. Check with the independent verifier.
		for i := range solution {
			solution[i] ^= 1
			assert.False(t, Verify(b.Puzzle, solution), "level %d seed %d cell %d", d, b.Seed, i)
			solution[i] ^= 1
		}
		seeds[d] = append(seeds[d], b.Seed)
	}
	for d := 1; d <= 3; d++ {
		assert.ElementsMatch(t, []uint32{0, 42, 0x80000000, 0xffffffff}, seeds[d])
	}
}

// Solve from scratch using only the two elementary Fill-a-Pix deductions.
// Never consult the generator's order, area lists or witness.
func deduceMosaic(p Puzzle) []int {
	n := p.Size
	grid := make([]int, n*n)
	for i := range grid {
		grid[i] = -1
	}
	for {
		progress := false
		for i, clue := range p.Clues {
			if clue < 0 {
				continue
			}
			left := clue
			var unknown []int
			for j, cell := range grid {
				dy, dx := i/n-j/n, i%n-j%n
				if dy*dy > 1 || dx*dx > 1 {
					continue
				}
				if cell < 0 {
					unknown = append(unknown, j)
				} else {
					left -= cell
				}
			}
			if left != 0 && left != len(unknown) {
				continue
			}
			for _, j := range unknown {
				grid[j] = left / len(unknown)
				progress = true
			}
		}
		if !progress {
			return grid
		}
	}
}

func TestMosaicAllLevelsSolvableByDeduction(t *testing.T) {
	for index, n := range []int{5, 7, 9} {
		d := index + 1
		images := map[[81]byte]bool{}
		// Spread the deterministic sample across the uint32 seed space.
		for k := range 1024 {
			seed := uint32(k) * 0x9e3779b9
			p, answer, err := Generate(d, seed)
			require.NoError(t, err)
			require.Equal(t, d, p.Difficulty)
			require.Equal(t, n, p.Size)
			require.True(t, Verify(p, answer), "level %d seed %d", d, seed)
			require.Equal(t, answer, deduceMosaic(p), "level %d seed %d", d, seed)
			var image [81]byte
			black, clues := 0, 0
			for i, cell := range answer {
				image[i] = byte(cell)
				black += cell
				if p.Clues[i] >= 0 {
					clues++
				}
			}
			images[image] = true
			assert.GreaterOrEqual(t, 100*black, 40*n*n)
			assert.LessOrEqual(t, 100*black, 65*n*n)
			assert.GreaterOrEqual(t, 100*clues, 40*n*n)
			assert.LessOrEqual(t, 100*clues, 65*n*n)
		}
		assert.Greater(t, len(images), 900, "level %d needs varied images", d)
	}
}

func TestMosaicVerifyAcceptsAnyMatchingBitmap(t *testing.T) {
	p := Puzzle{Difficulty: 1, Size: 5, Clues: []int{
		1, -1, 2, -1, 0,
		-1, -1, -1, -1, -1,
		-1, -1, 3, -1, -1,
		-1, -1, -1, -1, -1,
		-1, -1, -1, -1, 1,
	}}
	grid := []int{
		1, 0, 1, 0, 0,
		0, 0, 1, 0, 0,
		0, 1, 1, 0, 0,
		0, 0, 0, 0, 0,
		0, 0, 0, 0, 1,
	}
	require.True(t, Verify(p, grid))
	alternate := slices.Clone(grid)
	alternate[0], alternate[5] = 0, 1
	require.True(t, Verify(p, alternate))
	// The rightmost cell of one row is never next to the leftmost
	// cell of the following row. Unconstrained cells are allowed.
	alternate[14] = 1
	assert.True(t, Verify(p, alternate))
	for _, i := range []int{0, 2, 4, 6, 11, 12, 18, 24} {
		bad := slices.Clone(grid)
		bad[i] ^= 1
		assert.False(t, Verify(p, bad), "changed cell %d", i)
	}
	for _, v := range []int{-1, 2} {
		bad := slices.Clone(grid)
		bad[20] = v
		assert.False(t, Verify(p, bad))
	}
	for _, bad := range [][]int{nil, grid[1:], append(slices.Clone(grid), 0)} {
		assert.False(t, Verify(p, bad))
	}
}

func TestMosaicBoundsAndClippedClues(t *testing.T) {
	for _, d := range []int{-1, 0, 4} {
		_, _, err := Generate(d, 42)
		require.ErrorIs(t, err, ErrDifficulty)
	}
	grid := make([]int, 25)
	p := Puzzle{Difficulty: 1, Size: 5, Clues: make([]int, 25)}
	for i := range grid {
		grid[i] = 1
		p.Clues[i] = -1
	}
	assert.False(t, Verify(p, grid))
	p.Clues[0], p.Clues[2], p.Clues[12] = 4, 6, 9
	require.True(t, Verify(p, grid))
	for _, i := range []int{0, 2, 12} {
		p.Clues[i]++
		assert.False(t, p.Valid())
		p.Clues[i]--
	}
	for _, bad := range []Puzzle{{0, 0, nil}, {2, 5, p.Clues}, {1, 6, p.Clues}, {1, 5, p.Clues[1:]}} {
		assert.False(t, Verify(bad, grid))
	}
	p.Clues[24] = -2
	assert.False(t, p.Valid())
}
