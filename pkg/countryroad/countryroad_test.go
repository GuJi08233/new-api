package countryroad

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

func requirePlayableBoard(t *testing.T, level int, seed uint32, p Puzzle, e Answer) {
	t.Helper()
	require.True(t, Verify(p, e), "level %d seed %d", level, seed)
	n := 4 + 2*level
	require.Equal(t, n, p.Size)
	var clues, turns int
	for _, clue := range p.Clues {
		if clue > 0 {
			clues++
		}
	}
	rooms := len(p.Clues)
	require.GreaterOrEqual(t, rooms, 3*(level+1))
	require.GreaterOrEqual(t, 100*clues, 55*rooms)
	require.LessOrEqual(t, 100*clues, 70*rooms)
	for r := range n {
		for c := range n {
			h := c > 0 && e.HLinks[r][c-1] == 1 || c < n-1 && e.HLinks[r][c] == 1
			v := r > 0 && e.VLinks[r-1][c] == 1 || r < n-1 && e.VLinks[r][c] == 1
			if h && v {
				turns++
			}
		}
	}
	require.GreaterOrEqual(t, turns, 2*n)
	length := e.Length()
	require.GreaterOrEqual(t, 10*length, 6*n*n)
	require.LessOrEqual(t, 10*length, 8*n*n)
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

func TestVillageRules(t *testing.T) {
	p := Puzzle{1, 6, matrix(6, 6), []int{0, 6}}
	for r := range 6 {
		p.Regions[r][0] = 1
	}
	assert.True(t, Verify(p, rectangle(2)))
	assert.True(t, Verify(p, rectangle(5)))
	p.Clues[1] = 5
	assert.False(t, Verify(p, rectangle(5)), "wrong number of visits")
	p.Clues = []int{0, 0}
	for r := range 6 {
		p.Regions[r][1] = 1
	}
	assert.True(t, Verify(p, rectangle(2)))
	assert.False(t, Verify(p, rectangle(5)), "two empty cells across a border")
	for r := range 6 {
		p.Regions[r] = []int{0, 0, 0, 0, 0, 0}
	}
	// The eight-cell ring covers all four neighbors of the center.
	// It cannot fail the empty-pair rule, even if it skips the village.
	ring := Answer{matrix(6, 5), matrix(5, 6)}
	for _, i := range []int{1, 2} {
		ring.HLinks[1][i], ring.HLinks[3][i] = 1, 1
		ring.VLinks[i][1], ring.VLinks[i][3] = 1, 1
	}
	p.Regions[1][1] = 1
	assert.True(t, Verify(p, ring))
	p.Regions[1][1], p.Regions[2][2] = 0, 1
	require.True(t, p.Valid())
	assert.False(t, Verify(p, ring), "skipped room")
	// A single connected room holds two separate corners of the route.
	// Every cell of this serpentine loop is visited, so no empty pair can fail.
	a := Answer{matrix(6, 5), matrix(5, 6)}
	for r := range 6 {
		for c := 1; c < 5; c++ {
			a.HLinks[r][c] = 1
		}
		if r < 5 {
			a.VLinks[r][0] = 1
			a.VLinks[r][5-4*(r%2)] = 1
		}
	}
	a.HLinks[0][0], a.HLinks[5][0] = 1, 1
	assert.True(t, Verify(p, a))
	p.Regions[2][1], p.Regions[3][1] = 1, 1
	require.True(t, p.Valid())
	assert.False(t, Verify(p, a), "visiting a room more than once")
}

func TestDisconnectedCycles(t *testing.T) {
	p := Puzzle{1, 6, matrix(6, 6), []int{6, 6, 6, 6}}
	for r, id := range []int{0, 0, 1, 2, 3, 3} {
		for c := range 6 {
			p.Regions[r][c] = id
		}
	}
	a := Answer{matrix(6, 5), matrix(5, 6)}
	for _, r := range []int{1, 3} {
		for c := range 5 {
			a.HLinks[r][c], a.HLinks[r+1][c] = 1, 1
		}
		a.VLinks[r][0], a.VLinks[r][5] = 1, 1
	}
	require.True(t, p.Valid())
	assert.False(t, Verify(p, a), "each village independently has two crossings")
}

func TestMalformedPuzzleAndLinks(t *testing.T) {
	for _, damage := range []func(*Puzzle, *Answer){
		func(p *Puzzle, _ *Answer) { p.Level = 4 },
		func(p *Puzzle, _ *Answer) { p.Size = 8 },
		func(p *Puzzle, _ *Answer) { p.Regions[2] = nil },
		func(p *Puzzle, _ *Answer) { p.Regions[2][0] = -1 },
		func(p *Puzzle, _ *Answer) { p.Regions[2][0] = len(p.Clues) },
		func(p *Puzzle, _ *Answer) { p.Clues[0] = -1 },
		func(p *Puzzle, _ *Answer) { p.Clues[0] = 37 },
		func(p *Puzzle, _ *Answer) { p.Clues = append(p.Clues, 0) },
		func(p *Puzzle, _ *Answer) { p.Regions[3][4] = 1 },
		func(_ *Puzzle, a *Answer) { a.HLinks = nil },
		func(_ *Puzzle, a *Answer) { a.HLinks[1] = append(a.HLinks[1], 0) },
		func(_ *Puzzle, a *Answer) { a.VLinks[1] = a.VLinks[1][:5] },
		func(_ *Puzzle, a *Answer) { a.HLinks[2][2] = 2 },
		func(_ *Puzzle, a *Answer) { a.VLinks[2][2] = -1 },
		func(_ *Puzzle, a *Answer) { a.HLinks[0][2] = 0 },
		func(_ *Puzzle, a *Answer) { a.HLinks[2][0] = 1 },
		func(_ *Puzzle, a *Answer) { *a = Answer{matrix(6, 5), matrix(5, 6)} },
	} {
		p := Puzzle{1, 6, matrix(6, 6), []int{0, 6}}
		for r := range 6 {
			p.Regions[r][0] = 1
		}
		a := rectangle(5)
		require.True(t, Verify(p, a))
		damage(&p, &a)
		assert.False(t, Verify(p, a))
	}
}
