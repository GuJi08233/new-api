package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const treeDay = "2026-12-25"

func TestSpiritTreeLegacyAndOfflineRecharge(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	raw, err := sv.Encode()
	require.NoError(t, err)
	assert.Contains(t, raw, `"schema":23`)
	assert.NotContains(t, raw, `"spirit_tree"`)
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	h := sv.Hero
	initial := h.View(sv.Sect, 100, treeDay).SpiritTree
	assert.Nil(t, h.SpiritTree, "查看旧档不写入新字段")
	assert.Equal(t, 12, initial.Charges)
	assert.Equal(t, 12, initial.MaxCharges)
	assert.Zero(t, initial.NextChargeAt)
	assert.Equal(t, 1, initial.Level)
	h.SpiritTree = &SpiritTreeState{}
	raw, err = sv.Encode()
	require.NoError(t, err)
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	h = sv.Hero
	assert.Equal(t, initial, h.SpiritTreeView(100, treeDay))

	single := HeroAction{Type: "shake_spirit_tree"}
	events, err := sv.HeroApply(single, 100, treeDay, 0)
	require.NoError(t, err)
	require.Len(t, events, 1)
	assert.Equal(t, 11, h.SpiritTree.Charges)
	_, err = sv.HeroApply(HeroAction{Type: "shake_spirit_tree", Count: 5}, 500, treeDay, 0)
	require.NoError(t, err)
	assert.EqualValues(t, 1900, h.SpiritTree.NextChargeAt, "再次花露不重置倒计时")
	raw, err = sv.Encode()
	require.NoError(t, err)
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	require.Equal(t, h.SpiritTree, sv.Hero.SpiritTree)
	h = sv.Hero
	for _, tc := range []struct {
		now     int64
		charges int
		next    int64
	}{
		{1899, 6, 1900}, {1900, 7, 3700}, {3800, 8, 5500}, {10900, 12, 0}, {86400, 12, 0},
	} {
		v := h.SpiritTreeView(tc.now, treeDay)
		assert.Equal(t, tc.charges, v.Charges)
		assert.Equal(t, tc.next, v.NextChargeAt)
	}
	assert.Equal(t, 6, h.SpiritTree.Charges, "预览不消耗或累加回复")
	_, err = sv.HeroApply(single, 3800, treeDay, 0)
	require.NoError(t, err)
	assert.Equal(t, 7, h.SpiritTree.Charges)
	assert.EqualValues(t, 5500, h.SpiritTree.NextChargeAt)
	_, err = sv.HeroApply(single, 86400, "2026-12-26", 0)
	require.NoError(t, err)
	assert.Equal(t, 11, h.SpiritTree.Charges)
	assert.EqualValues(t, 88200, h.SpiritTree.NextChargeAt, "回满后从下一次消耗起算")
}

func TestSpiritTreeMissingChargeClockSurvivesReload(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	sv.Hero.Day, sv.Hero.Last = treeDay, 100
	sv.Hero.SpiritTree = &SpiritTreeState{TotalShakes: 19, Today: 7, Pity: 9}
	raw, err := sv.Encode()
	require.NoError(t, err)

	// 读页面先结算闭关，未写回的每次刷新都必须看到同一个回复时点。
	for _, now := range []int64{600, 1899} {
		preview, err := ParseSave(raw)
		require.NoError(t, err)
		preview.TickHero(now)
		v := preview.Hero.View(preview.Sect, now, treeDay).SpiritTree
		assert.Zero(t, v.Charges)
		assert.EqualValues(t, 1900, v.NextChargeAt)
		assert.Equal(t, 9, v.Pity)
	}
	sv, err = ParseSave(raw)
	require.NoError(t, err)
	sv.TickHero(1900)
	evs, err := sv.HeroApply(HeroAction{Type: "shake_spirit_tree", Count: 5}, 1900, treeDay, 0)
	require.NoError(t, err)
	require.Len(t, evs, 1)
	require.NotNil(t, evs[0].Tree)
	assert.True(t, evs[0].Tree.Guaranteed)
	assert.Equal(t, "gold", evs[0].S)
	assert.Equal(t, SpiritTreeState{NextChargeAt: 3700, TotalShakes: 20, Today: 8}, *sv.Hero.SpiritTree)
}

func TestSpiritTreePityTruncationAndDailyRoad(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	sv.Sect.Rng = Rng{S: 1} // 前九次无自然金枝。
	five := HeroAction{Type: "shake_spirit_tree", Count: 5}
	for _, n := range []int{-1, 2, 4, 6} {
		_, err := sv.HeroApply(HeroAction{Type: five.Type, Count: n}, 0, treeDay, 0)
		require.ErrorIs(t, err, ErrAction)
	}
	require.Nil(t, sv.Hero.SpiritTree)
	first, err := sv.HeroApply(five, 0, treeDay, 0)
	require.NoError(t, err)
	require.Len(t, first, 5)
	assert.Equal(t, 2, first[4].Tree.LevelUp)
	assert.Equal(t, 10, first[4].Tree.RoadPoints)
	assert.Equal(t, 5, sv.Hero.SpiritTree.Pity)
	one := 1
	_, err = sv.HeroApply(HeroAction{Type: five.Type, ExpectedLevel: &one}, 0, treeDay, 0)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, 7, sv.Hero.SpiritTree.Charges)
	second, err := sv.HeroApply(five, 0, treeDay, 0)
	require.NoError(t, err)
	require.Len(t, second, 5)
	for _, ev := range append(first, second[:4]...) {
		assert.NotEqual(t, "gold", ev.S)
	}
	gold := second[4]
	assert.Equal(t, "gold", gold.S)
	assert.True(t, gold.Tree.Guaranteed)
	assert.Equal(t, RareFruit, gold.Tree.Rare)
	assert.Equal(t, 1, sv.Sect.Rare[RareFruit])
	assert.Equal(t, Cost{Stone: 72, Herb: 33, Ore: 22}, gold.Tree.Resources)
	assert.Equal(t, 5, gold.Tree.Essence)
	assert.Zero(t, sv.Hero.SpiritTree.Pity)
	last, err := sv.HeroApply(five, 0, treeDay, 0)
	require.NoError(t, err)
	assert.Len(t, last, 2)
	assert.Zero(t, sv.Hero.SpiritTree.Charges)
	assert.Equal(t, 12, sv.Hero.SpiritTree.Today)
	assert.Equal(t, 10, sv.Hero.Road.Points)
	before, err := sv.Encode()
	require.NoError(t, err)
	_, err = sv.HeroApply(five, 1799, treeDay, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, 0, sv.Hero.SpiritTree.Charges)
	assert.Zero(t, sv.Hero.SpiritTreeView(86400, "2026-12-26").Today)
	sv, err = ParseSave(before)
	require.NoError(t, err)
	_, err = sv.HeroApply(five, 86400, "2026-12-26", 0)
	require.NoError(t, err)
	assert.Equal(t, 5, sv.Hero.SpiritTree.Today)
	assert.Equal(t, 20, sv.Hero.Road.Points)
}

func TestSpiritTreeGrowthAndPool(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassMage)
	h := sv.Hero
	thresholds := []int{0, 5, 15, 35, 70, 120, 190, 285, 410, 570}
	var prev SpiritTreePool
	for i, total := range thresholds {
		h.SpiritTree = &SpiritTreeState{Charges: 12, TotalShakes: total}
		v := h.SpiritTreeView(0, treeDay)
		assert.Equal(t, i+1, v.Level)
		assert.Zero(t, v.Exp)
		assert.Greater(t, v.Pool.GoldPct, prev.GoldPct)
		assert.Greater(t, v.Pool.YieldPct, prev.YieldPct)
		assert.Equal(t, 100, v.Pool.CommonPct+v.Pool.SpiritPct+v.Pool.GoldPct)
		assert.Equal(t, v.Level >= 3, len(v.Pool.Rare) >= 2)
		assert.Equal(t, v.Level >= 6, len(v.Pool.Rare) == 3)
		assert.Equal(t, v.Level >= 4, v.Pool.GearPct > 0)
		prev = v.Pool
		if v.Level < 10 {
			assert.Equal(t, thresholds[i+1]-total, v.ExpNeed)
			h.SpiritTree.TotalShakes = thresholds[i+1] - 1
			assert.Equal(t, v.ExpNeed-1, h.SpiritTreeView(0, treeDay).Exp)
		} else {
			assert.Zero(t, v.ExpNeed)
		}
		evs, err := sv.HeroApply(HeroAction{Type: "shake_spirit_tree", Count: 1}, 0, treeDay, 0)
		require.NoError(t, err)
		require.Len(t, evs, 1)
		if v.Level < 10 {
			assert.Equal(t, v.Level+1, evs[0].Tree.LevelUp)
		} else {
			assert.Zero(t, evs[0].Tree.LevelUp)
		}
		assert.Equal(t, min(v.Level+1, 10), h.SpiritTreeView(0, treeDay).Level)
	}
	h.Realm++
	assert.Greater(t, h.SpiritTreeView(0, treeDay).Pool.YieldPct, prev.YieldPct)
}

func TestSpiritTreeBatchMatchesSinglesAcrossLevelAndNaturalGold(t *testing.T) {
	batch := newHeroSave(t, dungeon.ClassMage)
	single := newHeroSave(t, dungeon.ClassMage)
	for _, sv := range []*Save{batch, single} {
		sv.Hero.SpiritTree = &SpiritTreeState{Charges: 9, TotalShakes: 3, Pity: 3, Today: 3, NextChargeAt: 1800}
		sv.Hero.Day = treeDay
		sv.Sect.Rng = Rng{S: 7}
	}
	evs, err := batch.HeroApply(HeroAction{Type: "shake_spirit_tree", Count: 5}, 0, treeDay, 0)
	require.NoError(t, err)
	require.Len(t, evs, 5)
	assert.Equal(t, "gold", evs[1].S)
	assert.False(t, evs[1].Tree.Guaranteed)
	assert.Equal(t, 2, evs[1].Tree.LevelUp)
	for i, ev := range evs {
		one, err := single.HeroApply(HeroAction{Type: "shake_spirit_tree", Count: 1}, 0, treeDay, 0)
		require.NoError(t, err)
		require.Len(t, one, 1)
		assert.Equal(t, i+1, ev.N)
		assert.Equal(t, ev.S, one[0].S)
		assert.Equal(t, ev.Tree, one[0].Tree)
	}
	assert.Equal(t, single.Hero.SpiritTree, batch.Hero.SpiritTree)
	assert.Equal(t, single.Hero.Road, batch.Hero.Road)
	assert.Equal(t, single.Sect.Res, batch.Sect.Res)
	assert.Equal(t, single.Hero.Essence, batch.Hero.Essence)
	assert.Equal(t, single.Sect.Rare, batch.Sect.Rare)
	assert.Equal(t, single.Sect.Rng, batch.Sect.Rng)
}

func TestSpiritTreeGearOverflowZeroCoinsAndRiftIsolation(t *testing.T) {
	for _, full := range []bool{false, true} {
		sv := newHeroSave(t, dungeon.ClassWarrior)
		h, s := sv.Hero, sv.Sect
		h.SpiritTree = &SpiritTreeState{Charges: 1, NextChargeAt: 1800, TotalShakes: 570, Pity: 9}
		h.Realm = 4
		h.Essence = 17
		s.Rng = Rng{S: 4}
		if full {
			for i := range MaxGearBag {
				h.GearBag = append(h.GearBag, &Gear{Id: i + 1, Slot: EquipRobe})
			}
			h.NextGear = MaxGearBag
		}
		run, err := doufa.NewRun(1, h.Class, sv.Rift.Talents)
		require.NoError(t, err)
		mods := run.Mods()
		before := s.Res
		evs, err := sv.HeroApply(HeroAction{Type: "shake_spirit_tree"}, 0, treeDay, 0)
		require.NoError(t, err)
		require.Len(t, evs, 1, "只产出游戏内道具，无游戏币事件")
		assert.Equal(t, "spirit_tree", evs[0].K)
		r := evs[0].Tree
		require.NotNil(t, r)
		assert.Contains(t, EquipSlots, r.GearSlot)
		assert.GreaterOrEqual(t, r.Quality, 3)
		assert.Empty(t, r.Rare)
		assert.Equal(t, Cost{Stone: before.Stone + r.Resources.Stone, Herb: before.Herb + r.Resources.Herb, Ore: before.Ore + r.Resources.Ore, Rep: before.Rep}, s.Res)
		assert.Equal(t, 17+r.Essence+r.Overflow, h.Essence)
		if full {
			assert.Len(t, h.GearBag, MaxGearBag)
			assert.Zero(t, r.GearID)
			essence, _ := DismantleYield(&Gear{Realm: h.Realm, Quality: r.Quality})
			assert.Equal(t, essence, r.Overflow)
		} else {
			require.Len(t, h.GearBag, 1)
			assert.Equal(t, h.GearBag[0].Id, r.GearID)
			assert.Equal(t, h.GearBag[0].Quality, r.Quality)
			assert.Zero(t, r.Overflow)
			_, err = h.equipGear(r.GearID)
			require.NoError(t, err)
		}
		after, err := doufa.NewRun(1, h.Class, sv.Rift.Talents)
		require.NoError(t, err)
		assert.Equal(t, mods, after.Mods())
		assert.Equal(t, run.MaxHP(), after.MaxHP())
	}
}

func TestWorldSpiritTreeAtCapacity(t *testing.T) {
	h := &Hero{Day: "2026-12-28", Essence: math.MaxInt, SpiritTree: &SpiritTreeState{Charges: 12, TotalShakes: math.MaxInt, Today: math.MaxInt, Pity: 9}}
	s := NewSect(1, 0)
	s.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
	for _, key := range RareKeys {
		s.Rare[key] = math.MaxInt
	}
	evs, err := h.shakeSpiritTree(s, HeroAction{}, 1, h.Day)
	require.NoError(t, err)
	require.Len(t, evs, 1)
	assert.Empty(t, evs[0].Tree.Resources)
	assert.Zero(t, evs[0].Tree.Essence)
	assert.Empty(t, evs[0].Tree.Rare)
	assert.Equal(t, math.MaxInt, h.Essence)
	assert.Equal(t, math.MaxInt, h.SpiritTree.Today)
	assert.Equal(t, math.MaxInt, h.SpiritTree.TotalShakes)
	assert.Equal(t, math.MaxInt, s.Res.Stone)
	rng := s.Rng
	_, err = h.shakeSpiritTree(s, HeroAction{}, math.MaxInt64, h.Day)
	assert.Error(t, err)
	assert.Equal(t, rng, s.Rng)
}

func TestWorldTreeExhaustedGearAndRoad(t *testing.T) {
	for _, full := range []bool{true, false} {
		s := NewSect(1, 0)
		s.Rng = Rng{S: 4}
		h := &Hero{Day: treeDay,
			Realm: 4, Essence: math.MaxInt, NextGear: math.MaxInt,
			SpiritTree: &SpiritTreeState{Charges: 1, NextChargeAt: 1800, TotalShakes: 570, Pity: 9, Today: 4},
			Road:       &DaoRoad{Month: RoadMonth(treeDay), Points: math.MaxInt}}
		if full {
			h.GearBag = make([]*Gear, MaxGearBag)
		}
		evs, err := h.shakeSpiritTree(s, HeroAction{}, 0, treeDay)
		require.NoError(t, err)
		require.Len(t, evs, 1)
		assert.Zero(t, evs[0].Tree.GearID)
		assert.Zero(t, evs[0].Tree.Overflow)
		assert.Equal(t, math.MaxInt, h.NextGear)
		assert.Equal(t, math.MaxInt, h.Essence)
		assert.Equal(t, math.MaxInt, h.Road.Points)
	}
}
