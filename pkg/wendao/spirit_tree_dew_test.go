package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const dewStart = int64(1704067200) // 2024-01-01 00:00:00 UTC

func dewAction(now int64) HeroAction {
	return HeroAction{Type: "tree_dew", ExpectedDay: spiritTreeDewDay(now)}
}

func TestSpiritTreeDewDailyStreakAndDeterministicFortune(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	first, err := sv.HeroApply(dewAction(dewStart), dewStart, "local-day", 0)
	require.NoError(t, err)
	var dew Ev
	for _, event := range first {
		if event.K == "tree_dew" {
			dew = event
		}
	}
	require.NotNil(t, dew.Dew)
	assert.Equal(t, "tree_dew", dew.K)
	assert.Equal(t, spiritTreeDewFortuneFor("2024-01-01"), dew.Dew.Fortune)
	assert.Equal(t, 1, sv.Hero.SpiritTreeDew.Streak)
	assert.Equal(t, 1, sv.Hero.SpiritTreeDew.TotalDays)
	assert.Zero(t, sv.Hero.SpiritTreeDew.CycleCount)

	_, err = sv.HeroApply(dewAction(dewStart), dewStart, "local-day", 0)
	require.ErrorIs(t, err, ErrStaleState)
	_, err = sv.HeroApply(dewAction(dewStart+86400), dewStart+86400, "next-local-day", 0)
	require.NoError(t, err)
	assert.Equal(t, 2, sv.Hero.SpiritTreeDew.Streak)
	assert.Equal(t, spiritTreeDewFortuneFor("2024-01-02"), sv.Hero.SpiritTreeDewView(dewStart+86400).Fortune)
}

func TestSpiritTreeDewFiveDayBountyAndBrokenStreak(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	var last []Ev
	for day := int64(0); day < 5; day++ {
		var err error
		last, err = sv.HeroApply(dewAction(dewStart+day*86400), dewStart+day*86400, "day", 0)
		require.NoError(t, err)
	}
	require.NotNil(t, last[len(last)-1].Dew)
	assert.True(t, last[len(last)-1].Dew.Grand)
	assert.Equal(t, 1, last[len(last)-1].Dew.Cycle)
	assert.Equal(t, 1, sv.Hero.SpiritTreeDew.CycleCount)
	assert.Equal(t, 6, sv.Hero.SpiritTreeDew.Nourishment)
	assert.Equal(t, 5, sv.Hero.SpiritTreeDewView(dewStart+4*86400).Progress)

	_, err := sv.HeroApply(dewAction(dewStart+7*86400), dewStart+7*86400, "day", 0)
	require.NoError(t, err)
	assert.Equal(t, 1, sv.Hero.SpiritTreeDew.Streak)
	assert.Equal(t, 6, sv.Hero.SpiritTreeDew.TotalDays)
	assert.Equal(t, 1, sv.Hero.SpiritTreeDew.CycleCount)
}

func TestSpiritTreeDewOldSaveHasNoPersistedState(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	raw, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, raw, "spirit_tree_dew")
	loaded, err := ParseSave(raw)
	require.NoError(t, err)
	assert.Nil(t, loaded.Hero.SpiritTreeDew)
	assert.NotEmpty(t, loaded.Hero.SpiritTreeDewView(dewStart).Day)
}

func TestSpiritTreeDewCultivationRewardStopsAtBottleneck(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	h := sv.Hero
	h.Last = dewStart
	h.Layer = MaxLayer
	h.Exp = ExpNeed(h.Realm, h.Layer) - 10
	h.SpiritTreeDew = &SpiritTreeDewState{
		LastDay:   spiritTreeDewPreviousDay(spiritTreeDewDay(dewStart)),
		Streak:    4,
		TotalDays: 4,
	}
	evs, err := sv.HeroApply(dewAction(dewStart), dewStart, "day", 0)
	require.NoError(t, err)
	var reward *SpiritTreeDewReward
	var expEvents []Ev
	for _, event := range evs {
		if event.Dew != nil {
			reward = event.Dew
		}
		if event.K == "hero_exp" {
			expEvents = append(expEvents, event)
		}
	}
	require.NotNil(t, reward)
	assert.Equal(t, 10, reward.Exp)
	assert.Equal(t, 10, sv.Hero.SpiritTreeDewView(dewStart).LastReward.Exp)
	require.Len(t, expEvents, 1)
	assert.Equal(t, 10, expEvents[0].N)
	assert.Equal(t, ExpNeed(h.Realm, h.Layer), h.Exp)

	evs, err = sv.HeroApply(dewAction(dewStart+86400), dewStart+86400, "day", 0)
	require.NoError(t, err)
	for _, event := range evs {
		if event.Dew != nil {
			assert.Zero(t, event.Dew.Exp)
		}
		assert.NotEqual(t, "hero_exp", event.K)
	}
}

func TestWorldDewRejectsRollbackAndCapsActualGift(t *testing.T) {
	h := &Hero{Layer: 1, SpiritTreeDew: &SpiritTreeDewState{LastDay: "2024-01-02", Streak: 4}}
	s := NewSect(7, 0)
	_, err := h.waterSpiritTree(s, dewAction(dewStart), dewStart)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, "2024-01-02", h.SpiritTreeDew.LastDay)
	h.SpiritTreeDew = &SpiritTreeDewState{LastDay: "2023-12-31", Streak: 4, TotalDays: math.MaxInt, CycleCount: math.MaxInt, Nourishment: math.MaxInt}
	s.Res.Stone = math.MaxInt - 1
	_, err = h.waterSpiritTree(s, dewAction(dewStart), dewStart)
	require.NoError(t, err)
	state := h.SpiritTreeDew
	assert.Equal(t, math.MaxInt, state.TotalDays)
	assert.Equal(t, math.MaxInt, state.CycleCount)
	assert.Equal(t, math.MaxInt, state.Nourishment)
	assert.Equal(t, math.MaxInt, s.Res.Stone)
	assert.Equal(t, 1, state.LastReward.Resources.Stone)
	assert.Zero(t, state.LastReward.Nourishment)
}

func TestWorldDewCannotReplaceFutureLedgerThroughLocalRollover(t *testing.T) {
	sv := newHearthSave(t, dewStart)
	sv.Hero.SpiritTreeDew = &SpiritTreeDewState{LastDay: "2024-01-02", TotalDays: 10}
	_, err := sv.HeroApply(dewAction(dewStart), dewStart, "2024-01-01", 0)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, "2024-01-02", sv.Hero.SpiritTreeDew.LastDay)
	assert.Equal(t, 10, sv.Hero.SpiritTreeDew.TotalDays)
}
