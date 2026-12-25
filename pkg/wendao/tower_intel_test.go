package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTowerIntelNextFloor(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	const week = "2026-W45"
	locked := h.TowerView(week)
	assert.Nil(t, locked.Intel)
	assert.Empty(t, locked.Milestones)

	h.Steps = TowerUnlockSteps
	for _, tc := range []struct {
		floor int
		tags  []string
		tip   string
	}{
		{1, []string{"waves", "barrage"}, "weave"},
		{2, []string{"waves", "charge"}, "dodge"},
		{3, []string{"waves", "ranged"}, "focus"},
		{5, []string{"boss", "charge"}, "burst"},
		{25, []string{"boss", "shield"}, "breakShield"},
	} {
		h.Tower = &StarTower{Week: week, Floor: tc.floor - 1}
		before, err := save.Encode()
		require.NoError(t, err)
		view := h.TowerView(week)
		assert.Equal(t, &TowerFloorIntel{Floor: tc.floor, Tags: tc.tags, Tip: tc.tip}, view.Intel)
		spec := TowerFloorSpec(week, tc.floor)
		assert.Equal(t, &spec, view.NextFloor)
		assert.Contains(t, view.Ladder, spec)
		after, err := save.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
	}
	h.Tower.Floor = -1
	assert.Nil(t, h.TowerView(week).Intel)
}

func TestTowerIntelWeeklyProgress(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h := save.Hero
	h.Steps = TowerUnlockSteps
	h.Tower = &StarTower{Week: "2026-W45", BestFloor: 31, TotalClear: 72}
	for _, tc := range []struct {
		floor int
		ready []bool
	}{
		{0, []bool{false, false, false}},
		{1, []bool{true, false, false}},
		{2, []bool{true, false, false}},
		{3, []bool{true, true, false}},
		{4, []bool{true, true, false}},
		{5, []bool{true, true, true}},
	} {
		h.Tower.Floor = tc.floor
		boxes := h.TowerView("2026-W45").Milestones
		require.Len(t, boxes, 3)
		for i, box := range boxes {
			assert.Equal(t, i+1, box.Tier)
			assert.Equal(t, []int{1, 3, 5}[i], box.Floor)
			assert.False(t, box.Claimed)
			assert.Equal(t, tc.ready[i], box.Claimable)
		}
	}
	oldWeek, week := "2026-W45", "2026-W46"
	tier := 2
	claim := HeroAction{Type: "tower_milestone_claim", Tier: &tier, ExpectedWeek: &oldWeek}
	_, err := save.HeroApply(claim, 0, weekSunday, 0)
	require.NoError(t, err)
	before, err := save.Encode()
	require.NoError(t, err)
	view := h.TowerView(week)
	require.NotNil(t, view.Intel)
	assert.Equal(t, 1, view.Intel.Floor)
	for _, box := range view.Milestones {
		assert.False(t, box.Claimed)
		assert.False(t, box.Claimable)
	}
	_, err = save.HeroApply(claim, 0, nextMonday, 0)
	require.ErrorIs(t, err, ErrStaleState)
	claim.ExpectedWeek = &week
	_, err = save.HeroApply(claim, 0, nextMonday, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	after, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)

	_, err = save.HeroApply(HeroAction{Type: "tower_jump", ExpectedWeek: &week}, 0, nextMonday, 0)
	require.NoError(t, err)
	tier = 1
	_, err = save.HeroApply(claim, 0, nextMonday, 0)
	require.NoError(t, err)
	tier = 2
	_, err = save.HeroApply(claim, 0, nextMonday, 0)
	require.NoError(t, err)
	assert.Equal(t, week, h.TowerMilestoneWeek)
	assert.Equal(t, uint8(3), h.TowerMilestoneMask)
	assert.True(t, h.TowerView(week).Milestones[2].Claimable)
}

func TestTowerIntelSchema23Claim(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	week := "2026-W45"
	h.Steps, h.Realm = TowerUnlockSteps, 3
	h.Tower = &StarTower{Week: week, Floor: 5, BestFloor: 9, TotalClear: 15}
	_, err := save.HeroApply(HeroAction{Type: "sync"}, 0, weekMonday, 0)
	require.NoError(t, err)
	legacy, err := save.Encode()
	require.NoError(t, err)
	require.Contains(t, legacy, `"schema":23`)
	assert.NotContains(t, legacy, "tower_milestone")
	want, err := ParseSave(legacy)
	require.NoError(t, err)
	save, err = ParseSave(legacy)
	require.NoError(t, err)
	for _, tc := range []struct {
		tier, floor, stone, herb int
		exp                      float64
	}{
		{3, 5, 120, 30, 75},
		{1, 1, 40, 10, 25},
		{2, 3, 80, 20, 50},
	} {
		a := HeroAction{Type: "tower_milestone_claim", Tier: &tc.tier, ExpectedWeek: &week}
		evs, err := save.HeroApply(a, 0, weekMonday, 0)
		require.NoError(t, err)
		assert.Equal(t, []Ev{{K: "hero_tower_milestone", N: tc.floor, Stone: tc.stone, Herb: tc.herb, Exp: tc.exp}}, evs)
		want.Sect.Res.Stone += tc.stone
		want.Sect.Res.Herb += tc.herb
		want.Hero.Exp += tc.exp
		want.Hero.TowerMilestoneWeek = week
		want.Hero.TowerMilestoneMask |= 1 << (tc.tier - 1)
		expected, err := want.Encode()
		require.NoError(t, err)
		actual, err := save.Encode()
		require.NoError(t, err)
		assert.Equal(t, expected, actual, "除三项资源与领奖标记外，星渊、九幽等存档均保持不变")

		save, err = ParseSave(actual)
		require.NoError(t, err)
		box := save.Hero.TowerView(week).Milestones[tc.tier-1]
		assert.True(t, box.Claimed)
		assert.False(t, box.Claimable)
		_, err = save.HeroApply(a, 3600, weekSunday, 0)
		require.ErrorIs(t, err, ErrUnavailable)
		after, err := save.Encode()
		require.NoError(t, err)
		assert.Equal(t, actual, after)
	}
}

func TestTowerIntelClaimGuards(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	week := "2026-W45"
	h.Tower = &StarTower{Week: week, Floor: 1, BestFloor: 30}
	tier := 1
	a := HeroAction{Type: "tower_milestone_claim", ExpectedWeek: &week, Tier: &tier}
	_, err := save.HeroApply(a, 0, weekMonday, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	h.Steps = TowerUnlockSteps
	tier = 2
	_, err = save.HeroApply(a, 0, weekMonday, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	for _, invalid := range []int{-1, 0, 4, math.MaxInt} {
		tier = invalid
		_, err = save.HeroApply(a, 0, weekMonday, 0)
		require.ErrorIs(t, err, ErrAction)
	}

	tier = 1
	h.Battle = &HeroBattle{TowerFloor: 2, Week: week}
	_, err = save.HeroApply(a, 0, weekMonday, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.False(t, h.TowerView(week).Milestones[0].Claimable)
	frozen := h.TowerView("2026-W46")
	assert.Nil(t, frozen.Intel)
	assert.Empty(t, frozen.Milestones)
	assert.Zero(t, h.TowerMilestoneMask)
}

func TestTowerIntelRewardCapacity(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h, s := save.Hero, save.Sect
	week, tier := "2026-W45", 3
	h.Steps = TowerUnlockSteps
	h.Tower = &StarTower{Week: week, Floor: 5}
	h.Layer = MaxLayer
	h.Exp = ExpNeed(h.Realm, h.Layer) - 1.5
	s.Res = Cost{Stone: math.MaxInt - 2, Herb: math.MaxInt}
	box := h.View(s, 0, weekMonday).Tower.Milestones[2]
	assert.Equal(t, Cost{Stone: 2}, box.Reward)
	assert.Equal(t, 1.5, box.Exp)
	evs, err := save.HeroApply(HeroAction{Type: "tower_milestone_claim", Tier: &tier, ExpectedWeek: &week}, 0, weekMonday, 0)
	require.NoError(t, err)
	assert.Contains(t, evs, Ev{K: "hero_tower_milestone", N: 5, Stone: 2, Exp: 1.5})
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt}, s.Res)
	assert.True(t, h.Bottleneck())
}

func TestTowerIntelInvalidProgressAndClockRollback(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	week, tier := "2026-W45", 3
	h.Steps = TowerUnlockSteps
	h.Tower = &StarTower{Week: week, Floor: maxTowerFloor}
	claim := HeroAction{Type: "tower_milestone_claim", Tier: &tier, ExpectedWeek: &week}
	last := h.TowerView(week)
	assert.Nil(t, last.Intel)
	assert.True(t, last.Milestones[2].Claimable)

	for _, tc := range []struct {
		floor            int
		day, claimedWeek string
		want             error
	}{
		{-1, weekMonday, "", ErrUnavailable},
		{maxTowerFloor + 1, weekMonday, "", ErrUnavailable},
		{5, nextMonday, "", ErrStaleState},
		{5, weekMonday, "2026-W46", ErrStaleState},
	} {
		h.Tower.Floor = tc.floor
		h.TowerMilestoneWeek = tc.claimedWeek
		save.Sect.Daily.Day = tc.day
		if tc.day == weekMonday {
			assert.False(t, h.TowerView(week).Milestones[2].Claimable)
		}
		before, err := save.Encode()
		require.NoError(t, err)
		evs, err := save.HeroApply(claim, 3600, weekMonday, 0)
		require.ErrorIs(t, err, tc.want)
		assert.Empty(t, evs)
		after, err := save.Encode()
		require.NoError(t, err)
		assert.Equal(t, before, after)
	}
}
