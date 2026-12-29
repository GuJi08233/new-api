package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestBuildRoomExpectedLevel(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	save.Sect.Res = Cost{Stone: 1000, Herb: 500}
	zero := 0
	quote := HeroAction{Type: "build_room", Item: RoomQuiet, ExpectedLevel: &zero}

	heroAct(t, save, quote)
	require.Equal(t, 1, save.Hero.Cave[RoomQuiet])
	require.Equal(t, Cost{Stone: 800, Herb: 440}, save.Sect.Res)
	_, err := save.HeroApply(quote, 0, "d1", 0)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, 1, save.Hero.Cave[RoomQuiet])
	assert.Equal(t, Cost{Stone: 800, Herb: 440}, save.Sect.Res)

	heroAct(t, save, HeroAction{Type: "room", Item: RoomQuiet})
	assert.Equal(t, 2, save.Hero.Cave[RoomQuiet])
	assert.Equal(t, Cost{Stone: 440, Herb: 332}, save.Sect.Res)
}

// 洞府的屋子花宗门的资源一级级扩建，等级受主角境界限制；资源不够时什么都不扣。
func TestCaveRoomsFollowRealm(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero
	s.Res = Cost{Stone: 1000000, Herb: 1000000, Ore: 1000000}

	evs := heroAct(t, save, HeroAction{Type: "room", Item: RoomQuiet})
	assert.Equal(t, 1, h.Cave[RoomQuiet])
	assert.True(t, hasEv(evs, "hero_room"))
	assert.Equal(t, 1000000-RoomCost(RoomQuiet, 1).Stone, s.Res.Stone)

	heroAct(t, save, HeroAction{Type: "room", Item: RoomQuiet})
	_, err := save.HeroApply(HeroAction{Type: "room", Item: RoomQuiet}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "炼气只能建到 2 级")

	h.Realm = MaxRealm
	assert.Equal(t, 14, MaxRoomLevel)
	assert.Equal(t, 14, RoomCap(MaxRealm))
	for range MaxRoomLevel - 2 {
		heroAct(t, save, HeroAction{Type: "room", Item: RoomQuiet})
	}
	assert.Equal(t, MaxRoomLevel, h.Cave[RoomQuiet])
	_, err = save.HeroApply(HeroAction{Type: "room", Item: RoomQuiet}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	_, err = save.HeroApply(HeroAction{Type: "room", Item: "kitchen"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)

	s.Res = Cost{Stone: RoomCost(RoomSpring, 1).Stone - 1, Herb: 100000}
	_, err = save.HeroApply(HeroAction{Type: "room", Item: RoomSpring}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)
	assert.Equal(t, 0, h.Cave[RoomSpring])
	assert.Equal(t, RoomCost(RoomSpring, 1).Stone-1, s.Res.Stone)
}

// 静室与聚灵阵的加成相加，灵泉加最大生命，开战时带进战斗。
func TestCaveRoomEffects(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	s, h := save.Sect, save.Hero
	s.Buildings[BuildingArray] = 2
	base := h.CultivateRate(s)
	h.Cave[RoomQuiet] = 5
	assert.InDelta(t, base*(1+0.06*2+0.06*5)/(1+0.06*2), h.CultivateRate(s), 1e-9)

	hp := h.MaxHP()
	h.Cave[RoomSpring] = 4
	assert.Equal(t, hp+4*springHP, h.MaxHP())
	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	require.NotNil(t, h.Battle)
	assert.Equal(t, hp+4*springHP-dungeon.ClassHP(h.Class), h.Battle.Fight.Setup.Mods.Vigor)
}

// 旧存档没有洞府：读出来是空的，屋子都是 0 级。
func TestCaveMissingInOldSave(t *testing.T) {
	save, err := ParseSave(`{"sect":null,"hero":{"class":"warrior","realm":1,"layer":3}}`)
	require.NoError(t, err)
	assert.NotNil(t, save.Hero.Cave)
	assert.Equal(t, 0, save.Hero.Cave[RoomForge])
}

// 洞府「灵脉聚宝盆」：屋子总等级达到 4 级开启，满 10 分钟可收取、上限 24 小时，按总等级与境界单调增长，仅发修仙资源与器魂。
func TestBasinUnlockRatesCapAndCollect(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	s, h := save.Sect, save.Hero
	s.Res = Cost{Stone: 1000000, Herb: 1000000, Ore: 1000000}

	rules := BasinRulesOf()
	assert.Equal(t, BasinUnlockLevels, rules.UnlockLevels)
	assert.Equal(t, BasinMinSeconds, rules.MinSeconds)
	assert.Equal(t, BasinCapSeconds, rules.CapSeconds)

	// 1. 总等级 3 级：未解锁，无法收取。
	h.Realm = 2
	now := int64(1700000000)
	_, err := save.HeroApply(HeroAction{Type: "room", Item: RoomQuiet}, now, "2026-12-25", 0)
	require.NoError(t, err)
	_, err = save.HeroApply(HeroAction{Type: "room", Item: RoomSpring}, now, "2026-12-25", 0)
	require.NoError(t, err)
	_, err = save.HeroApply(HeroAction{Type: "room", Item: RoomForge}, now, "2026-12-25", 0)
	require.NoError(t, err)
	assert.Equal(t, 3, h.CaveTotalLevels())
	assert.False(t, h.BasinUnlocked())
	assert.Zero(t, h.BasinAt)

	lockedView := h.BasinView(now + 7200)
	assert.False(t, lockedView.Unlocked)
	assert.False(t, lockedView.CanCollect)
	_, err = save.HeroApply(HeroAction{Type: "collect_basin"}, now+7200, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// 2. 扩建至第 4 级：立即开启聚宝盆并记下起始时间。
	_, err = save.HeroApply(HeroAction{Type: "room", Item: RoomFurnace}, now, "2026-12-25", 0)
	require.NoError(t, err)
	assert.True(t, h.BasinUnlocked())
	assert.Equal(t, now, h.BasinAt)

	// 3. 凝聚不足 10 分钟（599 秒）：不可收取。
	shortView := h.BasinView(now + BasinMinSeconds - 1)
	assert.True(t, shortView.Unlocked)
	assert.False(t, shortView.CanCollect)
	_, err = save.HeroApply(HeroAction{Type: "collect_basin"}, now+BasinMinSeconds-1, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	// 4. 产率随洞府总等级与境界单调提升。
	lowRate := BasinRates(4, 0)
	midRate := BasinRates(12, 2)
	highRate := BasinRates(40, MaxRealm)
	assert.Greater(t, midRate.Stone, lowRate.Stone)
	assert.Greater(t, highRate.Stone, midRate.Stone)
	assert.Greater(t, highRate.Essence, midRate.Essence)
	assert.Greater(t, lowRate.Essence, 0)

	// 5. 超过 24 小时上限按 24 小时截断（48 小时与 24 小时完全一致）。
	v24 := h.BasinView(now + BasinCapSeconds)
	v48 := h.BasinView(now + 2*BasinCapSeconds)
	assert.True(t, v24.Full)
	assert.Equal(t, 100, v24.FillPct)
	assert.Equal(t, v24.Pending, v48.Pending)
	assert.Equal(t, v24.Rates.Stone*24, v24.Pending.Stone)
	assert.Equal(t, v24.Rates.Herb*24, v24.Pending.Herb)
	assert.Equal(t, v24.Rates.Ore*24, v24.Pending.Ore)
	assert.Equal(t, v24.Rates.Essence*24, v24.Pending.Essence)

	// 6. 收取灵蕴：灵石/灵草/玄铁入宗门库房、器魂入主角，重置 BasinAt 并发出 basin 事件。
	collectAt := now + 12*3600
	expected := h.BasinView(collectAt).Pending
	resBefore := s.Res
	essenceBefore := h.Essence

	evs, err := save.HeroApply(HeroAction{Type: "collect_basin"}, collectAt, "2026-12-25", 0)
	require.NoError(t, err)
	assert.Equal(t, collectAt, h.BasinAt)
	assert.Equal(t, resBefore.Stone+expected.Stone, s.Res.Stone)
	assert.Equal(t, resBefore.Herb+expected.Herb, s.Res.Herb)
	assert.Equal(t, resBefore.Ore+expected.Ore, s.Res.Ore)
	assert.Equal(t, essenceBefore+expected.Essence, h.Essence)

	var basinEv *Ev
	for i := range evs {
		if evs[i].K == "basin" {
			basinEv = &evs[i]
			break
		}
	}
	require.NotNil(t, basinEv, "collect_basin must emit Ev{K: \"basin\"}")
	assert.Equal(t, expected.Essence, basinEv.N)
	assert.Equal(t, expected.Stone, basinEv.V)

	// 收取后立即再次收取被拒绝。
	_, err = save.HeroApply(HeroAction{Type: "collect_basin"}, collectAt+60, "2026-12-25", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
}

func TestCaveInvalidRoomLevels(t *testing.T) {
	for _, level := range []int{-1, math.MaxInt} {
		save := newHeroSave(t, dungeon.ClassWarrior)
		save.Hero.Cave[RoomForge] = level
		save.Sect.Res = Cost{Stone: 500, Ore: 500}
		before := save.Sect.Res
		_, err := save.HeroApply(HeroAction{Type: "room", Item: RoomForge}, 0, "d1", 0)
		require.ErrorIs(t, err, ErrUnavailable)
		assert.Equal(t, level, save.Hero.Cave[RoomForge])
		assert.Equal(t, before, save.Sect.Res)
		assert.False(t, save.Hero.BasinUnlocked())
	}
}

func TestBasinCapacityMatchesPreview(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	h.Cave[RoomForge], h.BasinAt = 4, 100
	h.Essence = math.MaxInt - 2
	s.Res = Cost{Stone: math.MaxInt - 3, Herb: math.MaxInt, Ore: math.MaxInt - 1}
	view := h.View(s, 3700, weekMonday).Basin
	assert.Equal(t, BasinYield{Stone: 3, Ore: 1, Essence: 2}, view.Pending)
	evs, err := save.HeroApply(HeroAction{Type: "collect_basin"}, 3700, weekMonday, 0)
	require.NoError(t, err)
	assert.Contains(t, evs, Ev{K: "basin", N: 2, V: 3})
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}, s.Res)
	assert.Equal(t, math.MaxInt, h.Essence)
	assert.Equal(t, int64(3700), h.BasinAt)
}
