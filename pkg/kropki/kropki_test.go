package kropki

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
	for _, board := range fixture.Boards {
		p, grid, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, p)
		assert.Equal(t, board.Solution, grid)
		assert.True(t, Verify(p, grid))
	}
	// The JS suite hashes the same canonical stream, including the seeds,
	// both dot matrices and every digit of each witness.
	for i, size := range []int{4, 5, 6} {
		const samples = 2048
		digest := sha256.New()
		var duration time.Duration
		for j := range samples {
			seed := uint32(j) * 0x9e3779b9
			start := time.Now()
			p, grid, err := Generate(i+1, seed)
			duration += time.Since(start)
			require.NoError(t, err)
			require.Equal(t, size, p.Size)
			require.True(t, Verify(p, grid), "level %d seed %d", i+1, seed)
			var total [3]int
			for _, axis := range [][][]int{p.HDots, p.VDots} {
				var count [3]int
				for _, row := range axis {
					for _, dot := range row {
						count[dot]++
						total[dot]++
					}
				}
				require.Positive(t, min(count[0], count[1], count[2]))
			}
			require.GreaterOrEqual(t, min(total[0], total[1], total[2]), size)
			wire, err := common.Marshal(example{seed, p, grid})
			require.NoError(t, err)
			digest.Write(wire)
		}
		assert.Equal(t, fixture.SHA256[i], fmt.Sprintf("%x", digest.Sum(nil)))
		t.Logf("%dx%d: %d legal, balanced boards, mean generation %v", size, size, samples, duration/samples)
		assert.Less(t, duration/samples, 20*time.Microsecond)
	}
}

func TestVerifyEveryEdge(t *testing.T) {
	// Replace one edge at a time on an otherwise valid board. Compare with
	// an explicit table, including no dot and the two legal colours of 1:2.
	white := map[[2]int]bool{{1, 2}: true, {2, 3}: true, {3, 4}: true, {4, 5}: true, {5, 6}: true}
	black := map[[2]int]bool{{1, 2}: true, {2, 4}: true, {3, 6}: true}
	p, grid, err := Generate(3, 0)
	require.NoError(t, err)
	for axis, dots := range [][][]int{p.HDots, p.VDots} {
		for r, row := range dots {
			for c, old := range row {
				a, b := grid[r][c], grid[r+axis][c+1-axis]
				pair := [2]int{min(a, b), max(a, b)}
				for dot, valid := range []bool{!white[pair] && !black[pair], white[pair], black[pair]} {
					row[c] = dot
					assert.Equal(t, valid, Verify(p, grid), "axis %d (%d,%d) %v dot %d", axis, r, c, pair, dot)
				}
				row[c] = old
			}
		}
	}
}

func TestVerifyMultipleLatinSquares(t *testing.T) {
	p := Puzzle{Level: 1, Size: 4,
		HDots: [][]int{{0, 1, 2}, {1, 2, 1}, {2, 1, 0}, {1, 0, 1}},
		VDots: [][]int{{0, 1, 2, 1}, {1, 2, 1, 0}, {2, 1, 0, 1}},
	}
	assert.True(t, Verify(p, [][]int{{1, 3, 4, 2}, {3, 4, 2, 1}, {4, 2, 1, 3}, {2, 1, 3, 4}}))
	assert.True(t, Verify(p, [][]int{{3, 1, 2, 4}, {1, 2, 4, 3}, {2, 4, 3, 1}, {4, 3, 1, 2}}))
	// All adjacent pairs obey the dots but entire rows or columns repeat.
	grid := [][]int{{1, 3, 4, 2}, {1, 3, 4, 2}, {1, 3, 4, 2}, {1, 3, 4, 2}}
	p.HDots = [][]int{{0, 1, 2}, {0, 1, 2}, {0, 1, 2}, {0, 1, 2}}
	p.VDots = matrix(3, 4)
	assert.False(t, Verify(p, grid))
	p.HDots = matrix(4, 3)
	p.VDots = [][]int{{0, 0, 0, 0}, {1, 1, 1, 1}, {2, 2, 2, 2}}
	assert.False(t, Verify(p, [][]int{{1, 1, 1, 1}, {3, 3, 3, 3}, {4, 4, 4, 4}, {2, 2, 2, 2}}))
}

func TestMalformedPuzzleAndGrid(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 42)
		require.ErrorIs(t, err, ErrLevel)
	}
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	assert.False(t, Verify(Puzzle{}, nil))
	assert.False(t, Verify(p, grid[:3]))
	assert.False(t, Verify(p, append(grid, grid[0])))
	for _, v := range []int{-1, 0, 5} {
		grid[0][0] = v
		assert.False(t, Verify(p, grid))
	}
	grid[0] = grid[0][:3]
	assert.False(t, Verify(p, grid))
	for _, change := range []func(*Puzzle){
		func(q *Puzzle) { q.Level = 2 }, func(q *Puzzle) { q.Size = 3 },
		func(q *Puzzle) { q.HDots = nil }, func(q *Puzzle) { q.VDots = q.VDots[:2] },
		func(q *Puzzle) { q.HDots[0] = nil }, func(q *Puzzle) { q.VDots[0] = append(q.VDots[0], 0) },
		func(q *Puzzle) { q.HDots[0][0] = -1 }, func(q *Puzzle) { q.VDots[0][0] = 3 },
	} {
		q, g, err := Generate(1, 0)
		require.NoError(t, err)
		change(&q)
		assert.False(t, q.Valid())
		assert.False(t, Verify(q, g))
	}
}
