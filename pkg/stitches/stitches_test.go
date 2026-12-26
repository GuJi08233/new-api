package stitches

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"strconv"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenBoards(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Ranges []uint32 `json:"ranges"`
		Sums   []string `json:"sha256"`
		Boards []struct {
			Seed     uint32 `json:"seed"`
			Puzzle   Puzzle `json:"puzzle"`
			Solution Answer `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	seeds := map[int][]uint32{}
	for _, fixture := range golden.Boards {
		level := fixture.Puzzle.Level
		seeds[level] = append(seeds[level], fixture.Seed)
		p, e, err := Generate(level, fixture.Seed)
		require.NoError(t, err)
		assert.Equal(t, fixture.Puzzle, p)
		assert.Equal(t, fixture.Solution, e)
		require.True(t, Verify(p, e))
	}
	// Both implementations hash the exact JSON [puzzle,solution] stream.
	// Cover both sides of the signed boundary and the full uint32 endpoints.
	require.Len(t, golden.Sums, 3)
	require.Len(t, golden.Ranges, 4)
	for level := 1; level <= 3; level++ {
		assert.ElementsMatch(t, []uint32{0, 9, 42, 2147483648, 4294967295}, seeds[level])
		sum := sha256.New()
		var elapsed time.Duration
		for _, base := range golden.Ranges {
			for offset := range uint32(1024) {
				seed := base + offset
				start := time.Now()
				p, e, err := Generate(level, seed)
				elapsed += time.Since(start)
				require.NoError(t, err)
				requirePlayableBoard(t, level, seed, p, e)
				pair, err := common.Marshal([]any{p, e})
				require.NoError(t, err)
				sum.Write(pair)
			}
		}
		mean := elapsed / time.Duration(len(golden.Ranges)*1024)
		t.Logf("level %d, 4096 boards, mean generation %v", level, mean)
		assert.Less(t, mean, 300*time.Microsecond)
		assert.Equal(t, golden.Sums[level-1], hex.EncodeToString(sum.Sum(nil)), "level %d", level)
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
}

func requirePlayableBoard(t *testing.T, level int, seed uint32, p Puzzle, e Answer) {
	t.Helper()
	require.True(t, Verify(p, e), "level %d seed %d", level, seed)
	n := 3 + 2*level
	require.Equal(t, n, p.Size)
	require.GreaterOrEqual(t, len(e)*5, n*n)
	require.Less(t, len(e)*2, n*n)
	horizontal := 0
	for _, edge := range e {
		if edge[0] == edge[2] {
			horizontal++
		}
	}
	require.GreaterOrEqual(t, min(horizontal, len(e)-horizontal), 2)
	// A board with only forced single-cell seams offers no puzzle.
	lengths := map[[2]int]int{}
	for r, row := range p.Regions {
		for c, u := range row {
			for _, v := range []int{row[min(c+1, n-1)], p.Regions[min(r+1, n-1)][c]} {
				if u != v {
					lengths[[2]int{min(u, v), max(u, v)}]++
				}
			}
		}
	}
	choices := 0
	for _, length := range lengths {
		if length > 1 {
			choices++
		}
	}
	require.Equal(t, len(e), len(lengths))
	require.GreaterOrEqual(t, choices*2, len(e))
}

func BenchmarkGenerate(b *testing.B) {
	for _, level := range Levels {
		b.Run(strconv.Itoa(level.Level), func(b *testing.B) {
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

func TestVerifyAlternateAnswers(t *testing.T) {
	p := Puzzle{1, 5, [][]int{
		{0, 1, 2, 3, 4}, {0, 1, 2, 3, 4}, {0, 1, 2, 3, 4}, {0, 1, 2, 3, 4}, {0, 1, 2, 3, 4},
	}, []int{2, 2, 2, 2, 0}, []int{1, 2, 2, 2, 1}}
	a := Answer{{0, 0, 0, 1}, {1, 1, 1, 2}, {2, 2, 2, 3}, {3, 3, 3, 4}}
	require.True(t, Verify(p, a))
	require.True(t, Verify(p, Answer{{0, 4, 0, 3}, {1, 2, 1, 3}, {2, 1, 2, 2}, {3, 1, 3, 0}}))
	for name, b := range map[string]Answer{
		"empty": nil, "missing pair": a[:3], "reverse duplicate": append(a, [4]int{0, 1, 0, 0}),
		"wrong row":     {{4, 0, 4, 1}, a[1], a[2], a[3]},
		"diagonal":      {{0, 0, 1, 1}, a[1], a[2], a[3]},
		"gap":           {{0, 0, 0, 2}, a[1], a[2], a[3]},
		"same region":   {{0, 0, 1, 0}, a[1], a[2], a[3]},
		"negative":      {{0, 0, 0, -1}, a[1], a[2], a[3]},
		"out of bounds": {{5, 0, 5, 1}, a[1], a[2], a[3]},
	} {
		assert.False(t, Verify(p, b), name)
	}
	// Even when all arithmetic counts match, a shared hole is forbidden.
	p.RowCounts = []int{4, 0, 2, 2, 0}
	assert.False(t, Verify(p, Answer{a[0], {0, 1, 0, 2}, a[2], a[3]}))
	p.RowCounts = []int{2, 2, 2, 2, 0}
	p.ColCounts = []int{2, 2, 1, 2, 1}
	assert.False(t, Verify(p, a))
	// Covering one boundary twice cannot compensate for an omitted pair.
	assert.False(t, Verify(p, Answer{a[0], {1, 0, 1, 1}, a[2], a[3]}))
}

func TestMalformedPuzzles(t *testing.T) {
	for _, corrupt := range []func(*Puzzle){
		func(p *Puzzle) { p.Level = 0 }, func(p *Puzzle) { p.Size = 9 },
		func(p *Puzzle) { p.Regions = nil }, func(p *Puzzle) { p.Regions[0] = p.Regions[0][:4] },
		func(p *Puzzle) { p.Regions[0][0] = -1 }, func(p *Puzzle) { p.Regions[0][0] = 25 },
		func(p *Puzzle) { p.RowCounts = p.RowCounts[:4] }, func(p *Puzzle) { p.ColCounts[1] = 6 },
		func(p *Puzzle) { p.RowCounts[0]++ },
	} {
		p, a, err := Generate(1, 9)
		require.NoError(t, err)
		corrupt(&p)
		assert.False(t, p.Valid())
		assert.False(t, Verify(p, a))
	}
	// Three strips share the same adjacency twice, but patch 0 is disconnected.
	p := Puzzle{1, 5, [][]int{{0, 1, 1, 1, 0}, {0, 1, 1, 1, 0}, {0, 1, 1, 1, 0}, {0, 1, 1, 1, 0}, {0, 1, 1, 1, 0}}, []int{2, 0, 0, 0, 0}, []int{1, 1, 0, 0, 0}}
	assert.False(t, Verify(p, Answer{{0, 0, 0, 1}}))
}
