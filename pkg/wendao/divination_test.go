package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDivinationDrawAndReroll(t *testing.T) {
	const day = "2024-01-03"
	draw := HeroAction{Type: "divine_lot", ExpectedDay: day}
	reroll := HeroAction{Type: "reroll_lot", ExpectedDay: day}
	// 首次掷点分别为 44、45、82、83、0，覆盖两档概率边界和中平直升上上签。
	for _, tc := range []struct {
		seed                      uint64
		lot                       int
		blessing                  string
		bonus, nextLot, nextBonus int
	}{
		{20, 1, "travel", 10, 2, 18},
		{63, 2, "alchemy", 4, 3, 6},
		{305, 2, "forge", 18, 3, 28},
		{139, 3, "forge", 28, 0, 0},
		{186, 1, "forge", 10, 3, 28},
	} {
		sv := newHeroSave(t, dungeon.ClassWarrior)
		h, s := sv.Hero, sv.Sect
		h.Realm = 2
		s.Rng, s.Res = Rng{S: tc.seed}, Cost{Stone: 100}
		before := h.View(s, 0, day).Divination
		require.NotNil(t, before)
		assert.True(t, before.CanDraw)
		assert.False(t, before.CanReroll)
		assert.Equal(t, &DivinationGift{Stone: 90, Herb: 36, Essence: 6}, before.Gift)
		assert.Equal(t, 180, before.RerollCost)
		_, err := sv.HeroApply(reroll, 0, day, 0)
		require.ErrorIs(t, err, ErrUnavailable)
		events, err := sv.HeroApply(draw, 0, day, 0)
		require.NoError(t, err)
		assert.Equal(t, []Ev{{K: "res", S: "stone", N: 90}, {K: "res", S: "herb", N: 36}, {K: "hero_essence", N: 6}}, events)
		v := h.View(s, 0, day).Divination
		require.NotNil(t, v)
		assert.Equal(t, DivinationState{Day: day, Lot: tc.lot, Blessing: tc.blessing}, v.DivinationState)
		assert.Equal(t, tc.bonus, v.Bonus)
		assert.False(t, v.CanDraw)
		assert.Nil(t, v.Gift)
		assert.Equal(t, tc.lot < 3, v.CanReroll)
		_, err = sv.HeroApply(draw, 0, day, 0)
		assert.ErrorIs(t, err, ErrUnavailable)
		assert.Equal(t, Cost{Stone: 190, Herb: 36}, s.Res)
		assert.Equal(t, 6, h.Essence)

		if tc.lot < 3 {
			events, err = sv.HeroApply(reroll, 0, day, 0)
			require.NoError(t, err)
			assert.Equal(t, []Ev{{K: "res", S: "stone", N: -180}}, events)
			assert.Equal(t, Cost{Stone: 10, Herb: 36}, s.Res)
			assert.Equal(t, 6, h.Essence)
			v = h.DivinationView(s, day)
			assert.Equal(t, DivinationState{Day: day, Lot: tc.nextLot, Blessing: tc.blessing, Rerolled: 1}, v.DivinationState)
			assert.Equal(t, tc.nextBonus, v.Bonus)
			assert.False(t, v.CanReroll)
		}
		res, rng := s.Res, s.Rng
		_, err = sv.HeroApply(reroll, 0, day, 0)
		assert.ErrorIs(t, err, ErrUnavailable)
		assert.Equal(t, res, s.Res)
		assert.Equal(t, rng, s.Rng)
		assert.Equal(t, v, h.DivinationView(s, day))
	}
}

func TestDivinationLegacySaveAndDayGuard(t *testing.T) {
	const day, tomorrow = "2024-01-03", "2024-01-04"
	sv, err := ParseSave(`{"schema":23,"hero":{"class":"warrior","layer":1,"essence":7},"sect":{"rng":{"s":20}}}`)
	require.NoError(t, err)
	assert.True(t, sv.Hero.View(sv.Sect, 0, day).Divination.CanDraw)
	raw, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, raw, `"divination"`)
	_, err = sv.HeroApply(HeroAction{Type: "divine_lot", ExpectedDay: day}, 0, day, 0)
	require.NoError(t, err)
	assert.Equal(t, 9, sv.Hero.Essence)
	before := sv.Hero.DivinationView(sv.Sect, day)
	assert.True(t, before.CanReroll)
	rng := sv.Sect.Rng
	_, err = sv.HeroApply(HeroAction{Type: "reroll_lot", ExpectedDay: day}, 0, day, 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, before, sv.Hero.DivinationView(sv.Sect, day))
	assert.Equal(t, rng, sv.Sect.Rng)
	raw, err = sv.Encode()
	require.NoError(t, err)
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 23, sv.Schema)
	assert.Equal(t, before, sv.Hero.DivinationView(sv.Sect, day))
	next := sv.Hero.DivinationView(sv.Sect, tomorrow)
	assert.True(t, next.CanDraw)
	assert.Zero(t, next.Lot)
	assert.Empty(t, next.Blessing)
	assert.Zero(t, next.Bonus)
	for _, action := range []string{"divine_lot", "reroll_lot"} {
		for _, expected := range []string{"", day} {
			_, err = sv.HeroApply(HeroAction{Type: action, ExpectedDay: expected}, 0, tomorrow, 0)
			assert.ErrorIs(t, err, ErrStaleState)
		}
	}
	_, err = sv.HeroApply(HeroAction{Type: "reroll_lot", ExpectedDay: tomorrow}, 0, tomorrow, 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = sv.HeroApply(HeroAction{Type: "divine_lot", ExpectedDay: tomorrow}, 0, tomorrow, 0)
	require.NoError(t, err)
	assert.Equal(t, tomorrow, sv.Hero.Divination.Day)
	assert.Equal(t, 11, sv.Hero.Essence)
	assert.Equal(t, Cost{Stone: 60, Herb: 24}, sv.Sect.Res)
}

func TestDivinationCultivationSettlesAtDrawAndMidnight(t *testing.T) {
	const day, tomorrow = "2024-01-03", "2024-01-04"
	sv := newTravelSave(t)
	h, s := sv.Hero, sv.Sect
	midnight := time.Date(2024, 1, 4, 0, 0, 0, 0, time.Local).Unix()
	h.Last, s.Rng = midnight-3600, Rng{S: 0}
	trip := h.TravelRateAt(s, 0, day)
	_, err := sv.HeroApply(HeroAction{Type: "divine_lot", ExpectedDay: day}, midnight-1800, day, 0)
	require.NoError(t, err)
	assert.Equal(t, 25.0, h.Exp)
	assert.InDelta(t, 55, h.View(s, midnight-1800, day).Rate, 1e-9)
	assert.Equal(t, trip, h.TravelRateAt(s, 0, day))
	assert.Equal(t, 50.0, h.View(s, midnight, tomorrow).Rate)
	assert.InDelta(t, 82.5, sv.MeditationView(midnight).Rates[0], 1e-9)
	_, err = sv.HeroApply(HeroAction{Type: "sync"}, midnight+1800, tomorrow, 0)
	require.NoError(t, err)
	assert.InDelta(t, 77.5, h.Exp, 1e-9)
}

func TestDivinationTravelFreezesAtDeparture(t *testing.T) {
	const day = "2024-01-05" // 剑气凌霄 +15%
	sv := newTravelSave(t)
	h, s := sv.Hero, sv.Sect
	h.Day = day
	h.Divination = &DivinationState{Day: day, Lot: 2, Blessing: "travel"}
	now := time.Date(2024, 1, 5, 23, 30, 0, 0, time.Local).Unix()
	h.Last = now
	preview := sv.TravelView(now).Rates[0]
	assert.InDelta(t, 55*1.33, preview.Exp, 1e-9)
	assert.Equal(t, Cost{Stone: 32, Herb: 16, Ore: 8}, preview.Res)
	assert.Equal(t, 8, h.TravelRateAt(s, 5, day).Essence)
	require.NoError(t, sv.StartTravel(0, now))
	assert.Equal(t, preview, h.Travel.Rate)
	// 只读预览未先换日，旧行程仍按出发时速率入账。
	assert.Equal(t, 55.0, sv.TravelView(now + 3600).Rates[0].Exp)
	loot, err := sv.FinishTravel(h.Travel.Token, now+3600)
	require.NoError(t, err)
	assert.Equal(t, preview.Res, loot.Res)
	assert.Equal(t, preview.Exp, loot.Exp)
	require.NoError(t, sv.StartTravel(0, now+3600))
	assert.Equal(t, 55.0, h.Travel.Rate.Exp)
}

func TestDivinationAlchemyPreviewAndCollection(t *testing.T) {
	const day = "2024-01-03"
	for _, date := range []string{day, "2024-01-04"} {
		sv := newHeroSave(t, dungeon.ClassWarrior)
		h, s := sv.Hero, sv.Sect
		s.Rng = Rng{S: 62} // 掷点 62，品质分由 66 提到 70 正好成中品。
		h.Cave[RoomFurnace] = 1
		h.Furnaces = []*Brew{{Recipe: ElixirTemper, Fire: FireSteady}}
		h.Divination = &DivinationState{Day: day, Lot: 2, Blessing: "alchemy"}
		v := h.View(s, 0, date)
		score, grade := 4, GradeLow
		if date == day {
			score, grade = 8, GradeMid
		}
		assert.Equal(t, score, v.FurnaceBaseScore)
		require.Len(t, v.Furnaces, 1)
		assert.Equal(t, score, v.Furnaces[0].Score)
		_, err := sv.HeroApply(HeroAction{Type: "collect"}, 0, date, 0)
		require.NoError(t, err)
		assert.Equal(t, 2, h.Elixirs[ElixirTemper][grade])
	}
}

func TestDivinationForgeSingleAndBatch(t *testing.T) {
	const day = "2024-01-04" // 玄铁脉涌 +20%，卦象 +28%，逐件四舍五入。
	sv := newTravelSave(t)
	h := sv.Hero
	h.Divination = &DivinationState{Day: day, Lot: 3, Blessing: "forge"}
	h.GearBag = []*Gear{{Id: 1, Slot: EquipRobe}, {Id: 2, Slot: EquipRobe, Quality: 1}, {Id: 3, Slot: EquipRobe, Quality: 2}}
	_, err := sv.HeroApply(HeroAction{Type: "dismantle_gear", Index: 1}, 0, day, 0)
	require.NoError(t, err)
	assert.Equal(t, 12, h.Essence)
	preview := &BatchDismantlePreview{IDs: []int{2, 3}, Stone: 105, Iron: 54, Essence: 27 + 52}
	_, err = sv.HeroApply(HeroAction{Type: "batch_dismantle_gear", Grade: 2, DismantlePreview: preview}, 0, day, 0)
	require.NoError(t, err)
	assert.Equal(t, 91, h.Essence)
	assert.Equal(t, Cost{Stone: 135, Ore: 69}, sv.Sect.Res)
}

func TestDivinationRiftIsolation(t *testing.T) {
	const day = "2024-01-03"
	for _, seed := range []uint64{0, 1, 2, 3} {
		sv := newTravelSave(t)
		sv.Sect.Rng = Rng{S: seed}
		before, err := doufa.NewRun(1, sv.Hero.Class, sv.Rift.Talents)
		require.NoError(t, err)
		_, err = sv.HeroApply(HeroAction{Type: "divine_lot", ExpectedDay: day}, 0, day, 0)
		require.NoError(t, err)
		after, err := doufa.NewRun(1, sv.Hero.Class, sv.Rift.Talents)
		require.NoError(t, err)
		assert.Equal(t, before.Mods(), after.Mods())
		assert.Equal(t, before.MaxHP(), after.MaxHP())
		after.Floor, after.Cleared = 3, 9
		assert.Equal(t, Cost{Stone: 408, Herb: 145, Ore: 147}, sv.GrantRiftLoot(after, day))
	}
}

func TestDivinationRejectsStaleDayBeforeSettlement(t *testing.T) {
	const day = "2024-01-03"
	sv := newTravelSave(t)
	h := sv.Hero
	h.Day, h.DayRepeats = day, 2
	for _, action := range []string{"divine_lot", "reroll_lot"} {
		_, err := sv.HeroApply(HeroAction{Type: action, ExpectedDay: day}, 3600, "2024-01-04", 0)
		require.ErrorIs(t, err, ErrStaleState)
		assert.Equal(t, day, h.Day)
		assert.Equal(t, 2, h.DayRepeats)
		assert.Zero(t, h.Last)
	}
	sv.Duels = &DuelBook{Day: "2024-01-04"}
	_, err := sv.HeroApply(HeroAction{Type: "divine_lot", ExpectedDay: day}, 3600, day, 0)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, h.Divination)
	assert.Empty(t, sv.Sect.Res)
}

func TestDivinationCultivateAndAlchemyStackWithTide(t *testing.T) {
	sv := newTravelSave(t)
	h, s := sv.Hero, sv.Sect
	h.Divination = &DivinationState{Day: "2024-01-01", Lot: 3, Blessing: "cultivate"}
	assert.InDelta(t, 50*1.43, h.View(s, 0, "2024-01-01").Rate, 1e-9)
	h.Divination = &DivinationState{Day: "2024-01-02", Lot: 3, Blessing: "alchemy"}
	h.Cave[RoomFurnace] = 1
	assert.Equal(t, 4+12+6, h.View(s, 0, "2024-01-02").FurnaceBaseScore)
}

func TestDivinationRewardsAtStockLimit(t *testing.T) {
	const day = "2024-01-04"
	sv := newTravelSave(t)
	h, s := sv.Hero, sv.Sect
	s.Res = Cost{Stone: math.MaxInt - 3, Herb: math.MaxInt - 1}
	h.Essence = math.MaxInt - 1
	s.Rng = Rng{S: 139} // 上上签，熔炼器魂 +28%。
	gift := h.View(s, 0, day).Divination.Gift
	assert.Equal(t, &DivinationGift{Stone: 3, Herb: 1, Essence: 1}, gift)
	events, err := sv.HeroApply(HeroAction{Type: "divine_lot", ExpectedDay: day}, 0, day, 0)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: 3}, {K: "res", S: "herb", N: 1}, {K: "hero_essence", N: 1}}, events)
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt}, s.Res)
	assert.Equal(t, math.MaxInt, h.Essence)
	h.GearBag = []*Gear{{Id: 1, Slot: EquipRobe}, {Id: 2, Slot: EquipRobe}}
	for _, action := range []HeroAction{{Type: "dismantle_gear", Index: 1}, {Type: "batch_dismantle_gear", Grade: 0}} {
		h.Essence = math.MaxInt - 10
		events, err = sv.HeroApply(action, 0, day, 0)
		require.NoError(t, err)
		assert.Contains(t, events, Ev{K: "hero_essence", N: 10})
		assert.Equal(t, math.MaxInt, h.Essence)
		assert.Equal(t, math.MaxInt, s.Res.Stone)
	}
}

func TestDivinationTravelAtStockLimit(t *testing.T) {
	sv := newTravelSave(t)
	h, s := sv.Hero, sv.Sect
	now := time.Date(2024, 1, 5, 12, 0, 0, 0, time.Local).Unix()
	h.Day, h.Last, h.Realm = "2024-01-05", now, 5
	h.Divination = &DivinationState{Day: h.Day, Lot: 3, Blessing: "travel"}
	s.Res = Cost{Stone: math.MaxInt - 1, Herb: math.MaxInt - 2, Ore: math.MaxInt - 3}
	h.Essence = math.MaxInt - 4
	require.NoError(t, sv.StartTravel(5, now))
	preview := sv.TravelView(now + 3600).Active
	assert.Equal(t, Cost{Stone: 1, Herb: 2, Ore: 3}, preview.Res)
	assert.Equal(t, 4, preview.Essence)
	loot, err := sv.FinishTravel(h.Travel.Token, now+3600)
	require.NoError(t, err)
	assert.Equal(t, preview.Res, loot.Res)
	assert.Equal(t, preview.Essence, loot.Essence)
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}, s.Res)
	assert.Equal(t, math.MaxInt, h.Essence)
}

func TestWorldBrokenLotCannotReissueGift(t *testing.T) {
	const day = "2026-12-31"
	h := &Hero{Divination: &DivinationState{Day: day}}
	s := NewSect(1, 0)
	rng, before := s.Rng, s.Res
	v := h.DivinationView(s, day)
	assert.False(t, v.CanDraw)
	_, err := h.divineLot(s, false, day)
	assert.Error(t, err)
	assert.Equal(t, rng, s.Rng)
	assert.Equal(t, before, s.Res)
}
