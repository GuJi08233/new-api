package battleship

import (
	"fmt"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenBoards(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixtures struct {
		Boards []struct {
			Seed     uint32  `json:"seed"`
			Puzzle   Puzzle  `json:"puzzle"`
			Solution [][]int `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &fixtures))
	seeds := map[int][]uint32{}
	for _, b := range fixtures.Boards {
		level := b.Puzzle.Level
		seeds[level] = append(seeds[level], b.Seed)
		t.Run(fmt.Sprintf("%d/%d", level, b.Seed), func(t *testing.T) {
			p, grid, err := Generate(level, b.Seed)
			require.NoError(t, err)
			require.Equal(t, b.Puzzle, p)
			require.Equal(t, b.Solution, grid)
			require.True(t, Verify(p, grid))
			assert.Equal(t, 4+2*level, p.Size)
			assert.Len(t, p.Hints, []int{6, 5, 3}[level-1])
			assert.NotContains(t, []string{"sub", "water"}, p.Hints[0].Type)
			// Count each ship independently of the run-based verifier.
			counts := map[int]int{}
			visited := map[int]bool{}
			n := p.Size
			for i := range n * n {
				if visited[i] || grid[i/n][i%n] == 0 {
					continue
				}
				queue := []int{i}
				visited[i] = true
				for head := 0; head < len(queue); head++ {
					r, c := queue[head]/n, queue[head]%n
					for y := max(0, r-1); y <= min(n-1, r+1); y++ {
						for x := max(0, c-1); x <= min(n-1, c+1); x++ {
							if grid[y][x] == 0 {
								continue
							}
							require.True(t, y == r || x == c, "diagonal contact at (%d,%d)", r, c)
							if !visited[y*n+x] {
								visited[y*n+x] = true
								queue = append(queue, y*n+x)
							}
						}
					}
				}
				counts[len(queue)]++
			}
			if level == 1 {
				assert.Equal(t, map[int]int{1: 3, 2: 2, 3: 1}, counts)
			} else {
				assert.Equal(t, map[int]int{1: 4, 2: 3, 3: 2, 4: 1}, counts)
			}
		})
	}
	for level := 1; level <= 3; level++ {
		want := []uint32{0, 1, 42, 2147483647, 2147483648, 4294967295}
		if level == 1 {
			// Insufficient water clues and a board solved by auto-fill.
			want = append(want, 24, 256)
		}
		assert.Equal(t, want, seeds[level])
	}
}

func TestAnySolutionAndExactHints(t *testing.T) {
	p, grid, err := Generate(3, 0)
	require.NoError(t, err)
	grid[1][9], grid[5][2], grid[1][2], grid[5][9] = 0, 0, 1, 1
	require.True(t, Verify(p, grid))
	// All seven indications occur in this single alternate layout.
	for _, h := range []Hint{{0, 0, "water"}, {1, 2, "sub"}, {2, 9, "north"}, {3, 9, "mid"}, {5, 9, "south"}, {6, 6, "west"}, {6, 7, "east"}} {
		for _, kind := range []string{"water", "sub", "north", "mid", "south", "west", "east"} {
			p.Hints = []Hint{{h.Row, h.Col, kind}}
			assert.Equal(t, h.Type == kind, Verify(p, grid), "%v as %q", h, kind)
		}
	}
}

func TestFleetAndContactWithMatchingLineTotals(t *testing.T) {
	for name, board := range map[string][]string{
		"valid":                {"111010", "000000", "110110", "000000", "101000", "000000"},
		"diagonal":             {"111010", "000000", "110110", "000000", "100000", "010000"},
		"bend":                 {"110010", "010000", "000000", "110110", "000000", "101000"},
		"junction":             {"111000", "010000", "000000", "110110", "000000", "101000"},
		"too long":             {"111100", "000000", "110110", "000000", "101000", "000000"},
		"wrong fleet":          {"111010", "000000", "111010", "000000", "110000", "000000"},
		"two extra destroyers": {"110110", "000000", "110110", "000000", "101000", "000000"},
	} {
		t.Run(name, func(t *testing.T) {
			p := Puzzle{Level: 1, Size: 6, Fleet: []int{3, 2, 2, 1, 1, 1}, RowClues: make([]int, 6), ColClues: make([]int, 6)}
			grid := make([][]int, 6)
			for r, row := range board {
				for c, v := range row {
					x := int(v - '0')
					grid[r] = append(grid[r], x)
					p.RowClues[r] += x
					p.ColClues[c] += x
				}
			}
			require.True(t, p.Valid())
			assert.Equal(t, name == "valid", Verify(p, grid))
			if name == "valid" {
				p.RowClues[0]--
				p.RowClues[1]++
				assert.False(t, Verify(p, grid))
				p.RowClues[0]++
				p.RowClues[1]--
				p.ColClues[0]--
				p.ColClues[1]++
				assert.False(t, Verify(p, grid))
			}
		})
	}
}

func TestInvalidBoards(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p, g, err := Generate(1, 42)
	require.NoError(t, err)
	for _, change := range []func(*Puzzle){
		func(p *Puzzle) { p.Level = 0 }, func(p *Puzzle) { p.Size = 8 },
		func(p *Puzzle) { p.Fleet = []int{3, 3, 2, 1, 1} },
		func(p *Puzzle) { p.ColClues = nil }, func(p *Puzzle) { p.RowClues = []int{-1, 3, 2, 2, 2, 2} },
		func(p *Puzzle) { p.Hints = []Hint{{0, 0, "ship"}} }, func(p *Puzzle) { p.Hints = []Hint{{0, 6, "water"}} },
		func(p *Puzzle) { p.Hints = []Hint{{0, 0, "water"}, {0, 0, "water"}} },
	} {
		bad := p
		change(&bad)
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, g))
	}
	assert.False(t, Verify(p, g[:5]))
	g[0][0] = 2
	assert.False(t, Verify(p, g))
	g[0] = nil
	assert.False(t, Verify(p, g))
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
