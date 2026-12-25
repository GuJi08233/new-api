package bridges

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGolden(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var golden struct {
		Deals []struct {
			Seed       uint32
			Difficulty int
			Puzzle     Puzzle
			Bridges    []Bridge
		}
		Checks []struct {
			Name    string
			Deal    *int
			Puzzle  Puzzle
			Bridges []Bridge
			Valid   bool
		}
	}
	require.NoError(t, common.Unmarshal(data, &golden))
	require.NotEmpty(t, golden.Checks)
	sizes := map[int]int{}
	for _, deal := range golden.Deals {
		p, solution, err := Generate(deal.Difficulty, deal.Seed)
		require.NoError(t, err)
		require.Equal(t, deal.Puzzle, p)
		assert.Equal(t, deal.Bridges, solution)
		assert.Len(t, solution, len(p.Islands)-1)
		assert.True(t, Verify(p, solution))
		sizes[deal.Difficulty] = p.Size
	}
	assert.Equal(t, map[int]int{1: 7, 2: 9, 3: 11}, sizes)
	for _, check := range golden.Checks {
		t.Run(check.Name, func(t *testing.T) {
			p := check.Puzzle
			if check.Deal != nil {
				p = golden.Deals[*check.Deal].Puzzle
			}
			assert.Equal(t, check.Valid, Verify(p, check.Bridges))
		})
	}
}

func TestInvalidBoards(t *testing.T) {
	for _, level := range []int{-1, 0, 4} {
		_, _, err := Generate(level, 1)
		require.Error(t, err)
	}
	assert.False(t, Verify(Puzzle{}, nil))
	for _, island := range []Island{{0, 0, 1}, {7, 0, 1}, {-1, 0, 1}, {2, 0, 0}, {2, 0, 9}} {
		p := Puzzle{Size: 7, Islands: []Island{{0, 0, 1}, island}}
		assert.False(t, Verify(p, []Bridge{{0, 1, 1}}))
	}
}
