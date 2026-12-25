package freecell

import (
	"os"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestFreeCellGolden(t *testing.T) {
	var vectors struct {
		Deals []struct {
			Seed       uint32
			Difficulty int
			Actions    string
			Moves      int
		}
		Positions []struct {
			Seed       uint32
			Difficulty int
			Actions    string
			Position
			Moves int
			Won   bool
		}
		OverLimit []struct {
			Seed       uint32
			Difficulty int
			Actions    string
			Move       string
			Empty      bool
		}
	}
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	require.NoError(t, common.Unmarshal(data, &vectors))
	// A complete proof for each base deal, not just selected example wins.
	verified := map[int]map[uint32]bool{Casual: {}, Classic: {}}
	for _, v := range vectors.Deals {
		g, err := Replay(v.Seed, v.Difficulty, v.Actions)
		require.NoError(t, err, "difficulty %d seed %d", v.Difficulty, v.Seed)
		require.True(t, g.Won())
		assert.Equal(t, v.Moves, g.Moves())
		assert.Equal(t, v.Moves+2*strings.Count(v.Actions, "-"), g.Actions)
		assert.Error(t, g.Apply("-"))
		if v.Seed < 128 {
			verified[v.Difficulty][v.Seed] = true
		}
	}
	for _, level := range []int{Casual, Classic} {
		require.Len(t, verified[level], 128)
	}
	require.NotEmpty(t, vectors.Positions)
	for _, v := range vectors.Positions {
		g, err := New(v.Seed, v.Difficulty)
		require.NoError(t, err)
		if v.Actions != "" {
			g, err = Replay(v.Seed, v.Difficulty, v.Actions)
			require.NoError(t, err)
		}
		assert.Equal(t, v.Position, g.Position)
		assert.Equal(t, v.Moves, g.Moves())
		assert.Equal(t, v.Won, g.Won())
	}
	require.Len(t, vectors.OverLimit, 2)
	for _, v := range vectors.OverLimit {
		g, err := Replay(v.Seed, v.Difficulty, v.Actions)
		require.NoError(t, err)
		target := int(v.Move[1] - '0')
		assert.Equal(t, v.Empty, len(g.Piles[target]) == 0)
		assert.Equal(t, g.SupermoveLimit(target)+1, int(v.Move[2]-'0'))
		assert.ErrorIs(t, g.Apply(v.Move), ErrInvalidReplay)
	}
}

func TestFreeCellDealAndReversibleMoves(t *testing.T) {
	for _, level := range []int{Casual, Classic} {
		g, err := New(0xffffffff, level)
		require.NoError(t, err)
		seen := map[int]bool{}
		for i, p := range g.Piles {
			switch {
			case i < 4:
				assert.Len(t, p, 7)
			case i < 8:
				assert.Len(t, p, 6)
			default:
				assert.Empty(t, p)
			}
			for _, card := range p {
				seen[card] = true
			}
		}
		for card := 1; card <= 52; card++ {
			assert.True(t, seen[card])
		}
		original, err := New(0xffffffff, level)
		require.NoError(t, err)
		for _, action := range []string{"081", "191", "8a1", "-", "-", "-"} {
			require.NoError(t, g.Apply(action))
		}
		assert.Equal(t, original.Position, g.Position)
		assert.Zero(t, g.Moves())
		assert.Equal(t, 6, g.Actions)
	}
}

func TestFreeCellSupermoves(t *testing.T) {
	// Two empty columns and one free cell allow eight cards to an occupied
	// column but only four to an empty one.
	g := Game{}
	g.Piles = [12][]int{{8, 20, 6, 18, 4, 16, 2, 14}, {22}, {}, {}, {11}, {12}, {13}, {10}, {9}, {7}, {5}, {}}
	assert.Equal(t, 8, g.SupermoveLimit(1))
	assert.Equal(t, 4, g.SupermoveLimit(2))
	assert.True(t, g.CanMove(0, 1, 8))
	assert.False(t, g.CanMove(0, 2, 5))
	require.NoError(t, g.Apply("024"))
	assert.Equal(t, []int{4, 16, 2, 14}, g.Piles[2])
	require.NoError(t, g.Apply("-"))
	require.NoError(t, g.Apply("018"))
	assert.Empty(t, g.Piles[0])
	assert.Equal(t, []int{22, 8, 20, 6, 18, 4, 16, 2, 14}, g.Piles[1])
}

func TestFreeCellAutoPreservesNeededBases(t *testing.T) {
	g := Game{}
	g.Foundations = [4]int{2, 1, 1, 0}
	g.Piles[0] = []int{3}
	g.Piles[8] = []int{15}
	require.NoError(t, g.Apply("+"))
	assert.Equal(t, [4]int{2, 2, 1, 0}, g.Foundations)
	assert.Empty(t, g.Piles[8])
	assert.Error(t, g.Apply("+"))
	assert.True(t, g.CanMove(0, 12, 1))
	g.Piles[1] = []int{28}
	require.NoError(t, g.Apply("+"))
	assert.Equal(t, [4]int{3, 2, 2, 0}, g.Foundations)
	require.NoError(t, g.Apply("-"))
	assert.Equal(t, []int{3}, g.Piles[0])
	assert.Equal(t, []int{28}, g.Piles[1])
	assert.Equal(t, 1, g.Moves())
}

func TestFreeCellAlternatingRunsAndSuitOrder(t *testing.T) {
	g := Game{}
	// A black 7 can receive a red 6. A same-color pair or a gap
	// anywhere inside a run invalidates the whole move, even to a space.
	g.Piles[0] = []int{7}
	g.Piles[1] = []int{19, 5}
	g.Piles[2] = []int{6, 44}
	g.Piles[3] = []int{20, 4}
	g.Piles[8] = []int{14}
	assert.True(t, g.CanMove(1, 0, 2))
	assert.False(t, g.CanMove(2, 4, 2))
	assert.False(t, g.CanMove(3, 4, 2))
	assert.False(t, g.CanMove(1, 0, 1))
	assert.False(t, g.CanMove(8, 12, 1))
	assert.False(t, g.CanMove(1, 12, 1))
	require.NoError(t, g.Apply("8d1"))
	assert.Equal(t, [4]int{0, 1, 0, 0}, g.Foundations)
}

func TestFreeCellRejectsInvalidReplay(t *testing.T) {
	for _, level := range []int{0, 3} {
		_, err := New(1, level)
		assert.Error(t, err)
	}
	for _, log := range []string{"", "-", "++", "081--", "08", "0810", "080", "082", "081181", "c01", "801", "00a", "0C1", "0f1", "0?1", strings.Repeat("081-", MaxActions/2+1)} {
		_, err := Replay(0, Casual, log)
		assert.ErrorIs(t, err, ErrInvalidReplay)
	}
}

func TestFreeCellCapacityByAvailableSpace(t *testing.T) {
	// Column 0 is occupied. Reserve column 7 for an empty destination
	// whenever at least one column is empty.
	for free := 0; free <= 4; free++ {
		for empty := 0; empty < Cell; empty++ {
			g := Game{}
			for i := 0; i < Cell-empty; i++ {
				g.Piles[i] = []int{i + 1}
			}
			for i := Cell; i < Foundation-free; i++ {
				g.Piles[i] = []int{i + 1}
			}
			assert.Equal(t, (free+1)<<empty, g.SupermoveLimit(0))
			if empty > 0 {
				assert.Equal(t, (free+1)<<(empty-1), g.SupermoveLimit(7))
			}
		}
	}
}

func TestFreeCellReplayLimitAndUndoBranch(t *testing.T) {
	log := strings.Repeat("081-", MaxActions/2)
	g, err := Replay(0, Classic, log)
	require.NoError(t, err)
	assert.Equal(t, MaxActions, g.Actions)
	assert.Zero(t, g.Moves())
	assert.Zero(t, g.RewardMoves())
	assert.ErrorIs(t, g.Apply("081"), ErrInvalidReplay)

	// Branch after removing the queen from column 0. Placing the jack
	// on the restored queen must not overwrite the undo snapshot.
	g, err = Replay(0, Classic, "041-301-")
	require.NoError(t, err)
	initial, err := New(0, Classic)
	require.NoError(t, err)
	assert.Equal(t, initial.Position, g.Position)
}
