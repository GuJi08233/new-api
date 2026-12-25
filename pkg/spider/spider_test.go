package spider

import (
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSpiderGolden(t *testing.T) {
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	var runs []struct {
		Difficulty  int
		Seed        uint32
		Actions     []Action
		Checkpoints []struct {
			Step     int
			Position Position
		}
	}
	require.NoError(t, common.Unmarshal(data, &runs))
	require.Len(t, runs, 2)
	for i, run := range runs {
		require.Equal(t, i+1, run.Difficulty)
		g, err := New(run.Difficulty, run.Seed)
		require.NoError(t, err)
		step := 0
		for _, checkpoint := range run.Checkpoints {
			for step < checkpoint.Step {
				require.False(t, g.Won())
				require.True(t, g.Apply(run.Actions[step]), "difficulty %d step %d", run.Difficulty, step+1)
				step++
			}
			require.Equal(t, checkpoint.Position, g.Position, "difficulty %d step %d", run.Difficulty, step)
			assert.Equal(t, len(checkpoint.Position.Completed)*100, g.Points())
		}
		require.Equal(t, len(run.Actions), step)
		require.True(t, g.Won())
		assert.Equal(t, 800, g.Points())
		assert.False(t, g.Apply(Action{Type: "undo"}))
	}
}

func TestSpiderDeal(t *testing.T) {
	for _, difficulty := range []int{0, 3} {
		_, err := New(difficulty, 0)
		require.ErrorIs(t, err, ErrInvalid)
	}
	for _, difficulty := range []int{1, 2} {
		g, err := New(difficulty, 42)
		require.NoError(t, err)
		counts := make([]int, difficulty*13)
		for i, pile := range g.Tableau {
			size := 5
			if i < 4 {
				size++
			}
			require.Len(t, pile, size)
			assert.Equal(t, size-1, g.Hidden[i])
			for _, card := range pile {
				counts[card-1]++
			}
		}
		require.Len(t, g.Stock, 50)
		for _, card := range g.Stock {
			counts[card-1]++
		}
		for _, count := range counts {
			assert.Equal(t, 8/difficulty, count)
		}
		for round := 1; round <= 5; round++ {
			before := g.Position
			require.True(t, g.Apply(Action{Type: "deal"}))
			for i, pile := range g.Tableau {
				assert.Equal(t, before.Stock[i], pile[len(pile)-1])
				assert.Len(t, pile, len(before.Tableau[i])+1)
			}
			assert.Len(t, g.Stock, 50-10*round)
		}
		assert.False(t, g.Apply(Action{Type: "deal"}))
	}
}

func TestSpiderMovesAndEmptyColumn(t *testing.T) {
	g := Game{Position: Position{Stock: make([]int, Columns)}}
	g.Tableau[0] = []int{10, 9, 21, 20} // spades 10,9 and hearts 8,7
	g.Hidden[0] = 1
	g.Tableau[1] = []int{9}
	g.Tableau[2] = []int{11}
	g.Tableau[3] = []int{14, 13} // heart ace and spade king
	g.Tableau[4] = []int{6, 5, 4}
	g.Hidden[4] = 1
	before := g.Position
	assert.Zero(t, g.RunLength(-1))
	assert.Zero(t, g.RunLength(Columns))
	for _, move := range []Move{
		{-1, 1, 1}, {0, 10, 1}, {0, 0, 1}, {0, 1, 0}, {0, 1, -1}, {0, 1, 5},
		{0, 5, 3}, {0, 2, 2}, {3, 5, 2}, {4, 5, 3}, {6, 5, 1},
	} {
		assert.False(t, g.Apply(Action{Type: "move", Move: &move}), move)
	}
	assert.False(t, g.Apply(Action{Type: "deal"}))
	assert.False(t, g.Apply(Action{Type: "undo"}))
	require.Equal(t, before, g.Position)
	require.True(t, g.Apply(Action{Type: "move", Move: &Move{From: 0, To: 1, Count: 2}}))
	assert.Equal(t, []int{9, 21, 20}, g.Tableau[1])
	assert.Equal(t, 2, g.RunLength(1))
	require.True(t, g.Apply(Action{Type: "move", Move: &Move{From: 0, To: 5, Count: 1}}))
	assert.Zero(t, g.Hidden[0])
	require.True(t, g.Apply(Action{Type: "undo"}))
	require.True(t, g.Apply(Action{Type: "undo"}))
	assert.Equal(t, before, g.Position)
}

func TestSpiderDealCollectsBothSuitsAndUndoRestoresHiddenCards(t *testing.T) {
	g := Game{Position: Position{Stock: []int{1, 14, 14, 6, 7, 8, 9, 10, 11, 12}}}
	for i := range g.Tableau {
		g.Tableau[i] = []int{7}
	}
	g.Tableau[0] = []int{9, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2}
	g.Hidden[0] = 1
	g.Tableau[1] = []int{26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15}
	g.Tableau[2] = []int{13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2}
	before := g.Position
	require.True(t, g.Apply(Action{Type: "deal"}))
	assert.Equal(t, []int{0, 1}, g.Completed)
	assert.Equal(t, []int{9}, g.Tableau[0])
	assert.Empty(t, g.Tableau[1])
	assert.Equal(t, []int{13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 14}, g.Tableau[2], "a heart ace cannot complete a spade run")
	assert.Zero(t, g.Hidden[0])
	assert.Equal(t, 200, g.Points())
	require.True(t, g.Apply(Action{Type: "undo"}))
	assert.Equal(t, before, g.Position)
}
