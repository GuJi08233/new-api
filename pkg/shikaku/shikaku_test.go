package shikaku

import (
	"crypto/sha256"
	"encoding/hex"
	"math"
	"os"
	"slices"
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
			Solution []Rect `json:"solution"`
		} `json:"boards"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Equal(t, []uint32{0, 2147482624, 2147483648, 4294966272}, golden.Ranges)
	require.Len(t, golden.Sums, 3)
	seeds := map[int][]uint32{}
	for _, b := range golden.Boards {
		level := b.Puzzle.Level
		seeds[level] = append(seeds[level], b.Seed)
		p, boxes, err := Generate(level, b.Seed)
		require.NoError(t, err)
		assert.Equal(t, b.Puzzle, p)
		assert.Equal(t, b.Solution, boxes)
		require.True(t, Verify(p, boxes))
	}
	for level := 1; level <= 3; level++ {
		require.ElementsMatch(t, []uint32{0, 17, 42, 2147483648, 4294967295}, seeds[level])
		// JS hashes the same ordered UTF-8 JSON pairs. Measure only generation.
		hash := sha256.New()
		var elapsed time.Duration
		for _, base := range golden.Ranges {
			for offset := range uint32(1024) {
				seed := base + offset
				start := time.Now()
				p, boxes, err := Generate(level, seed)
				elapsed += time.Since(start)
				require.NoError(t, err)
				require.Equal(t, 4+2*level, p.Size)
				require.True(t, Verify(p, boxes), "level %d seed %d", level, seed)
				areas := map[int]bool{}
				solid := 0
				for _, b := range boxes {
					area := b.W * b.H
					require.True(t, area >= 2 && area <= 12 && max(b.W, b.H) <= 4*min(b.W, b.H), "seed %d: %+v", seed, b)
					areas[area] = true
					if min(b.W, b.H) > 1 {
						solid += area
					}
				}
				total := p.Size * p.Size
				require.True(t, len(areas) >= 3 && solid*2 >= total && solid < total && len(boxes)*7 >= total, "degenerate level %d seed %d: %v", level, seed, boxes)
				raw, err := common.Marshal([]any{p, boxes})
				require.NoError(t, err)
				hash.Write(raw)
			}
		}
		assert.Equal(t, golden.Sums[level-1], hex.EncodeToString(hash.Sum(nil)))
		t.Logf("level %d: 4096 valid mixed tilings, mean generation %s", level, elapsed/4096)
		assert.Less(t, elapsed/4096, 200*time.Microsecond)
	}
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 1)
		assert.ErrorIs(t, err, ErrLevel)
	}
}

func BenchmarkGenerate(b *testing.B) {
	for level := 1; level <= 3; level++ {
		b.Run(strconv.Itoa(level), func(b *testing.B) {
			var seed uint32
			for b.Loop() {
				Generate(level, seed)
				seed++
			}
		})
	}
}

func TestAnyTilingAndInvalidGeometry(t *testing.T) {
	// Diagonal clues admit both six horizontal and six vertical strips.
	p := Puzzle{Level: 1, Size: 6, Clues: make([][]int, 6)}
	var rows, cols []Rect
	for i := range 6 {
		p.Clues[i] = make([]int, 6)
		p.Clues[i][i] = 6
		rows = append(rows, Rect{i, 0, 1, 6})
		cols = append(cols, Rect{0, i, 6, 1})
	}
	assert.True(t, Verify(p, rows))
	slices.Reverse(cols)
	assert.True(t, Verify(p, cols))
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, rows[:5]))
	assert.False(t, Verify(p, append(slices.Clone(rows), rows[0])))
	for _, bad := range []Rect{
		{-1, 0, 1, 6}, {0, -1, 1, 6}, {0, 0, 0, 6}, {0, 0, 1, -6}, {0, 1, 1, 6},
		{0, 0, 1, 5}, {0, 0, 2, 3}, {0, 0, 6, 1}, {1, 0, 1, 6}, {6, 0, 1, 6},
		{math.MaxInt, 0, 1, 6}, {0, 1, 1, math.MaxInt}, {1, 0, math.MaxInt, 1},
	} {
		answer := slices.Clone(rows)
		answer[0] = bad
		assert.False(t, Verify(p, answer), "%+v", bad)
	}
	// Non-overlapping, full coverage and matching areas alone do not
	// suffice: the first row has two clues and the second has none.
	p.Clues[0][1], p.Clues[1][1] = 6, 0
	assert.False(t, Verify(p, rows))
	p.Clues[0][1], p.Clues[1][1] = 0, 5
	p.Clues[0][0] = 7
	assert.False(t, Verify(p, rows))
	p.Clues[0][0], p.Clues[0][1] = 1, 6
	assert.False(t, p.Valid())
	for _, area := range []int{-1, 0, 1, 37, math.MaxInt} {
		p.Clues[0][0] = area
		assert.False(t, Verify(p, cols))
	}
	p.Clues[0] = nil
	assert.False(t, Verify(p, cols))
	assert.False(t, Verify(Puzzle{}, rows))
}
