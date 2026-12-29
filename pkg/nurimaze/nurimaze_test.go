package nurimaze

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

type goldenBoard struct {
	Seed     uint32  `json:"seed"`
	Puzzle   Puzzle  `json:"puzzle"`
	Solution [][]int `json:"solution"`
}

func TestGolden(t *testing.T) {
	raw, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var fixture struct {
		Boards []goldenBoard `json:"boards"`
		SHA256 []string      `json:"sha256"`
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
	const samples = 2048
	for i, size := range []int{6, 8, 10} {
		level := i + 1
		digest := sha256.New()
		var generated, verified time.Duration
		for seed := uint32(0); seed < samples; seed++ {
			start := time.Now()
			p, grid, err := Generate(level, seed)
			generated += time.Since(start)
			require.NoError(t, err)
			start = time.Now()
			valid := Verify(p, grid)
			verified += time.Since(start)
			require.Truef(t, valid, "level %d, seed %d", level, seed)
			require.Equal(t, size, p.Size)
			regionSizes := make([]int, size*size)
			pearls, triangles, multi := 0, 0, 0
			for r, row := range p.Symbols {
				for c, s := range row {
					regionSizes[p.Regions[r][c]]++
					switch s {
					case "O":
						pearls++
					case "T", "S", "G":
						if s == "T" {
							triangles++
						}
						degree := 0
						for _, j := range neighbors[size][r*size+c] {
							if grid[j/size][j%size] == White {
								degree++
							}
						}
						require.Equal(t, 1, degree)
					}
				}
			}
			for _, count := range regionSizes {
				if count > 1 {
					multi++
				}
				if count > 3 || (level == 1 && count > 2) {
					t.Fatalf("oversize region of %d cells, level %d seed %d", count, level, seed)
				}
			}
			require.Positive(t, multi)
			require.Equal(t, level+1, pearls)
			require.Equal(t, level, triangles)
			wire, err := common.Marshal(goldenBoard{seed, p, grid})
			require.NoError(t, err)
			digest.Write(wire)
		}
		assert.Equal(t, fixture.SHA256[level-1], fmt.Sprintf("%x", digest.Sum(nil)))
		t.Logf("level %d, %d seeds, mean wall time: generate %s, verify %s", level, samples, generated/samples, verified/samples)
		assert.LessOrEqual(t, generated, samples*5*time.Millisecond)
		assert.LessOrEqual(t, verified, samples*5*time.Millisecond)
	}
}

func TestVerifyAxioms(t *testing.T) {
	// Fixed public fixture, independent of the generator's choices.
	p := Puzzle{Level: 1, Size: 6, Regions: [][]int{
		{17, 17, 19, 16, 5, 20}, {8, 14, 12, 3, 5, 10}, {8, 14, 6, 6, 4, 10},
		{7, 7, 15, 2, 4, 0}, {13, 11, 21, 2, 18, 0}, {13, 1, 1, 9, 9, 22},
	}, Symbols: [][]string{
		{".", "G", ".", ".", ".", "T"}, {".", ".", "S", ".", ".", "."}, {"O", ".", "O", ".", ".", "."},
		{".", ".", ".", ".", ".", "."}, {".", ".", ".", ".", ".", "."}, {".", ".", ".", ".", ".", "."},
	}}
	grid := [][]int{
		{0, 0, 1, 0, 0, 0}, {0, 1, 0, 1, 0, 1}, {0, 1, 0, 0, 0, 1},
		{0, 0, 1, 1, 0, 0}, {0, 1, 0, 1, 1, 0}, {0, 0, 0, 0, 0, 0},
	}
	require.True(t, Verify(p, grid))
	for _, tc := range []struct {
		name  string
		flip  []int
		valid bool
	}{
		{"another legal tree", []int{3}, true},
		{"split region", []int{19}, false},
		{"solid wall square", []int{26}, false},
		{"white square", []int{28, 35}, false},
		{"large loop without a white square", []int{20, 26}, false},
		{"disconnected with exactly V-1 edges", []int{4, 10, 20}, false},
		{"black triangle", []int{5}, false},
	} {
		for _, i := range tc.flip {
			grid[i/6][i%6] ^= 1
		}
		assert.Equal(t, tc.valid, Verify(p, grid), tc.name)
		for _, i := range tc.flip {
			grid[i/6][i%6] ^= 1
		}
	}
	p.Symbols[0][3] = "O"
	assert.False(t, Verify(p, grid), "missed pearl")
	p.Symbols[0][3] = "."
	p.Symbols[5][2] = "T"
	assert.False(t, Verify(p, grid), "triangle on route")
	p.Symbols[5][2] = "."
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, grid[:5]))
	grid[0][3] = 2
	assert.False(t, Verify(p, grid))
	grid[0] = nil
	assert.False(t, Verify(p, grid))
}

func TestMalformedPuzzle(t *testing.T) {
	for _, level := range []int{0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	for _, damage := range []func(*Puzzle){
		func(p *Puzzle) { p.Size = 10 },
		func(p *Puzzle) { p.Level = 0 },
		func(p *Puzzle) { p.Symbols[2] = nil },
		func(p *Puzzle) { p.Regions[1] = nil },
		func(p *Puzzle) { p.Regions[0][0] = -1 },
		func(p *Puzzle) { p.Regions[0][0] = 35 },
		func(p *Puzzle) { p.Regions[0][0] = p.Regions[5][4] },
		func(p *Puzzle) { p.Symbols[0][1] = "." },
		func(p *Puzzle) { p.Symbols[0][0] = "S" },
		func(p *Puzzle) { p.Symbols[0][0] = "?" },
	} {
		p, g, err := Generate(1, 0)
		require.NoError(t, err)
		damage(&p)
		assert.False(t, p.Valid())
		assert.False(t, Verify(p, g))
	}
}
