package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func tribulationAction(realm, step int, option string) HeroAction {
	a := HeroAction{Type: "tribulation_start", ExpectedRealm: &realm, ExpectedStep: &step}
	if option != "" {
		a.Type, a.Option = "tribulation_strike", option
	}
	return a
}

func TestTribulationUnlockAndReceipts(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	before, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, before, `"tribulation":`)
	save, err = ParseSave(before)
	require.NoError(t, err)
	require.Equal(t, 23, save.Schema)
	h, s := save.Hero, save.Sect
	_, err = save.HeroApply(tribulationAction(0, 0, ""), 0, "d1", 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Nil(t, h.Tribulation)

	h.Realm = 1
	start := tribulationAction(1, 0, "")
	start.Item = PillHeal
	s.Pills[PillHeal] = 0
	_, err = save.HeroApply(start, 0, "d1", 0)
	require.ErrorIs(t, err, ErrCost)
	s.Pills[PillHeal] = 1
	for _, stale := range []HeroAction{
		{Type: start.Type, ExpectedRealm: start.ExpectedRealm},
		{Type: start.Type, ExpectedStep: start.ExpectedStep},
		tribulationAction(2, 0, ""), tribulationAction(1, 1, ""),
	} {
		_, err = save.HeroApply(stale, 0, "d1", 0)
		assert.ErrorIs(t, err, ErrStaleState)
	}
	assert.Nil(t, h.Tribulation)
	sum, err := RequestSum(start)
	require.NoError(t, err)
	require.NoError(t, save.Admit("start", sum, 0))
	heroAct(t, save, start)
	assert.ErrorIs(t, save.Admit("start", sum, 0), ErrReplayed)
	assert.Zero(t, s.Pills[PillHeal])
	v := h.View(s, 0, "d1").Tribulation.Trials[0]
	assert.Equal(t, 98, v.BodyChance)
	assert.Equal(t, 1, v.Strike)
	_, err = save.HeroApply(start, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrStaleState)

	strike := tribulationAction(1, 1, "steady")
	heroAct(t, save, strike)
	_, err = save.HeroApply(strike, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrStaleState)
	_, err = save.HeroApply(tribulationAction(1, 2, "skip"), 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	partial, err := save.Encode()
	require.NoError(t, err)
	save, err = ParseSave(partial)
	require.NoError(t, err)
	v = save.Hero.View(save.Sect, 0, "d1").Tribulation.Trials[0]
	assert.Equal(t, 2, v.Strike)
	assert.Equal(t, 1, v.Temper)
	assert.Equal(t, 93, v.BodyChance)
}

func TestTribulationGiftsAndNoCoins(t *testing.T) {
	for _, tc := range []struct {
		name    string
		options []string
		temper  int
		gift    TribulationReward
	}{
		{"steady", []string{"steady", "steady", "steady"}, 3, TribulationReward{Stone: 100, Essence: 4, Lingzhi: 1}},
		{"mixed", []string{"body", "steady", "body"}, 5, TribulationReward{Stone: 180, Essence: 8, Lingzhi: 1}},
		{"perfect", []string{"body", "body", "body"}, 6, TribulationReward{Stone: 320, Essence: 14, Lingzhi: 2, Perfect: true}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassMage)
			h, s := save.Hero, save.Sect
			h.Realm = 1
			s.Rng.S = 2 // 10, 26, 51
			stock := s.Res
			heroAct(t, save, tribulationAction(1, 0, ""))
			for i, option := range tc.options {
				assert.Nil(t, h.View(s, 0, "d1").Tribulation.Trials[0].Seal)
				assert.Equal(t, stock, s.Res)
				evs := heroAct(t, save, tribulationAction(1, i+1, option))
				if i == 2 {
					assert.Equal(t, []Ev{
						{K: "res", S: "stone", N: tc.gift.Stone},
						{K: "hero_essence", N: tc.gift.Essence},
						{K: "rare", S: RareLingzhi, N: tc.gift.Lingzhi},
					}, evs)
				}
			}
			v := h.View(s, 0, "d1").Tribulation.Trials[0]
			assert.Equal(t, &tc.gift, v.Seal)
			assert.Equal(t, tc.temper, v.Temper)
			for _, option := range []string{"", "steady"} {
				_, err := save.HeroApply(tribulationAction(1, v.Step, option), 0, "d1", 0)
				assert.ErrorIs(t, err, ErrUnavailable)
			}
			stock.Stone += tc.gift.Stone
			assert.Equal(t, stock, s.Res)
			assert.Equal(t, tc.gift.Essence, h.Essence)
			assert.Equal(t, tc.gift.Lingzhi, s.Rare[RareLingzhi])
		})
	}
}

func TestTribulationFailureRecoveryAndWard(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	h, s := save.Hero, save.Sect
	h.Realm, h.Layer, h.Exp = 1, 4, 18
	s.Rng.S = 6 // 首次掷出 92，裸抗失败，布阵则成功。
	s.Res.Stone = 40
	heroAct(t, save, tribulationAction(1, 0, ""))
	first := tribulationAction(1, 1, "body")
	require.True(t, hasEv(heroAct(t, save, first), "tribulation_fail"))
	assert.Equal(t, 1, h.Realm)
	assert.Equal(t, 4, h.Layer)
	assert.Equal(t, 18.0, h.Exp)
	v := h.View(s, 0, "d1").Tribulation.Trials[0]
	require.Nil(t, v.Seal)
	require.Equal(t, int64(60), v.ReadyAt)
	retry := tribulationAction(1, v.Step, "")
	retry.Item = "stone"
	_, err := save.HeroApply(retry, 59, "d1", 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, 40, s.Res.Stone)
	_, err = save.HeroApply(retry, 60, "d1", 0)
	require.NoError(t, err)
	assert.Zero(t, s.Res.Stone)
	s.Rng.S = 6
	_, err = save.HeroApply(first, 60, "d1", 0)
	require.ErrorIs(t, err, ErrStaleState, "上一轮同一道雷的请求不能推进本轮")
	for i, opt := range []string{"body", "steady", "steady"} {
		_, err = save.HeroApply(tribulationAction(1, v.Step+1+i, opt), 60, "d1", 0)
		require.NoError(t, err)
	}
	v = h.View(s, 60, "d1").Tribulation.Trials[0]
	require.NotNil(t, v.Seal)
	assert.Equal(t, 4, v.Temper)
}

func TestTribulationFinalStrikeFailurePreservesEarlierSeal(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	h.Realm = 1
	heroAct(t, save, tribulationAction(1, 0, ""))
	for step := 1; step <= 3; step++ {
		heroAct(t, save, tribulationAction(1, step, "steady"))
	}
	first := h.View(s, 0, "d1").Tribulation.Trials[0].Seal
	require.NotNil(t, first)
	gift := *first
	stock, essence, rare := s.Res, h.Essence, s.Rare[RareLingzhi]

	h.Realm, h.Layer, h.Exp = 2, 5, 42
	heroAct(t, save, tribulationAction(2, 0, ""))
	s.Rng.S = 1 // 65、19、90，连续硬抗至第三雷受挫。
	heroAct(t, save, tribulationAction(2, 1, "body"))
	heroAct(t, save, tribulationAction(2, 2, "body"))
	last := tribulationAction(2, 3, "body")
	evs := heroAct(t, save, last)
	require.Contains(t, evs, Ev{K: "tribulation_fail", N: 2, V: 3})
	_, err := save.HeroApply(last, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrStaleState)
	view := h.View(s, 0, "d1")
	assert.Equal(t, 2, view.Realm)
	assert.Equal(t, 5, view.Layer)
	assert.Equal(t, 42.0, view.Exp)
	assert.Equal(t, &gift, view.Tribulation.Trials[0].Seal)
	assert.Nil(t, view.Tribulation.Trials[1].Seal)
	assert.Zero(t, view.Tribulation.Trials[1].Temper)
	assert.Equal(t, stock, s.Res)
	assert.Equal(t, essence, h.Essence)
	assert.Equal(t, rare, s.Rare[RareLingzhi])
}

func TestTribulationBreakthroughAndSixSeals(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	h.Realm = 1
	heroAct(t, save, tribulationAction(1, 0, ""))
	h.Layer, h.Exp, h.Keys[BreakKeys[1]] = MaxLayer, ExpNeed(1, MaxLayer), 1
	s.Rng.S = 2
	heroAct(t, save, HeroAction{Type: "breakthrough"})
	require.Equal(t, 2, h.Realm)
	_, err := save.HeroApply(tribulationAction(1, 1, "steady"), 0, "d1", 0)
	assert.ErrorIs(t, err, ErrStaleState)
	locked := tribulationAction(2, 0, "")
	locked.Index = 3
	_, err = save.HeroApply(locked, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	h.Realm = 6
	base := h.View(s, 0, "d1")
	duel := h.duelSetup(doufa.Setup{})
	rift, err := doufa.NewRunWithTribulation(1, h.Class, save.Rift.Talents, 1)
	require.NoError(t, err)
	for realm := 1; realm <= 6; realm++ {
		if realm > 1 {
			start := tribulationAction(6, 0, "")
			start.Index = realm
			heroAct(t, save, start)
		}
		for step := 1; step <= 3; step++ {
			a := tribulationAction(6, step, "steady")
			a.Index = realm
			heroAct(t, save, a)
		}
		view := h.View(s, 0, "d1")
		assert.Equal(t, base.FightMods.Vigor+15*realm, view.FightMods.Vigor)
		assert.Equal(t, base.FightMods.Damage+2*realm, view.FightMods.Damage)
	}
	data, err := save.Encode()
	require.NoError(t, err)
	save, err = ParseSave(data)
	require.NoError(t, err)
	h = save.Hero
	for _, trial := range h.View(save.Sect, 0, "d1").Tribulation.Trials {
		assert.NotNil(t, trial.Seal)
	}
	assert.Equal(t, duel, h.duelSetup(doufa.Setup{}))
	after, err := doufa.NewRunWithTribulation(1, h.Class, save.Rift.Talents, 1)
	require.NoError(t, err)
	assert.Equal(t, rift, after)
	assert.Zero(t, save.Rift.BestTribulation)
	h.GearBag = []*Gear{{Id: 1, Slot: EquipRobe, Base: GearAffix{Stat: "vigor", Val: 490}, Affixes: []GearAffix{{Stat: "damage", Val: 295}}}}
	h.Equipped[EquipRobe] = 1
	setup := h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, 0)
	assert.Equal(t, 500, setup.Mods.Vigor)
	assert.Equal(t, 300, setup.Mods.Damage)
	_, err = doufa.New(1, setup)
	require.NoError(t, err)
}

func TestWorldTribulationInvalidStateAndFullRewardAreAtomic(t *testing.T) {
	for _, tc := range []struct {
		step, strike, temper, essence int
		opt                           string
	}{
		{math.MaxInt, 0, 0, 0, ""}, {3, 3, math.MaxInt, 0, "steady"}, {3, 3, 2, math.MaxInt, "steady"},
	} {
		h := &Hero{Realm: 1, Essence: tc.essence, Tribulation: &TribulationState{}}
		s := NewSect(1, 0)
		trial := TribulationTrial{Step: tc.step, Strike: tc.strike, Temper: tc.temper}
		h.Tribulation.Trials[0] = trial
		a := tribulationAction(1, tc.step, tc.opt)
		a.Item = PillHeal
		stock, pills, rng := s.Res, s.Pills[PillHeal], s.Rng
		_, err := h.applyTribulation(s, a, 100)
		assert.Error(t, err)
		assert.Equal(t, trial, h.Tribulation.Trials[0])
		assert.Equal(t, tc.essence, h.Essence)
		assert.Equal(t, stock, s.Res)
		assert.Equal(t, pills, s.Pills[PillHeal])
		assert.Equal(t, rng, s.Rng)
	}
}

func TestTribulationSealViewIsDetached(t *testing.T) {
	h := &Hero{Realm: 1, Tribulation: &TribulationState{}}
	h.Tribulation.Trials[0].Seal = tribulationReward(1, 3)
	v := h.tribulationView()
	require.NotNil(t, v.Trials[0].Seal)
	v.Trials[0].Seal.Stone = 0
	assert.Equal(t, 100, h.Tribulation.Trials[0].Seal.Stone)
}
