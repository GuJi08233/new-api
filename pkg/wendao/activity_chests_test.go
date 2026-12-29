package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestActivityChestSourcesAndOldSave(t *testing.T) {
	const day = "2026-12-24"
	save, err := ParseSave(`{"schema":23,"hero":{"class":"warrior","realm":2,"day":"2026-12-24","day_repeats":2,"tide_day":"2026-12-24","tide_done":true,"spirit_tree":{"today":2}},"sect":{}}`)
	require.NoError(t, err)
	h, s := save.Hero, save.Sect
	assert.Empty(t, h.ActivityDay)
	assert.Zero(t, h.ActivityClaimMask)
	data, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, `"activity_day"`)
	assert.NotContains(t, data, `"activity_claim_mask"`)
	s.Daily = Daily{Day: day, Tasks: []DailyTask{
		{Key: TaskCraft, Have: 2, Need: 2}, {Key: TaskBuild, Have: 1, Need: 1, Claimed: true},
		{Key: TaskHarvest, Have: 2, Need: 3},
	}}
	s.Arena.Day, s.Arena.DayRuns = day, 2
	h.Beasts = []*Beast{
		{Id: 1, Kind: BeastTiger, Level: 1, FedDay: day, Fed: 1},
		{Id: 2, Kind: BeastDeer, Level: 1, FedDay: day, Fed: 1},
		{Id: 3, Kind: BeastBird, Level: 1, FedDay: "2026-12-23", Fed: 3},
	}
	view := h.View(s, 0, day).ActivityChests
	assert.Equal(t, day, view.Day)
	assert.Equal(t, 100, view.MaxPoints)
	assert.Equal(t, 100, view.Points, "105 earned, display capped at 100")
	assert.ElementsMatch(t, []ActivitySource{
		{Key: "daily", Each: 15, Points: 30, MaxPoints: 45},
		{Key: "tide", Each: 20, Points: 20, MaxPoints: 20},
		{Key: "tree", Each: 5, Points: 10, MaxPoints: 30},
		{Key: "journey", Each: 10, Points: 20, MaxPoints: 50},
		{Key: "feed", Each: 5, Points: 10, MaxPoints: 15},
		{Key: "arena", Each: 15, Points: 15, MaxPoints: 15},
	}, view.Sources)
	assert.Equal(t, Cost{Stone: 120, Herb: 60}, view.Tiers[0].Reward.Cost)
	for _, tier := range view.Tiers {
		assert.True(t, tier.Claimable)
		assert.False(t, tier.Claimed)
	}
	assert.Zero(t, h.View(s, 0, "2026-12-25").ActivityChests.Points)
	assert.Empty(t, h.ActivityDay, "preview must not mutate a legacy save")
	h.TideDone = false
	s.Arena.Day = "2026-12-23"
	s.Daily.Tasks[0].Claimed = true
	assert.Equal(t, 70, h.View(s, 0, day).ActivityChests.Points)
}

func TestActivityChestActualRewardAtCapacity(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	h.Day, h.DayRepeats = weekMonday, 4
	h.TideDay, h.TideDone = weekMonday, true
	s.Res = Cost{Stone: math.MaxInt - 3, Ore: math.MaxInt}
	h.Essence = math.MaxInt - 1
	tier := 1
	action := HeroAction{Type: "claim_activity_chest", Tier: &tier, ExpectedDay: weekMonday}
	box := h.View(s, 0, weekMonday).ActivityChests.Tiers[tier]
	require.True(t, box.Claimable)
	assert.Equal(t, ActivityChestReward{Cost: Cost{Stone: 3}, Essence: 1}, box.Reward)
	evs, err := save.HeroApply(action, 0, weekMonday, 0)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "hero_activity_chest", N: 60}, {K: "res", S: "stone", N: 3}, {K: "hero_essence", N: 1}}, evs)
	assert.Equal(t, Cost{Stone: math.MaxInt, Ore: math.MaxInt}, s.Res)
	assert.Equal(t, math.MaxInt, h.Essence)
	tier = 60
	_, err = save.HeroApply(action, 0, weekMonday, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	s.Res.Herb = math.MaxInt
	tier = 0
	assert.False(t, h.View(s, 0, weekMonday).ActivityChests.Tiers[tier].Claimable)
	_, err = save.HeroApply(action, 0, weekMonday, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, 2, h.ActivityClaimMask)
}

func TestActivityChestTiersAndRollover(t *testing.T) {
	const day = "2026-12-24"
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	h.Day = day
	h.SpiritTree = &SpiritTreeState{Today: 5}
	s.Res = Cost{}
	s.Pills[PillQi] = MaxItemStack
	s.Daily = Daily{Day: day, Tasks: []DailyTask{{Key: TaskAbyss, Have: 1, Need: 1, Claimed: true}}}
	save.AbyssLoot = LootDay{Day: day, Runs: 2}
	save.Rift.Crystals, save.Rift.Runs = 71, 17
	tier := 0
	a := HeroAction{Type: "claim_activity_chest", Tier: &tier, ExpectedDay: day}
	assert.Equal(t, 25, h.View(s, 0, day).ActivityChests.Points, "rift progress and its daily task never contribute")
	_, err := save.HeroApply(a, 0, day, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	h.SpiritTree.Today = 9
	// 若契约榜已换日，迟到的领取也要遵循 RollSaveDaily 的日期边界。
	save.Duels.Day = "2026-12-25"
	_, err = save.HeroApply(a, 0, day, 0)
	require.ErrorIs(t, err, ErrStaleState)
	save.Duels.Day = day
	for i, threshold := range []int{30, 60, 100} {
		tier = i
		h.DayRepeats = []int{0, 3, 7}[i]
		if i == 2 {
			h.TideDay, h.TideDone = day, true
			before := s.Res
			chest := h.View(s, 0, day).ActivityChests.Tiers[2]
			assert.True(t, chest.PillFull)
			assert.False(t, chest.Claimable)
			_, err := save.HeroApply(a, 0, day, 0)
			require.ErrorIs(t, err, ErrItemLimit)
			assert.Equal(t, before, s.Res)
			assert.Equal(t, 10, h.Essence)
			assert.Equal(t, 3, h.ActivityClaimMask)
			assert.Equal(t, MaxItemStack, s.Pills[PillQi])
			s.Pills[PillQi]--
		}
		view := h.View(s, 0, day).ActivityChests
		require.Equal(t, threshold, view.Points)
		require.True(t, view.Tiers[i].Claimable)
		evs, err := save.HeroApply(a, 0, day, 0)
		require.NoError(t, err)
		assert.Contains(t, evs, Ev{K: "hero_activity_chest", N: threshold})
		assert.Equal(t, day, h.ActivityDay)
		assert.Equal(t, 1<<(i+1)-1, h.ActivityClaimMask)
		chest := h.View(s, 0, day).ActivityChests.Tiers[i]
		assert.True(t, chest.Claimed)
		assert.False(t, chest.Claimable)
		tier = threshold
		_, err = save.HeroApply(a, 0, day, 0)
		require.ErrorIs(t, err, ErrUnavailable, "threshold and index share one claim bit")
	}
	assert.Equal(t, Cost{Stone: 400, Herb: 40, Ore: 40}, s.Res)
	assert.Equal(t, 30, h.Essence)
	assert.Equal(t, MaxItemStack, s.Pills[PillQi])
	assert.Equal(t, 71, save.Rift.Crystals)
	assert.Equal(t, 17, save.Rift.Runs)
	assert.Equal(t, LootDay{Day: day, Runs: 2}, save.AbyssLoot)

	data, err := save.Encode()
	require.NoError(t, err)
	save, err = ParseSave(data)
	require.NoError(t, err)
	const tomorrow = "2026-12-25"
	h = save.Hero
	next := h.View(save.Sect, 0, tomorrow).ActivityChests
	assert.Zero(t, next.Points)
	for _, chest := range next.Tiers {
		assert.False(t, chest.Claimed)
		assert.False(t, chest.Claimable)
	}
	assert.Equal(t, 7, h.ActivityClaimMask, "GET does not consume the reset")
	_, err = save.HeroApply(HeroAction{Type: "sync"}, 0, tomorrow, 0)
	require.NoError(t, err)
	assert.Zero(t, h.ActivityClaimMask)
	h.DayRepeats = 3
	tier = 30
	_, err = save.HeroApply(a, 0, tomorrow, 0)
	require.ErrorIs(t, err, ErrStaleState)
	a.ExpectedDay = tomorrow
	_, err = save.HeroApply(a, 0, tomorrow, 0)
	require.NoError(t, err)
	assert.Equal(t, 1, h.ActivityClaimMask)
	assert.Equal(t, tomorrow, h.ActivityDay)
}
