package castlewall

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
				started := time.Now()
				p, e, err := Generate(level, seed)
				elapsed += time.Since(started)
				require.NoError(t, err)
				requirePlayableBoard(t, level, seed, p, e)
				pair, err := common.Marshal([]any{p, e})
				require.NoError(t, err)
				sum.Write(pair)
			}
		}
		t.Logf("level %d, %d valid non-rectangular boards, mean generation %v", level, len(golden.Ranges)*1024, elapsed/time.Duration(len(golden.Ranges)*1024))
		assert.Equal(t, golden.Sums[level-1], hex.EncodeToString(sum.Sum(nil)), "level %d", level)
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
}

func requirePlayableBoard(t *testing.T, level int, seed uint32, p Puzzle, a Answer) {
	t.Helper()
	require.True(t, Verify(p, a), "level %d seed %d", level, seed)
	n := 4 + 2*level
	require.Equal(t, n, p.Size)
	var walls [3]int
	for _, w := range p.Clues {
		walls[w.Color]++
	}
	require.GreaterOrEqual(t, walls[White], level+1)
	require.GreaterOrEqual(t, walls[Black], level+1)
	turns := 0
	for r := range n {
		for c := range n {
			h := c > 0 && a.HLinks[r][c-1] == 1 || c < n-1 && a.HLinks[r][c] == 1
			v := r > 0 && a.VLinks[r-1][c] == 1 || r < n-1 && a.VLinks[r][c] == 1
			if h && v {
				turns++
			}
		}
	}
	require.Greater(t, turns, 4, "rectangular loop at level %d seed %d", level, seed)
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

func rectangle(width int) Answer {
	a := Answer{matrix(6, 5), matrix(5, 6)}
	for c := range width {
		a.HLinks[0][c], a.HLinks[5][c] = 1, 1
	}
	for r := range 5 {
		a.VLinks[r][0], a.VLinks[r][width] = 1, 1
	}
	return a
}

func TestWallPlacementAndAlternativeLoops(t *testing.T) {
	p := Puzzle{1, 6, []Clue{{2, 1, White, 0, 0}, {2, 5, Black, 4, 0}}}
	assert.True(t, Verify(p, rectangle(2)))
	assert.True(t, Verify(p, rectangle(4)))
	assert.False(t, Verify(p, rectangle(1)), "white on the loop")
	assert.False(t, Verify(p, rectangle(5)), "black on the loop")
	p.Clues[0].Col = 3
	assert.False(t, Verify(p, rectangle(2)), "white outside")
	p.Clues[0].Color = Black
	assert.False(t, Verify(p, rectangle(4)), "black inside")
}

func TestArrowCountsAcrossGapsAndWalls(t *testing.T) {
	a := Answer{matrix(8, 7), matrix(7, 8)}
	// A notch in the top edge separates two runs of two edges each.
	for c := 1; c <= 5; c++ {
		a.HLinks[6][c] = 1
		if c != 3 {
			a.HLinks[1][c] = 1
		}
	}
	a.VLinks[1][3], a.VLinks[1][4], a.HLinks[2][3] = 1, 1, 1
	for r := 1; r <= 5; r++ {
		a.VLinks[r][1], a.VLinks[r][6] = 1, 1
	}
	p := Puzzle{2, 8, []Clue{
		{7, 6, Black, 1, 5}, {1, 0, Black, 2, 4}, {0, 1, Black, 3, 5}, {1, 7, Black, 4, 4},
		{3, 2, White, 2, 0}, {4, 4, White, 0, 0},
	}}
	require.True(t, Verify(p, a))
	for i := range 5 {
		w := &p.Clues[i]
		w.Value ^= 1
		require.True(t, p.Valid())
		assert.False(t, Verify(p, a), "wrong count for clue %d", i)
		w.Value ^= 1
	}
	// Shift the loop down to leave a second wall on the vertical ray.
	copy(a.HLinks[1:], a.HLinks[:7])
	a.HLinks[0] = make([]int, 7)
	copy(a.VLinks[1:], a.VLinks[:6])
	a.VLinks[0] = make([]int, 8)
	p.Clues = []Clue{{0, 1, Black, 3, 5}, {1, 1, Black, 0, 0}}
	assert.True(t, Verify(p, a))
}

func TestInvalidLinksAndTopology(t *testing.T) {
	p := Puzzle{1, 6, []Clue{{2, 1, White, 0, 0}}}
	require.True(t, Verify(p, rectangle(2)))
	assert.False(t, Verify(p, Answer{}))
	assert.False(t, Verify(p, Answer{matrix(6, 5), matrix(5, 6)}))
	for name, mutate := range map[string]func(*Answer){
		"extra row":   func(a *Answer) { a.HLinks = append(a.HLinks, make([]int, 5)) },
		"missing row": func(a *Answer) { a.VLinks = a.VLinks[:4] },
		"short row":   func(a *Answer) { a.HLinks[2] = a.HLinks[2][:4] },
		"long row":    func(a *Answer) { a.VLinks[1] = append(a.VLinks[1], 0) },
		"cross":       func(a *Answer) { a.VLinks[1][5] = 2 },
		"negative":    func(a *Answer) { a.HLinks[3][3] = -1 },
		"open":        func(a *Answer) { a.HLinks[0][0] = 0 },
		"branch":      func(a *Answer) { a.HLinks[2][2] = 1 },
		"two cycles":  func(a *Answer) { a.HLinks[1][4], a.HLinks[2][4], a.VLinks[1][4], a.VLinks[1][5] = 1, 1, 1, 1 },
	} {
		t.Run(name, func(t *testing.T) { a := rectangle(2); mutate(&a); assert.False(t, Verify(p, a)) })
	}
}

func TestMalformedWalls(t *testing.T) {
	for _, w := range []Clue{
		{-1, 1, Black, 0, 0}, {1, 6, Black, 0, 0}, {1, 1, 3, 1, 0}, {1, 1, White, 5, 0},
		{1, 1, White, -1, 0}, {1, 1, Black, 1, -1}, {1, 1, White, 0, 1}, {0, 1, White, 0, 0},
		{1, 1, White, 3, 4},
	} {
		assert.False(t, Puzzle{1, 6, []Clue{w}}.Valid(), "%+v", w)
	}
	w := Clue{2, 1, White, 0, 0}
	for _, p := range []Puzzle{{1, 6, []Clue{w, w}}, {1, 6, nil}, {3, 6, []Clue{w}}, {0, 0, nil}} {
		assert.False(t, Verify(p, rectangle(2)))
	}
}

func TestFourEdgeLoopAndSharedVertex(t *testing.T) {
	p := Puzzle{1, 6, []Clue{{5, 5, Black, 0, 0}}}
	a := Answer{matrix(6, 5), matrix(5, 6)}
	a.HLinks[0][0], a.HLinks[1][0], a.VLinks[0][0], a.VLinks[0][1] = 1, 1, 1, 1
	require.True(t, Verify(p, a), "a single unit square is a legal loop")
	// Two squares touch at (1,1). Every degree is even and the graph
	// is connected, but the shared vertex has degree four.
	a.HLinks[1][1], a.HLinks[2][1], a.VLinks[1][1], a.VLinks[1][2] = 1, 1, 1, 1
	assert.False(t, Verify(p, a))
}

func TestConcaveLoopWallParity(t *testing.T) {
	// A deep indentation in the bottom of the loop leaves two castles
	// in the same column, both inside the bounding box. An upward ray
	// crosses one segment above the white one and two above the black.
	a := rectangle(5)
	for c := 1; c < 4; c++ {
		a.HLinks[5][c], a.HLinks[2][c] = 0, 1
	}
	for r := 2; r < 5; r++ {
		a.VLinks[r][1], a.VLinks[r][4] = 1, 1
	}
	p := Puzzle{1, 6, []Clue{{1, 2, White, 0, 0}, {3, 2, Black, 0, 0}}}
	require.True(t, Verify(p, a))
	p.Clues[1].Color = White
	assert.False(t, Verify(p, a))
}
