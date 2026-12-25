package shakashaka

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGoldenAndCrossLanguageBoards(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Boards []struct {
			Seed     uint32   `json:"seed"`
			Puzzle   Puzzle   `json:"puzzle"`
			Solution Solution `json:"solution"`
		} `json:"boards"`
		SHA256 []string `json:"sha256"`
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.Len(t, golden.Boards, 15)
	require.Len(t, golden.SHA256, 3)
	for _, fixture := range golden.Boards {
		p, answer, err := Generate(fixture.Puzzle.Level, fixture.Seed)
		require.NoError(t, err)
		assert.Equal(t, fixture.Puzzle, p)
		assert.Equal(t, fixture.Solution, answer)
		assert.True(t, Verify(p, answer))
	}
	// The JS suite consumes the same ordered stream, including high-bit seeds.
	for level := 1; level <= 3; level++ {
		hash := sha256.New()
		for i := range 2048 {
			seed := uint32(i) * 0x9e3779b1
			p, a, err := Generate(level, seed)
			require.NoError(t, err)
			require.True(t, Verify(p, a), "level %d seed %d", level, seed)
			require.True(t, validWitness(p, a), "geometry or clue mismatch: level %d seed %d", level, seed)
			b, err := common.Marshal([]any{p, a})
			require.NoError(t, err)
			hash.Write(b)
		}
		assert.Equal(t, golden.SHA256[level-1], hex.EncodeToString(hash.Sum(nil)))
	}
}

// Independent of the boundary walk in Verify. Flood through open sides, then
// compare twice the tiled area to both bounding boxes. The map (x+y,x-y)
// doubles area, so equality with its box proves a filled tilted rectangle.
func validWitness(p Puzzle, a Solution) bool {
	n := p.Size
	const up, right, down, left = 1, 2, 4, 8
	open := []int{15, right | down, down | left, left | up, up | right}
	seen := make([]bool, n*n)
	straight, tilted := false, false
	for i, clue := range p.Walls {
		if clue >= 0 {
			count := 0
			for j, v := range p.Walls {
				if v == White && abs(i/n-j/n)+abs(i%n-j%n) == 1 && a[j/n][j%n] > 0 {
					count++
				}
			}
			if count != clue {
				return false
			}
		}
		if clue != White || seen[i] {
			continue
		}
		queue := []int{i}
		seen[i] = true
		low, high := [4]int{n, n, 2 * n, n}, [4]int{0, 0, 0, -n}
		area := 0
		for len(queue) > 0 {
			j := queue[0]
			queue = queue[1:]
			x, y := j%n, j/n
			mark := a[y][x]
			area++
			if mark == 0 {
				area++
			}
			for k, corner := range [][2]int{{x, y}, {x + 1, y}, {x + 1, y + 1}, {x, y + 1}} {
				if k+1 == mark {
					continue
				}
				X, Y := corner[0], corner[1]
				for axis, v := range []int{X, Y, X + Y, X - Y} {
					low[axis] = min(low[axis], v)
					high[axis] = max(high[axis], v)
				}
			}
			for k, d := range [][2]int{{0, -1}, {1, 0}, {0, 1}, {-1, 0}} {
				xx, yy := x+d[0], y+d[1]
				if xx < 0 || yy < 0 || xx >= n || yy >= n || open[mark]&(1<<k) == 0 {
					continue
				}
				next := yy*n + xx
				if seen[next] || p.Walls[next] != White || open[a[yy][xx]]&(1<<((k+2)%4)) == 0 {
					continue
				}
				seen[next] = true
				queue = append(queue, next)
			}
		}
		switch area {
		case 2 * (high[0] - low[0]) * (high[1] - low[1]):
			straight = true
		case (high[2] - low[2]) * (high[3] - low[3]):
			tilted = true
		default:
			return false
		}
	}
	return straight && tilted
}

// '#' is a plain wall. An isolated zero clue keeps the geometry tests
// independent of any clue at the edge of the region under test.
func geometryBoard(rows ...string) (Puzzle, Solution) {
	p := Puzzle{Level: 1, Size: 6, Walls: make([]int, 36)}
	a := make(Solution, 6)
	for r := range a {
		a[r] = make([]int, 6)
		for c := range a[r] {
			p.Walls[r*6+c], a[r][c] = PlainWall, PlainWall
			if r < len(rows) && c < len(rows[r]) && rows[r][c] != '#' {
				p.Walls[r*6+c], a[r][c] = White, int(rows[r][c]-'0')
			}
		}
	}
	p.Walls[35] = 0
	return p, a
}

func TestVerifyGeometryAndMultipleSolutions(t *testing.T) {
	for _, tc := range []struct {
		name  string
		rows  []string
		valid bool
	}{
		{"upright", []string{"000", "000"}, true},
		{"tilted strip", []string{"12#", "402", "#43"}, true},
		{"L", []string{"00", "0#"}, false},
		{"missing corner", []string{"12", "4#"}, false},
		{"mismatched diagonal", []string{"12", "42"}, false},
		{"half cell gap", []string{"000", "010", "000"}, false},
		{"hole", []string{"000", "0#0", "000"}, false},
		{"shared tip", []string{"1212", "4343"}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, a := geometryBoard(tc.rows...)
			require.True(t, p.Valid())
			assert.Equal(t, tc.valid, Verify(p, a))
		})
	}
	p, first := geometryBoard("12", "43")
	_, second := geometryBoard("00", "00")
	assert.NotEqual(t, first, second)
	assert.True(t, Verify(p, first))
	assert.True(t, Verify(p, second))
	p.Walls[2] = 1
	require.True(t, Verify(p, first))
	assert.False(t, Verify(p, second), "one triangle short")
	p.Walls[2] = 0
	assert.False(t, Verify(p, first), "one triangle too many")
	second[0][2] = NW
	assert.False(t, Verify(p, second), "triangle on a clue")
}

// In these generated boards the indicated 2x2 region can stay empty or
// be folded into a diamond without changing a single public clue.
func TestGeneratedAlternativeSolutions(t *testing.T) {
	for _, tc := range []struct {
		level    int
		seed     uint32
		row, col int
	}{
		{1, 2936949051, 0, 4}, {2, 535203442, 6, 0}, {3, 643110687, 0, 0},
	} {
		p, witness, err := Generate(tc.level, tc.seed)
		require.NoError(t, err)
		require.True(t, Verify(p, witness))
		alternate := make(Solution, p.Size)
		for r, row := range witness {
			alternate[r] = append([]int(nil), row...)
		}
		r, c := tc.row, tc.col
		alternate[r][c], alternate[r][c+1] = NW, NE
		alternate[r+1][c], alternate[r+1][c+1] = SW, SE
		require.NotEqual(t, witness, alternate)
		assert.True(t, Verify(p, alternate), "level %d", tc.level)
	}
}
