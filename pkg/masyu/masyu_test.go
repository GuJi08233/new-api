package masyu

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"strconv"
	"testing"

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
			Solution Edges  `json:"solution"`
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
		assert.ElementsMatch(t, []uint32{0, 17, 42, 2147483648, 4294967295}, seeds[level])
		sum := sha256.New()
		for _, base := range golden.Ranges {
			for offset := range uint32(1024) {
				seed := base + offset
				p, e, err := Generate(level, seed)
				require.NoError(t, err)
				requirePlayableBoard(t, level, seed, p, e)
				pair, err := common.Marshal([]any{p, e})
				require.NoError(t, err)
				sum.Write(pair)
			}
		}
		assert.Equal(t, golden.Sums[level-1], hex.EncodeToString(sum.Sum(nil)), "level %d", level)
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
}

func requirePlayableBoard(t *testing.T, level int, seed uint32, p Puzzle, e Edges) {
	t.Helper()
	require.True(t, Verify(p, e), "level %d seed %d", level, seed)
	n := 4 + 2*level
	require.Equal(t, n, p.Size)
	var white, black, interior, covered, turns int
	for r, row := range p.Pearls {
		for c, pearl := range row {
			if pearl == White {
				white++
			}
			if pearl == Black {
				black++
			}
			if pearl != 0 && r > 0 && r < n-1 && c > 0 && c < n-1 {
				interior++
			}
			h := c > 0 && e.HEdges[r][c-1] == 1 || c < n-1 && e.HEdges[r][c] == 1
			v := r > 0 && e.VEdges[r-1][c] == 1 || r < n-1 && e.VEdges[r][c] == 1
			if h || v {
				covered++
			}
			if h && v {
				turns++
			}
		}
	}
	require.Equal(t, 2*n-6, white, "seed %d", seed)
	require.Equal(t, n-3, black, "seed %d", seed)
	require.Positive(t, interior, "seed %d", seed)
	require.Equal(t, covered, e.Length())
	require.GreaterOrEqual(t, covered*10, 7*n*n)
	require.GreaterOrEqual(t, turns, 2*n)
}

func rectangle(height, width int) Edges {
	e := Edges{matrix(6, 5), matrix(5, 6)}
	for i := range width {
		e.HEdges[0][i], e.HEdges[height][i] = 1, 1
	}
	for i := range height {
		e.VEdges[i][0], e.VEdges[i][width] = 1, 1
	}
	return e
}

func TestPearlsAndAlternateLoops(t *testing.T) {
	p := Puzzle{1, 6, matrix(6, 6)}
	p.Pearls[0][0], p.Pearls[0][1], p.Pearls[1][0] = Black, White, White
	assert.True(t, Verify(p, rectangle(3, 4)))
	assert.True(t, Verify(p, rectangle(4, 3)))
	assert.False(t, Verify(p, rectangle(1, 4)))
	assert.False(t, Verify(p, rectangle(4, 1)))
	for _, tc := range []struct {
		r, c, color int
		valid       bool
	}{
		{0, 0, White, false}, {0, 1, Black, false}, {0, 2, White, false},
		{0, 3, White, true}, {4, 4, Black, true}, {2, 2, White, false}, {3, 3, Black, false},
		{1, 0, 3, false}, {3, 0, -1, false},
	} {
		p.Pearls = matrix(6, 6)
		p.Pearls[tc.r][tc.c] = tc.color
		assert.Equal(t, tc.valid, Verify(p, rectangle(4, 4)), "clue %+v", tc)
	}
	// Isolate each black continuation from the rules at adjacent pearls.
	p.Pearls = matrix(6, 6)
	p.Pearls[0][0] = Black
	assert.False(t, Verify(p, rectangle(1, 4)))
	assert.False(t, Verify(p, rectangle(4, 1)))
}

func TestLoopTopologyAndShape(t *testing.T) {
	p := Puzzle{1, 6, matrix(6, 6)}
	assert.False(t, Verify(p, rectangle(0, 0)))
	assert.False(t, Verify(p, rectangle(2, 2)))
	p.Pearls[0][0] = Black
	assert.False(t, Verify(p, rectangle(0, 0)))
	for name, change := range map[string]func(Edges){
		"dangling":                     func(e Edges) { e.HEdges[2][0] = 0 },
		"two forks without loose ends": func(e Edges) { e.VEdges[0][1], e.VEdges[1][1] = 1, 1 },
		"second loop":                  func(e Edges) { e.HEdges[4][4], e.HEdges[5][4], e.VEdges[4][4], e.VEdges[4][5] = 1, 1, 1, 1 },
		"crossing":                     func(e Edges) { e.HEdges[2][2], e.HEdges[3][2], e.VEdges[2][2], e.VEdges[2][3] = 1, 1, 1, 1 },
		"short row":                    func(e Edges) { e.HEdges[5] = e.HEdges[5][:4] },
		"extra column":                 func(e Edges) { e.VEdges[0] = append(e.VEdges[0], 0) },
		"negative":                     func(e Edges) { e.VEdges[4][5] = -1 },
		"nonbinary":                    func(e Edges) { e.HEdges[3][1] = 2 },
	} {
		e := rectangle(2, 2)
		change(e)
		assert.False(t, Verify(p, e), name)
	}
	e := rectangle(2, 2)
	assert.False(t, Verify(p, Edges{e.HEdges[:5], e.VEdges}))
	assert.False(t, Verify(p, Edges{e.HEdges, append(e.VEdges, make([]int, 6))}))
	assert.False(t, Verify(p, Edges{e.VEdges, e.HEdges}))
	p.Pearls[5] = nil
	assert.False(t, Verify(p, rectangle(2, 2)))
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
