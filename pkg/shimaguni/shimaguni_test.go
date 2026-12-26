package shimaguni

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
		assert.LessOrEqual(t, duration/samples, 5*time.Millisecond)
	}
}

func checkLayout(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	count := len(p.Clues)
	lower, upper := [...]int{7, 12, 18}[p.Level-1], [...]int{9, 15, 22}[p.Level-1]
	require.True(t, count >= lower && count <= upper)
	area, land := make([]int, count), make([]int, count)
	pairs := map[[2]int]bool{}
	for r, row := range p.Regions {
		for c, id := range row {
			area[id]++
			land[id] += grid[r][c]
			if grid[r][c] == 0 {
				continue
			}
			for _, point := range [][2]int{{r - 1, c}, {r, c - 1}} {
				y, x := point[0], point[1]
				if y >= 0 && x >= 0 && grid[y][x] == 1 && p.Regions[y][x] != id {
					other := p.Regions[y][x]
					pairs[[2]int{min(id, other), max(id, other)}] = true
				}
			}
		}
	}
	shown := 0
	distinct := map[int]bool{}
	for id, k := range p.Clues {
		require.True(t, area[id] >= 3 && area[id] <= 6 && land[id] > 0 && land[id] < area[id])
		if k > 0 {
			shown++
			require.Equal(t, k, land[id])
		}
		distinct[land[id]] = true
	}
	require.True(t, shown*100 >= count*65 && shown*100 <= count*85 && count-shown >= 2)
	require.GreaterOrEqual(t, len(distinct), 3)
	require.GreaterOrEqual(t, len(pairs), 2)
	for pair := range pairs {
		require.NotEqual(t, land[pair[0]], land[pair[1]])
	}
}

func TestVerifyPublicRules(t *testing.T) {
	// One country per row. Adjacent rows can have equal areas if
	// their islands touch only diagonally or are separated by water.
	p := Puzzle{1, 6, square(6), []int{2, NoClue, NoClue, 1, 1, 6}}
	for r, row := range p.Regions {
		for c := range row {
			row[c] = r
		}
	}
	grid := [][]int{
		{1, 1, 0, 0, 0, 0},
		{1, 1, 1, 1, 0, 0},
		{0, 1, 0, 0, 0, 0},
		{0, 0, 0, 0, 0, 1},
		{0, 0, 0, 1, 0, 0},
		{1, 1, 1, 1, 1, 1},
	}
	require.True(t, Verify(p, grid))
	for _, tc := range []struct {
		name  string
		row   int
		cells []int
		ok    bool
	}{
		{"alternative touches unequal", 1, []int{1, 1, 1, 0, 0, 0}, true},
		{"no island zero clue", 1, make([]int, 6), false},
		{"no island minus one", 2, make([]int, 6), false},
		{"split despite bridge outside country", 0, []int{1, 0, 1, 0, 0, 0}, false},
		{"unclued split", 2, []int{0, 1, 0, 1, 0, 0}, false},
		{"wrong area", 0, []int{1, 1, 1, 0, 0, 0}, false},
		{"equal boundary", 1, []int{0, 1, 1, 0, 0, 0}, false},
		{"equal unclued", 2, []int{1, 1, 1, 1, 0, 0}, false},
		{"ragged", 1, []int{1}, false},
		{"nonbinary", 2, []int{0, 1, 0, 2, 0, 0}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			other := append([][]int(nil), grid...)
			other[tc.row] = tc.cells
			assert.Equal(t, tc.ok, Verify(p, other))
		})
	}
}

func TestMalformed(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 1)
		assert.ErrorIs(t, err, ErrLevel)
	}
	p, g, err := Generate(1, 0)
	require.NoError(t, err)
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, g[:5]))
	for _, bad := range []Puzzle{{}, {2, 6, p.Regions, p.Clues}, {1, 6, p.Regions[:5], p.Clues}, {1, 6, p.Regions, nil}, {1, 6, p.Regions, append(p.Clues, 0)}} {
		assert.False(t, Verify(bad, g))
	}
	for _, k := range []int{-2, 37} {
		p.Clues[0] = k
		assert.False(t, p.Valid())
	}
	p.Clues[0] = 0
	assert.False(t, p.Valid(), "zero is not a clue or the no-clue sentinel")
	p.Clues[0] = NoClue
	for _, id := range []int{-1, len(p.Clues), p.Regions[5][5]} {
		p.Regions[0][0] = id
		assert.False(t, p.Valid())
	}
	p.Regions[0] = nil
	assert.False(t, p.Valid())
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
