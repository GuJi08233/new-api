package knightstour

import (
	"os"
	"slices"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type goldenRound struct {
	Difficulty int     `json:"difficulty"`
	Size       int     `json:"size"`
	Seed       uint32  `json:"seed"`
	StartR     int     `json:"start_r"`
	StartC     int     `json:"start_c"`
	Steps      [][]int `json:"steps"`
	Closed     bool    `json:"closed"`
}

func TestGoldenToursAndClosedBadge(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var rounds []goldenRound
	require.NoError(t, common.Unmarshal(data, &rounds))
	require.Len(t, rounds, 3)
	for i, round := range rounds {
		require.Equal(t, i+1, round.Difficulty)
		board, err := New(round.Difficulty, round.Seed)
		require.NoError(t, err)
		assert.Equal(t, round.Size, board.Size)
		assert.Equal(t, round.StartR, board.StartR)
		assert.Equal(t, round.StartC, board.StartC)
		steps := make([]Position, len(round.Steps))
		for i, step := range round.Steps {
			require.Len(t, step, 2)
			steps[i] = Position{R: step[0], C: step[1]}
		}
		result, err := ReplaySeed(round.Difficulty, round.Seed, steps)
		require.NoError(t, err)
		assert.Equal(t, round.Closed, result.Closed)
		assert.Equal(t, append([]Position{{R: round.StartR, C: round.StartC}}, steps...), result.Path)
	}
}

func TestEveryOpeningHasACompleteTour(t *testing.T) {
	for _, tc := range []struct{ difficulty, size, openings int }{{1, 5, 13}, {2, 6, 36}, {3, 8, 64}} {
		var starts []Position
		for r := range tc.size {
			for c := range tc.size {
				if tc.size == 5 && (r+c)%2 != 0 {
					_, err := Replay(tc.difficulty, r, c, make([]Position, 24))
					assert.ErrorIs(t, err, ErrStart)
					continue
				}
				starts = append(starts, Position{R: r, C: c})
			}
		}
		require.Len(t, starts, tc.openings)
		for index, start := range starts {
			seed := uint32(index)
			board, err := New(tc.difficulty, seed)
			require.NoError(t, err)
			require.Equal(t, Board{Difficulty: tc.difficulty, Size: tc.size, StartR: start.R, StartC: start.C}, *board)
			repeated, err := StartPosition(tc.difficulty, seed+uint32(tc.openings))
			require.NoError(t, err)
			assert.Equal(t, start, repeated)

			path := make([]Position, tc.size*tc.size)
			path[0] = start
			seen := make([]bool, len(path))
			seen[start.R*tc.size+start.C] = true
			require.True(t, solve(tc.size, path, 1, seen), "no tour for %+v", board)
			result, err := ReplaySeed(tc.difficulty, seed, path[1:])
			require.NoError(t, err, "replay failed for %+v", board)
			assert.Equal(t, path, result.Path)
			last := path[len(path)-1]
			dr, dc := last.R-start.R, last.C-start.C
			assert.Equal(t, dr*dr+dc*dc == 5, result.Closed)
		}
		maxSeed := ^uint32(0)
		start, err := StartPosition(tc.difficulty, maxSeed)
		require.NoError(t, err)
		assert.Equal(t, starts[maxSeed%uint32(tc.openings)], start)
	}
}

func TestReplayRejectsInvalidTours(t *testing.T) {
	path := make([]Position, 25)
	seen := make([]bool, len(path))
	seen[0] = true
	require.True(t, solve(5, path, 1, seen))
	steps := path[1:]
	repeated := slices.Clone(steps)
	repeated[23] = steps[21] // A legal jump back to an already visited square.
	swapped := slices.Clone(steps)
	swapped[10], swapped[11] = steps[11], steps[10]
	for name, invalid := range map[string][]Position{
		"missing": nil, "short": steps[:23], "includes start": path,
		"backtrack": repeated, "out of order": swapped,
		"return to start": append([]Position{steps[0], path[0]}, steps[2:]...),
		"negative":        append([]Position{{R: -2, C: 1}}, steps[1:]...),
		"outside":         append([]Position{{R: 1, C: 5}}, steps[1:]...),
	} {
		_, err := ReplaySeed(1, 0, invalid)
		assert.ErrorIs(t, err, ErrReplay, name)
	}
	_, err := ReplaySeed(1, 1, steps)
	assert.ErrorIs(t, err, ErrReplay, "a different opening cannot cover all squares")
	_, err = Replay(1, 5, 1, steps)
	assert.ErrorIs(t, err, ErrStart)
	_, err = ReplaySeed(4, 0, steps)
	assert.ErrorIs(t, err, ErrDifficulty)
}

var knightOffsets = [8][2]int{{2, 1}, {2, -1}, {-2, 1}, {-2, -1}, {1, 2}, {1, -2}, {-1, 2}, {-1, -2}}

func solve(size int, path []Position, length int, seen []bool) bool {
	if length == len(path) {
		return true
	}
	current := path[length-1]
	moves := make([]Position, 0, 8)
	for _, delta := range knightOffsets {
		next := Position{R: current.R + delta[0], C: current.C + delta[1]}
		if onBoard(size, next) && !seen[next.R*size+next.C] {
			moves = append(moves, next)
		}
	}
	// Warnsdorff ordering keeps the proof quick while this remains a genuine backtracker.
	for i := range moves {
		for j := i + 1; j < len(moves); j++ {
			if degree(size, moves[j], seen) < degree(size, moves[i], seen) {
				moves[i], moves[j] = moves[j], moves[i]
			}
		}
	}
	for _, next := range moves {
		seen[next.R*size+next.C] = true
		path[length] = next
		if solve(size, path, length+1, seen) {
			return true
		}
		seen[next.R*size+next.C] = false
	}
	return false
}

func degree(size int, current Position, seen []bool) int {
	count := 0
	for _, delta := range knightOffsets {
		next := Position{R: current.R + delta[0], C: current.C + delta[1]}
		if onBoard(size, next) && !seen[next.R*size+next.C] {
			count++
		}
	}
	return count
}
