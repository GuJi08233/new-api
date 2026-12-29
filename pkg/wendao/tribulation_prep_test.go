package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTribulationPrepFollowsRealStrikes(t *testing.T) {
	for _, tc := range []struct {
		item   string
		odds   []int
		grades []string
		bonus  int
	}{
		{"", []int{90, 85, 80}, []string{"A", "B", "C"}, 0},
		{PillHeal, []int{98, 93, 88}, []string{"S", "A", "B"}, 8},
		{"stone", []int{98, 93, 88}, []string{"S", "A", "B"}, 8},
	} {
		t.Run("start_"+tc.item, func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassWarrior)
			h, s := save.Hero, save.Sect
			h.Realm = 1
			base := h.View(s, 0, "d1").TribulationPrep
			assert.Equal(t, 90, base.Readiness)
			start := tribulationAction(1, 0, "")
			start.Item = tc.item
			heroAct(t, save, start)
			for i, chance := range tc.odds {
				view := h.View(s, 0, "d1")
				prep := view.TribulationPrep
				assert.Equal(t, 1, prep.Realm)
				assert.Equal(t, i+1, prep.Strike)
				assert.Equal(t, chance, prep.Readiness)
				assert.Equal(t, view.Tribulation.Trials[0].BodyChance, prep.Readiness)
				assert.Equal(t, tc.grades[i], prep.Grade)
				assert.Equal(t, tc.bonus, prep.Resistance)
				assert.Equal(t, base.HPMargin, prep.HPMargin)
				assert.Equal(t, []TribulationPrepTip{{Key: "steady", Target: "tribulation"}}, prep.Tips)
				heroAct(t, save, tribulationAction(1, i+1, "steady"))
			}
			next := h.View(s, 0, "d1").TribulationPrep
			assert.Equal(t, base.HPMargin+15, next.HPMargin)
			assert.Equal(t, 2, next.Realm)
			assert.Equal(t, 1, next.Strike)
			assert.True(t, next.Locked)
			assert.False(t, next.Complete)
			assert.Empty(t, next.Tips)
			assert.Zero(t, next.Resistance)
		})
	}
}

func TestTribulationPrepOldRealmsAndRecovery(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	h, s := save.Hero, save.Sect
	h.Realm = 6
	h.Tribulation = &TribulationState{}
	for i := range h.Tribulation.Trials {
		if i != 1 {
			h.Tribulation.Trials[i].Seal = &TribulationReward{}
		}
	}
	h.Tribulation.Trials[1] = TribulationTrial{Step: 3, Strike: 3, Temper: 2}
	s.Rng.S = 6 // 92，第三雷硬抗受挫
	first := h.View(s, 0, "d1").TribulationPrep
	assert.Equal(t, 2, first.Realm)
	assert.Equal(t, 3, first.Strike)
	act := tribulationAction(6, 3, "body")
	act.Index = 2
	require.True(t, hasEv(heroAct(t, save, act), "tribulation_fail"))
	retry := h.View(s, 0, "d1").TribulationPrep
	assert.Equal(t, 2, retry.Realm)
	assert.Equal(t, 1, retry.Strike)
	assert.Equal(t, 90, retry.Readiness)
	assert.Equal(t, retry, h.View(s, 60, "d1").TribulationPrep)
	for i, option := range []string{"", "steady", "steady", "steady"} {
		act = tribulationAction(6, 4+i, option)
		act.Index = 2
		_, err := save.HeroApply(act, 60, "d1", 0)
		require.NoError(t, err)
	}
	done := h.View(s, 60, "d1").TribulationPrep
	assert.True(t, done.Complete)
	assert.False(t, done.Locked)
	assert.Zero(t, done.Realm)
	assert.Zero(t, done.Strike)
	assert.Equal(t, "S", done.Grade)
	assert.Equal(t, 100, done.Readiness)
	assert.Empty(t, done.Tips)
}

func TestTribulationPrepMarginsTipsAndSave(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h, s := save.Hero, save.Sect
	h.Realm = 1
	h.GearBag = []*Gear{{Id: 1, Slot: EquipRobe, Base: GearAffix{Stat: "vigor", Val: 30}, Affixes: []GearAffix{{Stat: "ward", Val: 2}}}}
	h.Equipped[EquipRobe] = 1
	s.Res = Cost{Stone: 200, Herb: 120}
	save.Rift.Crystals, save.Rift.BestTribulation = 63, 2
	before, err := save.Encode()
	require.NoError(t, err)
	require.Equal(t, 23, save.Schema)
	view := h.View(s, 0, "d1")
	prep := view.TribulationPrep
	assert.Equal(t, view.FightMaxHP, prep.HPMargin)
	assert.Equal(t, 2, prep.DefenseMargin)
	assert.Equal(t, 90, prep.Readiness)
	assert.Equal(t, []TribulationPrepTip{
		{Key: "steady", Target: "tribulation"},
		{Key: "heal", Target: "tribulation"},
		{Key: "spring", Target: "rooms", N: 3},
	}, prep.Tips)
	assert.Equal(t, prep, h.View(s, 1, "d1").TribulationPrep)
	after, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	assert.NotContains(t, after, "tribulation_prep")
	assert.Nil(t, h.Tribulation)

	s.Pills[PillHeal] = 0
	s.Res.Stone = 40
	assert.Equal(t, []TribulationPrepTip{
		{Key: "steady", Target: "tribulation"},
		{Key: "stone", Target: "tribulation", N: 40},
	}, h.View(s, 0, "d1").TribulationPrep.Tips)
	s.Res.Stone = 39
	assert.Contains(t, h.View(s, 0, "d1").TribulationPrep.Tips, TribulationPrepTip{Key: "gather", Target: "map", N: 1})
	s.Buildings[BuildingAlchemy] = 1
	assert.Contains(t, h.View(s, 0, "d1").TribulationPrep.Tips, TribulationPrepTip{Key: "brew", Target: "alchemy"})

	h.GearBag[0].Base.Val = 500
	s.Res.Stone = 200
	full := h.View(s, 0, "d1").TribulationPrep
	assert.Equal(t, full.HPCap, full.HPMargin)
	assert.Equal(t, prep.Readiness, full.Readiness)
	assert.Len(t, full.Tips, 2)
}

func TestTribulationPrepEmptyStockAndLimits(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	h.Realm, s.Pills, s.Res = 1, nil, Cost{}
	h.Tribulation = &TribulationState{}
	trial := &h.Tribulation.Trials[0]
	trial.Warded = true // 空闲旧档的残留标记不能替代真实布阵
	for _, stone := range []int{0, math.MinInt} {
		s.Res.Stone = stone
		view := h.View(s, 0, "d1")
		prep := view.TribulationPrep
		assert.Equal(t, 90, prep.Readiness)
		assert.Zero(t, prep.Resistance)
		assert.Zero(t, prep.DefenseMargin)
		assert.Equal(t, []TribulationPrepTip{
			{Key: "steady", Target: "tribulation"},
			{Key: "gather", Target: "map", N: 40},
		}, prep.Tips)
	}
	assert.Nil(t, s.Pills)
	assert.True(t, trial.Warded)

	s.Res = Cost{Stone: 1000, Herb: 1000}
	h.Cave[RoomSpring] = RoomCap(h.Realm)
	h.GearBag = []*Gear{{Id: 1, Slot: EquipRobe, Base: GearAffix{Stat: "vigor", Val: 500}, Affixes: []GearAffix{{Stat: "ward", Val: 6}}}}
	h.Equipped[EquipRobe] = 1
	prep := h.View(s, 0, "d1").TribulationPrep
	assert.Equal(t, prep.HPCap, prep.HPMargin)
	assert.Equal(t, 5, prep.DefenseMargin)
	assert.Equal(t, prep.DefenseCap, prep.DefenseMargin)
	assert.Equal(t, 90, prep.Readiness)
	assert.Equal(t, []TribulationPrepTip{
		{Key: "steady", Target: "tribulation"},
		{Key: "stone", Target: "tribulation", N: 40},
	}, prep.Tips)

	for _, strike := range []int{math.MinInt, math.MaxInt} {
		trial.Strike = strike
		view := h.View(s, 0, "d1")
		assert.Zero(t, view.Tribulation.Trials[0].BodyChance)
		assert.Zero(t, view.TribulationPrep.Readiness)
		assert.Empty(t, view.TribulationPrep.Tips)
		assert.False(t, view.TribulationPrep.Complete)
		assert.Equal(t, strike, trial.Strike)
	}
}

func TestWorldTribulationPrepBoundedHP(t *testing.T) {
	v := &HeroView{FightMaxHP: math.MaxInt}
	prep := v.tribulationPrepView(nil)
	assert.Equal(t, math.MaxInt, prep.HPCap)
}
