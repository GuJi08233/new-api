package heyawake

import (
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestHeyawakeGolden(t *testing.T) {
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture struct {
		Boards []struct {
			Seed     uint32
			Puzzle   Puzzle
			Solution [][]int
		}
	}
	require.NoError(t, common.Unmarshal(raw, &fixture))
	seeds := map[int][]uint32{}
	for _, board := range fixture.Boards {
		level := board.Puzzle.Level
		seeds[level] = append(seeds[level], board.Seed)
		t.Run(fmt.Sprintf("%d/%d", level, board.Seed), func(t *testing.T) {
			p, grid, err := Generate(level, board.Seed)
			require.NoError(t, err)
			assert.Equal(t, board.Puzzle, p)
			assert.Equal(t, board.Solution, grid)
			assert.True(t, Verify(p, grid))
		})
	}
	for level := 1; level <= 3; level++ {
		assert.ElementsMatch(t, []uint32{0, 1, 21, 42, 65535, 65536, 2147483647, 2147483648, 2147483649, 4294967294, 4294967295}, seeds[level])
	}
}

func TestHeyawakeGeneratedBoards(t *testing.T) {
	const samples = 2000
	for i, size := range []int{6, 8, 10} {
		t.Run(fmt.Sprint(size), func(t *testing.T) {
			var elapsed time.Duration
			for seed := range samples {
				start := time.Now()
				p, grid, err := Generate(i+1, uint32(seed))
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.Equal(t, size, p.Size)
				require.True(t, Verify(p, grid), "seed %d", seed)
				positive, hidden := false, false
				for _, room := range p.Rooms {
					positive = positive || room.Clue > 0
					hidden = hidden || room.Clue == -1
				}
				// A verified positive clue forces at least one black.
				require.True(t, positive && hidden && len(p.Rooms) > 1, "degenerate seed %d", seed)
			}
			t.Logf("%d valid boards, mean generation %s", samples, elapsed/samples)
		})
	}
}

func TestHeyawakeMultipleSolutions(t *testing.T) {
	p, grid, err := Generate(3, 21)
	require.NoError(t, err)
	require.True(t, Verify(p, grid))
	require.Equal(t, 1, grid[3][0])
	grid[3][0] = 0
	assert.True(t, Verify(p, grid))
}

func TestHeyawakeShading(t *testing.T) {
	p := Puzzle{1, 6, []Room{{0, 0, 6, 3, 2}, {0, 3, 6, 3, 0}}}
	for _, tc := range []struct {
		name  string
		black []int
		valid bool
	}{
		{"diagonal neighbors allowed", []int{7, 14}, true},
		{"one missing", []int{7}, false},
		{"too many", []int{0, 2, 13}, false},
		{"zero is a clue", []int{7, 14, 35}, false},
		{"horizontal neighbors", []int{7, 8}, false},
		{"vertical neighbors", []int{7, 13}, false},
		{"isolated white corner", []int{1, 6}, false},
	} {
		grid := make([][]int, 6)
		for i := range grid {
			grid[i] = make([]int, 6)
		}
		for _, i := range tc.black {
			grid[i/6][i%6] = 1
		}
		assert.Equal(t, tc.valid, Verify(p, grid), tc.name)
	}
}

func TestHeyawakeThirdRoom(t *testing.T) {
	// The outer line passes through three rooms. Every other line
	// crosses at most one border. Black on either side breaks the run.
	for _, vertical := range []bool{false, true} {
		p := Puzzle{1, 6, []Room{{0, 0, 1, 2, -1}, {0, 2, 1, 2, -1}, {0, 4, 1, 2, -1}, {1, 0, 5, 6, -1}}}
		step := 1
		if vertical {
			for i, r := range p.Rooms {
				p.Rooms[i] = Room{r.Col, r.Row, r.Width, r.Height, r.Clue}
			}
			step = 6
		}
		grid := make([][]int, 6)
		for i := range grid {
			grid[i] = make([]int, 6)
		}
		grid[5][5] = 1
		for offset := range 6 {
			i := offset * step
			grid[i/6][i%6] = 1
			assert.Equal(t, offset != 0 && offset != 5, Verify(p, grid), "vertical %t offset %d", vertical, offset)
			grid[i/6][i%6] = 0
		}
	}
}

func TestHeyawakeMalformedBoards(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p := Puzzle{1, 6, []Room{{0, 0, 6, 3, 1}, {0, 3, 6, 3, -1}}}
	grid := make([][]int, 6)
	for i := range grid {
		grid[i] = make([]int, 6)
	}
	grid[0][0] = 1
	require.True(t, Verify(p, grid))
	for _, bad := range []Puzzle{
		{0, 6, p.Rooms}, {1, 8, p.Rooms}, {1, 6, nil}, {1, 6, []Room{{0, 0, 6, 6, 1}}},
		{1, 6, p.Rooms[:1]}, {1, 6, append(p.Rooms, p.Rooms[0])},
	} {
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, grid))
	}
	for _, room := range []Room{
		{-1, 0, 6, 3, 1}, {0, -1, 6, 3, 1}, {0, 0, 7, 3, 1}, {0, 0, 6, 0, 1},
		{0, 0, 6, 2, 1}, {0, 0, 6, 4, 1}, {0, 0, 6, 3, -2}, {0, 0, 6, 3, 10},
	} {
		assert.False(t, Puzzle{1, 6, []Room{room, p.Rooms[1]}}.Valid())
	}
	for _, bad := range [][][]int{
		nil, grid[:5], append(grid, grid[0]), append([][]int{nil}, grid[1:]...),
		append([][]int{grid[0][:5]}, grid[1:]...), append([][]int{append(grid[0], 0)}, grid[1:]...),
	} {
		assert.False(t, Verify(p, bad))
	}
	for _, v := range []int{-1, 2, 48, 49} {
		grid[5][5] = v
		assert.False(t, Verify(p, grid))
	}
}

func BenchmarkGenerate(b *testing.B) {
	for _, level := range Levels {
		b.Run(fmt.Sprint(level.Size), func(b *testing.B) {
			var seed uint32
			for b.Loop() {
				_, _, err := Generate(level.Level, seed)
				if err != nil {
					b.Fatal(err)
				}
				seed++
			}
		})
	}
}
