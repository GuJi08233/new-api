package balanceloop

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
		assert.LessOrEqual(t, elapsed/4096, 5*time.Millisecond)
		t.Logf("level %d: %v per board over 4096 seeds", level, elapsed/4096)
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
	var white, black, numbered, turns int
	for _, pearl := range p.Pearls {
		if pearl.Color == White {
			white++
		} else {
			black++
		}
		if pearl.Num > 0 {
			numbered++
		}
	}
	for r := range n {
		for c := range n {
			h := c > 0 && e.HEdges[r][c-1] == 1 || c < n-1 && e.HEdges[r][c] == 1
			v := r > 0 && e.VEdges[r-1][c] == 1 || r < n-1 && e.VEdges[r][c] == 1
			if h && v {
				turns++
			}
		}
	}
	length, total := e.Length(), len(p.Pearls)
	require.Positive(t, min(white, black))
	require.GreaterOrEqual(t, turns, n)
	require.GreaterOrEqual(t, length*100, 45*n*n)
	require.LessOrEqual(t, length*100, 75*n*n)
	require.GreaterOrEqual(t, total*100, 25*length)
	require.LessOrEqual(t, total*100, 45*length)
	require.GreaterOrEqual(t, numbered*100, 55*total)
	require.LessOrEqual(t, numbered*100, 75*total)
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

func TestArmLengthsAndAlternateLoops(t *testing.T) {
	p := Puzzle{1, 6, []Pearl{{0, 0, White, 8}, {0, 1, Black, 4}, {2, 0, White, 0}}}
	e := rectangle(4, 4)
	require.True(t, Verify(p, e))
	// Detour below the bottom side. The first turn on either arm of
	// every existing pearl is unchanged.
	e.HEdges[4][2], e.HEdges[5][2] = 0, 1
	e.VEdges[4][2], e.VEdges[4][3] = 1, 1
	require.True(t, Verify(p, e))
	for _, tc := range []struct {
		pearl Pearl
		valid bool
	}{
		{Pearl{0, 2, White, 4}, true}, // straight 2+2
		{Pearl{0, 2, Black, 4}, false},
		{Pearl{0, 2, White, 6}, false},
		{Pearl{0, 3, Black, 0}, true}, // straight 3+1
		{Pearl{0, 3, White, 4}, false},
		{Pearl{0, 3, Black, 3}, false},
		{Pearl{4, 2, Black, 3}, true}, // turn 2+1
		{Pearl{4, 2, White, 0}, false},
		{Pearl{4, 2, Black, 4}, false},
		{Pearl{5, 2, White, 2}, true}, // turn 1+1
		{Pearl{5, 2, Black, 0}, false},
		{Pearl{2, 2, White, 0}, false}, // omitted
	} {
		candidate := p
		candidate.Pearls = append(p.Pearls, tc.pearl)
		assert.Equal(t, tc.valid, Verify(candidate, e), "pearl %+v", tc.pearl)
	}
	assert.True(t, Verify(Puzzle{1, 6, []Pearl{{0, 0, White, 2}}}, rectangle(1, 1)))
}

func TestInvalidPuzzle(t *testing.T) {
	for _, pearls := range [][]Pearl{
		nil, {{0, 0, Black, 4}, {0, 0, Black, 4}}, {{6, 0, Black, 3}}, {{0, -1, White, 2}},
		{{0, 0, White, 3}}, {{2, 2, White, 8}}, {{0, 1, Black, 10}}, {{2, 1, "", 0}},
		{{1, 1, Black, 2}}, {{1, 1, White, -2}},
	} {
		assert.False(t, Puzzle{1, 6, pearls}.Valid(), "pearls %+v", pearls)
	}
	assert.False(t, Puzzle{2, 6, []Pearl{{0, 0, Black, 4}}}.Valid())
}

func TestLoopTopologyAndShape(t *testing.T) {
	p := Puzzle{1, 6, []Pearl{{0, 0, White, 4}, {1, 0, White, 2}}}
	require.True(t, Verify(p, rectangle(2, 2)))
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
	p.Pearls = nil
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
