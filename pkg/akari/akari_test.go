package akari

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGenerateIsDeterministicAndSolvableAtEveryLevel(t *testing.T) {
	for _, level := range []int{1, 2, 3} {
		for _, seed := range []uint32{0, 42, 2147483648, 4294967295} {
			puzzle, witness, err := Generate(level, seed)
			require.NoError(t, err)
			require.True(t, puzzle.Valid())
			require.True(t, Verify(puzzle, witness), "level %d seed %d", level, seed)
			again, same, err := Generate(level, seed)
			require.NoError(t, err)
			assert.Equal(t, puzzle, again)
			assert.Equal(t, witness, same)
			assert.NotEqual(t, puzzle.Size*puzzle.Size, countValue(puzzle.Walls, PlainWall))
		}
	}
}

func TestVerifyChecksAllAkariAxioms(t *testing.T) {
	puzzle, witness, err := Generate(1, 42)
	require.NoError(t, err)
	bad := append([]int(nil), witness...)
	for index, value := range puzzle.Walls {
		if value == White {
			bad[index] = 1 - bad[index]
			break
		}
	}
	assert.False(t, Verify(puzzle, bad))
	assert.False(t, Verify(puzzle, append(witness, 0)))
	assert.False(t, Verify(puzzle, []int{}))
}

func TestInvalidLevel(t *testing.T) {
	_, _, err := Generate(0, 0)
	assert.ErrorIs(t, err, ErrLevel)
	assert.Zero(t, Size(4))
}

func countValue(values []int, want int) int {
	count := 0
	for _, value := range values {
		if value == want {
			count++
		}
	}
	return count
}
