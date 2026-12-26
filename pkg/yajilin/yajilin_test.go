package yajilin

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
		mean := elapsed / time.Duration(len(golden.Ranges)*1024)
		t.Logf("level %d, 4096 boards, mean generation %v", level, mean)
		assert.Less(t, mean, time.Millisecond)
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
	var blacks, turns, positive int
	for _, clue := range p.Clues {
		if clue.Count > 0 {
			positive++
		}
	}
	for r, row := range e.Black {
		for c, cell := range row {
			blacks += cell
			h := c > 0 && e.H[r][c-1] == 1 || c < n-1 && e.H[r][c] == 1
			v := r > 0 && e.V[r-1][c] == 1 || r < n-1 && e.V[r][c] == 1
			if h && v {
				turns++
			}
		}
	}
	require.Positive(t, positive)
	require.GreaterOrEqual(t, blacks, n/2)
	require.GreaterOrEqual(t, turns, 2*n)
	require.Equal(t, n*n, len(p.Clues)+blacks+e.Length())
	require.GreaterOrEqual(t, e.Length()*3, 2*n*n)
	require.GreaterOrEqual(t, len(p.Clues)*10, n*n)
	require.LessOrEqual(t, len(p.Clues)*5, n*n)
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

// The playable window is 4x4. An east arrow counts a black square
// beyond four other arrows, all pointing north.
func window() (Puzzle, Answer) {
	p := Puzzle{Level: 1, Size: 6}
	a := Answer{matrix(6, 6), matrix(6, 5), matrix(5, 6)}
	a.Black[5][5] = 1
	for i := range 35 {
		r, c := i/6, i%6
		if r >= 4 || c >= 4 {
			p.Clues = append(p.Clues, Clue{r, c, "N", 0})
		}
	}
	p.Clues[len(p.Clues)-5] = Clue{5, 0, "E", 1}
	return p, a
}

func addCycle(a Answer, path ...int) {
	for i, v := range path {
		w := path[(i+1)%len(path)]
		j := min(v, w)
		if v/6 == w/6 {
			a.H[j/6][j%6] = 1
		} else {
			a.V[j/6][j%6] = 1
		}
	}
}

func TestAlternateAnswers(t *testing.T) {
	p, a := window()
	path := []int{0, 1, 2, 3, 9, 8, 7, 13, 14, 15, 21, 20, 19, 18, 12, 6}
	addCycle(a, path...)
	require.True(t, Verify(p, a))
	_, b := window()
	for i, v := range path {
		path[i] = v%6*6 + v/6
	}
	addCycle(b, path...)
	require.NotEqual(t, a, b)
	assert.True(t, Verify(p, b))

	// A 3x3 window admits different placements of the single black cell.
	p.Clues = nil
	for i := range 36 {
		r, c := i/6, i%6
		if r >= 3 || c >= 3 {
			p.Clues = append(p.Clues, Clue{r, c, "E", 0})
		}
	}
	_, a = window()
	a.Black[5][5], a.Black[0][0] = 0, 1
	addCycle(a, 1, 2, 8, 14, 13, 12, 6, 7)
	_, b = window()
	b.Black[5][5], b.Black[2][2] = 0, 1
	addCycle(b, 0, 1, 2, 8, 7, 13, 12, 6)
	assert.True(t, Verify(p, a))
	assert.True(t, Verify(p, b))
}

func TestVerifyRejectsBrokenRules(t *testing.T) {
	p, a := window()
	addCycle(a, 0, 1, 2, 3, 9, 8, 7, 6)
	addCycle(a, 12, 13, 14, 15, 21, 20, 19, 18)
	assert.False(t, Verify(p, a), "two cycles have degree two everywhere")
	for name, change := range map[string]func(*Puzzle, *Answer){
		"arrow undercounts": func(p *Puzzle, a *Answer) { p.Clues[len(p.Clues)-5].Count = 0 },
		"arrow overcounts":  func(p *Puzzle, a *Answer) { p.Clues[len(p.Clues)-5].Count = 2 },
		"vertical neighbors": func(p *Puzzle, a *Answer) {
			p.Clues = append(p.Clues[:len(p.Clues)-6], p.Clues[len(p.Clues)-5:]...)
			a.Black[4][5] = 1
		},
		"horizontal neighbors": func(p *Puzzle, a *Answer) {
			p.Clues[len(p.Clues)-5].Count = 2
			p.Clues = p.Clues[:len(p.Clues)-1]
			a.Black[5][4] = 1
		},
		"missed cell":        func(p *Puzzle, a *Answer) { p.Clues = p.Clues[:len(p.Clues)-1] },
		"line through arrow": func(p *Puzzle, a *Answer) { p.Clues = append(p.Clues, Clue{1, 1, "N", 0}) },
		"line through black": func(p *Puzzle, a *Answer) { a.Black[1][1] = 1 },
		"black arrow":        func(p *Puzzle, a *Answer) { a.Black[0][4] = 1 },
		"duplicate arrow":    func(p *Puzzle, a *Answer) { p.Clues = append(p.Clues, p.Clues[0]) },
		"direction":          func(p *Puzzle, a *Answer) { p.Clues[0].Dir = "NE" },
		"negative":           func(p *Puzzle, a *Answer) { p.Clues[0].Count = -1 },
		"outside":            func(p *Puzzle, a *Answer) { p.Clues[0].Col = 6 },
		"wrong size":         func(p *Puzzle, a *Answer) { p.Size = 8 },
		"missing clues":      func(p *Puzzle, a *Answer) { p.Clues = nil },
		"open":               func(p *Puzzle, a *Answer) { a.H[0][0] = 0 },
		"branch":             func(p *Puzzle, a *Answer) { a.V[0][2] = 1 },
		"cross":              func(p *Puzzle, a *Answer) { a.V[0][2], a.V[1][2] = 1, 1 },
		"bad black":          func(p *Puzzle, a *Answer) { a.Black[3][4] = -1 },
		"bad edge":           func(p *Puzzle, a *Answer) { a.V[3][4] = 2 },
		"short row":          func(p *Puzzle, a *Answer) { a.H[0] = a.H[0][:4] },
		"extra col":          func(p *Puzzle, a *Answer) { a.Black[0] = append(a.Black[0], 0) },
		"missing row":        func(p *Puzzle, a *Answer) { a.V = a.V[:4] },
		"swapped":            func(p *Puzzle, a *Answer) { a.H, a.V = a.V, a.H },
	} {
		p, a := window()
		addCycle(a, 0, 1, 2, 3, 9, 8, 7, 13, 14, 15, 21, 20, 19, 18, 12, 6)
		change(&p, &a)
		assert.False(t, Verify(p, a), name)
	}
}
