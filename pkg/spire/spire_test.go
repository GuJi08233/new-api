package spire

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Each step stores only changed fields. Retaining everything else catches
// unintended mutations (including RNG consumption and discard order).
func TestGoldenReplays(t *testing.T) {
	type snapshot struct {
		Game
		Intent Intent `json:"intent"`
	}
	var runs []struct {
		Name    string
		Seed    uint32
		Initial snapshot
		Actions []Action
		Steps   []json.RawMessage
	}
	data, err := os.ReadFile("testdata/golden.json")
	require.NoError(t, err)
	require.NoError(t, common.Unmarshal(data, &runs))
	require.NotEmpty(t, runs)
	for _, run := range runs {
		t.Run(run.Name, func(t *testing.T) {
			g := New(run.Seed)
			want := run.Initial
			require.Equal(t, want, snapshot{*g, g.Intent()})
			require.Len(t, run.Steps, len(run.Actions))
			for i, a := range run.Actions {
				require.NoError(t, common.Unmarshal(run.Steps[i], &want))
				require.True(t, g.Apply(a), "step %d", i)
				require.Equal(t, want, snapshot{*g, g.Intent()}, "step %d", i)
			}
			replayed, err := Replay(run.Seed, run.Actions)
			require.NoError(t, err)
			assert.Equal(t, g, replayed)
			_, err = Replay(run.Seed, run.Actions[:len(run.Actions)-1])
			assert.Error(t, err)
			_, err = Replay(run.Seed, append(run.Actions, Action{Type: "end_turn"}))
			assert.Error(t, err)
		})
	}
}

func TestRejectActionWithoutSpendingEnergyOrChangingPiles(t *testing.T) {
	g := New(87)
	zero, negative, past := 0, -1, 5
	want := New(87)
	for _, a := range []Action{{"play", nil}, {"play", &negative}, {"play", &past}, {"end_turn", &zero}, {"rest", nil}, {"draft", &zero}, {"upgrade", &zero}, {"skip_draft", nil}, {"win", nil}} {
		assert.False(t, g.Apply(a))
		assert.Equal(t, want, g)
	}
	for range 3 {
		require.True(t, g.Apply(Action{"play", &zero}))
	}
	require.Zero(t, g.Energy)
	assert.False(t, g.Apply(Action{"play", &zero}))
	assert.Equal(t, []int{0, 1}, g.Hand)
	assert.Equal(t, []int{1, 1, 0}, g.Discard)
}

func TestStatusTiming(t *testing.T) {
	g := New(0)
	g.Tower[0].Enemy = 0
	g.Tower[0].Opening = 0
	g.Tower[0].Power = 10
	g.Hand = []int{6, 0, 12}
	g.EnemyBlock = 3
	zero := 0
	require.True(t, g.Apply(Action{"play", &zero}))
	require.True(t, g.Apply(Action{"play", &zero}))
	assert.Equal(t, g.Tower[0].HP-4-9, g.EnemyHP)
	require.True(t, g.Apply(Action{"play", &zero}))
	assert.Equal(t, Intent{"attack", 7}, g.Intent())
	g.Poison = 3
	g.EnemyPoison = 4
	hp := g.EnemyHP
	require.True(t, g.Apply(Action{Type: "end_turn"}))
	assert.Equal(t, MaxHP-3, g.HP)
	assert.Equal(t, 2, g.Poison)
	assert.Zero(t, g.Block)
	assert.Equal(t, hp-4, g.EnemyHP)
	assert.Equal(t, 3, g.EnemyPoison)
	assert.Equal(t, 1, g.Weak)
	assert.Equal(t, 1, g.Vulnerable)
	assert.Equal(t, Intent{"block", 10}, g.Intent())
	require.True(t, g.Apply(Action{Type: "end_turn"}))
	assert.Equal(t, 10, g.EnemyBlock)
	assert.Zero(t, g.Weak)
	assert.Zero(t, g.Vulnerable)
	g.EnemyHP = 2
	g.HP = 1
	require.True(t, g.Apply(Action{Type: "end_turn"}))
	assert.Equal(t, "draft", g.Phase)
	assert.Equal(t, 1, g.HP)
	assert.Equal(t, 100, g.Score)
}

func TestCampUpgradePersistsAndCannotStack(t *testing.T) {
	g := New(0)
	g.Floor, g.Phase = 3, "camp"
	i := 9
	require.True(t, g.Apply(Action{"upgrade", &i}))
	assert.Contains(t, append(g.Hand, g.Draw...), 2+Upgrade)
	g.Floor, g.Phase = 8, "camp"
	assert.False(t, g.Apply(Action{"upgrade", &i}))
	i = len(g.Deck)
	assert.False(t, g.Apply(Action{"upgrade", &i}))
	g.HP = 35
	require.True(t, g.Apply(Action{Type: "rest"}))
	assert.Equal(t, 59, g.HP)
	assert.Equal(t, 9, g.Floor)
}

// Each card replaces slot zero in the same opening hand. Effects are indexed by
// the card ID, including all upgrades. Unlisted state must remain unchanged.
func TestCardPlays(t *testing.T) {
	var fixture struct {
		Seed    uint32
		Setup   json.RawMessage
		Effects []json.RawMessage
	}
	data, err := os.ReadFile("testdata/card_plays.json")
	require.NoError(t, err)
	require.NoError(t, common.Unmarshal(data, &fixture))
	require.Len(t, fixture.Effects, 2*Upgrade)
	for id, effect := range fixture.Effects {
		g, want := New(fixture.Seed), New(fixture.Seed)
		require.NoError(t, common.Unmarshal(fixture.Setup, g))
		require.NoError(t, common.Unmarshal(fixture.Setup, want))
		g.Hand[0] = id
		want.Hand = want.Hand[1:]
		want.Discard = []int{id}
		want.Plays, want.Moves = 1, 1
		require.NoError(t, common.Unmarshal(effect, want))
		zero := 0
		require.True(t, g.Apply(Action{Type: "play", Index: &zero}), "card %d", id)
		assert.Equal(t, want, g, "card %d", id)
	}
}
