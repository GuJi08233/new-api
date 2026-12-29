package wendao

import (
	"math"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const leylineMidnight = int64(1704067200) // 2024-01-01 UTC

func TestLeylineGatherDailyBoard(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	before, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, before, "leyline")
	v := sv.LeylineGatherView(1, leylineMidnight)
	require.NotNil(t, v)
	assert.Equal(t, "2024-01-01", v.Day)
	assert.False(t, v.Claimed)
	assert.Nil(t, v.Result)
	assert.Equal(t, [5]LeylineGatherNode{{4, 3}, {0, 1}, {1, 1}, {2, 2}, {3, 2}}, v.Nodes)
	assert.Equal(t, v, sv.LeylineGatherView(1, leylineMidnight+86399))
	assert.NotEqual(t, v.Nodes, sv.LeylineGatherView(2, leylineMidnight).Nodes)
	assert.NotEqual(t, v.Nodes, sv.LeylineGatherView(1, leylineMidnight+86400).Nodes)
	assert.Nil(t, sv.LeylineGatherView(0, leylineMidnight))
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestLeylineGatherOrderedRewards(t *testing.T) {
	for _, tc := range []struct {
		name            string
		picks, elements [3]int
		links, bonus    int
		gain            Cost
		essence         int
	}{
		{"reverse", [3]int{3, 1, 0}, [3]int{2, 0, 4}, 0, 0, Cost{Stone: 48, Herb: 30, Ore: 18}, 6},
		{"first link", [3]int{1, 3, 0}, [3]int{0, 2, 4}, 1, 35, Cost{Stone: 65, Herb: 41, Ore: 24}, 8},
		{"last link", [3]int{3, 0, 1}, [3]int{2, 4, 0}, 1, 35, Cost{Stone: 65, Herb: 41, Ore: 24}, 8},
		{"earth metal water", [3]int{0, 1, 3}, [3]int{4, 0, 2}, 2, 65, Cost{Stone: 79, Herb: 50, Ore: 30}, 10},
		{"metal water wood", [3]int{1, 3, 2}, [3]int{0, 2, 1}, 2, 65, Cost{Stone: 53, Herb: 33, Ore: 20}, 7},
		{"water wood fire", [3]int{3, 2, 4}, [3]int{2, 1, 3}, 2, 65, Cost{Stone: 66, Herb: 41, Ore: 25}, 8},
		{"wood fire earth", [3]int{2, 4, 0}, [3]int{1, 3, 4}, 2, 65, Cost{Stone: 79, Herb: 50, Ore: 30}, 10},
		{"fire earth metal", [3]int{4, 0, 1}, [3]int{3, 4, 0}, 2, 65, Cost{Stone: 79, Herb: 50, Ore: 30}, 10},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			sv.Hero.Last, sv.Sect.Res = leylineMidnight, Cost{}
			sv.Hero.LeylinePerfect = 4
			sv.Hero.LeylineCount = 9
			a := HeroAction{Type: "leyline_gather", UserID: 1, ExpectedDay: "2024-01-01", RequestId: "first", Picks: tc.picks[:]}
			events, err := sv.HeroApply(a, leylineMidnight, "2023-12-31", 0)
			require.NoError(t, err)
			assert.Equal(t, tc.gain, sv.Sect.Res)
			assert.Equal(t, tc.essence, sv.Hero.Essence)
			assert.Contains(t, events, Ev{K: "hero_essence", N: tc.essence})
			v := sv.LeylineGatherView(1, leylineMidnight)
			require.NotNil(t, v)
			require.True(t, v.Claimed)
			require.NotNil(t, v.Result)
			r := v.Result
			assert.Equal(t, tc.picks, r.Picks)
			assert.Equal(t, tc.elements, r.Elements)
			assert.Equal(t, tc.links, r.Links)
			assert.Equal(t, tc.bonus, r.BonusPct)
			assert.Equal(t, tc.links == 2, r.Perfect)
			assert.Equal(t, tc.gain, r.Gain)
			assert.Equal(t, tc.essence, r.Essence)
			assert.False(t, r.Capped)
			assert.Equal(t, 10, v.Count)
			assert.Equal(t, 4+boolInt(tc.links == 2), v.Perfect)
			assert.Equal(t, [3]ArrayMilestone{{3, true}, {10, true}, {25, false}}, v.Milestones)
			a.RequestId = "again"
			_, err = sv.HeroApply(a, leylineMidnight+1, "2024-01-01", 0)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Equal(t, tc.gain, sv.Sect.Res)
			assert.Equal(t, v, sv.LeylineGatherView(1, leylineMidnight+1))
		})
	}
}

func TestLeylineGatherSchema23MilestonesAndMidnight(t *testing.T) {
	sv, err := ParseSave(`{"schema":23,"sect":{"version":1},"hero":{"class":"warrior","layer":1}}`)
	require.NoError(t, err)
	now := leylineMidnight + 86399
	for i, threshold := range []int{3, 10, 25} {
		sv.Hero.LeylineCount = threshold - 1
		v := sv.LeylineGatherView(1, now)
		require.NotNil(t, v)
		assert.False(t, v.Milestones[i].Lit)
		a := HeroAction{Type: "leyline_gather", UserID: 1, ExpectedDay: v.Day, RequestId: v.Day, Picks: []int{4, 2, 0}}
		_, err = sv.HeroApply(a, now, v.Day, 0)
		require.NoError(t, err)
		raw, err := sv.Encode()
		require.NoError(t, err)
		sv, err = ParseSave(raw)
		require.NoError(t, err)
		assert.Equal(t, 23, sv.Schema)
		claimed := sv.LeylineGatherView(1, now)
		require.NotNil(t, claimed.Result)
		assert.Equal(t, a.ExpectedDay, claimed.Result.Day)
		next := sv.LeylineGatherView(1, now+1)
		require.NotNil(t, next)
		assert.False(t, next.Claimed)
		assert.Nil(t, next.Result)
		assert.Equal(t, threshold, next.Count)
		assert.Equal(t, claimed.Perfect, next.Perfect)
		for j, m := range next.Milestones {
			assert.Equal(t, j <= i, m.Lit)
		}
		now += 86400
	}
}

func TestLeylineGatherRejectedBeforeSettlement(t *testing.T) {
	const day = "2024-01-01"
	a := HeroAction{Type: "leyline_gather", UserID: 1, ExpectedDay: day, RequestId: "try", Picks: []int{0, 1, 3}}
	for _, tc := range []struct {
		name string
		edit func(*Save, *HeroAction)
		want error
	}{
		{"missing user", func(_ *Save, a *HeroAction) { a.UserID = 0 }, ErrAction},
		{"no date", func(_ *Save, a *HeroAction) { a.ExpectedDay = "" }, ErrAction},
		{"stale", func(_ *Save, a *HeroAction) { a.ExpectedDay = "2023-12-31" }, ErrStaleState},
		{"blank", func(_ *Save, a *HeroAction) { a.RequestId = " " }, ErrAction},
		{"long", func(_ *Save, a *HeroAction) { a.RequestId = strings.Repeat("x", RequestIdMaxLen+1) }, ErrAction},
		{"short", func(_ *Save, a *HeroAction) { a.Picks = []int{0, 1} }, ErrAction},
		{"extra", func(_ *Save, a *HeroAction) { a.Picks = []int{0, 1, 2, 3} }, ErrAction},
		{"duplicate", func(_ *Save, a *HeroAction) { a.Picks = []int{0, 1, 0} }, ErrAction},
		{"negative", func(_ *Save, a *HeroAction) { a.Picks = []int{-1, 2, 0} }, ErrAction},
		{"outside", func(_ *Save, a *HeroAction) { a.Picks = []int{1, 2, 5} }, ErrAction},
		{"busy", func(s *Save, _ *HeroAction) { s.Hero.Battle = &HeroBattle{} }, ErrUnavailable},
		{"full", func(s *Save, _ *HeroAction) {
			s.Sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
			s.Hero.Essence = math.MaxInt
		}, ErrItemLimit},
		{"hero day", func(s *Save, _ *HeroAction) { s.Hero.Day = "2024-01-02" }, ErrStaleState},
		{"daily", func(s *Save, _ *HeroAction) { s.Sect.Daily.Day = "2024-01-02" }, ErrStaleState},
		{"stamp only", func(s *Save, _ *HeroAction) { s.Hero.LeylineDay = day }, ErrStaleState},
		{"truncated", func(s *Save, _ *HeroAction) { s.Hero.LeylineDay = "2023-12-" }, ErrStaleState},
		{"future stamp", func(s *Save, _ *HeroAction) { s.Hero.LeylineDay = "2024-01-02" }, ErrStaleState},
		{"future result", func(s *Save, _ *HeroAction) { s.Hero.LeylineResult = &LeylineGatherResult{Day: "2024-01-02"} }, ErrStaleState},
		{"heartbeat", func(s *Save, _ *HeroAction) { s.Seen = leylineMidnight + 1 }, ErrStaleState},
		{"hero clock", func(s *Save, _ *HeroAction) { s.Hero.Last = leylineMidnight + 1 }, ErrStaleState},
		{"sect clock", func(s *Save, _ *HeroAction) { s.Sect.Last = leylineMidnight + 1 }, ErrStaleState},
		{"created", func(s *Save, _ *HeroAction) { s.Sect.Created = leylineMidnight + 1 }, ErrStaleState},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			action := a
			tc.edit(sv, &action)
			before, err := sv.Encode()
			require.NoError(t, err)
			_, err = sv.HeroApply(action, leylineMidnight, day, 0)
			require.ErrorIs(t, err, tc.want)
			after, err := sv.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
	var decoded HeroAction
	require.Error(t, common.UnmarshalJsonStr(`{"action":"leyline_gather","picks":[null,1,2]}`, &decoded))
}

func TestLeylineGatherPartialCapacityAndCounterSaturation(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	sv.Sect.Res = Cost{Stone: math.MaxInt - 2, Herb: math.MaxInt, Ore: math.MaxInt - 3}
	sv.Hero.LeylineCount, sv.Hero.LeylinePerfect, sv.Hero.Essence = math.MaxInt, math.MaxInt, math.MaxInt-1
	sv.Hero.Last = leylineMidnight
	a := HeroAction{Type: "leyline_gather", UserID: 1, ExpectedDay: "2024-01-01", RequestId: "cap", Picks: []int{0, 1, 3}}
	evs, err := sv.HeroApply(a, leylineMidnight, a.ExpectedDay, 0)
	require.NoError(t, err)
	r := sv.Hero.LeylineResult
	require.NotNil(t, r)
	assert.True(t, r.Perfect)
	assert.True(t, r.Capped)
	assert.Equal(t, Cost{Stone: 2, Ore: 3}, r.Gain)
	assert.Equal(t, 1, r.Essence)
	assert.Equal(t, []Ev{
		{K: "res", S: "stone", N: 2},
		{K: "res", S: "ore", N: 3},
		{K: "hero_essence", N: 1},
		{K: "hero_leyline_gather", N: 2, V: 65},
	}, evs)
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}, sv.Sect.Res)
	assert.Equal(t, math.MaxInt, sv.Hero.Essence)
	assert.Equal(t, math.MaxInt, sv.Hero.LeylineCount)
	assert.Equal(t, math.MaxInt, sv.Hero.LeylinePerfect)
}

func TestWorldLeylineCorruptReceiptCannotExposeOrReopenBoard(t *testing.T) {
	sv := newHearthSave(t, 100)
	a := HeroAction{Type: "leyline_gather", UserID: 1, ExpectedDay: "1970-01-01", RequestId: "line", Picks: []int{0, 1, 2}}
	_, err := sv.HeroApply(a, 100, a.ExpectedDay, 0)
	require.NoError(t, err)
	sv.Hero.LeylineResult.Picks[0] = math.MaxInt
	assert.Nil(t, sv.LeylineGatherView(1, 100))
	_, err = sv.HeroApply(a, 100, a.ExpectedDay, 0)
	assert.ErrorIs(t, err, ErrStaleState)
}
