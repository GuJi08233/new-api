package tracks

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
	require.Equal(t, []uint32{0, 2147483136, 4294966272}, golden.Ranges)
	for level := 1; level <= 3; level++ {
		assert.ElementsMatch(t, []uint32{0, 17, 42, 2147483648, 4294967295}, seeds[level])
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
		assert.LessOrEqual(t, elapsed/3072, 5*time.Millisecond)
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
	n := 4 + 2*level
	require.Equal(t, n, p.Size)
	require.GreaterOrEqual(t, len(p.Givens), 2)
	require.LessOrEqual(t, len(p.Givens), 5)
	turns, interior := 0, 0
	for r := range n {
		for c := range n {
			h := c > 0 && e.HLinks[r][c-1] == 1 || c < n-1 && e.HLinks[r][c] == 1
			v := r > 0 && e.VLinks[r-1][c] == 1 || r < n-1 && e.VLinks[r][c] == 1
			if (h || v) && r > 0 && c > 0 && r < n-1 && c < n-1 {
				interior++
			}
			if h && v {
				turns++
			}
		}
	}
	require.GreaterOrEqual(t, turns, n)
	require.Positive(t, interior)
	length := e.Length() + 1
	require.GreaterOrEqual(t, 100*length, 38*n*n)
	require.LessOrEqual(t, 100*length, 68*n*n)
}

func BenchmarkGenerate(b *testing.B) {
	for level := 1; level <= 3; level++ {
		b.Run(strconv.Itoa(level), func(b *testing.B) {
			b.ReportAllocs()
			for i := range b.N {
				_, _, err := Generate(level, uint32(i))
				if err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}

// Both routes fill the same 3x3 square before continuing to B.
func alternateRoutes() (Puzzle, Answer, Answer) {
	p := Puzzle{
		Level: 1, Size: 6,
		RowClues: []int{3, 3, 6, 0, 0, 0}, ColClues: []int{3, 3, 3, 1, 1, 1},
		Start: Station{0, 0, "W"}, End: Station{2, 5, "E"},
		Givens: []Given{{2, 3, 10}, {2, 4, 10}},
	}
	var routes [2]Answer
	for k, path := range [][]int{{0, 1, 2, 8, 7, 6, 12, 13, 14, 15, 16, 17}, {0, 6, 12, 13, 7, 1, 2, 8, 14, 15, 16, 17}} {
		a := Answer{matrix(6, 5), matrix(5, 6)}
		for j, i := range path[1:] {
			t := min(i, path[j])
			if i/6 == path[j]/6 {
				a.HLinks[t/6][t%6] = 1
			} else {
				a.VLinks[t/6][t%6] = 1
			}
		}
		routes[k] = a
	}
	return p, routes[0], routes[1]
}

func TestVerifyAnyRouteAndExactGivens(t *testing.T) {
	p, a, b := alternateRoutes()
	assert.True(t, Verify(p, a))
	assert.True(t, Verify(p, b))
	p.Givens = append(p.Givens, Given{1, 1, East | West})
	assert.True(t, Verify(p, a))
	assert.False(t, Verify(p, b))
	p.Givens[2] = Given{0, 0, West | South}
	assert.False(t, Verify(p, a))
	assert.True(t, Verify(p, b))
}

func TestVerifyRejectsDetachedCycleEvenWithMatchingCounts(t *testing.T) {
	p, a, _ := alternateRoutes()
	a.HLinks[4][1], a.HLinks[5][1], a.VLinks[4][1], a.VLinks[4][2] = 1, 1, 1, 1
	p.RowClues[4], p.RowClues[5], p.ColClues[1], p.ColClues[2] = 2, 2, 5, 5
	require.True(t, p.Valid())
	assert.False(t, Verify(p, a))
}

func TestInvalidBoardsAndLinks(t *testing.T) {
	for name, change := range map[string]func(*Puzzle, *Answer){
		"row totals":    func(p *Puzzle, a *Answer) { p.RowClues[0]--; p.RowClues[1]++ },
		"column totals": func(p *Puzzle, a *Answer) { p.ColClues[0]--; p.ColClues[1]++ },
		"branch at A":   func(p *Puzzle, a *Answer) { a.VLinks[0][0] = 1 },
		"branch at B":   func(p *Puzzle, a *Answer) { a.VLinks[1][5] = 1 },
		"fork":          func(p *Puzzle, a *Answer) { a.VLinks[0][1] = 1 },
		"broken":        func(p *Puzzle, a *Answer) { a.HLinks[0][0] = 0 },
		"nonbinary":     func(p *Puzzle, a *Answer) { a.HLinks[0][0] = 2 },
		"negative":      func(p *Puzzle, a *Answer) { a.VLinks[0][0] = -1 },
		"short row":     func(p *Puzzle, a *Answer) { a.VLinks[4] = a.VLinks[4][:5] },
		"extra row":     func(p *Puzzle, a *Answer) { a.HLinks = append(a.HLinks, nil) },
		"same station":  func(p *Puzzle, a *Answer) { p.End = p.Start },
		"inward port":   func(p *Puzzle, a *Answer) { p.Start.Side = "S" },
		"out of bounds": func(p *Puzzle, a *Answer) { p.Start.Row = -1 },
		"duplicate":     func(p *Puzzle, a *Answer) { p.Givens = append(p.Givens, p.Givens[0]) },
		"illegal port":  func(p *Puzzle, a *Answer) { p.Givens[0] = Given{0, 1, 3} },
		"invalid mask":  func(p *Puzzle, a *Answer) { p.Givens[0].Mask = 15 },
		"wrong level":   func(p *Puzzle, a *Answer) { p.Level = 0 },
		"missing clues": func(p *Puzzle, a *Answer) { p.ColClues = nil },
	} {
		t.Run(name, func(t *testing.T) { p, a, _ := alternateRoutes(); change(&p, &a); assert.False(t, Verify(p, a)) })
	}
}
