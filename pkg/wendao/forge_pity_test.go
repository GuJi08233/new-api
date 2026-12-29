package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestForgePityFifthMissArmsNextForge(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	h.Cave[RoomForge] = 1
	s.Res = Cost{Stone: 600, Ore: 300}
	forge := HeroAction{Type: "forge_gear", Item: EquipRobe}
	for i, tc := range []struct {
		seed    uint64
		quality int
	}{{2, 0}, {60, 1}, {34, 2}, {7, 1}, {13, 2}} {
		s.Rng = Rng{S: tc.seed}
		assert.Equal(t, [5]int{55, 33, 10, 2, 0}, h.View(s, 0, "d1").ForgeOdds[""])
		evs := heroAct(t, save, forge)
		require.Len(t, h.GearBag, i+1)
		assert.Equal(t, tc.quality, h.GearBag[i].Quality)
		assert.Equal(t, i+1, h.ForgePity)
		assert.False(t, hasEv(evs, "hero_forge_resonance"))
	}
	assert.Equal(t, Cost{}, s.Res)
	rng := s.Rng
	_, err := save.HeroApply(forge, 0, "d1", 0)
	require.ErrorIs(t, err, ErrCost)
	assert.Equal(t, rng, s.Rng)
	assert.Equal(t, 5, h.ForgePity)
	assert.Equal(t, [5]int{0, 0, 0, 100, 0}, h.View(s, 0, "d1").ForgeOdds[""])

	s.Res = Cost{Stone: 240, Ore: 120}
	s.Rng = Rng{S: 2} // 同样掷出 10，共鸣时是灵宝，下一次恢复为凡品。
	evs := heroAct(t, save, forge)
	assert.True(t, hasEv(evs, "hero_forge_resonance"))
	require.Len(t, h.GearBag, 6)
	assert.Equal(t, 3, h.GearBag[5].Quality)
	assert.Zero(t, h.ForgePity)
	s.Rng = Rng{S: 2}
	heroAct(t, save, forge)
	require.Len(t, h.GearBag, 7)
	assert.Equal(t, 0, h.GearBag[6].Quality)
	assert.Equal(t, 1, h.ForgePity)
}

func TestForgePityNaturalHitAndBoostedOdds(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h, s := save.Hero, save.Sect
	h.Cave[RoomForge], h.ForgePity = 1, 4
	s.Res = Cost{Stone: 240, Ore: 120}
	s.Rng = Rng{S: 40} // 掷出 98，提前出灵宝。
	evs := heroAct(t, save, HeroAction{Type: "forge_gear", Item: EquipBoots})
	assert.False(t, hasEv(evs, "hero_forge_resonance"))
	require.Len(t, h.GearBag, 1)
	assert.Equal(t, 3, h.GearBag[0].Quality)
	assert.Zero(t, h.ForgePity)

	h.Cave[RoomForge], h.ForgePity = 9, 5
	h.Meridians[MeridianYinwei] = 3
	s.Rare[RareLotus] = 1
	s.Rng = Rng{S: 72}
	odds := h.View(s, 0, "d1").ForgeOdds
	assert.Equal(t, [5]int{0, 0, 0, 68, 32}, odds[""])
	assert.Equal(t, [5]int{0, 0, 0, 47, 53}, odds[RareLotus])
	// 掷出 50，只有计入七彩莲、经脉与共鸣才会命中仙器。
	evs = heroAct(t, save, HeroAction{Type: "forge_gear", Item: EquipBoots, Option: RareLotus})
	assert.True(t, hasEv(evs, "hero_forge_resonance"))
	require.Len(t, h.GearBag, 2)
	assert.Equal(t, 4, h.GearBag[1].Quality)
	assert.Zero(t, h.ForgePity)
	assert.Zero(t, s.Rare[RareLotus])
	assert.Equal(t, Cost{}, s.Res)
	assert.Equal(t, [5]int{0, 0, 12, 46, 42}, h.View(s, 0, "d1").ForgeOdds[RareLotus])
}

func TestForgePityDoesNotAffectRefinementOrDrops(t *testing.T) {
	normal := newHeroSave(t, dungeon.ClassWarrior)
	ready := newHeroSave(t, dungeon.ClassWarrior)
	ready.Hero.ForgePity = 5
	for _, save := range []*Save{normal, ready} {
		h, s := save.Hero, save.Sect
		h.Cave[RoomForge] = 1
		s.Res = Cost{Stone: 100, Ore: 50}
		heroAct(t, save, HeroAction{Type: "refine", Item: h.Relics[0]})
		// 选用会掉落低阶装备的种子，不能让偶然的灵宝掩盖共鸣泄漏。
		s.Rng = Rng{S: 2}
		h.RollGuaranteedGearDrop(s, 0, 0)
		s.Rng = Rng{S: 2}
		h.RollGearDrop(s, 0, NodeBoss)
	}
	assert.Equal(t, normal.Hero.Refine, ready.Hero.Refine)
	require.Len(t, ready.Hero.GearBag, 2)
	assert.Less(t, ready.Hero.GearBag[0].Quality, 3)
	assert.Less(t, ready.Hero.GearBag[1].Quality, 3)
	assert.Equal(t, normal.Hero.GearBag, ready.Hero.GearBag)
	assert.Equal(t, normal.Sect.Rng, ready.Sect.Rng)
	assert.Equal(t, 5, ready.Hero.ForgePity)
}

func TestForgePitySaveBounds(t *testing.T) {
	for _, tc := range []struct {
		raw    string
		points int
	}{
		{`{"schema":23,"hero":{"class":"warrior","fp":-1}}`, 0},
		{`{"schema":23,"hero":{"class":"warrior","fp":99}}`, 5},
	} {
		save, err := ParseSave(tc.raw)
		require.NoError(t, err)
		require.NotNil(t, save.Hero)
		assert.Equal(t, tc.points, save.Hero.ForgePity)
	}
}

func TestForgePityTemperUTCAndLegacySave(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	save.Sect.Res = Cost{}
	raw, err := save.Encode()
	require.NoError(t, err)
	assert.Contains(t, raw, `"schema":23`)
	assert.NotContains(t, raw, `"fp":`)
	assert.NotContains(t, raw, `"ft":`)
	save, err = ParseSave(raw)
	require.NoError(t, err)
	const localDay = "2026-12-26"
	now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC).Unix()
	initial := save.Hero.View(save.Sect, now, localDay).ForgePity
	assert.Equal(t, ForgePityView{Day: "2026-12-25", Max: 5, Reward: Cost{Stone: 30, Ore: 15}}, initial)
	temper := HeroAction{Type: "forge_temper", ExpectedDay: initial.Day}
	evs, err := save.HeroApply(temper, now, localDay, 0)
	require.NoError(t, err)
	assert.True(t, hasEv(evs, "hero_forge_temper"))
	assert.Equal(t, initial.Reward, save.Sect.Res)
	raw, err = save.Encode()
	require.NoError(t, err)
	save, err = ParseSave(raw)
	require.NoError(t, err)
	assert.Equal(t, 1, save.Hero.ForgePity)
	assert.True(t, save.Hero.View(save.Sect, now, localDay).ForgePity.Tempered)
	_, err = save.HeroApply(temper, now, localDay, 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = save.HeroApply(temper, now+1, localDay, 0)
	assert.ErrorIs(t, err, ErrStaleState)
	unchanged, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, raw, unchanged)

	save.Hero.ForgePity = 5
	save.Sect.Res = Cost{Stone: math.MaxInt, Ore: math.MaxInt - 1}
	next := save.Hero.View(save.Sect, now+1, localDay).ForgePity
	assert.False(t, next.Tempered)
	assert.Equal(t, Cost{Ore: 1}, next.Reward)
	temper.ExpectedDay = "2026-12-26"
	evs, err = save.HeroApply(temper, now+1, localDay, 0)
	require.NoError(t, err)
	assert.Contains(t, evs, Ev{K: "res", S: "ore", N: 1})
	assert.Equal(t, Cost{Stone: math.MaxInt, Ore: math.MaxInt}, save.Sect.Res)
	assert.Equal(t, 5, save.Hero.ForgePity)
	temper.ExpectedDay = initial.Day
	_, err = save.HeroApply(temper, now, localDay, 0)
	assert.ErrorIs(t, err, ErrStaleState, "a clock rollback cannot grant yesterday's gift again")
}

func TestForgePityTemperAfterUTCRollback(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	// UTC 零点前后仍是同一个本地记账日。新日先同步，尚未温炉。
	const day = "2026-12-25"
	midnight := time.Date(2026, 12, 26, 0, 0, 0, 0, time.UTC).Unix()
	_, err := save.HeroApply(HeroAction{Type: "sync"}, midnight, day, 0)
	require.NoError(t, err)
	before, err := save.Encode()
	require.NoError(t, err)
	_, err = save.HeroApply(HeroAction{Type: "forge_temper", ExpectedDay: day}, midnight-1, day, 0)
	require.ErrorIs(t, err, ErrStaleState)
	after, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
}
