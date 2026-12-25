package starbattle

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
		MasterMatches map[uint32][]int `json:"masterMatches"`
		Boards        []struct {
			Seed     uint32  `json:"seed"`
			Puzzle   Puzzle  `json:"puzzle"`
			Solution [][]int `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &fixtures))
	// All master layouts against each fixture, including every alternative
	// solution. The same acceptance sets are checked by engine.js.
	layouts := make([][][]int, 664)
	seen := make(map[[18]int]bool)
	for seed := range layouts {
		p, g, err := Generate(3, uint32(seed))
		require.NoError(t, err)
		require.True(t, Verify(p, g), "seed %d", seed)
		var coords [18]int
		i := 0
		for r, row := range g {
			for c, v := range row {
				if v == 1 {
					coords[i] = r*9 + c
					i++
				}
			}
		}
		require.Equal(t, 18, i)
		require.False(t, seen[coords], "duplicate layout at seed %d", seed)
		seen[coords] = true
		layouts[seed] = g
	}
	seeds := map[int][]uint32{}
	for _, b := range fixtures.Boards {
		level := b.Puzzle.Level
		seeds[level] = append(seeds[level], b.Seed)
		t.Run(fmt.Sprintf("%d/%d", level, b.Seed), func(t *testing.T) {
			p, g, err := Generate(level, b.Seed)
			require.NoError(t, err)
			assert.Equal(t, b.Puzzle, p)
			assert.Equal(t, b.Solution, g)
			require.True(t, Verify(p, g))
			n, k := level+5, 1
			if level == 3 {
				n, k = 9, 2
				var accepted []int
				for seed, grid := range layouts {
					if Verify(p, grid) {
						accepted = append(accepted, seed)
					}
				}
				require.NotEmpty(t, accepted)
				assert.Equal(t, fixtures.MasterMatches[b.Seed], accepted)
			}
			require.Equal(t, n, p.Size)
			require.Equal(t, k, p.StarsPerUnit)
			// Check quotas, spacing and flood-fill coverage independently
			// of the placement masks and the verifier's neighbor walk.
			counts := make([]int, n)
			var stars []int
			for i := range n {
				row, col := 0, 0
				for j := range n {
					row += g[i][j]
					col += g[j][i]
					counts[p.Regions[i][j]] += g[i][j]
					if g[i][j] == 1 {
						for _, prev := range stars {
							assert.True(t, i-prev/n > 1 || j-prev%n > 1 || prev%n-j > 1)
						}
						stars = append(stars, i*n+j)
					}
				}
				assert.Equal(t, k, row)
				assert.Equal(t, k, col)
			}
			for id, count := range counts {
				require.Equal(t, k, count)
				var queue []int
				remaining := map[int]bool{}
				for i := range n * n {
					if p.Regions[i/n][i%n] == id {
						if len(queue) == 0 {
							queue = append(queue, i)
						} else {
							remaining[i] = true
						}
					}
				}
				for i := 0; i < len(queue); i++ {
					pos := queue[i]
					for _, j := range []int{pos - n, pos + n, pos - 1, pos + 1} {
						if remaining[j] && (pos/n == j/n || pos%n == j%n) {
							queue = append(queue, j)
							delete(remaining, j)
						}
					}
				}
				assert.Empty(t, remaining)
				assert.GreaterOrEqual(t, len(queue), 2*k)
			}
		})
	}
	for level := 1; level <= 3; level++ {
		assert.ElementsMatch(t, []uint32{0, 42, 2147483648, 4294967295}, seeds[level])
	}
}

func TestVerifyAlternateAndInvalidPlacements(t *testing.T) {
	p, g, err := Generate(1, 0)
	require.NoError(t, err)
	g[0], g[1] = g[1], g[0]
	assert.True(t, Verify(p, g), "two rows can exchange stars")
	for _, v := range []int{-1, 2} {
		g[0][1] = v
		assert.False(t, Verify(p, g))
	}
	g[0][1] = 0
	assert.False(t, Verify(p, g[:5]))
	g[0] = g[0][:5]
	assert.False(t, Verify(p, g))

	p, g, err = Generate(3, 0)
	require.NoError(t, err)
	_, other, err := Generate(3, 4294967295)
	require.NoError(t, err)
	assert.False(t, Verify(p, other), "only region totals differ")
	// Use row regions to isolate contact faults with all quotas intact.
	for r, row := range p.Regions {
		for c := range row {
			row[c] = r
		}
	}
	require.True(t, Verify(p, g))
	require.True(t, Verify(p, other))
	for name, cols := range map[string][]int{
		"horizontal": {1, 2, 4, 6, 0, 8, 2, 4, 6, 8, 0, 3, 5, 7, 1, 3, 5, 7},
		"vertical":   {4, 2, 0, 6, 0, 8, 2, 4, 6, 8, 1, 3, 5, 7, 1, 3, 5, 7},
		"diagonal":   {8, 2, 4, 6, 0, 8, 2, 4, 6, 0, 1, 3, 5, 7, 1, 3, 5, 7},
	} {
		grid := make([][]int, 9)
		for i := range grid {
			grid[i] = make([]int, 9)
			grid[i][cols[2*i]], grid[i][cols[2*i+1]] = 1, 1
		}
		assert.False(t, Verify(p, grid), name)
	}
	g[5][1], g[5][0] = 0, 1
	assert.False(t, Verify(p, g), "third star in column zero")
	// Transpose both matrices to keep all column and region totals
	// correct while violating only the row quota.
	for r := range 9 {
		for c := range r {
			p.Regions[r][c], p.Regions[c][r] = p.Regions[c][r], p.Regions[r][c]
			g[r][c], g[c][r] = g[c][r], g[r][c]
		}
	}
	assert.False(t, Verify(p, g), "third star in row zero")
	g[0][5] = 0
	assert.False(t, Verify(p, g), "missing star")
}

func TestRejectInvalidPuzzles(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 42)
		require.ErrorIs(t, err, ErrLevel)
	}
	for name, corrupt := range map[string]func(*Puzzle){
		"quota":          func(p *Puzzle) { p.StarsPerUnit = 1 },
		"level":          func(p *Puzzle) { p.Level = 1 },
		"size":           func(p *Puzzle) { p.Size = 7 },
		"ragged":         func(p *Puzzle) { p.Regions[7] = nil },
		"negative":       func(p *Puzzle) { p.Regions[0][0] = -1 },
		"out of range":   func(p *Puzzle) { p.Regions[1][2] = 9 },
		"island":         func(p *Puzzle) { p.Regions[7][7] = 0 },
		"missing region": func(p *Puzzle) { p.Regions[0] = p.Regions[1] },
		"four mutually touching cells": func(p *Puzzle) {
			for c := 2; c < 9; c++ {
				p.Regions[0][c] = 1
			}
			p.Regions[1][0], p.Regions[1][1] = 0, 0
		},
		"only three cells": func(p *Puzzle) {
			for i := 3; i < 9; i++ {
				p.Regions[0][i] = 1
			}
		},
	} {
		p, g, err := Generate(3, 42)
		require.NoError(t, err)
		for r, row := range p.Regions {
			for c := range row {
				row[c] = r
			}
		}
		corrupt(&p)
		assert.False(t, p.Valid(), name)
		assert.False(t, Verify(p, g), name)
	}
	p, _, err := Generate(1, 42)
	require.NoError(t, err)
	p.Regions[0][4], p.Regions[1][5] = 1, 1
	assert.False(t, p.Valid(), "singleton")
}

func BenchmarkGenerate(b *testing.B) {
	for level := 1; level <= 3; level++ {
		b.Run(fmt.Sprint(level), func(b *testing.B) {
			var seed uint32
			for b.Loop() {
				_, _, err := Generate(level, seed)
				if err != nil {
					b.Fatal(err)
				}
				seed += 0x9e3779b9
			}
		})
	}
}
