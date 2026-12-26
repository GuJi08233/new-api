package statuepark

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
	var fixture struct {
		Boards []example
		SHA256 []string
	}
	require.NoError(t, common.Unmarshal(raw, &fixture))
	require.Len(t, fixture.SHA256, 3)
	require.Len(t, fixture.Boards, 24)
	for _, board := range fixture.Boards {
		p, grid, err := Generate(board.Puzzle.Level, board.Seed)
		require.NoError(t, err)
		assert.Equal(t, board.Puzzle, p)
		assert.Equal(t, board.Solution, grid)
		assert.True(t, Verify(p, grid))
	}
	for i, size := range []int{6, 7, 8} {
		digest := sha256.New()
		puzzles := make(map[string]struct{})
		var duration time.Duration
		const samples = 2048
		for j := range samples {
			seed := uint32(j) * 0x9e3779b9
			start := time.Now()
			p, grid, err := Generate(i+1, seed)
			duration += time.Since(start)
			require.NoError(t, err)
			require.Equal(t, size, p.Size)
			require.True(t, Verify(p, grid), "level %d seed %d", i+1, seed)
			checkLayout(t, p, grid)
			wire, err := common.Marshal(example{seed, p, grid})
			require.NoError(t, err)
			digest.Write(wire)
			puzzles[fmt.Sprint(p.Clues)] = struct{}{}
		}
		assert.Greater(t, len(puzzles), samples*3/4, "distinct public boards")
		assert.Equal(t, fixture.SHA256[i], fmt.Sprintf("%x", digest.Sum(nil)))
		t.Logf("level %d: %d valid boards, mean generation %v", i+1, samples, duration/samples)
		assert.LessOrEqual(t, duration/samples, 5*time.Millisecond)
	}
}

func checkLayout(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size
	expected := [][]string{{"I3", "V3", "L4", "T4"}, {"I4", "O4", "T4", "L4", "S4"}, {"I4", "O4", "T4", "L4", "S4", "F5"}}
	require.Equal(t, expected[p.Level-1], p.Bank)
	var seen [64]bool
	dots, black, paths := 0, 0, 0
	for i := range n * n {
		v := p.Clues[i/n][i%n]
		if v != 0 {
			dots++
		}
		if v == 2 {
			paths++
		}
		if grid[i/n][i%n] == 0 || seen[i] {
			continue
		}
		q := []int{i}
		seen[i] = true
		marked := 0
		for head := 0; head < len(q); head++ {
			j := q[head]
			if p.Clues[j/n][j%n] == 1 {
				marked++
			}
			for _, k := range []int{j - n, j + n, j - 1, j + 1} {
				if k < 0 || k >= n*n || (j/n != k/n && j%n != k%n) || seen[k] || grid[k/n][k%n] != 1 {
					continue
				}
				seen[k] = true
				q = append(q, k)
			}
		}
		require.Contains(t, []int{1, 2}, marked)
		black += len(q)
	}
	require.Equal(t, []int{14, 20, 25}[p.Level-1], black)
	require.Positive(t, paths)
	require.GreaterOrEqual(t, dots*100, n*n*22)
	require.LessOrEqual(t, dots*100, n*n*36)
}

func TestPublicRules(t *testing.T) {
	p, grid, err := Generate(1, 0)
	require.NoError(t, err)
	// Slide the bottom I3 one square without uncovering either dot.
	grid[5][2], grid[5][5] = 0, 1
	require.True(t, Verify(p, grid))
	p.Clues[0][0] = 1
	assert.False(t, Verify(p, grid), "uncovered black dot")
	p.Clues[0][0], p.Clues[0][3] = 0, 2
	assert.False(t, Verify(p, grid), "covered white dot")
	p.Clues = square(6)
	for name, rows := range map[string][]string{
		"diagonal contact": {"000111", "010001", "011010", "010110", "000000", "000111"},
		"duplicate V3":     {"000111", "010001", "011010", "010110", "100000", "110000"},
		"missing I3":       {"000111", "010001", "011010", "010110", "000000", "000000"},
		"extra cell":       {"100111", "010001", "011010", "010110", "000000", "000111"},
		"shared edge":      {"000111", "010001", "011010", "010110", "000111", "000000"},
		"isolated paths":   {"010111", "011001", "010010", "000110", "000000", "001110"},
	} {
		for i, row := range rows {
			for j, v := range row {
				grid[i][j] = int(v - '0')
			}
		}
		assert.Equal(t, name == "diagonal contact", Verify(p, grid), name)
	}
}

func TestDihedralCongruence(t *testing.T) {
	// These four paths stay white under every symmetry of the board.
	p := Puzzle{Level: 3, Size: 8, Bank: []string{"I4", "O4", "T4", "L4", "S4", "F5"}, Clues: square(8)}
	for _, r := range []int{2, 5} {
		p.Clues[r][2], p.Clues[r][5] = White, White
	}
	rows := []string{
		"00110001", "00011011", "00010010", "01000000",
		"11101111", "00000000", "00110100", "00110111",
	}
	for _, valid := range []bool{true, false} {
		if !valid {
			// Move the foot of F5 right one cell to form W5. All six
			// component sizes, the dots and white connectivity still match.
			rows[2] = "00001010"
		}
		grid := square(8)
		for r, row := range rows {
			for c, v := range row {
				grid[r][c] = int(v - '0')
			}
		}
		for turn := range 4 {
			mirror, rotated := square(8), square(8)
			for r, row := range grid {
				for c, v := range row {
					mirror[r][7-c], rotated[c][7-r] = v, v
				}
			}
			assert.Equal(t, valid, Verify(p, grid), "turn %d", turn)
			assert.Equal(t, valid, Verify(p, mirror), "reflected turn %d", turn)
			grid = rotated
		}
	}
}

func TestMalformed(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 0)
		require.ErrorIs(t, err, ErrLevel)
	}
	p, grid, err := Generate(3, 1)
	require.NoError(t, err)
	for _, v := range []int{-1, 2, 3} {
		bad := square(8)
		for r := range grid {
			copy(bad[r], grid[r])
		}
		bad[0][0] = v
		assert.False(t, Verify(p, bad))
	}
	assert.False(t, Verify(p, grid[:7]))
	for _, change := range []func(*Puzzle){
		func(p *Puzzle) { p.Bank = p.Bank[:5] },
		func(p *Puzzle) { p.Bank[1] = "I4" },
		func(p *Puzzle) { p.Level = 2 },
		func(p *Puzzle) { p.Size = 7 },
		func(p *Puzzle) { p.Clues = p.Clues[:7] },
		func(p *Puzzle) { p.Clues[1] = nil },
		func(p *Puzzle) { p.Clues[2][2] = 3 },
		func(p *Puzzle) { p.Clues[2][2] = -1 },
	} {
		bad, _, err := Generate(3, 1)
		require.NoError(t, err)
		change(&bad)
		assert.False(t, bad.Valid())
		assert.False(t, Verify(bad, grid))
	}
	grid[5] = nil
	assert.False(t, Verify(p, grid))
}
func BenchmarkGenerate(b *testing.B) {
	for level := 1; level <= 3; level++ {
		b.Run(fmt.Sprint(level), func(b *testing.B) {
			var seed uint32
			for b.Loop() {
				if _, _, err := Generate(level, seed); err != nil {
					b.Fatal(err)
				}
				seed++
			}
		})
	}
}
