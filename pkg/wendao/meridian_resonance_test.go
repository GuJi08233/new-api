package wendao

import (
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func resonanceSet(t *testing.T, view MeridianResonance, id string) MeridianResonanceSet {
	t.Helper()
	for _, set := range view.Sets {
		if set.Id == id {
			return set
		}
	}
	require.FailNowf(t, "missing resonance set", "id %q", id)
	return MeridianResonanceSet{}
}

func TestMeridianResonanceStagesAreDerivedFromExistingMeridians(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero

	empty := h.MeridianResonanceView()
	require.Len(t, empty.Sets, 4)
	assert.Equal(t, 0, empty.TotalLevel)
	assert.False(t, empty.Master)
	assert.Equal(t, MeridianResonanceStateLocked, resonanceSet(t, empty, MeridianResonanceRendu).State)
	assert.Zero(t, empty.Summary.CultivatePct)

	h.Meridians = map[string]int{MeridianRen: 1, MeridianDu: 1}
	nascent := h.MeridianResonance()
	rendu := resonanceSet(t, nascent, MeridianResonanceRendu)
	assert.Equal(t, 1, rendu.Stage)
	assert.Equal(t, 1, rendu.Progress)
	assert.Equal(t, MeridianResonanceStateNascent, rendu.State)
	assert.Equal(t, 5, rendu.Bonus.CultivatePct)
	assert.Equal(t, 5, nascent.Summary.CultivatePct)
	assert.False(t, rendu.Master)

	h.Meridians[MeridianRen] = MaxMeridianLevel
	h.Meridians[MeridianDu] = MaxMeridianLevel
	grand := h.MeridianResonanceView()
	rendu = resonanceSet(t, grand, MeridianResonanceRendu)
	assert.Equal(t, 2, rendu.Stage)
	assert.Equal(t, MeridianResonanceStateGrand, rendu.State)
	assert.Equal(t, 10, rendu.Bonus.CultivatePct)

	for _, spec := range MeridianSpecs {
		h.Meridians[spec.Id] = 1
	}
	initialCycle := h.MeridianResonanceView()
	cycle := resonanceSet(t, initialCycle, MeridianResonanceGrandCycle)
	assert.Equal(t, 1, cycle.Stage)
	assert.False(t, initialCycle.Master)
	assert.Equal(t, MeridianResonanceBonus{CultivatePct: 10, TravelPct: 5, FeedExpPct: 5, BasinPct: 5}, initialCycle.Summary)
	for _, spec := range MeridianSpecs {
		h.Meridians[spec.Id] = MaxMeridianLevel
	}
	h.Meridians[MeridianYinwei] = 2
	almost := h.MeridianResonanceView()
	assert.False(t, almost.Master)
	assert.Equal(t, 2, resonanceSet(t, almost, MeridianResonanceGrandCycle).Progress)
	assert.Equal(t, 15, almost.Summary.CultivatePct)
	h.Meridians[MeridianYinwei] = MaxMeridianLevel
	before, err := save.Encode()
	require.NoError(t, err)
	masterCycle := h.MeridianResonanceView()
	cycle = resonanceSet(t, masterCycle, MeridianResonanceGrandCycle)
	assert.True(t, masterCycle.Master)
	assert.True(t, cycle.Master)
	assert.Equal(t, 24, masterCycle.TotalLevel)
	assert.Equal(t, MeridianResonanceBonus{CultivatePct: 20, TravelPct: 10, FeedExpPct: 10, BasinPct: 10}, masterCycle.Summary)
	assert.Equal(t, masterCycle.Summary, h.MeridianResonanceBonus())
	after, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	assert.NotContains(t, after, "meridian_resonance")
	assert.NotContains(t, after, "grand_cycle")
	reloaded, err := ParseSave(after)
	require.NoError(t, err)
	assert.Equal(t, masterCycle, reloaded.Hero.MeridianResonanceView())
}

func TestMeridianResonanceIncompleteSetsKeepBaseline(t *testing.T) {
	save := newTravelSave(t)
	h, s := save.Hero, save.Sect
	h.Cave[RoomDen] = 4
	h.BasinAt = 1
	require.NoError(t, save.StartMeditation(0, 0))
	baseSheet := h.Sheet(s)
	baseMeditation := save.MeditationView(0)
	baseTravel := save.TravelView(0)
	baseBasin := h.BasinView(3601)
	baseFeed := h.beastFeedExpAt(60, "2024-01-06")

	// 每组都缺一脉，单脉满级和脏数据都不能提前触发共鸣。
	h.Meridians = map[string]int{
		MeridianRen: 4, MeridianDu: -1, MeridianChong: 3, MeridianYangqiao: 3, "unknown": 3,
	}
	view := h.MeridianResonanceView()
	assert.Equal(t, 9, view.TotalLevel)
	assert.Zero(t, view.Summary)
	for _, set := range view.Sets {
		assert.False(t, set.Unlocked, set.Id)
		assert.Zero(t, set.Bonus, set.Id)
	}
	assert.Equal(t, baseSheet.Rate, h.Sheet(s).Rate)
	assert.Equal(t, baseMeditation, save.MeditationView(0))
	assert.Equal(t, baseTravel, save.TravelView(0))
	assert.Equal(t, baseBasin, h.BasinView(3601))
	assert.Equal(t, baseFeed, h.beastFeedExpAt(60, "2024-01-06"))
}

func TestMeridianResonanceMeditationSettlesOnceAtThreshold(t *testing.T) {
	save := newTravelSave(t)
	h, s := save.Hero, save.Sect
	s.Res.Stone, h.Essence = 1000, 100
	heroAct(t, save, HeroAction{Type: "open_meridian", Item: MeridianRen})
	require.NoError(t, save.StartMeditation(0, 0))
	_, err := save.HeroApply(HeroAction{Type: "open_meridian", Item: MeridianDu}, 1800, "d1", 0)
	require.NoError(t, err)
	assert.InDelta(t, 41.25, h.Exp, 1e-9)
	active := save.MeditationView(1800).Active
	require.NotNil(t, active)
	assert.Equal(t, 5, active.ResonancePct)
	assert.InDelta(t, 52.5, active.BaseRate, 1e-9)
	assert.InDelta(t, 52.5*1.65, active.Rate, 1e-9)
	assert.Contains(t, h.Sheet(s).Rate, StatPart{Key: "meridian_resonance", N: 5})
	assert.Equal(t, doufa.Mods{Vigor: 12, Regen: 8, Damage: 6, Reach: 6}, h.MeridianMods())
	_, err = save.HeroApply(HeroAction{Type: "reset_meridians"}, 3600, "d1", 0)
	require.NoError(t, err)
	assert.InDelta(t, 41.25+52.5*1.65/2, h.Exp, 1e-9)
	assert.Equal(t, 82.5, h.IdleRateAt(s, ""))
	assert.Zero(t, h.MeridianResonanceBonus())
}

func TestMeridianResonanceTravelStonesFreezeAtDeparture(t *testing.T) {
	save := newTravelSave(t)
	h, s := save.Hero, save.Sect
	h.Realm, h.Layer = 1, 3
	h.Nodes["c2_arrive"] = &NodeRecord{Clears: 1}
	h.Meridians = map[string]int{MeridianChong: 3, MeridianDai: 1}
	s.Res.Stone = MeridianResetStone
	require.NoError(t, save.StartTravel(1, 0))
	want := TravelRate{Exp: 124, Res: Cost{Stone: 55, Herb: 26, Ore: 13}}
	assert.Equal(t, want, h.Travel.Rate)
	heroAct(t, save, HeroAction{Type: "reset_meridians"})
	view := save.TravelView(3600)
	require.NotNil(t, view.Active)
	assert.Equal(t, 52, view.Rates[1].Res.Stone)
	assert.Equal(t, want, view.Active.Rate)
	loot, err := save.FinishTravel(h.Travel.Token, 3600)
	require.NoError(t, err)
	assert.Equal(t, want.Res, loot.Res)
	assert.Equal(t, want.Res, s.Res)
}

func TestMeridianResonanceFeedsAndBasinUseDerivedBonus(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	h.Cave[RoomDen] = 4
	h.BasinAt = 1
	h.Meridians = map[string]int{MeridianYangqiao: 1, MeridianYinqiao: 1}
	assert.Equal(t, 63, h.beastFeedExpAt(60, ""))
	h.Beasts = []*Beast{
		{Id: 1, Kind: BeastTiger, Aptitude: 3, Level: 1, Bond: 80},
		{Id: 2, Kind: BeastDeer, Aptitude: 3, Level: 1, Bond: 80},
		{Id: 3, Kind: BeastTurtle, Aptitude: 3, Level: 1, Bond: 80},
	}
	s.Res = Cost{Herb: 100}
	events, err := h.feedBeast(s, 1, "herb", "2024-01-06")
	require.NoError(t, err)
	// 百兽朝宗先把 60 提升到 75，羁绊与共鸣合计再加 15%。
	assert.Contains(t, events, Ev{K: "hero_beast_fed", S: BeastTiger, N: 86, V: 1})

	h.CaveThemes = []string{CaveThemeChixia}
	basin := h.BasinView(3601)
	assert.Equal(t, 3, basin.ThemeBonusPct)
	assert.Equal(t, BasinYield{Stone: 30, Herb: 15, Ore: 15, Essence: 6}, basin.Rates)
	_, err = h.collectBasin(s, 3601)
	require.NoError(t, err)
	assert.Equal(t, Cost{Stone: 30, Herb: 15, Ore: 15}, s.Res)
	assert.Equal(t, 6, h.Essence)
}
