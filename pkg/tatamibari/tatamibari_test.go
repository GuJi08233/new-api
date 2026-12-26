package tatamibari

import (
	"crypto/sha256"
	"encoding/hex"
	"math"
	"os"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenAndCrossLanguageVectors(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Ranges []uint32 `json:"ranges"`
		Sums   []string `json:"sha256"`
		Boards []struct {
			Seed     uint32 `json:"seed"`
			Puzzle   Puzzle `json:"puzzle"`
			Solution []Rect `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Equal(t, []uint32{0, 2147482624, 2147483648, 4294966272}, golden.Ranges)
	require.Len(t, golden.Sums, 3)
	for _, b := range golden.Boards {
		p, rects, err := Generate(b.Puzzle.Level, b.Seed)
		require.NoError(t, err)
		assert.Equal(t, b.Puzzle, p)
		assert.Equal(t, b.Solution, rects)
		require.True(t, Verify(p, rects))
	}
	for level := 1; level <= 3; level++ {
		hash := sha256.New()
		var elapsed time.Duration
		for _, base := range golden.Ranges {
			for offset := range uint32(1024) {
				start := time.Now()
				p, rects, err := Generate(level, base+offset)
				valid := Verify(p, rects)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.True(t, valid)
				require.GreaterOrEqual(t, len(rects), 6)
				require.LessOrEqual(t, len(rects), 18)
				shapes := map[string]bool{}
				for _, row := range p.Clues {
					for _, shape := range row {
						if shape != "" {
							shapes[shape] = true
						}
					}
				}
				require.True(t, shapes["+"] && shapes["-"] && shapes["|"])
				raw, err := common.Marshal([]any{p, rects})
				require.NoError(t, err)
				hash.Write(raw)
			}
		}
		assert.Equal(t, golden.Sums[level-1], hex.EncodeToString(hash.Sum(nil)))
		assert.LessOrEqual(t, elapsed/4096, 5*time.Millisecond)
	}
}

func TestVerifyAcceptsAnyLegalTilingAndRejectsCross(t *testing.T) {
	n := 6
	p := Puzzle{Level: 1, Size: n, Clues: make([][]string, n)}
	for r := range p.Clues {
		p.Clues[r] = make([]string, n)
		p.Clues[r][0] = "-"
	}
	rows := make([]Rect, n)
	for r := range rows {
		rows[r] = Rect{R: r, C: 0, H: 1, W: n}
	}
	assert.True(t, Verify(p, rows))
	assert.False(t, Verify(p, append(rows, rows[0])))
	for _, bad := range []Rect{
		{R: -1, C: 0, H: 1, W: n}, {R: 0, C: -1, H: 1, W: n},
		{R: 0, C: 0, H: 0, W: 1}, {R: 0, C: 0, H: 1, W: 0},
		{R: 0, C: 1, H: 1, W: n}, {R: 0, C: 0, H: 2, W: n},
		{R: math.MaxInt, C: 0, H: 1, W: 1},
	} {
		answer := append([]Rect(nil), rows...)
		answer[0] = bad
		assert.False(t, Verify(p, answer), "%+v", bad)
	}
	cross := Puzzle{Level: 1, Size: n, Clues: make([][]string, n)}
	for r := range cross.Clues {
		cross.Clues[r] = make([]string, n)
	}
	cross.Clues[0][0], cross.Clues[0][3], cross.Clues[3][0], cross.Clues[3][3] = "+", "+", "+", "+"
	bad := []Rect{{0, 0, 3, 3}, {0, 3, 3, 3}, {3, 0, 3, 3}, {3, 3, 3, 3}}
	assert.False(t, Verify(cross, bad))
}

func TestVerifyIndependentPartitions(t *testing.T) {
	p := Puzzle{Level: 1, Size: 6, Clues: make([][]string, 6)}
	for r := range p.Clues {
		p.Clues[r] = make([]string, 6)
	}
	p.Clues[0][0], p.Clues[3][0] = "-", "-"
	// No generator is involved. There are three possible horizontal cuts.
	for cut := 1; cut <= 3; cut++ {
		assert.True(t, Verify(p, []Rect{{cut, 0, 6 - cut, 6}, {0, 0, cut, 6}}), "cut %d", cut)
	}
	for _, tc := range []struct {
		name        string
		top, bottom Rect
	}{
		{"overlap", Rect{0, 0, 3, 6}, Rect{2, 0, 4, 6}},
		{"gap", Rect{0, 0, 2, 6}, Rect{3, 0, 3, 6}},
		{"two clues and none", Rect{0, 0, 4, 6}, Rect{4, 0, 2, 6}},
		{"height overflow", Rect{0, 0, 3, 6}, Rect{3, 0, math.MaxInt, 6}},
		{"width overflow", Rect{0, 0, 3, 6}, Rect{3, 0, 3, math.MaxInt}},
	} {
		assert.False(t, Verify(p, []Rect{tc.top, tc.bottom}), tc.name)
	}
	for _, tc := range []struct {
		shape              string
		wide, tall, square bool
	}{
		{"+", false, false, true}, {"-", true, false, false}, {"|", false, true, false},
	} {
		p.Clues[0][0], p.Clues[3][0], p.Clues[0][3] = tc.shape, "-", ""
		assert.Equal(t, tc.wide, Verify(p, []Rect{{0, 0, 3, 6}, {3, 0, 3, 6}}), tc.shape)
		p.Clues[3][0], p.Clues[0][3] = "", "|"
		assert.Equal(t, tc.tall, Verify(p, []Rect{{0, 0, 6, 3}, {0, 3, 6, 3}}), tc.shape)
		p.Clues[0][3] = ""
		assert.Equal(t, tc.square, Verify(p, []Rect{{0, 0, 6, 6}}), tc.shape)
	}
}
