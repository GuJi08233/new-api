package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const incenseStart = int64(1704067200) // 2024-01-01 00:00 UTC

func incenseAction(kind int, day string) HeroAction {
	return HeroAction{Type: "light_incense", Kind: &kind, ExpectedDay: day}
}

func TestCaveIncenseChoicesAndLegacySave(t *testing.T) {
	for _, tc := range []struct {
		kind       int
		key        string
		cost, gain Cost
		exp        float64
	}{
		{0, "sandalwood", Cost{}, Cost{Stone: 12}, 25},
		{1, "lotus", Cost{Herb: 12}, Cost{Stone: 24}, 50},
		{2, "ambergris", Cost{Stone: 30}, Cost{Ore: 12}, 100},
	} {
		t.Run(tc.key, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			sv.Sect.Buildings[BuildingArray] = 0
			sv.Sect.Res = tc.cost // 恰好付清，檀香可在空库房燃点。
			sv.Hero.Last = incenseStart
			raw, err := sv.Encode()
			require.NoError(t, err)
			assert.NotContains(t, raw, "incense")
			sv, err = ParseSave(raw)
			require.NoError(t, err)
			assert.Equal(t, 23, sv.Schema)
			view := sv.Hero.View(sv.Sect, incenseStart, "2023-12-31").Incense
			require.NotNil(t, view)
			assert.Equal(t, "2024-01-01", view.Day)
			assert.Zero(t, view.TotalDays)
			assert.Nil(t, view.Receipt)
			require.Len(t, view.Options, 3)
			want := IncenseOption{Kind: tc.kind, Key: tc.key, Cost: tc.cost,
				IncenseReward: IncenseReward{Exp: tc.exp, Resources: tc.gain}}
			assert.Equal(t, want, view.Options[tc.kind])
			rng := sv.Sect.Rng
			evs, err := sv.HeroApply(incenseAction(tc.kind, view.Day), incenseStart, "2023-12-31", 0)
			require.NoError(t, err)
			assert.Equal(t, rng, sv.Sect.Rng)
			assert.Equal(t, tc.gain, sv.Sect.Res)
			if tc.kind == 2 {
				assert.Equal(t, 2, sv.Hero.Layer)
				assert.Zero(t, sv.Hero.Exp)
			} else {
				assert.Equal(t, 1, sv.Hero.Layer)
				assert.Equal(t, tc.exp, sv.Hero.Exp)
			}
			assert.Contains(t, evs, Ev{K: "hero_exp", N: int(tc.exp)})
			assert.Contains(t, evs, Ev{K: "light_incense", S: tc.key, N: 1, Exp: tc.exp})
			assert.False(t, hasEv(evs, "incense_chest"))

			raw, err = sv.Encode()
			require.NoError(t, err)
			sv, err = ParseSave(raw)
			require.NoError(t, err)
			assert.Equal(t, view.Day, sv.Hero.IncenseDay)
			assert.Equal(t, tc.kind, sv.Hero.IncenseKind)
			got := sv.Hero.CaveIncenseView(sv.Sect, incenseStart)
			assert.Equal(t, 1, got.TotalDays)
			assert.Equal(t, 1, got.Progress)
			assert.Equal(t, &want, got.Receipt)
			assert.Empty(t, got.Options)
		})
	}
}

func TestCaveIncenseRejectedBeforeTickOrSpending(t *testing.T) {
	const day = "2024-01-01"
	for _, tc := range []struct {
		name    string
		action  HeroAction
		lastDay string
		want    error
	}{
		{"missing", HeroAction{Type: "light_incense", ExpectedDay: day}, "", ErrAction},
		{"negative", incenseAction(-1, day), "", ErrAction},
		{"unknown", incenseAction(3, day), "", ErrAction},
		{"no day", incenseAction(0, ""), "", ErrAction},
		{"stale", incenseAction(0, "2023-12-31"), "", ErrStaleState},
		{"tomorrow", incenseAction(0, "2024-01-02"), "", ErrStaleState},
		{"already lit", incenseAction(0, day), day, ErrStaleState},
		{"clock rollback", incenseAction(0, day), "2024-01-02", ErrStaleState},
		{"short herbs", incenseAction(1, day), "", ErrCost},
		{"short stones", incenseAction(2, day), "", ErrCost},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			sv.Sect.Res = Cost{Herb: 11, Stone: 29}
			sv.Hero.IncenseDays, sv.Hero.IncenseDay = 6, tc.lastDay
			before, err := sv.Encode()
			require.NoError(t, err)
			evs, err := sv.HeroApply(tc.action, incenseStart, day, 0)
			require.ErrorIs(t, err, tc.want)
			assert.Empty(t, evs)
			after, err := sv.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}

func TestCaveIncenseSevenDaysWithGaps(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	sv.Sect.Res = Cost{}
	for i, offset := range []int64{0, 1, 2, 4, 5, 7, 11, 19, 20, 21, 22, 25, 30, 32} {
		now := incenseStart + offset*86400
		day := time.Unix(now, 0).UTC().Format(time.DateOnly)
		before := sv.Hero.CaveIncenseView(sv.Sect, now)
		assert.Equal(t, i%7, before.Progress)
		assert.Nil(t, before.Receipt)
		evs, err := sv.HeroApply(incenseAction(0, day), now, day, 0)
		require.NoError(t, err)
		got := sv.Hero.CaveIncenseView(sv.Sect, now)
		require.NotNil(t, got.Receipt)
		assert.Equal(t, i+1, got.TotalDays)
		assert.Equal(t, i%7+1, got.Progress)
		chests := (i + 1) / 7
		assert.Equal(t, Cost{Stone: (i+1)*12 + chests*60, Herb: chests * 30, Ore: chests * 15}, sv.Sect.Res)
		if i == 6 || i == 13 {
			assert.Equal(t, &Cost{Stone: 60, Herb: 30, Ore: 15}, got.Receipt.Chest)
			assert.Contains(t, evs, Ev{K: "incense_chest", N: chests})
		} else {
			assert.Nil(t, got.Receipt.Chest)
			assert.False(t, hasEv(evs, "incense_chest"))
		}
		_, err = sv.HeroApply(incenseAction(2, day), now+1, day, 0)
		assert.ErrorIs(t, err, ErrStaleState)
	}
}

func TestCaveIncenseActualRewardAtBottleneck(t *testing.T) {
	for _, remaining := range []float64{0, 0.5, 8} {
		sv := newHeroSave(t, dungeon.ClassWarrior)
		h := sv.Hero
		h.Layer, h.Last = MaxLayer, incenseStart
		h.Exp = ExpNeed(h.Realm, h.Layer) - remaining
		h.IncenseDays = 6
		sv.Sect.Res = Cost{Stone: math.MaxInt - 15, Herb: math.MaxInt}
		v := h.CaveIncenseView(sv.Sect, incenseStart)
		assert.Equal(t, remaining, v.Options[0].Exp)
		evs, err := sv.HeroApply(incenseAction(0, v.Day), incenseStart, v.Day, 0)
		require.NoError(t, err)
		assert.True(t, h.Bottleneck())
		if remaining < 1 {
			assert.False(t, hasEv(evs, "hero_exp"))
		} else {
			assert.Contains(t, evs, Ev{K: "hero_exp", N: 8})
		}
		assert.Contains(t, evs, Ev{K: "light_incense", S: "sandalwood", N: 7, Exp: remaining})
		receipt := h.CaveIncenseView(sv.Sect, incenseStart).Receipt
		require.NotNil(t, receipt)
		assert.Equal(t, remaining, receipt.Exp)
		assert.Equal(t, &Cost{Stone: 3, Ore: 15}, receipt.Chest)
		assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: 15}, sv.Sect.Res)
	}
}

func TestCaveIncenseRejectsFutureLedgerAndExhaustedCounter(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	sv.Sect.Res = Cost{Stone: 30}
	sv.Sect.Daily.Day = "2024-01-02"
	a := incenseAction(2, "2024-01-01")
	_, err := sv.HeroApply(a, incenseStart, "2024-01-01", 0)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Zero(t, sv.Hero.Last)
	sv.Sect.Daily.Day = "2024-01-01"
	sv.Hero.IncenseDays = math.MaxInt
	assert.Nil(t, sv.Hero.CaveIncenseView(sv.Sect, incenseStart))
	_, err = sv.HeroApply(a, incenseStart, "2024-01-01", 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, math.MaxInt, sv.Hero.IncenseDays)
	assert.Equal(t, Cost{Stone: 30}, sv.Sect.Res)
	assert.Empty(t, sv.Hero.IncenseDay)
}

func TestCaveIncenseOfflineCultivationFillsLastLayerFirst(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	h := sv.Hero
	h.Last, h.Layer = incenseStart-3600, MaxLayer
	h.Exp = ExpNeed(h.Realm, h.Layer) - 1
	sv.Sect.Res = Cost{Herb: 12}
	evs, err := sv.HeroApply(incenseAction(1, "2024-01-01"), incenseStart, "2024-01-01", 0)
	require.NoError(t, err)
	assert.True(t, h.Bottleneck())
	assert.False(t, hasEv(evs, "hero_exp"))
	assert.Contains(t, evs, Ev{K: "light_incense", S: "lotus", N: 1})
	assert.Equal(t, Cost{Stone: 24}, sv.Sect.Res)
	reloaded := h.CaveIncenseView(sv.Sect, incenseStart)
	require.NotNil(t, reloaded.Receipt)
	assert.Zero(t, reloaded.Receipt.Exp)
}

func TestIncenseReceiptHasIndependentChest(t *testing.T) {
	h := &Hero{Layer: 1, IncenseDay: "1970-01-01", IncenseDays: incenseCycle, IncenseReward: &IncenseReward{Chest: &Cost{Stone: 12}}}
	v := h.CaveIncenseView(NewSect(1, 0), 100)
	require.NotNil(t, v)
	require.NotNil(t, v.Receipt)
	v.Receipt.Chest.Stone = 0
	assert.Equal(t, 12, h.IncenseReward.Chest.Stone)
}
