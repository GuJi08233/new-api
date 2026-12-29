package chocobanana

import (
	"crypto/sha256"
	"fmt"
	"math/bits"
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
	for i, size := range []int{6, 8, 10} {
		digest := sha256.New()
		var duration, verification time.Duration
		const samples = 2048
		for j := range samples {
			seed := uint32(j) * 0x9e3779b9
			start := time.Now()
			p, grid, err := Generate(i+1, seed)
			duration += time.Since(start)
			require.NoError(t, err)
			require.Equal(t, size, p.Size)
			start = time.Now()
			valid := Verify(p, grid)
			verification += time.Since(start)
			require.True(t, valid, "level %d seed %d", i+1, seed)
			checkLayout(t, p, grid)
			wire, err := common.Marshal(example{seed, p, grid})
			require.NoError(t, err)
			digest.Write(wire)
		}
		assert.Equal(t, fixture.SHA256[i], fmt.Sprintf("%x", digest.Sum(nil)))
		t.Logf("level %d: %d valid boards, mean generation %v, verification %v", i+1, samples, duration/samples, verification/samples)
		assert.LessOrEqual(t, duration/samples, 5*time.Millisecond)
		assert.LessOrEqual(t, verification/samples, 5*time.Millisecond)
	}
}

// Enumerate the entire 4×4 corner of a legal-size board. Use bit-set
// expansion and equal row masks as an oracle independent of Verify's BFS
// and bounding box. The surrounding white cells are part of the puzzle.
func TestExhaustiveCorner(t *testing.T) {
	const n = 6
	const full uint64 = 1<<(n*n) - 1
	const row = 1<<n - 1
	const firstCol = full / row
	const lastCol = firstCol << (n - 1)
	grid := square(n)
	plain := Puzzle{1, n, square(n)}
	numbered := Puzzle{1, n, square(n)}
	valid := 0
	for mask := range 1 << 16 {
		var black uint64
		for i := range 16 {
			r, c := i/4, i%4
			grid[r][c] = mask >> i & 1
			black |= uint64(grid[r][c]) << (r*n + c)
		}
		legal := true
		for remaining := full; remaining != 0; {
			group := remaining & -remaining
			dark := group&black != 0
			color := black
			if !dark {
				color = full ^ black
			}
			for {
				adjacent := group<<n | group>>n | (group&^firstCol)>>1 | (group&^lastCol)<<1
				next := group | adjacent&color
				if next == group {
					break
				}
				group = next
			}
			remaining &^= group
			area := bits.OnesCount64(group)
			for cells := group; cells != 0; cells &= cells - 1 {
				i := bits.TrailingZeros64(cells)
				numbered.Clues[i/n][i%n] = area
			}
			rows := group >> (bits.TrailingZeros64(group) / n * n)
			pattern := rows & row
			for rows != 0 && rows&row == pattern {
				rows >>= n
			}
			if (rows == 0) != dark {
				legal = false
			}
		}
		require.Equal(t, legal, Verify(plain, grid), "unclued mask %04x", mask)
		require.Equal(t, legal, Verify(numbered, grid), "fully clued mask %04x", mask)
		if !legal {
			continue
		}
		valid++
		for _, line := range numbered.Clues {
			for c, area := range line {
				// Keep the altered clue positive and in range.
				line[c] = area%(n*n) + 1
				require.False(t, Verify(numbered, grid), "wrong area, mask %04x", mask)
				line[c] = area
			}
		}
	}
	t.Logf("%d legal solutions for one unclued puzzle", valid)
	require.Equal(t, 7778, valid)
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

// Use a separate traversal to count the actual marked regions, not just
// the number of digits printed on the board.
func checkLayout(t *testing.T, p Puzzle, grid [][]int) {
	t.Helper()
	n := p.Size
	var seen [100]bool
	black, whites, total, shown := 0, 0, 0, 0
	var markedWhite, markedSingle, markedBar, markedBox bool
	for r, row := range grid {
		for c, color := range row {
			if seen[r*n+c] {
				continue
			}
			total++
			stack := []int{r*n + c}
			seen[r*n+c] = true
			area, digits := 0, 0
			for len(stack) > 0 {
				i := stack[len(stack)-1]
				stack = stack[:len(stack)-1]
				y, x := i/n, i%n
				area++
				if p.Clues[y][x] > 0 {
					digits++
				}
				for _, d := range directions {
					a, b := y+d[0], x+d[1]
					k := a*n + b
					if a >= 0 && a < n && b >= 0 && b < n && !seen[k] && grid[a][b] == color {
						stack = append(stack, k)
						seen[k] = true
					}
				}
			}
			if color == Black {
				black += area
			} else {
				whites++
			}
			if digits == 0 {
				continue
			}
			shown++
			switch {
			case color == White:
				markedWhite = true
			case area == 1:
				markedSingle = true
			case c+1 < n && r+1 < n && row[c+1] == Black && grid[r+1][c] == Black:
				markedBox = true
			default:
				markedBar = true
			}
		}
	}
	require.True(t, markedWhite && markedSingle && markedBar && markedBox)
	require.GreaterOrEqual(t, whites, 2)
	require.GreaterOrEqual(t, black*100, 35*n*n)
	require.LessOrEqual(t, black*100, 62*n*n)
	require.GreaterOrEqual(t, shown, [...]int{5, 8, 12}[p.Level-1])
	require.GreaterOrEqual(t, shown*100, 45*total)
	require.LessOrEqual(t, shown*100, 65*total)
}

func TestCluesCanChangeColorAndRepeat(t *testing.T) {
	p := Puzzle{1, 6, square(6)}
	p.Clues[0][0], p.Clues[0][1] = 3, 3
	// Both clues belong to either a black bar or a white L.
	bar, elbow := square(6), square(6)
	bar[0][0], bar[0][1], bar[0][2] = Black, Black, Black
	elbow[0][2], elbow[1][1], elbow[2][0] = Black, Black, Black
	assert.True(t, Verify(p, bar))
	assert.True(t, Verify(p, elbow))
	for _, k := range []int{2, 4} {
		p.Clues[0][1] = k
		assert.False(t, Verify(p, bar))
		assert.False(t, Verify(p, elbow))
	}
}

func TestComponentShapes(t *testing.T) {
	p := Puzzle{1, 6, square(6)}
	for _, tc := range []struct {
		name  string
		black []int
		valid bool
	}{
		{"white board", nil, false},
		{"white with hole", []int{14}, true},
		{"diagonal boxes", []int{0, 1, 6, 7, 14, 15, 20, 21}, true},
		{"black L", []int{0, 1, 6}, false},
		{"black T", []int{0, 1, 2, 7}, false},
		{"white singleton", []int{1, 6}, false},
		{"white bar", []int{2, 6, 7}, false},
		{"white square", []int{2, 8, 12, 13}, false},
		{"white strip", []int{6, 7, 8, 9, 10, 11}, false},
	} {
		grid := square(6)
		for _, i := range tc.black {
			grid[i/6][i%6] = Black
		}
		assert.Equal(t, tc.valid, Verify(p, grid), tc.name)
	}
	// No extra rule requiring at least one cell of each color.
	black := square(6)
	for _, row := range black {
		for c := range row {
			row[c] = Black
		}
	}
	p.Clues[5][5] = 36
	assert.True(t, Verify(p, black))
}
func TestMalformed(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 1)
		require.ErrorIs(t, err, ErrLevel)
	}
	p := Puzzle{1, 6, square(6)}
	grid := square(6)
	grid[1][1] = Black
	require.True(t, Verify(p, grid))
	for _, bad := range []Puzzle{{}, {2, 6, p.Clues}, {1, 6, p.Clues[:5]}, {1, 6, append(p.Clues, nil)}} {
		assert.False(t, Verify(bad, grid))
	}
	for _, value := range []int{-1, 2, 3} {
		grid[2][0] = value
		assert.False(t, Verify(p, grid))
	}
	grid[2][0] = 0
	for _, value := range []int{-1, 37} {
		p.Clues[0][0] = value
		assert.False(t, p.Valid())
	}
	p.Clues[0][0] = 0
	assert.False(t, Verify(p, nil))
	assert.False(t, Verify(p, grid[:5]))
	grid[3] = nil
	assert.False(t, Verify(p, grid))
	p.Clues[2] = nil
	assert.False(t, p.Valid())
}
