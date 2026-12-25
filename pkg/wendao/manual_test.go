package wendao

import (
	"math"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestManualAuthorAndValidation(t *testing.T) {
	// 未开宗储物处不可编纂秘卷。
	storehouse := NewStorehouse(301, 0)
	_, err := storehouse.Apply(Action{Type: "author_manual", Name: "青莲剑诀", Item: ManualSchoolSword}, 0)
	require.ErrorIs(t, err, ErrUnavailable)

	// 主殿不足 4 级不可编纂。
	s := NewSect(302, 0)
	s.Buildings[BuildingHall] = ManualMinHall - 1
	s.Res = Cost{Stone: 99999, Herb: 99999, Ore: 99999, Rep: 99999}
	_, err = s.Apply(Action{Type: "author_manual", Name: "青莲剑诀", Item: ManualSchoolSword}, 0)
	require.ErrorIs(t, err, ErrUnavailable)

	// 主殿 4 级时校验流派与名称规则。
	s.Buildings[BuildingHall] = ManualMinHall
	invalidCases := []struct {
		desc   string
		name   string
		school string
	}{
		{desc: "invalid school", name: "青莲剑诀", school: "thunder"},
		{desc: "empty name", name: "", school: ManualSchoolSword},
		{desc: "spaces only", name: "   ", school: ManualSchoolSword},
		{desc: "over 10 runes", name: "太上玄清九霄青莲剑诀录", school: ManualSchoolSword},
		{desc: "control char", name: "青莲\n剑诀", school: ManualSchoolSword},
	}
	for _, tc := range invalidCases {
		_, err = s.Apply(Action{Type: "author_manual", Name: tc.name, Item: tc.school}, 0)
		require.ErrorIs(t, err, ErrAction, tc.desc)
	}

	// 资源不足时报错且不扣除任何资源。
	s.Res = Cost{Stone: 500, Ore: 200, Rep: 80}
	_, err = s.Apply(Action{Type: "author_manual", Name: "青莲剑诀", Item: ManualSchoolSword}, 0)
	require.ErrorIs(t, err, ErrCost)
	assert.Equal(t, Cost{Stone: 500, Ore: 200, Rep: 80}, s.Res)
	assert.Equal(t, 0, s.ManualCount())

	// 资源充足：成功编纂 10 字满长秘卷，验证扣费、事件与大事记。
	s.Res = Cost{Stone: 5000, Ore: 2000, Rep: 1000}
	authorCost := ManualAuthorCost()
	before := s.Res
	evs, err := s.Apply(Action{Type: "author_manual", Name: "  太上玄清九霄青莲剑诀  ", Item: ManualSchoolSword}, 0)
	require.NoError(t, err)
	require.Equal(t, 1, s.ManualCount())
	assert.Equal(t, "太上玄清九霄青莲剑诀", s.Manuals[0].Name)
	assert.Equal(t, ManualSchoolSword, s.Manuals[0].School)
	assert.Equal(t, 1, s.Manuals[0].Level)
	assert.Equal(t, before.Stone-authorCost.Stone, s.Res.Stone)
	assert.Equal(t, before.Ore-authorCost.Ore, s.Res.Ore)
	assert.Equal(t, before.Rep-authorCost.Rep, s.Res.Rep)
	assert.Contains(t, evs, Ev{K: "manual_author", S: ManualSchoolSword, N: 1})
	require.NotEmpty(t, s.Log)
	assert.Equal(t, "manual_author", s.Log[len(s.Log)-1].K)

	// 同流派不可重复编纂。
	_, err = s.Apply(Action{Type: "author_manual", Name: "紫霞剑经", Item: ManualSchoolSword}, 0)
	require.ErrorIs(t, err, ErrUnavailable)

	// 编纂第 2、第 3 部不同流派秘卷成功，第 4 部触发上限拦截。
	_, err = s.Apply(Action{Type: "author_manual", Name: "九转丹经", Item: ManualSchoolAlchemy}, 0)
	require.NoError(t, err)
	_, err = s.Apply(Action{Type: "author_manual", Name: "玄冥灵诀", Item: ManualSchoolSpirit}, 0)
	require.NoError(t, err)
	assert.Equal(t, MaxSectManuals, s.ManualCount())

	_, err = s.Apply(Action{Type: "author_manual", Name: "金刚宝体", Item: ManualSchoolBody}, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, MaxSectManuals, s.ManualCount())
}

func TestManualNameValidationAndInvisibleChars(t *testing.T) {
	s := NewSect(311, 0)
	s.Buildings[BuildingHall] = ManualMinHall
	before := Cost{Stone: 5000, Ore: 2000, Rep: 1000}
	s.Res = before
	full := strings.Repeat("𠮷", 10)
	for _, name := range []string{
		"\u200b", " \u200d\u0301\ufe0f ", "\u0301", "\u3164",
		"\t剑诀", "剑\u202e诀", "剑\u2066诀", "\u200e剑诀", "剑诀\u200f",
		"剑\xff诀", "剑\ufffd诀", full + "𠮷",
	} {
		_, err := s.Apply(Action{Type: "author_manual", Name: name, Item: ManualSchoolSword}, 0)
		require.ErrorIs(t, err, ErrAction, "name %q", name)
		assert.Equal(t, before, s.Res)
		assert.Empty(t, s.Manuals)
	}
	_, err := s.Apply(Action{Type: "author_manual", Name: " " + full + " ", Item: ManualSchoolSword}, 0)
	require.NoError(t, err)
	require.Len(t, s.Manuals, 1)
	assert.Equal(t, full, s.Manuals[0].Name)
}

func TestManualUpgradeAndRareCosts(t *testing.T) {
	s := NewSect(303, 0)
	s.Buildings[BuildingHall] = ManualMinHall
	s.Res = Cost{Stone: 50000, Ore: 20000, Rep: 5000}

	_, err := s.Apply(Action{Type: "author_manual", Name: "天罡阵图", Item: ManualSchoolArray}, 0)
	require.NoError(t, err)
	id := s.Manuals[0].Id

	// 非法/不存在编号返回 ErrAction。
	_, err = s.Apply(Action{Type: "upgrade_manual", Id: 0, ExpectedLevel: 1}, 0)
	require.ErrorIs(t, err, ErrAction)
	_, err = s.Apply(Action{Type: "upgrade_manual", Id: id + 99, ExpectedLevel: 1}, 0)
	require.ErrorIs(t, err, ErrAction)

	before := s.Res
	for _, level := range []int{-1, 0, 2, MaxManualLevel, math.MaxInt} {
		_, err = s.Apply(Action{Type: "upgrade_manual", Id: id, ExpectedLevel: level}, 0)
		require.ErrorIs(t, err, ErrStaleState, "expected_level %d", level)
		assert.Equal(t, before, s.Res)
		assert.Equal(t, 1, s.Manuals[0].Level)
	}

	// 升至 2、3 级仅消耗灵石/玄铁/声望且花费递增。
	prevStone := ManualAuthorCost().Stone
	for target := 2; target <= 3; target++ {
		cost := ManualUpgradeCost(target)
		assert.Greater(t, cost.Stone, prevStone)
		prevStone = cost.Stone
		before := s.Res
		evs, err := s.Apply(Action{Type: "upgrade_manual", Id: id, ExpectedLevel: target - 1}, 0)
		require.NoError(t, err)
		assert.Equal(t, target, s.Manuals[0].Level)
		assert.Equal(t, before.Stone-cost.Stone, s.Res.Stone)
		assert.Equal(t, before.Ore-cost.Ore, s.Res.Ore)
		assert.Equal(t, before.Rep-cost.Rep, s.Res.Rep)
		assert.Contains(t, evs, Ev{K: "manual_upgrade", S: ManualSchoolArray, N: target})
	}

	// 4 级需朱果，缺少灵药时不扣资源。
	cost4 := ManualUpgradeCost(4)
	require.Equal(t, RareFruit, cost4.Rare)
	require.Positive(t, cost4.RareN)
	before4 := s.Res
	_, err = s.Apply(Action{Type: "upgrade_manual", Id: id, ExpectedLevel: 2}, 0)
	require.ErrorIs(t, err, ErrStaleState, "重数过期时优先提示刷新，即使下一档的朱果不足")
	_, err = s.Apply(Action{Type: "upgrade_manual", Id: id, ExpectedLevel: 3}, 0)
	require.ErrorIs(t, err, ErrCost)
	assert.Equal(t, before4, s.Res)
	assert.Equal(t, 3, s.Manuals[0].Level)

	s.Rare[RareFruit] = cost4.RareN
	evs, err := s.Apply(Action{Type: "upgrade_manual", Id: id, ExpectedLevel: 3}, 0)
	require.NoError(t, err)
	assert.Equal(t, 4, s.Manuals[0].Level)
	assert.Equal(t, 0, s.Rare[RareFruit])
	assert.Contains(t, evs, Ev{K: "manual_upgrade", S: ManualSchoolArray, N: 4})

	// 5 级需九叶灵芝。
	cost5 := ManualUpgradeCost(5)
	require.Equal(t, RareLingzhi, cost5.Rare)
	require.Positive(t, cost5.RareN)
	_, err = s.Apply(Action{Type: "upgrade_manual", Id: id, ExpectedLevel: 4}, 0)
	require.ErrorIs(t, err, ErrCost)

	s.Rare[RareLingzhi] = cost5.RareN
	evs, err = s.Apply(Action{Type: "upgrade_manual", Id: id, ExpectedLevel: 4}, 0)
	require.NoError(t, err)
	assert.Equal(t, MaxManualLevel, s.Manuals[0].Level)
	assert.Equal(t, 0, s.Rare[RareLingzhi])
	assert.Contains(t, evs, Ev{K: "manual_upgrade", S: ManualSchoolArray, N: 5})

	// 另一页仍按 4 重研习时，即使已经满级也提示刷新。
	_, err = s.Apply(Action{Type: "upgrade_manual", Id: id, ExpectedLevel: 4}, 0)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, ManualCost{}, ManualUpgradeCost(1))
	assert.Equal(t, ManualCost{}, ManualUpgradeCost(MaxManualLevel+1))
}

func TestManualNoRetroactiveTick(t *testing.T) {
	s := NewSect(304, 0)
	s.Buildings[BuildingHall] = ManualMinHall
	s.Buildings[BuildingMine] = 2
	s.Res = Cost{Stone: 50000, Ore: 20000, Rep: 5000}
	d := s.Disciples[0]
	d.Realm, d.Layer, d.Exp = 2, 1, 0

	baseCult := s.cultivateRate(d, JobCultivate)
	baseRates := s.Rates(0)

	// 2 小时后才编纂 1 级灵道秘卷：前 2 小时按基础速度结算，绝不倒推。
	_, err := s.Apply(Action{Type: "author_manual", Name: "太清吐纳录", Item: ManualSchoolSpirit}, 2*hour)
	require.NoError(t, err)
	assert.InDelta(t, baseCult*2, d.Exp, 1e-6)

	// 再过 2 小时后编纂 1 级阵道秘卷：这两小时修炼享受 +5%，产出仍是基础速率。
	stoneBefore, herbBefore, oreBefore := s.Res.Stone, s.Res.Herb, s.Res.Ore
	cStone, cHerb, cOre := s.Carry.Stone, s.Carry.Herb, s.Carry.Ore
	_, err = s.Apply(Action{Type: "author_manual", Name: "周天聚灵阵", Item: ManualSchoolArray}, 4*hour)
	require.NoError(t, err)
	assert.InDelta(t, baseCult*2+baseCult*1.05*2, d.Exp, 1e-6)
	authorCost := ManualAuthorCost()
	gotStone := float64(s.Res.Stone+authorCost.Stone-stoneBefore) + (s.Carry.Stone - cStone)
	gotHerb := float64(s.Res.Herb-herbBefore) + (s.Carry.Herb - cHerb)
	gotOre := float64(s.Res.Ore+authorCost.Ore-oreBefore) + (s.Carry.Ore - cOre)
	assert.InDelta(t, baseRates.Stone*2, gotStone, 1e-6)
	assert.InDelta(t, baseRates.Herb*2, gotHerb, 1e-6)
	assert.InDelta(t, baseRates.Ore*2, gotOre, 1e-6)

	// 编纂阵道秘卷后再过 2 小时：灵石/灵草/玄铁全建筑产出享受 +4%。
	stoneBefore, herbBefore, oreBefore = s.Res.Stone, s.Res.Herb, s.Res.Ore
	cStone, cHerb, cOre = s.Carry.Stone, s.Carry.Herb, s.Carry.Ore
	s.Tick(6 * hour)
	gotStone = float64(s.Res.Stone-stoneBefore) + (s.Carry.Stone - cStone)
	gotHerb = float64(s.Res.Herb-herbBefore) + (s.Carry.Herb - cHerb)
	gotOre = float64(s.Res.Ore-oreBefore) + (s.Carry.Ore - cOre)
	assert.InDelta(t, baseRates.Stone*1.04*2, gotStone, 1e-6)
	assert.InDelta(t, baseRates.Herb*1.04*2, gotHerb, 1e-6)
	assert.InDelta(t, baseRates.Ore*1.04*2, gotOre, 1e-6)
}

func TestManualSchoolBonuses(t *testing.T) {
	// 1. 剑道秘卷 Lv5：大比/论剑/远征弟子战力 +20%。
	sSword := NewSect(305, 0)
	sSword.Buildings[BuildingHall] = ManualMinHall
	d := sSword.Disciples[0]
	d.Realm, d.Layer, d.Talent = 2, 5, 4
	basePower := sSword.Power(d)
	sSword.Manuals = []*SectManual{{Id: 1, Name: "青莲剑诀", School: ManualSchoolSword, Level: 5}}
	assert.Equal(t, 20, sSword.ManualBonuses().CombatPct)
	expectedPower := int(math.Round(float64(basePower) * 1.20))
	assert.Equal(t, expectedPower, sSword.combatPower(d, 0))

	tour, err := NewTournament(11, sSword, []int{d.Id}, 0)
	require.NoError(t, err)
	assert.Equal(t, expectedPower, tour.Fighters[0].Power)
	defenders := sSword.ArenaDefenders([]int{d.Id})
	require.Len(t, defenders, 1)
	assert.Equal(t, expectedPower, defenders[0].Power)
	expPower, _, _ := sSword.expeditionTeamStats([]int{d.Id}, 0)
	assert.Equal(t, expectedPower, expPower)

	// 2. 丹道秘卷 Lv5：双倍出丹 +15%，洞府丹室品质 +10。
	withAlch := NewSect(2026, 0)
	withAlch.Buildings[BuildingHall] = ManualMinHall
	withAlch.Manuals = []*SectManual{{Id: 1, Name: "太清丹经", School: ManualSchoolAlchemy, Level: 5}}
	assert.Equal(t, 15, withAlch.ManualBonuses().DoublePillPct)
	assert.Equal(t, 10, withAlch.ManualAlchemyQuality())

	// 3. 体道秘卷 Lv5：历练成功率 +15%，受伤时长 -40%（突破失败与历练失败均生效）。
	sBody := NewSect(306, 0)
	sBody.Buildings[BuildingHall] = ManualMinHall
	sBody.Manuals = []*SectManual{{Id: 1, Name: "金刚宝体", School: ManualSchoolBody, Level: 5}}
	assert.Equal(t, 15, sBody.ManualBonuses().MissionPct)
	assert.Equal(t, 40, sBody.ManualBonuses().InjuryReducePct)
	assert.Equal(t, int64(breakInjury)*60/100, sBody.injuryDuration(breakInjury))
	assert.Equal(t, int64(missionInjury)*60/100, sBody.injuryDuration(missionInjury))

	// 突破失败扣伤验证：找一个必定失败的种子，确认 Injured 缩短 40%。
	sBreak := NewSect(307, 0)
	sBreak.Buildings[BuildingHall] = ManualMinHall
	sBreak.Manuals = []*SectManual{{Id: 1, Name: "金刚宝体", School: ManualSchoolBody, Level: 5}}
	bd := sBreak.Disciples[0]
	bd.Realm, bd.Layer, bd.Talent = 4, MaxLayer, 1 // 低成功率，便于命中失败
	bd.Exp = ExpNeed(bd.Realm, bd.Layer)
	var failNow int64 = 1000
	failed := false
	for seed := uint64(1); seed <= 200; seed++ {
		sBreak.Rng = Rng{S: seed}
		bd.Realm, bd.Layer, bd.Injured = 4, MaxLayer, 0
		bd.Exp = ExpNeed(bd.Realm, bd.Layer)
		evs, err := sBreak.breakthrough(bd.Id, false, failNow)
		require.NoError(t, err)
		if countEvs(evs, "break_fail") > 0 {
			assert.Equal(t, failNow+int64(breakInjury)*60/100, bd.Injured)
			failed = true
			break
		}
	}
	require.True(t, failed, "expected at least one breakthrough failure seed")

	// 4. 灵道秘卷 Lv5：全宗弟子修炼速度 +25%。
	sSpirit := NewSect(308, 0)
	sSpirit.Buildings[BuildingHall] = ManualMinHall
	baseCult := sSpirit.cultivateRate(sSpirit.Disciples[0], JobCultivate)
	sSpirit.Manuals = []*SectManual{{Id: 1, Name: "星辰灵诀", School: ManualSchoolSpirit, Level: 5}}
	assert.InDelta(t, baseCult*1.25, sSpirit.cultivateRate(sSpirit.Disciples[0], JobCultivate), 1e-6)

	// 5. 阵道秘卷 Lv5：全建筑灵石/灵草/玄铁产出 +20%（不叠加到下院产出）。
	sArr := NewSect(309, 0)
	sArr.Buildings[BuildingHall] = ManualMinHall
	sArr.Buildings[BuildingField] = 3
	sArr.Buildings[BuildingMine] = 2
	sArr.Outposts = []Outpost{{Region: 1, Level: 1, Created: 0}}
	sArr.Disciples[0].Realm = 2
	sArr.Disciples[0].Outpost = 1
	outpost := sArr.outpostRate(1, 0)
	baseAll := sArr.Rates(0)
	baseBuildStone := baseAll.Stone - outpost.Stone
	baseBuildHerb := baseAll.Herb - outpost.Herb
	baseBuildOre := baseAll.Ore - outpost.Ore

	sArr.Manuals = []*SectManual{{Id: 1, Name: "混元大阵录", School: ManualSchoolArray, Level: 5}}
	arrAll := sArr.Rates(0)
	assert.InDelta(t, baseBuildStone*1.20+outpost.Stone, arrAll.Stone, 1e-6)
	assert.InDelta(t, baseBuildHerb*1.20+outpost.Herb, arrAll.Herb, 1e-6)
	assert.InDelta(t, baseBuildOre*1.20+outpost.Ore, arrAll.Ore, 1e-6)
}

func TestManualMissionBonusesLockedAtDispatch(t *testing.T) {
	// 巡山基础成功率 70%，体道每重加 3%。用相同的 71 点判定区分出发时有无秘卷，
	// 再用 74 点验证归来后研习至二重不会改变失败结果与受伤时长。
	for _, tc := range []struct {
		name    string
		learned bool
		seed    uint64
		claim   string
		outcome int
		exp     float64
		injury  int64
	}{
		{"author_after_return", false, 36, "claim", 0, 26.5, 7200},
		{"learned_before_dispatch", true, 36, "claim", 1, 27.825, 0},
		{"upgrade_after_return", true, 27, "claim_all", 0, 27.825, 6624},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := NewSect(305, 0)
			s.Buildings[BuildingHall] = 4
			s.Res = Cost{Stone: 10000, Ore: 5000, Rep: 1000}
			d := s.Disciples[0]
			d.Trait, d.Realm, d.Layer, d.Talent = TraitSteady, 0, 1, 3
			if tc.learned {
				s.Manuals = []*SectManual{{Id: 3, School: ManualSchoolSpirit, Level: 1}, {Id: 4, School: ManualSchoolBody, Level: 1}}
				s.NextId = 5
			}
			_, err := s.Apply(Action{Type: "dispatch", Mission: "patrol", Team: []int{d.Id}}, 0)
			require.NoError(t, err)
			require.Len(t, s.Missions, 1)
			m := s.Missions[0]
			now := m.End + 1
			if tc.learned {
				for _, manual := range s.Manuals {
					_, err = s.Apply(Action{Type: "upgrade_manual", Id: manual.Id, ExpectedLevel: 1}, now)
					require.NoError(t, err)
				}
			} else {
				for _, school := range []string{ManualSchoolSpirit, ManualSchoolBody} {
					_, err = s.Apply(Action{Type: "author_manual", Name: school, Item: school}, now)
					require.NoError(t, err)
				}
			}
			s.Rng = Rng{S: tc.seed}
			evs, err := s.Apply(Action{Type: tc.claim, Id: m.Id}, now)
			require.NoError(t, err)
			assert.Contains(t, evs, Ev{K: "mission", S: "patrol", N: tc.outcome})
			assert.InDelta(t, tc.exp, d.Exp, 1e-9)
			assert.Equal(t, tc.injury, max(d.Injured-now, 0))
		})
	}
}

func TestManualDoublePillThresholds(t *testing.T) {
	// 一级丹房 4%，五重丹道再加 15%，二级离火阵再加 6%。随机数须严格小于阈值。
	for _, tc := range []struct {
		name          string
		manual, array bool
		seed          uint64
		roll, made    int
	}{
		{"base_last_double", false, false, 56, 3, 2},
		{"base_first_single", false, false, 277, 4, 1},
		{"manual_last_double", true, false, 5, 18, 2},
		{"manual_first_single", true, false, 119, 19, 1},
		{"stacked_last_double", true, true, 100, 24, 2},
		{"stacked_first_single", true, true, 136, 25, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := NewSect(2026, 0)
			s.Buildings[BuildingHall] = ManualMinHall
			s.Buildings[BuildingAlchemy] = 1
			s.Res = Cost{Stone: 1000, Herb: 1000}
			if tc.manual {
				s.Manuals = []*SectManual{{Id: 1, Name: "太清丹经", School: ManualSchoolAlchemy, Level: 5}}
			}
			if tc.array {
				s.GrandArray = &GrandArray{Level: 2, Element: GrandArrayFire}
			}
			s.Rng = Rng{S: tc.seed}
			probe := s.Rng
			require.Equal(t, tc.roll, probe.Intn(100))
			before := s.Pills[PillHeal]
			_, err := s.Apply(Action{Type: "craft", Pill: PillHeal, Count: 1}, 0)
			require.NoError(t, err)
			assert.Equal(t, tc.made, s.Pills[PillHeal]-before)
		})
	}
}

func TestManualElixirQualityPreview(t *testing.T) {
	const day = "2024-01-01"
	for _, tc := range []struct {
		name   string
		manual bool
		score  int
		seed   uint64
		grade  int
	}{
		{"base_roll_96", false, 4, 28, GradeMid},
		{"manual_roll_95", true, 14, 13, GradeMid},
		{"manual_roll_96", true, 14, 28, GradeHigh},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newBrewSave(t, 1)
			s, h := save.Sect, save.Hero
			s.Buildings[BuildingHall] = ManualMinHall
			if tc.manual {
				s.Manuals = []*SectManual{{Id: 1, Name: "太清丹经", School: ManualSchoolAlchemy, Level: 5}}
			}
			assert.Equal(t, tc.score, h.View(s, 0, day).FurnaceBaseScore)
			_, err := save.HeroApply(HeroAction{Type: "brew", Item: ElixirTemper, Fire: FireSteady}, 0, day, 0)
			require.NoError(t, err)
			view := h.View(s, hour, day)
			require.Len(t, view.Furnaces, 1)
			assert.Equal(t, tc.score, view.Furnaces[0].Score)
			s.Rng = Rng{S: tc.seed}
			_, err = save.HeroApply(HeroAction{Type: "collect", Index: 0}, hour, day, 0)
			require.NoError(t, err)
			assert.Equal(t, 2, h.Elixirs[ElixirTemper][tc.grade])
		})
	}
}

func TestManualElixirBonusesLockedAtBrew(t *testing.T) {
	const day = "2024-01-01"
	// 中品门槛是 70。两炉按开炉时的秘卷均得 69 分，若回读实时秘卷就会变成中品。
	for _, tc := range []struct {
		action  string
		learned bool
		score   int
		seed    uint64
	}{
		{"collect", false, 4, 1},     // 随机分 65
		{"collect_all", true, 6, 73}, // 随机分 63
	} {
		t.Run(tc.action, func(t *testing.T) {
			save := newBrewSave(t, 1)
			s, h := save.Sect, save.Hero
			s.Buildings[BuildingHall], s.Res.Rep = 4, 1000
			author := Action{Type: "author_manual", Name: "太清丹经", Item: ManualSchoolAlchemy}
			if tc.learned {
				_, err := s.Apply(author, 0)
				require.NoError(t, err)
			}
			_, err := save.HeroApply(HeroAction{Type: "brew", Item: ElixirTemper, Fire: FireSteady}, 0, day, 0)
			require.NoError(t, err)
			now := h.Furnaces[0].End + 1
			if tc.learned {
				_, err = s.Apply(Action{Type: "upgrade_manual", Id: s.Manuals[0].Id, ExpectedLevel: 1}, now)
			} else {
				_, err = s.Apply(author, now)
			}
			require.NoError(t, err)
			view := h.View(s, now, day)
			require.Len(t, view.Furnaces, 1)
			assert.Equal(t, tc.score, view.Furnaces[0].Score)
			assert.Equal(t, tc.score+2, view.FurnaceBaseScore)
			s.Rng = Rng{S: tc.seed}
			_, err = save.HeroApply(HeroAction{Type: tc.action}, now, day, 0)
			require.NoError(t, err)
			assert.Equal(t, [3]int{2, 0, 0}, h.Elixirs[ElixirTemper])
		})
	}
}

func TestElixirPreviewKeepsArrayAtBrewTime(t *testing.T) {
	save := newBrewSave(t, 1)
	s, h := save.Sect, save.Hero
	s.Buildings[BuildingHall] = ManualMinHall
	s.GrandArray = &GrandArray{Level: 2, Element: GrandArrayFire}
	_, err := h.brew(s, ElixirTemper, FireSteady, 0)
	require.NoError(t, err)
	// 开炉后研习丹道，只有新炉预览增加 10 分。
	s.Manuals = []*SectManual{{Id: 1, Name: "太清丹经", School: ManualSchoolAlchemy, Level: 5}}
	v := h.View(s, hour, "2024-01-01")
	require.Len(t, v.Furnaces, 1)
	assert.Equal(t, 10, v.Furnaces[0].Score)
	assert.Equal(t, 20, v.FurnaceBaseScore)

	// 切阵只影响新炉，次日地火丹旺的 12 分则两者都生效。
	_, err = s.switchArray(GrandArrayWood, hour)
	require.NoError(t, err)
	v = h.View(s, hour, "2024-01-02")
	require.Len(t, v.Furnaces, 1)
	assert.Equal(t, 22, v.Furnaces[0].Score)
	assert.Equal(t, 26, v.FurnaceBaseScore)
}

func TestManualHallGateAndSharedIDOverflow(t *testing.T) {
	s := NewSect(312, 0)
	s.Res = Cost{Stone: 5000, Ore: 2000, Rep: 1000}
	manual := SectManual{Id: 42, Name: "太清丹经", School: ManualSchoolAlchemy, Level: 2}
	s.Manuals = []*SectManual{&manual}
	s.NextId = 1
	for _, hall := range []int{0, 1, 3} {
		s.Buildings[BuildingHall] = hall
		raw, err := (&Save{Sect: s}).Encode()
		require.NoError(t, err)
		s, err = ParseSect(raw)
		require.NoError(t, err)
		require.Equal(t, []*SectManual{&manual}, s.Manuals)
		assert.Equal(t, 43, s.NextId)
		assert.Zero(t, s.ManualCount())
		assert.Zero(t, s.ManualAlchemyQuality())
		view := s.View(0)
		assert.Equal(t, []ManualView{}, view.Manuals)
		assert.Equal(t, ManualBonuses{}, view.ManualBonuses)
		_, err = s.Apply(Action{Type: "upgrade_manual", Id: 42, ExpectedLevel: 2}, 0)
		require.ErrorIs(t, err, ErrUnavailable)
	}
	s.Buildings[BuildingHall] = 4
	assert.Equal(t, 1, s.ManualCount())
	assert.Equal(t, 4, s.ManualAlchemyQuality())
	view := s.View(0)
	require.Len(t, view.Manuals, 1)
	assert.Equal(t, manual.Id, view.Manuals[0].Id)
	assert.Equal(t, ManualBonuses{DoublePillPct: 6, AlchemyScore: 4}, view.ManualBonuses)

	// 弟子和秘卷从恢复后的共用编号依次分配。
	_, err := s.Apply(Action{Type: "recruit", Index: 0}, 0)
	require.NoError(t, err)
	assert.Equal(t, 43, s.Disciples[len(s.Disciples)-1].Id)
	_, err = s.Apply(Action{Type: "author_manual", Name: "剑诀", Item: ManualSchoolSword}, 0)
	require.NoError(t, err)
	assert.Equal(t, 44, s.Manuals[1].Id)

	s.NextId = math.MaxInt
	before := s.Res
	_, err = s.Apply(Action{Type: "author_manual", Name: "灵诀", Item: ManualSchoolSpirit}, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, before, s.Res)
	assert.Equal(t, math.MaxInt, s.NextId)
	assert.Len(t, s.Manuals, 2)

	// 编号空间不足以补发重复编号，或最大编号本身无法递增时，拒绝读入异常存档。
	s.Manuals[1].Id = manual.Id
	require.Error(t, s.normalize())
	s.NextId, s.Manuals[1].Id = 1, math.MaxInt
	require.Error(t, s.normalize())
}

func TestManualViewRulesAndNormalize(t *testing.T) {
	s := NewSect(310, 0)
	s.Buildings[BuildingHall] = ManualMinHall
	v0 := s.View(0)
	assert.NotNil(t, v0.Manuals)
	assert.Empty(t, v0.Manuals)
	assert.Equal(t, ManualBonuses{}, v0.ManualBonuses)

	// normalize 过滤非法/重复流派、截断超过上限的条数、修正越界等级。
	s.Manuals = []*SectManual{
		{Id: 10, Name: "剑经", School: ManualSchoolSword, Level: 99, Author: "宗主"},
		{Id: 11, Name: "重复剑经", School: ManualSchoolSword, Level: 2},
		{Id: 12, Name: "非法流派", School: "bad", Level: 2},
		{Id: 0, Name: "丹经", School: ManualSchoolAlchemy, Level: 0},
		{Id: 14, Name: "灵诀", School: ManualSchoolSpirit, Level: 3},
		{Id: 15, Name: "超出上限", School: ManualSchoolArray, Level: 2},
	}
	require.NoError(t, s.normalize())
	require.Len(t, s.Manuals, MaxSectManuals)
	assert.Equal(t, MaxManualLevel, s.Manuals[0].Level)
	assert.Equal(t, 1, s.Manuals[1].Level)
	assert.Equal(t, 15, s.Manuals[1].Id)
	assert.Equal(t, 16, s.NextId)
	assert.Equal(t, ManualSchoolSpirit, s.Manuals[2].School)

	v := s.View(0)
	require.Len(t, v.Manuals, MaxSectManuals)
	assert.Nil(t, v.Manuals[0].NextCost, "max level manual has no next cost")
	assert.Equal(t, "宗主", v.Manuals[0].Author)
	require.NotNil(t, v.Manuals[1].NextCost)
	assert.Equal(t, ManualUpgradeCost(2), *v.Manuals[1].NextCost)
	assert.Equal(t, ManualBonuses{
		CombatPct:     20,
		DoublePillPct: 3,
		AlchemyScore:  2,
		CultivatePct:  15,
	}, v.ManualBonuses)

	rules := ManualRulesOf()
	assert.Equal(t, ManualMinHall, rules.MinHall)
	assert.Equal(t, MaxSectManuals, rules.MaxManuals)
	assert.Equal(t, MaxManualLevel, rules.MaxLevel)
	assert.Equal(t, MaxManualNameRunes, rules.MaxNameRunes)
	assert.Equal(t, ManualAuthorCost(), rules.AuthorCost)
	assert.Len(t, rules.UpgradeCosts, MaxManualLevel-1)
	assert.Len(t, rules.Schools, len(ManualSchools))
}
