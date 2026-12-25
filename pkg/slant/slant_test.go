package slant

import (
	"crypto/sha256"
	"fmt"
	"os"
	"testing"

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
	seeds := map[int][]uint32{}
	for _, board := range fixture.Boards {
		p, solution, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, p)
		assert.Equal(t, board.Solution, solution)
		require.True(t, Verify(p, solution))
		checkForest(t, p, solution)
		seeds[p.Level] = append(seeds[p.Level], board.Seed)
	}
	require.Len(t, fixture.SHA256, 3)
	for i, size := range []int{5, 7, 9} {
		level := i + 1
		assert.ElementsMatch(t, []uint32{
			0, 1, 2, 42, 65535, 65536,
			1001027, 2148484675, // Uniform initial orientations in the 5×5 generator.
			0x7ffffffe, 0x7fffffff, 0x80000000, 0x80000001, 0xfffffffe, 0xffffffff,
		}, seeds[level])
		// Odd stride distributes the ordered corpus across the uint32 range.
		// Both implementations hash the complete boards in the same order.
		digest := sha256.New()
		for j := range 2048 {
			seed := uint32(j) * 0x9e3779b9
			p, grid, err := Generate(level, seed)
			require.NoError(t, err)
			require.Equal(t, size, p.Size)
			require.True(t, Verify(p, grid), "level %d seed %d", level, seed)
			checkForest(t, p, grid)
			wire, err := common.Marshal(example{seed, p, grid})
			require.NoError(t, err)
			digest.Write(wire)
		}
		assert.Equal(t, fixture.SHA256[i], fmt.Sprintf("%x", digest.Sum(nil)))
	}
}

// Independent oracle: count incident edges and peel leaves. Any edge left
// after peeling would belong to a component containing a cycle.
func checkForest(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size + 1
	neighbors := make([][]int, n*n)
	slashes := 0
	for r, row := range grid {
		for c, value := range row {
			a := r*n + c
			b := a + n + 1
			if value == 1 {
				a++
				b--
				slashes++
			}
			neighbors[a] = append(neighbors[a], b)
			neighbors[b] = append(neighbors[b], a)
		}
	}
	require.Positive(t, slashes)
	require.Less(t, slashes, p.Size*p.Size)
	deg := make([]int, len(neighbors))
	var leaves []int
	for i, adj := range neighbors {
		deg[i] = len(adj)
		if clue := p.Clues[i/n][i%n]; clue >= 0 && clue != deg[i] {
			require.Equal(t, clue, deg[i], "vertex %d", i)
		}
		if deg[i] == 1 {
			leaves = append(leaves, i)
		}
	}
	remaining := p.Size * p.Size
	for len(leaves) > 0 {
		v := leaves[0]
		leaves = leaves[1:]
		deg[v] = 0
		for _, u := range neighbors[v] {
			if deg[u] == 0 {
				continue
			}
			remaining--
			deg[u]--
			if deg[u] == 1 {
				leaves = append(leaves, u)
			}
		}
	}
	require.Zero(t, remaining)
}

func TestVerifyAcceptsAlternateSolutions(t *testing.T) {
	p, grid, err := Generate(2, 0)
	require.NoError(t, err)
	require.True(t, Verify(p, grid))
	grid[4][6] = 3 - grid[4][6]
	checkForest(t, p, grid)
	assert.True(t, Verify(p, grid))
	// Change exactly one corner by one, keeping it within its legal range.
	p.Clues[0][0] = 1 - p.Clues[0][0]
	require.True(t, p.Valid())
	assert.False(t, Verify(p, grid))
}

func TestVerifyRejectsCyclesWithAllCluesMatched(t *testing.T) {
	for _, rows := range [][]string{
		{"12111", "21111", "11111", "11111", "11111"},
		{"11211", "11121", "21111", "12111", "11111"},
	} {
		grid := make([][]int, 5)
		for r, row := range rows {
			for _, value := range row {
				grid[r] = append(grid[r], int(value-'0'))
			}
		}
		p := Puzzle{Level: 1, Size: 5, Clues: degrees(5, grid)}
		require.True(t, p.Valid())
		assert.False(t, Verify(p, grid))
	}
}

func TestInvalidSlantBoards(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	for _, change := range []func(*Puzzle){
		func(p *Puzzle) { p.Level = 0 },
		func(p *Puzzle) { p.Size = 6 },
		func(p *Puzzle) { p.Clues = p.Clues[:5] },
		func(p *Puzzle) { p.Clues[0][0] = -2 },
		func(p *Puzzle) { p.Clues[0][0] = 5 },
	} {
		bad, solution, err := Generate(1, 42)
		require.NoError(t, err)
		change(&bad)
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, solution))
	}
	p, solution, err := Generate(1, 42)
	require.NoError(t, err)
	assert.False(t, Verify(p, solution[:4]))
	assert.False(t, Verify(p, append(solution, solution[0])))
	for _, v := range []int{0, -1, 3, '/', 'x'} {
		solution[0][0] = v
		assert.False(t, Verify(p, solution))
	}
}

func BenchmarkGenerate(b *testing.B) {
	for level := 1; level <= 3; level++ {
		b.Run(fmt.Sprint(level), func(b *testing.B) {
			var seed uint32
			for b.Loop() {
				if _, _, err := Generate(level, seed); err != nil {
					b.Fatal(err)
				}
				seed++
			}
		})
	}
}
