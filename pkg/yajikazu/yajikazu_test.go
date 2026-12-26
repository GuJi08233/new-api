package yajikazu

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
	var golden struct {
		Boards []example
		SHA256 []string
	}
	require.NoError(t, common.Unmarshal(raw, &golden))
	require.Len(t, golden.Boards, 15)
	require.Len(t, golden.SHA256, 3)
	for _, b := range golden.Boards {
		p, g, err := Generate(b.Puzzle.Level, b.Seed)
		require.NoError(t, err)
		assert.Equal(t, b.Puzzle, p)
		assert.Equal(t, b.Solution, g)
		require.True(t, Verify(p, g))
	}
	const samples = 2048
	for i, n := range []int{6, 8, 10} {
		hash := sha256.New()
		var elapsed time.Duration
		for j := range samples {
			seed := uint32(j) * 0x9e3779b9
			start := time.Now()
			p, g, err := Generate(i+1, seed)
			elapsed += time.Since(start)
			require.NoError(t, err)
			require.Equal(t, n, p.Size)
			require.True(t, Verify(p, g), "level %d seed %d", i+1, seed)
			// Trace each ray directly, including the normally ignored ones.
			black, decoys, positive := 0, 0, 0
			for r, row := range p.Clues {
				for c, a := range row {
					step := [5][2]int{{}, {-1, 0}, {0, 1}, {1, 0}, {0, -1}}[a.Dir]
					count, distance := 0, 0
					for y, x := r+step[0], c+step[1]; y >= 0 && x >= 0 && y < n && x < n; y, x = y+step[0], x+step[1] {
						distance++
						if g[y][x] == 2 {
							count++
						}
					}
					if distance == 0 || a.Count > (distance+1)/2 {
						t.Fatalf("level %d seed %d: implausible clue %v at %d,%d", i+1, seed, a, r, c)
					}
					if g[r][c] == 2 {
						black++
						if count != a.Count {
							decoys++
						}
					} else if count > 0 {
						positive++
					}
				}
			}
			require.GreaterOrEqual(t, 100*black, 24*n*n)
			require.LessOrEqual(t, 100*black, 38*n*n)
			require.GreaterOrEqual(t, 2*decoys, black)
			require.GreaterOrEqual(t, 2*positive, n*n-black)
			wire, err := common.Marshal(example{seed, p, g})
			require.NoError(t, err)
			hash.Write(wire)
		}
		assert.Equal(t, golden.SHA256[i], fmt.Sprintf("%x", hash.Sum(nil)))
		t.Logf("%dx%d mean generation over %d boards: %v", n, n, samples, elapsed/samples)
		assert.LessOrEqual(t, elapsed/samples, 5*time.Millisecond)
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

// Arrows above row 3 look up, the others look down. Nothing looks
// into row 3 except its first cell, which counts the whole row.
func horizontalPuzzle() (Puzzle, [][]int) {
	p := Puzzle{Level: 1, Size: 6, Clues: make([][]Clue, 6)}
	grid := make([][]int, 6)
	for r := range grid {
		grid[r] = []int{1, 1, 1, 1, 1, 1}
		p.Clues[r] = make([]Clue, 6)
		for c := range grid[r] {
			p.Clues[r][c].Dir = 1
			if r >= 2 {
				p.Clues[r][c].Dir = 3
			}
		}
	}
	p.Clues[2][0] = Clue{2, 2}
	grid[2][2], grid[2][5] = 2, 2
	return p, grid
}

func TestPublicSolutions(t *testing.T) {
	p, grid := horizontalPuzzle()
	require.True(t, Verify(p, grid))
	grid[2][2], grid[2][1] = 1, 2
	require.True(t, Verify(p, grid), "an alternative answer on the same board")
	p.Clues[2][1] = Clue{4, 1}
	assert.True(t, Verify(p, grid), "the shaded arrow may lie")
	grid[2][1] = 1
	assert.False(t, Verify(p, grid), "both white arrows now fail")
	p.Clues[2][0] = Clue{2, 0}
	p.Clues[2][1] = Clue{4, 0}
	grid[2][5] = 1
	assert.True(t, Verify(p, grid), "no generator density constraint")
	// With all other arrows looking away, these satisfy every active
	// count and fail only adjacency or connectivity.
	grid[2][0], grid[2][1] = 2, 2
	assert.False(t, Verify(p, grid))
	grid[2][1], grid[3][0] = 1, 2
	p.Clues[2][1] = Clue{3, 0}
	p.Clues[1][0] = Clue{1, 0}
	assert.False(t, Verify(p, grid))
	grid[3][0], grid[1][1], grid[0][2] = 1, 2, 2
	p.Clues[1][2] = Clue{1, 1}
	assert.False(t, Verify(p, grid), "a diagonal wall cuts off the upper left")
}

func TestMalformed(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	for name, change := range map[string]func(*Puzzle, [][]int){
		"level":               func(p *Puzzle, g [][]int) { p.Level = 2 },
		"size":                func(p *Puzzle, g [][]int) { p.Size = 0 },
		"missing row":         func(p *Puzzle, g [][]int) { p.Clues = p.Clues[:5] },
		"missing clue":        func(p *Puzzle, g [][]int) { p.Clues[1] = nil },
		"black bad direction": func(p *Puzzle, g [][]int) { p.Clues[2][2].Dir = 5 },
		"zero direction":      func(p *Puzzle, g [][]int) { p.Clues[0][0].Dir = 0 },
		"negative count":      func(p *Puzzle, g [][]int) { p.Clues[2][2].Count = -1 },
		"short":               func(p *Puzzle, g [][]int) { g[0] = g[0][:5] },
		"long":                func(p *Puzzle, g [][]int) { g[5] = append(g[5], 1) },
		"blank":               func(p *Puzzle, g [][]int) { g[0][0] = 0 },
		"unknown":             func(p *Puzzle, g [][]int) { g[0][0] = 3 },
		"negative":            func(p *Puzzle, g [][]int) { g[0][0] = -1 },
		"too few":             func(p *Puzzle, g [][]int) { p.Clues[2][0].Count = 1 },
		"too many":            func(p *Puzzle, g [][]int) { p.Clues[2][0].Count = 3 },
	} {
		p, g := horizontalPuzzle()
		change(&p, g)
		assert.False(t, Verify(p, g), name)
	}
	p, g := horizontalPuzzle()
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, g[:5]))
}
