package wendao

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newBrewSave(t *testing.T, furnace int) *Save {
	t.Helper()
	save := newHeroSave(t, dungeon.ClassWarrior)
	save.Hero.Realm = MaxRealm
	save.Hero.Cave[RoomFurnace] = furnace
	save.Sect.Res = Cost{Stone: 1000000, Herb: 1000000, Ore: 1000000}
	return save
}

func brewAct(t *testing.T, save *Save, a HeroAction, now int64) []Ev {
	t.Helper()
	evs, err := save.HeroApply(a, now, "d1", 0)
	require.NoError(t, err)
	return evs
}

// 开炉要丹室够级、有空丹炉、材料够；火候决定出炉时间，没到时间收不了。
func TestBrewNeedsFurnaceAndTime(t *testing.T) {
	save := newBrewSave(t, 0)
	h := save.Hero
	_, err := save.HeroApply(HeroAction{Type: "brew", Item: ElixirTemper, Fire: FireSteady}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "no elixir chamber yet")

	h.Cave[RoomFurnace] = 1
	_, err = save.HeroApply(HeroAction{Type: "brew", Item: ElixirTemper, Fire: "lava"}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
	_, err = save.HeroApply(HeroAction{Type: "brew", Item: ElixirGuard, Fire: FireSteady}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "the guard pill needs level 2")

	stone := save.Sect.Res.Stone
	brewAct(t, save, HeroAction{Type: "brew", Item: ElixirTemper, Fire: FireGentle}, 100)
	require.Len(t, h.Furnaces, 1)
	assert.Equal(t, int64(100+3600*3/2), h.Furnaces[0].End, "gentle fire takes half again as long")
	assert.Equal(t, stone-ElixirRecipes[0].Cost.Stone, save.Sect.Res.Stone)
	_, err = save.HeroApply(HeroAction{Type: "brew", Item: ElixirTemper, Fire: FireSteady}, 100, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "one furnace at level 1")

	_, err = save.HeroApply(HeroAction{Type: "collect", Index: 0}, 100+3600, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	evs := brewAct(t, save, HeroAction{Type: "collect", Index: 0}, 100+5400)
	assert.True(t, hasEv(evs, "hero_elixir"))
	assert.Empty(t, h.Furnaces)
	assert.Equal(t, 2, sumGrades(h.Elixirs[ElixirTemper]))
	assert.Equal(t, 1, h.Mastery[ElixirTemper])

	h.Cave[RoomFurnace] = 4
	start := h.Last
	_, err = save.HeroApply(HeroAction{Type: "brew", Item: ElixirTiger, Fire: FireSteady}, start, "d1", 0)
	assert.ErrorIs(t, err, ErrCost, "the tiger pill needs a vermilion fruit")
	save.Sect.Rare[RareFruit] = 1
	brewAct(t, save, HeroAction{Type: "brew", Item: ElixirTiger, Fire: FireFierce}, start)
	assert.Equal(t, start+3600*3/2, h.Furnaces[0].End, "fierce fire takes half the time")
	assert.Equal(t, 0, save.Sect.Rare[RareFruit])
}

func sumGrades(stock [3]int) int { return stock[0] + stock[1] + stock[2] }

func TestElixirCollectFullKeepsPaidBrew(t *testing.T) {
	save := newBrewSave(t, 8)
	h, s := save.Hero, save.Sect
	s.Rare[RareLotus] = 2
	brewAct(t, save, HeroAction{Type: "brew", Item: ElixirGolden, Fire: FireFierce}, 100)
	require.Len(t, h.Furnaces, 1)
	paid := *h.Furnaces[0]
	stock := [3]int{0, 0, ElixirRulesOf().MaxStack}
	require.Equal(t, 99, stock[GradeHigh])
	h.Elixirs[ElixirGolden] = stock
	h.Mastery[ElixirGolden] = 2
	rng := s.Rng

	evs, err := save.HeroApply(HeroAction{Type: "collect"}, paid.End, "d1", 0)
	require.ErrorIs(t, err, ErrFull)
	assert.Empty(t, evs)
	assert.Equal(t, []*Brew{&paid}, h.Furnaces)
	assert.Equal(t, stock, h.Elixirs[ElixirGolden])
	assert.Equal(t, rng, s.Rng, "capacity must be checked before rolling for an explosion")
	assert.Equal(t, 2, h.Mastery[ElixirGolden])
}

func TestElixirCollectRequiresWholeYieldForEveryPossibleGrade(t *testing.T) {
	save := newBrewSave(t, 1)
	h, s := save.Hero, save.Sect
	// 品质分 10 时最高 109，离火阵再加 1 分就有 1% 的机会出上品。
	h.Mastery[ElixirTemper] = 3
	h.Furnaces = []*Brew{{Recipe: ElixirTemper, Fire: FireSteady, End: 100, ArrayScore: 1}}
	brew := *h.Furnaces[0]
	s.Rng = Rng{S: 28} // 下一次实际掷出 96，命中中品。
	rng := s.Rng
	collect := HeroAction{Type: "collect"}

	for _, stock := range [][3]int{{0, 0, 98}, {0, 98, 0}} {
		h.Elixirs[ElixirTemper] = stock
		evs, err := save.HeroApply(collect, 100, "d1", 0)
		require.ErrorIs(t, err, ErrFull)
		assert.Empty(t, evs)
		assert.Equal(t, []*Brew{&brew}, h.Furnaces)
		assert.Equal(t, stock, h.Elixirs[ElixirTemper])
		assert.Equal(t, rng, s.Rng)
		assert.Equal(t, 3, h.Mastery[ElixirTemper])
	}

	// 腾出一颗的位置后，两颗都能入袋，不能重复领取。
	brewAct(t, save, HeroAction{Type: "elixir", Item: ElixirTemper, Grade: GradeMid}, 100)
	evs := brewAct(t, save, collect, 100)
	assert.Equal(t, []Ev{{K: "hero_elixir", S: ElixirTemper, V: GradeMid, N: 2}}, evs)
	assert.Equal(t, [3]int{0, 99, 0}, h.Elixirs[ElixirTemper])
	assert.Equal(t, 4, h.Mastery[ElixirTemper])
	assert.Empty(t, h.Furnaces)
	_, err := save.HeroApply(collect, 100, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
}

func TestElixirCollectIgnoresUnreachableGrade(t *testing.T) {
	save := newBrewSave(t, 1)
	h := save.Hero
	h.Mastery[ElixirTemper] = 3
	h.Furnaces = []*Brew{{Recipe: ElixirTemper, Fire: FireSteady, End: 100}}
	h.Elixirs[ElixirTemper] = [3]int{0, 0, 99}
	evs := brewAct(t, save, HeroAction{Type: "collect"}, 100)
	assert.True(t, hasEv(evs, "hero_elixir"))
	assert.Equal(t, 101, sumGrades(h.Elixirs[ElixirTemper]))
	assert.Equal(t, 99, h.Elixirs[ElixirTemper][GradeHigh])
}

func TestElixirCollectAllRechecksCapacity(t *testing.T) {
	save := newBrewSave(t, 9)
	h := save.Hero
	h.Last = 200
	h.Furnaces = []*Brew{
		{Recipe: ElixirGolden, Fire: FireSteady, End: 100},
		{Recipe: ElixirGolden, Fire: FireGentle, Start: 10, End: 200, Stoked: true, ArrayScore: 5},
	}
	second := *h.Furnaces[1]
	h.Elixirs[ElixirGolden] = [3]int{0, 0, 98}
	claim := HeroAction{Type: "collect_all"}
	want := []Ev{{K: "hero_elixir", S: ElixirGolden, N: 1, V: GradeHigh}}

	assert.Equal(t, want, brewAct(t, save, claim, 200))
	assert.Equal(t, [3]int{0, 0, 99}, h.Elixirs[ElixirGolden])
	assert.Equal(t, 1, h.Mastery[ElixirGolden])
	assert.Equal(t, []*Brew{&second}, h.Furnaces)

	brewAct(t, save, HeroAction{Type: "elixir", Item: ElixirGolden, Grade: GradeHigh}, 200)
	assert.Equal(t, want, brewAct(t, save, claim, 200))
	assert.Empty(t, h.Furnaces)
	assert.Equal(t, [3]int{0, 0, 99}, h.Elixirs[ElixirGolden])
	assert.Equal(t, 2, h.Mastery[ElixirGolden])
	_, err := save.HeroApply(claim, 200, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
}

// 调火只能在炼到三分之一到三分之二之间调一次，品质分多 stokeBonus。
func TestStokeWindow(t *testing.T) {
	save := newBrewSave(t, 1)
	h := save.Hero
	brewAct(t, save, HeroAction{Type: "brew", Item: ElixirTemper, Fire: FireSteady}, 0)
	b := h.Furnaces[0]
	before := h.QualityScore(b)
	_, err := save.HeroApply(HeroAction{Type: "stoke", Index: 0}, 1000, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "too early")
	// 和控制器一样丢弃失败的事务，过晚的尝试不能把下一次调火的时钟推到 2500。
	data, err := save.Encode()
	require.NoError(t, err)
	updated, err := UpdateSave(data, func(sv *Save) error {
		_, err := sv.HeroApply(HeroAction{Type: "stoke", Index: 0}, 2500, "d1", 0)
		return err
	})
	assert.ErrorIs(t, err, ErrUnavailable, "too late")
	assert.Empty(t, updated)
	brewAct(t, save, HeroAction{Type: "stoke", Index: 0}, 1800)
	assert.Equal(t, before+stokeBonus, h.QualityScore(b))
	_, err = save.HeroApply(HeroAction{Type: "stoke", Index: 0}, 1900, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "only once")
	_, err = save.HeroApply(HeroAction{Type: "stoke", Index: 3}, 1900, "d1", 0)
	assert.ErrorIs(t, err, ErrAction)
}

// 品质分：丹室每级、火候、调火、熟练(最多算 masteryMax 炉)。丹炉数随丹室等级。
func TestQualityScoreAndSlots(t *testing.T) {
	h := &Hero{Cave: map[string]int{RoomFurnace: 6}, Mastery: map[string]int{ElixirTemper: 25}}
	b := &Brew{Recipe: ElixirTemper, Fire: FireGentle, Stoked: true}
	assert.Equal(t, 6*furnaceScore+20+stokeBonus+masteryMax*masteryScore, h.QualityScore(b))
	b = &Brew{Recipe: ElixirGuard, Fire: FireFierce}
	assert.Equal(t, 6*furnaceScore-10, h.QualityScore(b))
	assert.Equal(t, []int{0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3}, ElixirRulesOf().Slots)
}

// 武火有几率炸炉：材料没了、不出丹、不长熟练；没炸的照常出丹。九转金丹不分品级，出炉都是上品。
func TestFierceFireCanExplode(t *testing.T) {
	save := newBrewSave(t, MaxRoomLevel)
	h := save.Hero
	exploded, made := 0, 0
	for i := range 60 {
		now := int64(i) * 100000
		brewAct(t, save, HeroAction{Type: "brew", Item: ElixirTemper, Fire: FireFierce}, now)
		evs := brewAct(t, save, HeroAction{Type: "collect", Index: 0}, now+3600)
		if hasEv(evs, "hero_brew_fail") {
			exploded++
		} else {
			made++
		}
	}
	assert.Positive(t, exploded)
	assert.Positive(t, made)
	assert.Equal(t, made*2, sumGrades(h.Elixirs[ElixirTemper]))
	assert.Equal(t, min(made, masteryMax), h.Mastery[ElixirTemper])

	save.Sect.Rare[RareLotus] = 2
	start := h.Last
	brewAct(t, save, HeroAction{Type: "brew", Item: ElixirGolden, Fire: FireSteady}, start)
	brewAct(t, save, HeroAction{Type: "collect", Index: 0}, start+8*3600)
	assert.Equal(t, [3]int{0, 0, 1}, h.Elixirs[ElixirGolden])
}

// 丹的效果：淬体丹永久加生命(按境界有上限)，九转金丹永久加力量(最多两颗)，悟道丹给修为并与聚气丹共用冷却。
func TestTakeElixirs(t *testing.T) {
	save := newBrewSave(t, 1)
	h := save.Hero
	h.Realm = 0
	hp := h.MaxHP()
	h.Elixirs[ElixirTemper] = [3]int{0, 0, 5}
	for range 2 {
		brewAct(t, save, HeroAction{Type: "elixir", Item: ElixirTemper, Grade: GradeHigh}, 0)
	}
	brewAct(t, save, HeroAction{Type: "elixir", Item: ElixirTemper, Grade: GradeHigh}, 0)
	assert.Equal(t, TemperCap(0), h.Tempered, "the third pill only fills up to the cap")
	assert.Equal(t, hp+TemperCap(0), h.MaxHP())
	_, err := save.HeroApply(HeroAction{Type: "elixir", Item: ElixirTemper, Grade: GradeHigh}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, [3]int{0, 0, 2}, h.Elixirs[ElixirTemper])
	_, err = save.HeroApply(HeroAction{Type: "elixir", Item: ElixirTemper, Grade: GradeLow}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrCost)

	h.Elixirs[ElixirGolden] = [3]int{0, 0, 3}
	strength := h.Strength()
	brewAct(t, save, HeroAction{Type: "elixir", Item: ElixirGolden, Grade: GradeHigh}, 0)
	brewAct(t, save, HeroAction{Type: "elixir", Item: ElixirGolden, Grade: GradeHigh}, 0)
	_, err = save.HeroApply(HeroAction{Type: "elixir", Item: ElixirGolden, Grade: GradeHigh}, 0, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, strength+GoldenMax, h.Strength())

	h.Elixirs[ElixirInsight] = [3]int{1, 0, 0}
	h.Last = 0
	exp := h.Exp
	evs := brewAct(t, save, HeroAction{Type: "elixir", Item: ElixirInsight, Grade: GradeLow}, 0)
	assert.True(t, hasEv(evs, "hero_exp"))
	assert.True(t, h.Exp > exp || h.Layer > 1)
	assert.Equal(t, int64(qiPillCooldown), h.QiReady)
	_, err = save.HeroApply(HeroAction{Type: "qi"}, 60, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable, "shares the qi pill cooldown")
	assert.NotContains(t, h.Elixirs, ElixirInsight, "an empty stock is removed")
}

func TestTakeElixirBuffConfirmation(t *testing.T) {
	guard := Buff{Power: 16, Left: 3}
	tiger := Buff{Power: 1, Left: 5}
	for _, tc := range []struct {
		name     string
		item     string
		current  *Buff
		expected *Buff
		wantErr  bool
	}{
		{name: "first dose", item: ElixirGuard},
		{name: "exhausted", item: ElixirGuard, current: &Buff{Power: 16}},
		{name: "unconfirmed", item: ElixirGuard, current: &guard, wantErr: true},
		{name: "power changed", item: ElixirGuard, current: &guard, expected: &Buff{Power: 12, Left: 3}, wantErr: true},
		{name: "duration changed", item: ElixirTiger, current: &tiger, expected: &Buff{Power: 1, Left: 4}, wantErr: true},
		{name: "expired after prompt", item: ElixirGuard, expected: &guard, wantErr: true},
		{name: "confirmed", item: ElixirGuard, current: &guard, expected: &Buff{Power: 16, Left: 3}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newBrewSave(t, 4)
			h := save.Hero
			stock := [3]int{2, 1, 1}
			h.Elixirs[tc.item] = stock
			if tc.current != nil {
				current := *tc.current
				h.Buffs[tc.item] = &current
			}
			if tc.item == ElixirGuard {
				h.Buffs[ElixirTiger] = &Buff{Power: 1, Left: 5}
			}
			action := HeroAction{Type: "elixir", Item: tc.item, Grade: GradeLow, ExpectedBuff: tc.expected}
			evs, err := save.HeroApply(action, 0, "d1", 0)
			if tc.wantErr {
				require.ErrorIs(t, err, ErrUnavailable)
				assert.Empty(t, evs)
				assert.Equal(t, stock, h.Elixirs[tc.item])
				assert.Equal(t, tc.current, h.Buffs[tc.item])
			} else {
				require.NoError(t, err)
				assert.Equal(t, [3]int{1, 1, 1}, h.Elixirs[tc.item])
				assert.Equal(t, &Buff{Power: 8, Left: 3}, h.Buffs[tc.item])
			}
			if tc.item == ElixirGuard {
				assert.Equal(t, &tiger, h.Buffs[ElixirTiger])
			}
		})
	}
}

// 金刚丹、龙虎丹的药力管几场：开战时加护体与力量并扣一场，用完的去掉。
func TestBattleBuffsFromElixirs(t *testing.T) {
	save := newBrewSave(t, 1)
	h := save.Hero
	h.Realm = 0
	h.Elixirs[ElixirGuard] = [3]int{1, 0, 0}
	h.Elixirs[ElixirTiger] = [3]int{0, 0, 1}
	brewAct(t, save, HeroAction{Type: "elixir", Item: ElixirGuard, Grade: GradeLow}, 0)
	brewAct(t, save, HeroAction{Type: "elixir", Item: ElixirTiger, Grade: GradeHigh}, 0)
	assert.Equal(t, &Buff{Power: 8, Left: 3}, h.Buffs[ElixirGuard])
	assert.Equal(t, &Buff{Power: 1, Left: 5}, h.Buffs[ElixirTiger])

	heroAct(t, save, HeroAction{Type: "visit", Node: "c1_oath"})
	for battle := 1; battle <= 3; battle++ {
		heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
		require.NotNil(t, h.Battle)
		assert.Equal(t, max(h.MaxHP()-dungeon.ClassHP(h.Class), 0)+8, h.Battle.Fight.Setup.Mods.Vigor, "battle %d", battle)
		assert.Equal(t, 5, h.Battle.Fight.Setup.Mods.Damage, "the tiger pill adds duel damage")
		heroAct(t, save, HeroAction{Type: "flee"})
	}
	assert.NotContains(t, h.Buffs, ElixirGuard, "three battles used it up")
	assert.Equal(t, 2, h.Buffs[ElixirTiger].Left)

	heroAct(t, save, HeroAction{Type: "fight", Node: "c1_backhill"})
	assert.Zero(t, h.Battle.Fight.Setup.Mods.Ward)
}

func TestCollectAllFurnaces(t *testing.T) {
	save := newBrewSave(t, 9)
	h := save.Hero
	h.Furnaces = []*Brew{
		{Recipe: ElixirTemper, Fire: FireSteady, Start: 0, End: 100},
		{Recipe: ElixirTemper, Fire: FireSteady, Start: 0, End: 500},
		{Recipe: ElixirGuard, Fire: FireGentle, Start: 0, End: 200},
	}
	_, err := save.HeroApply(HeroAction{Type: "collect_all"}, 50, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)

	evs := brewAct(t, save, HeroAction{Type: "collect_all"}, 250)
	assert.Len(t, h.Furnaces, 1, "only the unfinished furnace remains")
	assert.Equal(t, int64(500), h.Furnaces[0].End)
	assert.Equal(t, 2, countEvs(evs, "hero_elixir"))

	_, err = save.HeroApply(HeroAction{Type: "collect_all"}, 250, "d1", 0)
	assert.ErrorIs(t, err, ErrUnavailable)
}

func TestAlchemyCodexSourcesAndSettlement(t *testing.T) {
	const day = "2024-01-02"
	save := newBrewSave(t, 6)
	s, h := save.Sect, save.Hero
	s.Buildings[BuildingHall], s.Buildings[BuildingAlchemy] = 6, 4
	s.GrandArray = &GrandArray{Element: GrandArrayFire, Level: 2}
	s.Manuals = []*SectManual{{Id: 9, School: ManualSchoolAlchemy, Level: 3, Name: "太清丹经"}}
	s.Chronicles = []ChronicleEntry{{Key: StoryHerbalCodex, Choice: ChoiceHerbalRestore}}
	d := s.Disciples[0]
	d.Realm, d.Talent = MaxRealm, 5
	s.Officers = map[string]int{OfficerAlchemy: d.Id}
	h.Divination = &DivinationState{Day: day, Lot: 3, Blessing: "alchemy"}
	h.Mastery[ElixirTemper] = 10
	h.Day = day

	before, err := save.Encode()
	require.NoError(t, err)
	view := h.View(s, 100, day)
	after, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	assert.NotContains(t, after, "alchemy_bonuses")
	assert.Equal(t, 23, save.Schema)
	assert.Equal(t, 77, view.FurnaceBaseScore)
	assert.Equal(t, view.FurnaceBaseScore, view.AlchemyBonuses.QualityScore)
	assert.Equal(t, 31, view.AlchemyBonuses.DoublePct)
	assert.ElementsMatch(t, []AlchemyBonusSourceView{
		{"furnace", "quality", 24, 4},
		{"officer", "quality", 18, 0},
		{"chronicle", "quality", 5, 0},
		{"array", "quality", 6, 3},
		{"manual", "quality", 6, 2},
		{"tide", "quality", 12, 0},
		{"divination", "quality", 6, 0},
		{"building", "double", 16, 4},
		{"array", "double", 6, 3},
		{"manual", "double", 9, 3},
	}, view.AlchemyBonuses.Sources)

	// 宗门丹房掷出 30 才双倍，31 已越过阈值。
	for _, tc := range []struct {
		seed  uint64
		yield int
	}{{270, 2}, {44, 1}} {
		s.Rng = Rng{S: tc.seed}
		stock := s.Pills[PillHeal]
		_, err := s.craft(PillHeal, 1)
		require.NoError(t, err)
		assert.Equal(t, stock+tc.yield, s.Pills[PillHeal])
	}

	_, err = h.brew(s, ElixirTemper, FireFierce, 100)
	require.NoError(t, err)
	require.Len(t, h.Furnaces, 1)
	b := h.Furnaces[0]
	assert.Equal(t, int64(1900), b.End)
	_, err = h.stoke(0, 700)
	require.NoError(t, err)
	// 阵法和秘卷锁定，执事伤停即时生效。已开炉只加一次武火、熟练和调火。
	s.GrandArray.Element, s.Manuals[0].Level, d.Injured = GrandArrayMetal, 5, 2000
	view = h.View(s, b.End, day)
	assert.Equal(t, 57, view.AlchemyBonuses.QualityScore)
	require.Len(t, view.Furnaces, 1)
	assert.Equal(t, 84, view.Furnaces[0].Score)
	assert.Equal(t, view.Furnaces[0].Score, h.QualityScoreWithTide(s, b, b.End, day))
	s.Rng = Rng{S: 270}
	_, err = h.collect(s, 0, b.End)
	require.NoError(t, err)
	assert.Equal(t, 2, sumGrades(h.Elixirs[ElixirTemper]), "洞府只出丹方指定的颗数")
}

func TestAlchemyCodexPathAndUpgradeCaps(t *testing.T) {
	save := newBrewSave(t, 2)
	h := save.Hero
	h.Realm = 0
	h.Path = &Path{Sect: "wanhua"}
	view := h.View(NewStorehouse(1, 0), 0, "2024-01-01")
	assert.Equal(t, 23, view.AlchemyBonuses.QualityScore)
	assert.Zero(t, view.AlchemyBonuses.DoublePct)
	assert.ElementsMatch(t, []AlchemyBonusSourceView{
		{"furnace", "quality", 8, 0}, {"path", "quality", 15, 0},
	}, view.AlchemyBonuses.Sources)

	s := save.Sect
	h.Path, h.Realm, h.Cave[RoomFurnace] = nil, MaxRealm, MaxRoomLevel
	s.Buildings[BuildingHall], s.Buildings[BuildingAlchemy] = 10, 10
	s.GrandArray = &GrandArray{Element: GrandArrayFire, Level: 5}
	s.Manuals = []*SectManual{{Id: 9, School: ManualSchoolAlchemy, Level: 5}}
	view = h.View(s, 0, "2024-01-01")
	assert.Equal(t, 81, view.AlchemyBonuses.QualityScore)
	assert.Equal(t, 70, view.AlchemyBonuses.DoublePct)
	for _, source := range view.AlchemyBonuses.Sources {
		assert.Zero(t, source.Next, source.Key)
	}
}

func TestElixirOutOfRangeMasteryAndBrewSnapshot(t *testing.T) {
	save := newBrewSave(t, 1)
	h, s := save.Hero, save.Sect
	h.Mastery[ElixirTemper] = math.MaxInt
	h.Furnaces = []*Brew{{
		Recipe: ElixirTemper, Fire: FireSteady, End: 100,
		ArrayScore: math.MaxInt, ManualQuality: math.MaxInt,
	}}
	view := h.View(s, 100, "2024-01-01")
	require.Len(t, view.Furnaces, 1)
	assert.Equal(t, 49, view.Furnaces[0].Score)
	assert.Equal(t, math.MaxInt, h.Mastery[ElixirTemper], "预览不改写旧档")
	s.Rng = Rng{S: 1} // 随机分 65，按上限计入熟练和开炉快照后能出上品。
	_, err := h.collect(s, 0, 100)
	require.NoError(t, err)
	assert.Equal(t, 2, h.Elixirs[ElixirTemper][GradeHigh])
	assert.Equal(t, 10, h.Mastery[ElixirTemper])
}

func TestWorldElixirBatchFailurePreservesFurnacesAndRNG(t *testing.T) {
	sv := newBrewSave(t, 9)
	h, s := sv.Hero, sv.Sect
	h.Furnaces = []*Brew{{Recipe: ElixirTemper, Fire: FireGentle, End: 100}, {Recipe: "missing", Fire: FireSteady, End: 101}}
	before, err := common.Marshal(sv)
	require.NoError(t, err)
	_, err = h.collectAll(s, 110)
	require.Error(t, err)
	after, err := common.Marshal(sv)
	require.NoError(t, err)
	assert.JSONEq(t, string(before), string(after))
}
func TestWorldElixirDamagedSlotsAndDeadlines(t *testing.T) {
	sv := newBrewSave(t, 9)
	h, s := sv.Hero, sv.Sect
	before := s.Res
	_, err := h.brew(s, ElixirTemper, FireGentle, math.MaxInt64-1)
	assert.Error(t, err)
	assert.Equal(t, before, s.Res)
	h.Furnaces = []*Brew{{Recipe: ElixirTemper, Fire: "missing", End: 1}}
	_, err = h.collect(s, 0, 2)
	assert.Error(t, err)
	h.Furnaces = []*Brew{nil}
	_, err = h.stoke(0, 1)
	assert.Error(t, err)
	_, err = h.collectAll(s, 2)
	assert.Error(t, err)
}
func TestWorldInsightPillInvalidRate(t *testing.T) {
	h := &Hero{Layer: 1, Realm: -1, Elixirs: map[string][3]int{ElixirInsight: {1, 0, 0}}}
	_, err := h.takeElixir(NewSect(7, 1), ElixirInsight, 0, nil, 1)
	assert.Error(t, err)
	assert.Zero(t, h.QiReady)
	assert.Equal(t, 1, h.Elixirs[ElixirInsight][0])
}

func TestWorldElixirMissingMapsAndBuff(t *testing.T) {
	h := &Hero{Layer: 1, Furnaces: []*Brew{{Recipe: ElixirGuard, Fire: FireGentle, End: 100}}}
	s := NewSect(1, 0)
	evs, err := h.collect(s, 0, 100)
	require.NoError(t, err)
	require.Len(t, evs, 1)
	assert.Equal(t, 1, h.Mastery[ElixirGuard])
	_, err = h.takeElixir(s, ElixirGuard, evs[0].V, nil, 100)
	require.NoError(t, err)
	assert.NotNil(t, h.Buffs[ElixirGuard])
	h.Buffs[ElixirTiger] = nil
	h.spendBuffs()
	assert.NotContains(t, h.Buffs, ElixirTiger)
	assert.Zero(t, h.QualityScoreWithTide(s, nil, 100, ""))
}

func TestElixirRollbackPreservesBrewAndInventory(t *testing.T) {
	sv := newBrewSave(t, 9)
	h, s := sv.Hero, sv.Sect
	h.Last, s.Last = 200, 200
	b := &Brew{Recipe: ElixirTemper, Fire: FireGentle, End: 150}
	h.Furnaces = []*Brew{b}
	rng := s.Rng
	_, err := h.stoke(0, 75)
	assert.Error(t, err)
	assert.False(t, b.Stoked)
	_, err = h.collectAll(s, 190)
	assert.Error(t, err)
	assert.Equal(t, rng, s.Rng)
	assert.Len(t, h.Furnaces, 1)
	h.Elixirs[ElixirTemper] = [3]int{1, 0, 0}
	h.Tempered = -1
	_, err = h.takeElixir(s, ElixirTemper, 0, nil, 200)
	assert.Error(t, err)
	assert.Equal(t, 1, h.Elixirs[ElixirTemper][0])
}

func TestElixirInvalidStackDoesNotPartiallyCollect(t *testing.T) {
	sv := newBrewSave(t, 9)
	h, s := sv.Hero, sv.Sect
	h.Furnaces = []*Brew{{Recipe: ElixirTemper, Fire: FireGentle, End: 100}, {Recipe: ElixirGuard, Fire: FireGentle, End: 100}}
	h.Elixirs[ElixirGuard] = [3]int{-1, -1, -1}
	rng := s.Rng
	_, err := h.collectAll(s, 100)
	require.Error(t, err)
	assert.Equal(t, rng, s.Rng)
	assert.Len(t, h.Furnaces, 2)
	assert.Empty(t, h.Mastery)
	assert.Zero(t, h.Elixirs[ElixirTemper])
}
