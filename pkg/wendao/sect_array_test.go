package wendao

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGrandArrayUpgradeAndValidation(t *testing.T) {
	// 未开宗的储物处不可开启或切换护山大阵。
	storehouse := NewStorehouse(101, 0)
	_, err := storehouse.Apply(Action{Type: "upgrade_array"}, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	_, err = storehouse.Apply(Action{Type: "switch_array", Element: GrandArrayWood}, 0)
	require.ErrorIs(t, err, ErrUnavailable)

	// 主殿不足 3 级不可开启。
	s := NewSect(102, 0)
	s.Buildings[BuildingHall] = GrandArrayMinHall - 1
	s.Res = Cost{Stone: 99999, Herb: 99999, Ore: 99999, Rep: 99999}
	_, err = s.Apply(Action{Type: "upgrade_array"}, 0)
	require.ErrorIs(t, err, ErrUnavailable)

	// 主殿 3 级但资源不足：报错且不扣任何资源。
	s.Buildings[BuildingHall] = GrandArrayMinHall
	s.Res = Cost{Stone: 100, Ore: 100, Rep: 10}
	_, err = s.Apply(Action{Type: "upgrade_array"}, 0)
	require.ErrorIs(t, err, ErrCost)
	assert.Equal(t, Cost{Stone: 100, Ore: 100, Rep: 10}, s.Res)
	assert.Equal(t, 0, s.GrandArrayLevel())

	// 逐级升至 3 级，验证花费递增、事件与大事记。
	s.Res = Cost{Stone: 50000, Ore: 20000, Rep: 5000}
	prevStone := 0
	for target := 1; target <= 3; target++ {
		cost := GrandArrayUpgradeCost(target)
		assert.Greater(t, cost.Stone, prevStone)
		prevStone = cost.Stone
		before := s.Res
		evs, err := s.Apply(Action{Type: "upgrade_array"}, 0)
		require.NoError(t, err)
		assert.Equal(t, target, s.GrandArrayLevel())
		assert.Equal(t, before.Stone-cost.Stone, s.Res.Stone)
		assert.Equal(t, before.Ore-cost.Ore, s.Res.Ore)
		assert.Equal(t, before.Rep-cost.Rep, s.Res.Rep)
		assert.Equal(t, 1, countEvs(evs, "grand_array"))
	}

	// 4 级需朱果，缺少灵药时报错且不扣资源。
	cost4 := GrandArrayUpgradeCost(4)
	require.Equal(t, RareFruit, cost4.Rare)
	require.Positive(t, cost4.RareN)
	before4 := s.Res
	_, err = s.Apply(Action{Type: "upgrade_array"}, 0)
	require.ErrorIs(t, err, ErrCost)
	assert.Equal(t, before4, s.Res)
	assert.Equal(t, 3, s.GrandArrayLevel())

	s.Rare[RareFruit] = cost4.RareN
	evs, err := s.Apply(Action{Type: "upgrade_array"}, 0)
	require.NoError(t, err)
	assert.Equal(t, 4, s.GrandArrayLevel())
	assert.Equal(t, 0, s.Rare[RareFruit])
	assert.Equal(t, 1, countEvs(evs, "grand_array"))

	// 5 级需九叶灵芝。
	cost5 := GrandArrayUpgradeCost(5)
	require.Equal(t, RareLingzhi, cost5.Rare)
	require.Positive(t, cost5.RareN)
	_, err = s.Apply(Action{Type: "upgrade_array"}, 0)
	require.ErrorIs(t, err, ErrCost)

	s.Rare[RareLingzhi] = cost5.RareN
	evs, err = s.Apply(Action{Type: "upgrade_array"}, 0)
	require.NoError(t, err)
	assert.Equal(t, GrandArrayMaxLevel, s.GrandArrayLevel())
	assert.Equal(t, 0, s.Rare[RareLingzhi])
	assert.Equal(t, 1, countEvs(evs, "grand_array"))

	// 满级后再升返回 ErrUnavailable；越界查询返回空花费。
	_, err = s.Apply(Action{Type: "upgrade_array"}, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, GrandArrayCost{}, GrandArrayUpgradeCost(0))
	assert.Equal(t, GrandArrayCost{}, GrandArrayUpgradeCost(GrandArrayMaxLevel+1))
}

func TestGrandArraySwitchAndCooldown(t *testing.T) {
	s := NewSect(103, 0)
	s.Buildings[BuildingHall] = GrandArrayMinHall
	s.Res = Cost{Stone: 10000, Ore: 5000, Rep: 1000}

	// 0 级时不可切换。
	_, err := s.Apply(Action{Type: "switch_array", Element: GrandArrayWood}, 100)
	require.ErrorIs(t, err, ErrUnavailable)

	// 开启大阵(默认 0 金：庚金剑阵)。
	_, err = s.Apply(Action{Type: "upgrade_array"}, 100)
	require.NoError(t, err)
	assert.Equal(t, GrandArrayMetal, s.GrandArrayElement())

	// 非法五行下标返回 ErrAction。
	_, err = s.Apply(Action{Type: "switch_array", Element: -1}, 100)
	require.ErrorIs(t, err, ErrAction)
	_, err = s.Apply(Action{Type: "switch_array", Element: Elements}, 100)
	require.ErrorIs(t, err, ErrAction)

	// 切换为同一阵势返回 ErrUnavailable。
	_, err = s.Apply(Action{Type: "switch_array", Element: GrandArrayMetal}, 100)
	require.ErrorIs(t, err, ErrUnavailable)

	// 首次切换到乙木生息阵成功，设置 1 小时冷却。
	evs, err := s.Apply(Action{Type: "switch_array", Element: GrandArrayWood}, 100)
	require.NoError(t, err)
	assert.Equal(t, GrandArrayWood, s.GrandArrayElement())
	assert.Equal(t, int64(100+GrandArraySwitchCooldown), s.GrandArray.SwitchAt)
	require.Len(t, evs, 1)
	assert.Equal(t, Ev{K: "grand_array_stance", N: GrandArrayWood}, evs[0])

	// 冷却未满不可再次切换。
	_, err = s.Apply(Action{Type: "switch_array", Element: GrandArrayWater}, 100+GrandArraySwitchCooldown-1)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, GrandArrayWood, s.GrandArrayElement())

	// 恰好到达冷却截止时间可切换。
	t2 := int64(100 + GrandArraySwitchCooldown)
	_, err = s.Apply(Action{Type: "switch_array", Element: GrandArrayWater}, t2)
	require.NoError(t, err)
	assert.Equal(t, GrandArrayWater, s.GrandArrayElement())
	assert.Equal(t, t2+GrandArraySwitchCooldown, s.GrandArray.SwitchAt)
}

func TestGrandArrayNoRetroactiveTick(t *testing.T) {
	s := NewSect(104, 0)
	s.Buildings[BuildingHall] = GrandArrayMinHall
	s.Buildings[BuildingMine] = 2
	s.Res = Cost{Stone: 50000, Ore: 20000, Rep: 5000}
	d := s.Disciples[0]
	d.Realm, d.Layer, d.Exp = 2, 1, 0

	baseCult := s.cultivateRate(d, JobCultivate)
	baseRates := s.Rates(0)

	// 2 小时后才开启 1 级并切到癸水：前 2 小时必须按无大阵的基础速度结算。
	_, err := s.Apply(Action{Type: "upgrade_array"}, 2*hour)
	require.NoError(t, err)
	assert.InDelta(t, baseCult*2, d.Exp, 1e-6, "upgrade must settle prior hours before enabling array")

	_, err = s.Apply(Action{Type: "switch_array", Element: GrandArrayWater}, 2*hour)
	require.NoError(t, err)

	// 癸水状态下修炼 2 小时后切换为戊土：这两小时享受 +6% 修炼，灵石/玄铁仍是基础速率。
	stoneBefore := s.Res.Stone
	oreBefore := s.Res.Ore
	carryStoneBefore := s.Carry.Stone
	carryOreBefore := s.Carry.Ore
	_, err = s.Apply(Action{Type: "switch_array", Element: GrandArrayEarth}, 4*hour)
	require.NoError(t, err)

	expectedExp := baseCult*2 + baseCult*1.06*2
	assert.InDelta(t, expectedExp, d.Exp, 1e-6, "water period must settle with +6% cultivation before switching to earth")
	gotStone := float64(s.Res.Stone-stoneBefore) + (s.Carry.Stone - carryStoneBefore)
	gotOre := float64(s.Res.Ore-oreBefore) + (s.Carry.Ore - carryOreBefore)
	assert.InDelta(t, baseRates.Stone*2, gotStone, 1e-6, "earth bonus must not apply retroactively to water period")
	assert.InDelta(t, baseRates.Ore*2, gotOre, 1e-6, "earth bonus must not apply retroactively to water period")

	// 戊土状态下再过 2 小时：修炼恢复基础速度，灵石与玄铁享受 +6% 产出。
	stoneBefore = s.Res.Stone
	oreBefore = s.Res.Ore
	carryStoneBefore = s.Carry.Stone
	carryOreBefore = s.Carry.Ore
	s.Tick(6 * hour)
	assert.InDelta(t, expectedExp+baseCult*2, d.Exp, 1e-6, "after switching off water, cultivation returns to base")
	gotStone = float64(s.Res.Stone-stoneBefore) + (s.Carry.Stone - carryStoneBefore)
	gotOre = float64(s.Res.Ore-oreBefore) + (s.Carry.Ore - carryOreBefore)
	assert.InDelta(t, baseRates.Stone*1.06*2, gotStone, 1e-6, "earth period yields +6% stone")
	assert.InDelta(t, baseRates.Ore*1.06*2, gotOre, 1e-6, "earth period yields +6% ore")
}

func TestGrandArrayDoesNotRetroactivelyChangeGardenAndBrew(t *testing.T) {
	for _, tc := range []struct {
		name            string
		from, to        int
		picked, harvest int
		quality, grade  int
	}{
		// 一级灵田的青草产量为 60，五级木阵下为 78。道友先摘走一成。
		{"wood_to_fire", GrandArrayWood, GrandArrayFire, 8, 70, 4, GradeLow},
		{"fire_to_wood", GrandArrayFire, GrandArrayWood, 6, 54, 19, GradeMid},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newBrewSave(t, 1)
			s, h := save.Sect, save.Hero
			s.Buildings[BuildingField] = 1
			s.GrandArray = &GrandArray{Level: 5, Element: tc.from}
			_, err := s.plant(0, "qingcao", 0)
			require.NoError(t, err)
			_, err = h.brew(s, ElixirTemper, FireSteady, 0)
			require.NoError(t, err)

			data, err := save.Encode()
			require.NoError(t, err)
			save, err = ParseSave(data)
			require.NoError(t, err)
			s, h = save.Sect, save.Hero
			_, err = s.switchArray(tc.to, hour/2)
			require.NoError(t, err)

			require.Len(t, h.Furnaces, 1)
			assert.Equal(t, tc.quality, h.QualityScoreWithSect(s, h.Furnaces[0], hour))
			s.Rng = Rng{S: 3} // 随机分 53，只有开炉时的离火阵能让总分达到中品。
			_, err = h.collect(s, 0, hour)
			require.NoError(t, err)
			assert.Equal(t, 2, h.Elixirs[ElixirTemper][tc.grade])

			picked, err := s.PickFrom(11, "道友", 0, hour+PickGrace)
			require.NoError(t, err)
			assert.Equal(t, Cost{Herb: tc.picked}, picked)
			s.Rng = Rng{S: 3} // 不触发丰收。
			before := s.Res.Herb
			_, err = s.harvest(0, hour+PickGrace)
			require.NoError(t, err)
			assert.Equal(t, tc.harvest, s.Res.Herb-before)
		})
	}
}

func TestGrandArrayStanceBonuses(t *testing.T) {
	// 0 级时无论选什么五行都没有任何加成。
	s0 := NewSect(105, 0)
	s0.GrandArray = &GrandArray{Level: 0, Element: GrandArrayFire}
	assert.Equal(t, GrandArrayBonuses{}, s0.GrandArrayBonuses())
	assert.Equal(t, 0, s0.ArrayAlchemyQuality())

	// 0 金（庚金剑阵）Lv3：战力 +15%，历练成功率 +6%。
	sMetal := NewSect(106, 0)
	sMetal.Buildings[BuildingHall] = 4
	d := sMetal.Disciples[0]
	d.Realm, d.Layer, d.Talent = 2, 5, 4
	basePower := sMetal.Power(d)
	sMetal.GrandArray = &GrandArray{Level: 3, Element: GrandArrayMetal}
	assert.Equal(t, 15, sMetal.GrandArrayBonuses().CombatPct)
	assert.Equal(t, 6, sMetal.GrandArrayBonuses().MissionPct)
	expectedPower := int(math.Round(float64(basePower) * 1.15))
	assert.Equal(t, expectedPower, sMetal.combatPower(d, 0))

	tour, err := NewTournament(7, sMetal, []int{d.Id}, 0)
	require.NoError(t, err)
	assert.Equal(t, expectedPower, tour.Fighters[0].Power)
	defenders := sMetal.ArenaDefenders([]int{d.Id})
	require.Len(t, defenders, 1)
	assert.Equal(t, expectedPower, defenders[0].Power)

	// 1 木（乙木生息阵）Lv4：灵田产灵草 +24%，手种灵田收成 +24%（不影响灵石/玄铁）。
	sWood := NewSect(107, 0)
	sWood.Buildings[BuildingHall] = 4
	sWood.Buildings[BuildingField] = 3
	sWood.Buildings[BuildingMine] = 2
	baseRates := sWood.Rates(0)
	crop, ok := CropOf("qingcao")
	require.True(t, ok)
	baseCrop := sWood.cropYieldAt(crop, 0)
	sWood.GrandArray = &GrandArray{Level: 4, Element: GrandArrayWood}
	woodRates := sWood.Rates(0)
	assert.InDelta(t, baseRates.Stone, woodRates.Stone, 1e-6)
	assert.InDelta(t, baseRates.Ore, woodRates.Ore, 1e-6)
	assert.InDelta(t, baseRates.Herb*1.24, woodRates.Herb, 1e-6)
	assert.Equal(t, baseCrop.scale(1.24), sWood.cropYieldAt(crop, 0))

	// 2 水（癸水聚灵阵）Lv5：全宗弟子修炼速度 +30%。
	sWater := NewSect(108, 0)
	sWater.Buildings[BuildingHall] = 4
	baseCult := sWater.cultivateRate(sWater.Disciples[0], JobCultivate)
	sWater.GrandArray = &GrandArray{Level: 5, Element: GrandArrayWater}
	assert.InDelta(t, baseCult*1.30, sWater.cultivateRate(sWater.Disciples[0], JobCultivate), 1e-6)

	// 3 火（离火炼丹阵）Lv5：丹室品质 +15，宗门丹房双倍出丹几率 +15%。
	sFire := NewSect(109, 0)
	sFire.Buildings[BuildingHall] = 4
	sFire.Buildings[BuildingAlchemy] = 1
	sFire.Res = Cost{Stone: 100000, Herb: 100000}
	h := &Hero{Cave: map[string]int{RoomFurnace: 1}, Mastery: map[string]int{}}
	brew := &Brew{Recipe: ElixirTemper, Fire: FireSteady, Start: 0, End: 3600}
	baseQuality := h.QualityScoreWithSect(sFire, brew, 0)
	sFire.GrandArray = &GrandArray{Level: 5, Element: GrandArrayFire}
	assert.Equal(t, 15, sFire.ArrayAlchemyQuality())
	_, err = h.brew(sFire, ElixirTemper, FireSteady, 0)
	require.NoError(t, err)
	assert.Equal(t, baseQuality+15, h.QualityScoreWithSect(sFire, h.Furnaces[0], 0))

	// 对比相同随机种子下大量炼丹的双倍出丹数量：火阵 Lv5 (+15%) 应显著多于 0 级。
	noFire := NewSect(2025, 0)
	withFire := NewSect(2025, 0)
	withFire.GrandArray = &GrandArray{Level: 5, Element: GrandArrayFire}
	for _, sec := range []*Sect{noFire, withFire} {
		sec.Buildings[BuildingHall] = 4
		sec.Buildings[BuildingAlchemy] = 1
		sec.Res = Cost{Stone: 100000, Herb: 100000}
		for range 30 {
			_, err := sec.Apply(Action{Type: "craft", Pill: PillHeal, Count: MaxCraft}, 0)
			require.NoError(t, err)
		}
	}
	assert.Greater(t, withFire.Pills[PillHeal], noFire.Pills[PillHeal], "fire array must boost double-pill procs")

	// 4 土（戊土厚德阵）Lv5：灵石/玄铁建筑产出 +30%，下院产出 +20%（不影响本宗灵田建筑）。
	sEarth := NewSect(110, 0)
	sEarth.Buildings[BuildingHall] = 4
	sEarth.Buildings[BuildingField] = 2
	sEarth.Buildings[BuildingMine] = 2
	sEarth.Outposts = []Outpost{{Region: 1, Level: 1, Created: 0}}
	sEarth.Disciples[0].Realm = 2
	sEarth.Disciples[0].Outpost = 1
	baseOutpost := sEarth.outpostRate(1, 0)
	baseAll := sEarth.Rates(0)
	baseBuildStone := baseAll.Stone - baseOutpost.Stone
	baseBuildHerb := baseAll.Herb - baseOutpost.Herb
	baseBuildOre := baseAll.Ore - baseOutpost.Ore

	sEarth.GrandArray = &GrandArray{Level: 5, Element: GrandArrayEarth}
	earthOutpost := sEarth.outpostRate(1, 0)
	earthAll := sEarth.Rates(0)
	assert.InDelta(t, baseOutpost.Stone*1.20, earthOutpost.Stone, 1e-6)
	assert.InDelta(t, baseOutpost.Herb*1.20, earthOutpost.Herb, 1e-6)
	assert.InDelta(t, baseOutpost.Ore*1.20, earthOutpost.Ore, 1e-6)
	assert.InDelta(t, baseBuildStone*1.30+earthOutpost.Stone, earthAll.Stone, 1e-6)
	assert.InDelta(t, baseBuildHerb+earthOutpost.Herb, earthAll.Herb, 1e-6)
	assert.InDelta(t, baseBuildOre*1.30+earthOutpost.Ore, earthAll.Ore, 1e-6)
}

func TestGrandArrayViewAndRules(t *testing.T) {
	s := NewSect(111, 0)
	v0 := s.View(0).GrandArray
	assert.Equal(t, 0, v0.Level)
	assert.False(t, v0.Unlocked)
	require.NotNil(t, v0.NextCost)
	assert.Equal(t, GrandArrayUpgradeCost(1), *v0.NextCost)
	require.NotNil(t, v0.NextBonus)
	assert.Equal(t, 5, v0.NextBonus.CombatPct)

	s.Buildings[BuildingHall] = GrandArrayMinHall
	s.GrandArray = &GrandArray{Level: GrandArrayMaxLevel, Element: GrandArrayFire, SwitchAt: 5000}
	vMax := s.View(1000).GrandArray
	assert.True(t, vMax.Unlocked)
	assert.Equal(t, GrandArrayMaxLevel, vMax.Level)
	assert.Equal(t, GrandArrayFire, vMax.Element)
	assert.Equal(t, int64(5000), vMax.SwitchAt)
	assert.Equal(t, 15, vMax.Bonus.DoublePillPct)
	assert.Equal(t, 15, vMax.Bonus.AlchemyScore)
	assert.Nil(t, vMax.NextCost)
	assert.Nil(t, vMax.NextBonus)

	rules := GrandArrayRulesOf()
	assert.Equal(t, GrandArrayMinHall, rules.MinHall)
	assert.Equal(t, GrandArrayMaxLevel, rules.MaxLevel)
	assert.Equal(t, int64(GrandArraySwitchCooldown), rules.SwitchCooldown)
	assert.Len(t, rules.Costs, GrandArrayMaxLevel)
	assert.Len(t, rules.Stances, Elements)
}

func TestGrandArraySwitchClockBoundaries(t *testing.T) {
	for _, now := range []int64{99, math.MaxInt64} {
		s := NewSect(41, 100)
		s.Buildings[BuildingHall] = 3
		s.GrandArray = &GrandArray{Level: 1}
		before := auditSnapshot(t, s)
		_, err := s.Apply(Action{Type: "switch_array", Element: GrandArrayWood}, now)
		require.Error(t, err)
		assert.Equal(t, before, auditSnapshot(t, s))
	}
}
