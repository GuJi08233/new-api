package thermometers

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestThermometersGolden(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture struct {
		Boards []struct {
			Seed     uint32
			Puzzle   Puzzle
			Solution [][]int
		}
	}
	require.NoError(t, common.Unmarshal(data, &fixture))
	seeds := map[int][]uint32{}
	for _, board := range fixture.Boards {
		level := board.Puzzle.Level
		seeds[level] = append(seeds[level], board.Seed)
		p, grid, err := Generate(level, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, p)
		assert.Equal(t, board.Solution, grid)
		assert.True(t, Verify(p, grid))
	}
	for level := 1; level <= 3; level++ {
		assert.ElementsMatch(t, []uint32{0, 1, 21, 42, 65535, 65536, 2147483647, 2147483648, 2147483649, 4294967294, 4294967295}, seeds[level])
	}
}

func TestThermometersGeneration(t *testing.T) {
	const samples = 2000
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		SHA256 []string `json:"sha256"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Len(t, golden.SHA256, 3)
	for i, size := range []int{5, 6, 7} {
		t.Run(fmt.Sprint(size), func(t *testing.T) {
			// JS hashes the same ordered stream of seed, public clues and witness.
			hash := sha256.New()
			expected := make([]int, size*size)
			for cell := range expected {
				expected[cell] = 1
			}
			var elapsed time.Duration
			for seed := range samples {
				start := time.Now()
				p, grid, err := Generate(i+1, uint32(seed))
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.Equal(t, size, p.Size)
				require.True(t, Verify(p, grid), "seed %d", seed)
				var total int
				for _, count := range p.RowCounts {
					total += count
				}
				require.True(t, total > 0 && total < size*size, "degenerate seed %d", seed)
				owners := make([]int, size*size)
				for _, tube := range p.Tubes {
					require.True(t, tube.Length >= 2 && tube.Length <= 4, "seed %d", seed)
					for k := range tube.Length {
						owners[(tube.Row+k*tube.DR)*size+tube.Col+k*tube.DC]++
					}
				}
				require.Equal(t, expected, owners, "tube ownership at seed %d", seed)
				wire, err := common.Marshal([]any{seed, p, grid})
				require.NoError(t, err)
				hash.Write(wire)
			}
			assert.Equal(t, golden.SHA256[i], hex.EncodeToString(hash.Sum(nil)))
			t.Logf("%d legal nondegenerate boards, mean generation %s", samples, elapsed/samples)
			assert.Less(t, elapsed/samples, 100*time.Microsecond)
		})
	}
}

func TestThermometersMultipleSolutions(t *testing.T) {
	p, grid, err := Generate(3, 0)
	require.NoError(t, err)
	require.True(t, Verify(p, grid))
	// Exchange the diagonals of a rectangle, preserving every line count.
	for _, r := range []int{1, 4} {
		grid[r][1] ^= 1
		grid[r][4] ^= 1
	}
	assert.True(t, Verify(p, grid))
}

func TestThermometersPrefixAndCounts(t *testing.T) {
	p := Puzzle{1, 5, []Tube{{0, 0, 0, 1, 5}, {1, 4, 0, -1, 5}, {2, 0, 0, 1, 5}, {3, 0, 0, 1, 5}, {4, 0, 0, 1, 5}},
		[]int{3, 2, 0, 0, 5}, []int{2, 2, 2, 2, 2}}
	grid := [][]int{{1, 1, 1, 0, 0}, {0, 0, 0, 1, 1}, {0, 0, 0, 0, 0}, {0, 0, 0, 0, 0}, {1, 1, 1, 1, 1}}
	require.True(t, Verify(p, grid))
	for _, tc := range []struct {
		name        string
		top, bottom []int
	}{
		{"floating", []int{0, 0, 1, 1, 1}, []int{1, 1, 0, 0, 0}},
		{"gap", []int{1, 0, 1, 1, 0}, []int{0, 1, 0, 0, 1}},
		{"wrong rows", []int{1, 1, 0, 0, 0}, []int{0, 0, 1, 1, 1}},
		{"nonbinary", []int{2, 0, 1, 0, 0}, []int{-1, 1, 0, 1, 1}},
		{"short row", []int{1, 1, 1, 0}, grid[1]},
	} {
		bad := append([][]int{tc.top, tc.bottom}, grid[2:]...)
		assert.False(t, Verify(p, bad), tc.name)
	}
	p.ColCounts[0]--
	p.ColCounts[4]++
	require.True(t, p.Valid())
	assert.False(t, Verify(p, grid))
}

func TestThermometersMalformed(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		assert.ErrorIs(t, err, ErrLevel)
	}
	for name, corrupt := range map[string]func(*Puzzle){
		"level":          func(p *Puzzle) { p.Level = 0 },
		"size":           func(p *Puzzle) { p.Size = 6 },
		"omitted":        func(p *Puzzle) { p.Tubes = p.Tubes[1:] },
		"overlap":        func(p *Puzzle) { p.Tubes[0] = p.Tubes[1] },
		"diagonal":       func(p *Puzzle) { p.Tubes[0].DC = 1 },
		"stationary":     func(p *Puzzle) { p.Tubes[0].DR = 0 },
		"overshoot":      func(p *Puzzle) { p.Tubes[0].Row = 0 },
		"singleton":      func(p *Puzzle) { p.Tubes[0].Length = 1 },
		"overflow":       func(p *Puzzle) { p.Tubes[0].Length = int(^uint(0) >> 1) },
		"missing counts": func(p *Puzzle) { p.ColCounts = nil },
		"negative":       func(p *Puzzle) { p.RowCounts[0] = -1 },
		"unequal":        func(p *Puzzle) { p.ColCounts[0]++ },
		"empty":          func(p *Puzzle) { clear(p.RowCounts); clear(p.ColCounts) },
		"full": func(p *Puzzle) {
			for i := range p.RowCounts {
				p.RowCounts[i], p.ColCounts[i] = p.Size, p.Size
			}
		},
	} {
		p, grid, err := Generate(1, 0)
		require.NoError(t, err)
		assert.False(t, Verify(p, grid[1:]))
		corrupt(&p)
		assert.False(t, p.Valid(), name)
		assert.False(t, Verify(p, grid), name)
	}
}
