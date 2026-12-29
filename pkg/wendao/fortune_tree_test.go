package wendao

import (
	"math"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestFortuneTreeDailyDropsAndGoldenLeaf(t *testing.T) {
	for _, tc := range []struct {
		day   int
		kinds [3]string
		want  Cost
		exp   float64
	}{
		{20, [3]string{"herb", "ore", "stone"}, Cost{Stone: 36, Herb: 10, Ore: 6}, 0},
		{21, [3]string{"ore", "stone", "exp"}, Cost{Stone: 18, Ore: 6}, 48},
		{22, [3]string{"ore", "stone", "herb"}, Cost{Stone: 18, Ore: 6, Herb: 20}, 0},
		{23, [3]string{"exp", "ore", "ore"}, Cost{Ore: 18}, 24},
	} {
		at := time.Date(2026, 12, tc.day, 23, 59, 59, 0, time.UTC)
		day := at.Format(time.DateOnly)
		t.Run(day, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			sv.Hero.Last, sv.Sect.Res = at.Unix(), Cost{}
			rng := sv.Sect.Rng
			for i, id := range []string{"one", "two", "three"} {
				action := HeroAction{Type: "shake_fortune_tree", ExpectedDay: day, RequestId: id}
				evs, err := sv.HeroApply(action, at.Unix(), day, 0)
				require.NoError(t, err)
				require.Len(t, evs, 1)
				event := evs[0]
				assert.Equal(t, "fortune_tree", event.K)
				assert.Equal(t, i+1, event.N)
				require.NotNil(t, event.FortuneTree)
				assert.Equal(t, tc.kinds[i], event.FortuneTree.Kind)
				assert.Equal(t, i == 2, event.FortuneTree.Golden)
				assert.False(t, event.FortuneTree.Capped)

				raw, err := sv.Encode()
				require.NoError(t, err)
				sv, err = ParseSave(raw)
				require.NoError(t, err)
				view := sv.Hero.FortuneTreeView(at.Unix())
				require.NotNil(t, view)
				assert.Equal(t, i+1, view.Used)
				assert.Equal(t, 2-i, view.Remaining)
				assert.Equal(t, event.FortuneTree, view.LastReward)
			}
			assert.Equal(t, tc.want, sv.Sect.Res)
			assert.Equal(t, tc.exp, sv.Hero.Exp)
			assert.Equal(t, rng, sv.Sect.Rng)
			assert.Nil(t, sv.Hero.SpiritTree)
			assert.Nil(t, sv.Hero.SpiritTreeDew)
			_, err := sv.HeroApply(HeroAction{Type: "shake_fortune_tree", ExpectedDay: day, RequestId: "four"}, at.Unix(), day, 0)
			assert.ErrorIs(t, err, ErrUnavailable)
		})
	}
}

func TestFortuneTreeSchema23AndUTCRollover(t *testing.T) {
	const midnight = int64(1798156800) // 2026-12-25 00:00 UTC
	sv := newHeroSave(t, dungeon.ClassMage)
	sv.Hero.Last = midnight - 1
	raw, err := sv.Encode()
	require.NoError(t, err)
	assert.Contains(t, raw, `"schema":23`)
	assert.NotContains(t, raw, "fortune_tree")
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	view := sv.Hero.View(sv.Sect, midnight-1, "2026-12-25")
	assert.Equal(t, &FortuneTreeView{Day: "2026-12-24", Limit: 3, Remaining: 3}, view.FortuneTree)
	assert.Nil(t, sv.Hero.FortuneTree)

	action := HeroAction{Type: "shake_fortune_tree", ExpectedDay: "2026-12-24", RequestId: "yesterday"}
	_, err = sv.HeroApply(action, midnight-1, "2026-12-25", 0)
	require.NoError(t, err)
	assert.Equal(t, &FortuneTreeView{Day: "2026-12-25", Limit: 3, Remaining: 3}, sv.Hero.FortuneTreeView(midnight))
	assert.Equal(t, 2, sv.Hero.FortuneTreeView(midnight-1).Remaining)
	action.RequestId = "today"
	_, err = sv.HeroApply(action, midnight, "2026-12-25", 0)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, midnight-1, sv.Hero.Last)
	action.ExpectedDay = "2026-12-25"
	_, err = sv.HeroApply(action, midnight, "2026-12-25", 0)
	require.NoError(t, err)
	assert.Equal(t, 2, sv.Hero.FortuneTreeView(midnight).Remaining)
	assert.Nil(t, sv.Hero.FortuneTreeView(midnight-1))
	action.ExpectedDay = "2026-12-24"
	_, err = sv.HeroApply(action, midnight-1, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestFortuneTreeRejectedRequestsDoNotAdvanceSave(t *testing.T) {
	const now, day = int64(1798156800), "2026-12-25"
	sv := newHeroSave(t, dungeon.ClassWarrior)
	sv.Hero.Last = now
	action := HeroAction{Type: "shake_fortune_tree", ExpectedDay: day, RequestId: "first"}
	_, err := sv.HeroApply(action, now, day, 0)
	require.NoError(t, err)
	before, err := sv.Encode()
	require.NoError(t, err)
	for _, tc := range []struct {
		id, date string
		count    int
		err      error
	}{
		{"", day, 0, ErrAction},
		{"  ", day, 0, ErrAction},
		{strings.Repeat("x", RequestIdMaxLen+1), day, 0, ErrAction},
		{"second", "", 0, ErrStaleState},
		{"second", "2026-02-30", 0, ErrStaleState},
		{"second", day + "T00:00:00Z", 0, ErrStaleState},
		{"second", "2026-12-24", 0, ErrStaleState},
		{"second", "2026-12-26", 0, ErrStaleState},
		{"second", day, 3, ErrAction},
		{"first", day, 0, ErrReplayed},
	} {
		action.RequestId, action.ExpectedDay, action.Count = tc.id, tc.date, tc.count
		_, err := sv.HeroApply(action, now+3600, "2026-12-26", 0)
		require.ErrorIs(t, err, tc.err)
		after, err := sv.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
	}
}

func TestFortuneTreeActualGainsAtCapacity(t *testing.T) {
	for _, tc := range []struct {
		day     int
		stock   Cost
		want    Cost
		expRoom float64
		reward  FortuneTreeReward
	}{
		{20, Cost{Herb: math.MaxInt}, Cost{Herb: math.MaxInt}, 0, FortuneTreeReward{Kind: "herb", Capped: true}},
		{21, Cost{Ore: math.MaxInt - 2}, Cost{Ore: math.MaxInt}, 0, FortuneTreeReward{Kind: "ore", Amount: 2, Capped: true}},
		{27, Cost{Stone: math.MaxInt - 1}, Cost{Stone: math.MaxInt}, 0, FortuneTreeReward{Kind: "stone", Amount: 1, Capped: true}},
		{23, Cost{}, Cost{}, 0, FortuneTreeReward{Kind: "exp", Capped: true}},
		{24, Cost{}, Cost{}, 0.25, FortuneTreeReward{Kind: "exp", Amount: 0.25, Capped: true}},
	} {
		at := time.Date(2026, 12, tc.day, 0, 0, 0, 0, time.UTC)
		sv := newHeroSave(t, dungeon.ClassWarrior)
		h := sv.Hero
		h.Last, h.Layer, sv.Sect.Res = at.Unix(), MaxLayer, tc.stock
		h.Exp = ExpNeed(h.Realm, h.Layer) - tc.expRoom
		action := HeroAction{Type: "shake_fortune_tree", ExpectedDay: at.Format(time.DateOnly), RequestId: "cap"}
		evs, err := sv.HeroApply(action, at.Unix(), action.ExpectedDay, 0)
		require.NoError(t, err)
		require.NotEmpty(t, evs)
		assert.Equal(t, &tc.reward, evs[len(evs)-1].FortuneTree)
		assert.Equal(t, &tc.reward, h.FortuneTreeView(at.Unix()).LastReward)
		assert.Equal(t, tc.want, sv.Sect.Res)
		assert.Equal(t, ExpNeed(h.Realm, h.Layer), h.Exp)
		assert.Equal(t, tc.expRoom > 0, hasEv(evs, "hero_bottleneck"))
	}
}

func TestFortuneTreeRejectsRollbackAndInvalidSavedDay(t *testing.T) {
	const now, day = int64(1798156800), "2026-12-25"
	for _, tc := range []struct {
		name, savedDay string
		last           int64
	}{
		{"already settled tomorrow", "", now + 86400},
		{"earlier in the same day", "", now + 1},
		{"future tree", "2026-12-26", now},
		{"invalid calendar date", "2026-02-30", now},
		{"noncanonical day", "2026-01-1", now},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			sv.Hero.Last = tc.last
			if tc.savedDay != "" {
				sv.Hero.FortuneTree = &FortuneTreeState{Day: tc.savedDay, RequestIds: []string{"one", "two", "three"}}
			}
			before, err := sv.Encode()
			require.NoError(t, err)
			assert.Nil(t, sv.Hero.FortuneTreeView(now))
			_, err = sv.HeroApply(HeroAction{Type: "shake_fortune_tree", ExpectedDay: day, RequestId: "new"}, now, day, 0)
			require.ErrorIs(t, err, ErrStaleState)
			after, err := sv.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}

func TestFortuneTreeGoldenLeafCapsAfterIdleCultivation(t *testing.T) {
	const now, day = int64(1797811200), "2026-12-21" // 第三摇为修为露
	for _, tc := range []struct {
		name    string
		elapsed int64
		gain    float64
	}{
		{"partial absorption", 0, 0.25},
		{"idle gain already filled the last layer", 3600, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassMage)
			h := sv.Hero
			h.Last, h.Layer = now, MaxLayer
			h.Exp = ExpNeed(h.Realm, h.Layer) - 0.25
			action := HeroAction{Type: "shake_fortune_tree", ExpectedDay: day}
			for _, id := range []string{"first", "second"} {
				action.RequestId = id
				_, err := sv.HeroApply(action, now, day, 0)
				require.NoError(t, err)
			}
			action.RequestId = "last"
			at := now + tc.elapsed
			evs, err := sv.HeroApply(action, at, day, 0)
			require.NoError(t, err)
			want := &FortuneTreeReward{Kind: "exp", Golden: true, Capped: true, Amount: tc.gain}
			assert.Equal(t, []Ev{{K: "hero_bottleneck"}, {K: "fortune_tree", N: 3, FortuneTree: want}}, evs)
			assert.Equal(t, &FortuneTreeView{Day: day, Limit: 3, Used: 3, LastReward: want}, h.FortuneTreeView(at))
			assert.Equal(t, ExpNeed(h.Realm, h.Layer), h.Exp)
		})
	}
}

func TestWorldFortuneTreeInvalidExperience(t *testing.T) {
	h := &Hero{Layer: 1, Exp: math.NaN()}
	a := HeroAction{RequestId: "1", ExpectedDay: "1970-01-01"}
	assert.Error(t, h.checkFortuneTree(a, 100))
}
