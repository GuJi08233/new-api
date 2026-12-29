package wendao

import (
	"fmt"
	"math"
	"testing"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTowerUnlockConditions(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero

	assert.False(t, h.TowerUnlocked())
	assert.False(t, h.TowerView("2026-W45").Unlocked)
	_, err := save.HeroApply(HeroAction{Type: "tower"}, 0, weekMonday, 7)
	assert.ErrorIs(t, err, ErrUnavailable)

	// 问心阶达到 10 级即可开放
	h.Steps = TowerUnlockSteps - 1
	assert.False(t, h.TowerUnlocked())
	h.Steps = TowerUnlockSteps
	assert.True(t, h.TowerUnlocked())
	assert.True(t, h.TowerView("2026-W45").Unlocked)

	// 重置问心阶，改为通关第五章尾声开放
	h.Steps = 0
	assert.False(t, h.TowerUnlocked())
	h.Nodes[StepsUnlock] = &NodeRecord{Clears: 1}
	assert.True(t, h.TowerUnlocked())
}

func TestTowerAffixesDeterministicAndUnique(t *testing.T) {
	seenAffix := map[string]bool{}
	seenPairs := map[string]bool{}
	for wk := 1; wk <= 52; wk++ {
		week := fmt.Sprintf("2026-W%02d", wk)
		a := TowerAffixesForWeek(week)
		b := TowerAffixesForWeek(week)
		require.Len(t, a, 2)
		assert.Equal(t, a, b, "affixes must be deterministic for week %s", week)
		assert.NotEqual(t, a[0], a[1], "weekly affixes must not duplicate for week %s", week)
		for _, key := range a {
			_, ok := TowerAffixByKey(key)
			assert.True(t, ok, "unknown affix %s", key)
			seenAffix[key] = true
		}
		seenPairs[a[0]+","+a[1]] = true
	}
	assert.Len(t, seenAffix, len(TowerAffixSpecs), "all 5 affixes should appear across the year")
	assert.GreaterOrEqual(t, len(seenPairs), 5)

	rules := TowerRulesOf()
	assert.Equal(t, TowerUnlockSteps, rules.UnlockSteps)
	assert.Equal(t, StepsUnlock, rules.UnlockNode)
	assert.Equal(t, TowerBossEvery, rules.BossEvery)
	assert.Len(t, rules.Affixes, 5)
	assert.Equal(t, []string{
		"flame_lord", "abyss_drake", "fox_emperor",
		"patriarch", "array_warden", "mirror_cultivator",
	}, rules.Bosses)
}

func TestTowerWeeklyRotationCompatibility(t *testing.T) {
	// 同一周的词缀和普通层敌人必须与已有存档中的轮换一致。
	for _, tc := range []struct {
		week    string
		affixes []string
		enemies []string
	}{
		{"2026-W01", []string{"star_grace", "mirror_echo"}, []string{"treant", "fox_guard"}},
		{"2026-W53", []string{"iron_bastion", "star_grace"}, []string{"hungry_ghost", "crystal_golem"}},
		{"2027-W01", []string{"ember_storm", "swift_tide"}, []string{"abyss_guard", "void_walker"}},
		{"2026-W1", []string{"star_grace", "mirror_echo"}, []string{"treant", "fox_guard"}},
	} {
		floor := TowerFloorSpec(tc.week, 1)
		assert.Equal(t, tc.affixes, floor.Affixes, tc.week)
		assert.Equal(t, tc.enemies, floor.Enemies, tc.week)
	}
}

func legacyTowerWeekSeed(week string) int {
	var year, wk int
	if n, err := fmt.Sscanf(week, "%d-W%d", &year, &wk); err == nil && n == 2 {
		return year*53 + wk
	}
	hash := 0
	for i := 0; i < len(week); i++ {
		hash = hash*31 + int(week[i])
	}
	return hash
}

func TestTowerWeekSeedPreservesSscanfFallback(t *testing.T) {
	for _, week := range []string{
		"2026-W01", "0001-W01", "9999-W99", "2026-W1", "2026-W001",
		"2026-W01x", "2026-W01 ", "2026-W 1", " 2026-W01", "+026-W01",
		"2026-W+1", "2026-W-1", "2026-W０１", "2026-01", "", "W01",
	} {
		assert.Equal(t, legacyTowerWeekSeed(week), towerWeekSeed(week), week)
	}
}

func TestTowerFloorSpecScalingAndBossCycle(t *testing.T) {
	week := "2026-W52"
	f1 := TowerFloorSpec(week, 1)
	assert.Equal(t, 1, f1.Floor)
	assert.Equal(t, NodeCombat, f1.Kind)
	assert.False(t, f1.Boss)
	assert.Len(t, f1.Enemies, 2)
	assert.Equal(t, Cost{Stone: 80 + 25}, f1.Reward)
	assert.Equal(t, 12+4, f1.Essence)
	assert.Greater(t, f1.Exp, 0)
	assert.Empty(t, f1.Pill)
	assert.Empty(t, f1.Rare)
	assert.False(t, f1.GearDrop)

	wantBosses := []struct {
		floor int
		boss  string
		rare  string
	}{
		{5, "flame_lord", RareFruit},
		{10, "abyss_drake", RareLingzhi},
		{15, "fox_emperor", RareFruit},
		{20, "patriarch", RareLingzhi},
		{25, "array_warden", RareFruit},
		{30, "mirror_cultivator", RareLingzhi},
		{35, "flame_lord", RareFruit},
	}
	for _, tc := range wantBosses {
		spec := TowerFloorSpec(week, tc.floor)
		assert.True(t, spec.Boss, "floor %d should be boss", tc.floor)
		assert.Equal(t, NodeBoss, spec.Kind)
		assert.Equal(t, []string{tc.boss}, spec.Enemies)
		assert.Equal(t, PillBreak, spec.Pill)
		assert.Equal(t, tc.rare, spec.Rare)
		assert.True(t, spec.GearDrop)
		assert.Equal(t, Cost{Stone: 80 + tc.floor*25}, spec.Reward)
		assert.Equal(t, 12+tc.floor*4, spec.Essence)
		assert.LessOrEqual(t, spec.HP, 1000)
		assert.LessOrEqual(t, spec.Dmg, 1000)
	}

	// 极高层也必须满足 doufa.Setup.Scale 上限(<= 1000)
	extreme := TowerFloorSpec(week, 250)
	assert.LessOrEqual(t, extreme.HP, 1000)
	assert.LessOrEqual(t, extreme.Dmg, 1000)
	assert.GreaterOrEqual(t, extreme.HP, 900)
}

func TestTowerInvalidProgress(t *testing.T) {
	const week = "2026-W45"
	const last = (math.MaxInt - 80) / 25
	for _, floor := range []int{math.MinInt, -1, last, last + 1, math.MaxInt} {
		t.Run(fmt.Sprint(floor), func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassWarrior)
			h := save.Hero
			h.Steps = TowerUnlockSteps
			h.Tower = &StarTower{Week: week, Floor: floor}
			h.Potions[dungeon.PotionHeal] = 1
			if floor != last {
				assert.Empty(t, TowerFloorSpec(week, floor))
			}
			view := h.TowerView(week)
			require.NotNil(t, view)
			assert.Equal(t, floor == last, view.Completed)
			assert.Nil(t, view.NextFloor)
			assert.Empty(t, view.Ladder)
			_, err := save.HeroApply(HeroAction{Type: "tower"}, 0, weekMonday, 7)
			require.ErrorIs(t, err, ErrUnavailable)
			assert.Nil(t, h.Battle)
			assert.Equal(t, floor, h.Tower.Floor)
			assert.Equal(t, 1, h.Potions[dungeon.PotionHeal])
		})
	}

	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	h.Steps = TowerUnlockSteps
	h.Tower = &StarTower{Week: week, Floor: last - 1}
	view := h.TowerView(week)
	require.NotNil(t, view.NextFloor)
	assert.False(t, view.Completed)
	assert.Equal(t, last, view.NextFloor.Floor)
	assert.Equal(t, 80+25*last, view.NextFloor.Reward.Stone)
	assert.Equal(t, 12+4*last, view.NextFloor.Essence)
	require.NotEmpty(t, view.Ladder)
	assert.Equal(t, *view.NextFloor, view.Ladder[len(view.Ladder)-1])
	stone := save.Sect.Res.Stone
	h.Essence = math.MaxInt - 10
	_, err := save.HeroApply(HeroAction{Type: "tower"}, 0, weekMonday, 7)
	require.NoError(t, err)
	evs := winHeroBattle(t, save, 0)
	assert.Equal(t, last, h.Tower.Floor)
	assert.True(t, h.TowerView(week).Completed)
	assert.Equal(t, math.MaxInt, save.Sect.Res.Stone)
	assert.Equal(t, math.MaxInt, h.Essence)
	assert.Contains(t, evs, Ev{K: "res", S: "stone", N: math.MaxInt - stone})
	assert.Contains(t, evs, Ev{K: "hero_essence", N: 10})

	save = newHeroSave(t, dungeon.ClassWarrior)
	h = save.Hero
	h.Steps = TowerUnlockSteps
	h.Tower = &StarTower{Week: week, TotalClear: math.MaxInt}
	view = h.TowerView(week)
	require.NotNil(t, view.NextFloor)
	assert.Equal(t, 1, view.NextFloor.Floor)
	_, err = save.HeroApply(HeroAction{Type: "tower"}, 0, weekMonday, 7)
	require.NoError(t, err)
	winHeroBattle(t, save, 0)
	assert.Equal(t, 1, h.Tower.Floor)
	assert.Equal(t, math.MaxInt, h.Tower.TotalClear)
}

func TestTowerRejectsMismatchedBattleAtomically(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*Hero)
	}{
		{"no target", func(h *Hero) { h.Battle.TowerFloor = 0 }},
		{"unknown node", func(h *Hero) { h.Battle.TowerFloor, h.Battle.Node = 0, "missing" }},
		{"negative target", func(h *Hero) { h.Battle.TowerFloor = -1 }},
		{"missing tower", func(h *Hero) { h.Tower = nil }},
		{"empty week", func(h *Hero) { h.Tower.Week, h.Battle.Week = "", "" }},
		{"wrong week", func(h *Hero) { h.Battle.Week = "2026-W44" }},
		{"wrong battle kind", func(h *Hero) { h.Battle.Fight.Kind = NodeCombat }},
		{"skipped floor", func(h *Hero) { h.Tower.Floor = 3 }},
		{"already cleared", func(h *Hero) { h.Tower.Floor = 5 }},
		{"negative progress", func(h *Hero) { h.Tower.Floor = -1 }},
		{"overflowing reward", func(h *Hero) {
			h.Tower.Floor = (math.MaxInt - 80) / 25
			h.Battle.TowerFloor = h.Tower.Floor + 1
		}},
		{"also node", func(h *Hero) { h.Battle.Node = "c1_backhill" }},
		{"also step", func(h *Hero) { h.Battle.Step = h.Steps + 1 }},
		{"also trial", func(h *Hero) { h.Battle.Trial = 1 }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassWarrior)
			h, s := save.Hero, save.Sect
			h.Steps = TowerUnlockSteps
			h.Tower = &StarTower{Week: "2026-W45", Floor: 4}
			h.Road = &DaoRoad{Month: "2026-11", Points: 7}
			s.Daily = Daily{Day: weekMonday, Tasks: []DailyTask{{Key: TaskJourney, Need: 2}}}
			h.Cave[RoomDen] = 2
			h.Beasts = []*Beast{{Id: 1, Kind: BeastTiger, Level: 1, Aptitude: 2, Bond: 5}}
			h.BeastOut = 1
			d := s.Disciples[0]
			_, err := save.HeroApply(HeroAction{Type: "tower", Team: []int{d.Id}}, 0, weekMonday, 7)
			require.NoError(t, err)
			require.Equal(t, 1, h.Battle.Beast)
			require.Equal(t, []int{d.Id}, h.Battle.Team)
			tc.change(h)
			battle, beast, disciple, res := h.Battle, *h.Beasts[0], *d, s.Res
			before, err := save.Encode()
			require.NoError(t, err)

			evs, err := save.FinishHeroFight(&doufa.Fight{Over: true, Won: true}, 10)
			require.ErrorIs(t, err, ErrBattleMoved)
			assert.Empty(t, evs)
			assert.Same(t, battle, h.Battle)
			assert.Zero(t, h.Stats.Wins)
			assert.Zero(t, s.Daily.Tasks[0].Have)
			assert.Equal(t, 7, h.Road.Points)
			assert.Equal(t, beast, *h.Beasts[0])
			assert.Equal(t, disciple, *d)
			assert.Equal(t, res, s.Res)
			assert.Zero(t, s.Pills[PillBreak])
			assert.Empty(t, s.Rare)
			assert.Zero(t, h.Exp)
			assert.Zero(t, h.Essence)
			assert.Empty(t, h.GearBag)
			after, err := save.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}

func TestTowerExpectedTargetGuard(t *testing.T) {
	oldWeek, week := "2026-W45", "2026-W46"
	negative, zero, first, fourth, fifth := -1, 0, 1, 4, 5
	for _, tc := range []struct {
		name    string
		day     string
		week    *string
		floor   *int
		wantErr error
	}{
		{"legacy", nextMonday, nil, nil, nil},
		{"matching next floor", weekSunday, &oldWeek, &fifth, nil},
		{"matching after rollover", nextMonday, &week, &first, nil},
		{"missing week", nextMonday, nil, &first, ErrAction},
		{"missing floor", nextMonday, &week, nil, ErrAction},
		{"zero floor", nextMonday, &week, &zero, ErrAction},
		{"negative floor", nextMonday, &week, &negative, ErrAction},
		{"stale week", nextMonday, &oldWeek, &first, ErrStaleState},
		{"stale floor", weekSunday, &oldWeek, &fourth, ErrStaleState},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassWarrior)
			h := save.Hero
			h.Steps = TowerUnlockSteps
			h.Tower = &StarTower{Week: oldWeek, Floor: 4}
			h.Potions[dungeon.PotionHeal] = 1
			h.Buffs[ElixirGuard] = &Buff{Power: 8, Left: 3}
			action := HeroAction{Type: "tower", ExpectedTowerWeek: tc.week, ExpectedTowerFloor: tc.floor}
			evs, err := save.HeroApply(action, 0, tc.day, 7)
			if tc.wantErr != nil {
				require.ErrorIs(t, err, tc.wantErr)
				assert.Empty(t, evs)
				assert.Nil(t, h.Battle)
				assert.Equal(t, 1, h.Potions[dungeon.PotionHeal])
				assert.Equal(t, 3, h.Buffs[ElixirGuard].Left)
				return
			}
			require.NoError(t, err)
			require.NotNil(t, h.Battle)
			if tc.day == weekSunday {
				assert.Equal(t, oldWeek, h.Battle.Week)
				assert.Equal(t, fifth, h.Battle.TowerFloor)
			} else {
				assert.Equal(t, week, h.Battle.Week)
				assert.Equal(t, first, h.Battle.TowerFloor)
			}
			assert.Zero(t, h.Potions[dungeon.PotionHeal])
			assert.Equal(t, 2, h.Buffs[ElixirGuard].Left)
		})
	}
}

func TestTowerBattleAffixModsAndSettlement(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero
	h.Realm = MaxRealm
	h.Nodes[StepsUnlock] = &NodeRecord{Clears: 1}

	// 先验证常规层开战与词缀加成
	_, err := save.HeroApply(HeroAction{Type: "tower"}, 100, weekMonday, 11)
	require.NoError(t, err)
	require.NotNil(t, h.Battle)
	require.NotNil(t, h.Battle.Fight)
	assert.Equal(t, 1, h.Battle.TowerFloor)
	assert.Equal(t, "2026-W45", h.Battle.Week)
	assert.Len(t, h.Battle.Fight.Setup.Waves, 2)

	// 验证词缀加成确实叠加到 Setup.Mods，且合法通过 doufa.New
	base := h.JourneySetup(NodeCombat, []string{"slime"}, 100, 100, MaxRealm)
	_, _, affixMods := towerAffixBonuses(h.Tower.Affixes)
	wantMods := base.Mods
	addMods(&wantMods, affixMods)
	clampMods(&wantMods)
	assert.Equal(t, wantMods, h.Battle.Fight.Setup.Mods)
	_, err = doufa.New(h.Battle.Fight.Seed, h.Battle.Fight.Setup)
	require.NoError(t, err)

	// 落败不加层数、保留历史记录
	evs, err := save.FinishHeroFight(&doufa.Fight{Over: true, Won: false, Tick: 300}, 120)
	require.NoError(t, err)
	assert.True(t, hasEv(evs, "hero_lost"))
	assert.True(t, hasEv(evs, "hero_review"))
	assert.Nil(t, h.Battle)
	assert.Equal(t, 0, h.TowerWeekFloor("2026-W45"))
	assert.Equal(t, 0, h.TowerBestFloor())

	// 重新开战并胜利结算第 1 层
	stoneBefore := s.Res.Stone
	essenceBefore := h.Essence
	_, err = save.HeroApply(HeroAction{Type: "tower"}, 130, weekMonday, 13)
	require.NoError(t, err)
	evs, err = save.FinishHeroFight(&doufa.Fight{Over: true, Won: true, Tick: 600}, 140)
	require.NoError(t, err)
	assert.True(t, hasEv(evs, "hero_tower"))
	assert.Equal(t, 1, h.TowerWeekFloor("2026-W45"))
	assert.Equal(t, 1, h.TowerBestFloor())
	assert.Equal(t, 1, h.Tower.TotalClear)
	assert.Equal(t, "2026-W45", h.Tower.BestWeek)
	assert.Equal(t, stoneBefore+80+25, s.Res.Stone)
	assert.Equal(t, essenceBefore+12+4, h.Essence)

	// 推到第 4 层后挑战第 5 层首领：验证破境丹、灵药与必掉法器
	h.Tower.Floor = 4
	breakBefore := s.Pills[PillBreak]
	fruitBefore := s.Rare[RareFruit]
	bagBefore := len(h.GearBag)

	_, err = save.HeroApply(HeroAction{Type: "tower"}, 150, weekMonday, 17)
	require.NoError(t, err)
	assert.Equal(t, 5, h.Battle.TowerFloor)
	assert.Equal(t, "flame_lord", h.Battle.Fight.Setup.Waves[1][0].Foe)

	evs, err = save.FinishHeroFight(&doufa.Fight{Over: true, Won: true, Tick: 900}, 160)
	require.NoError(t, err)
	assert.Equal(t, 5, h.TowerWeekFloor("2026-W45"))
	assert.Equal(t, 5, h.TowerBestFloor())
	assert.Equal(t, breakBefore+1, s.Pills[PillBreak])
	assert.Equal(t, fruitBefore+1, s.Rare[RareFruit])
	assert.Equal(t, bagBefore+1, len(h.GearBag), "boss floor guarantees a gear drop")
	assert.True(t, hasEv(evs, "hero_gear_drop"))
	assert.Equal(t, MaxRealm, h.GearBag[len(h.GearBag)-1].Realm)
}

func TestTowerRejectsStaleWeekAfterRollover(t *testing.T) {
	for _, tc := range []struct {
		sunday, monday, oldWeek, newWeek string
	}{
		{weekSunday, nextMonday, "2026-W45", "2026-W46"},
		{"2025-12-28", "2025-12-29", "2025-W52", "2026-W01"},
		{"2027-01-03", "2027-01-04", "2026-W53", "2027-W01"},
	} {
		t.Run(tc.oldWeek, func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassRanger)
			save.Hero.Realm, save.Hero.Steps = MaxRealm, 12
			save.Hero.Tower = &StarTower{Week: tc.oldWeek, Floor: 5, BestFloor: 5, BestWeek: tc.oldWeek, TotalClear: 9}
			data, err := save.Encode()
			require.NoError(t, err)
			data, err = UpdateSave(data, func(sv *Save) error {
				_, err := sv.HeroApply(HeroAction{Type: "sync"}, 200, tc.monday, 0)
				return err
			})
			require.NoError(t, err)
			sv, err := ParseSave(data)
			require.NoError(t, err)
			h := sv.Hero
			require.Equal(t, tc.newWeek, h.Tower.Week)
			stone, essence := sv.Sect.Res.Stone, h.Essence

			_, err = sv.HeroApply(HeroAction{Type: "tower"}, 100, tc.sunday, 11)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Nil(t, h.Battle)
			assert.Equal(t, tc.monday, h.Day)
			assert.Equal(t, tc.newWeek, h.Tower.Week)
			assert.Equal(t, tc.newWeek, h.TowerView(tc.oldWeek).Week)
			assert.Zero(t, h.Tower.Floor)
			assert.Equal(t, 5, h.Tower.BestFloor)
			assert.Equal(t, 9, h.Tower.TotalClear)
			assert.Equal(t, stone, sv.Sect.Res.Stone)
			assert.Equal(t, essence, h.Essence)
		})
	}
}

func TestTowerWeekRolloverAndActiveBattleProtection(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	h := save.Hero
	h.Realm = MaxRealm
	h.Steps = 12

	// 周日开战第 1 层
	_, err := save.HeroApply(HeroAction{Type: "tower"}, 100, weekSunday, 19)
	require.NoError(t, err)
	require.NotNil(t, h.Tower)
	assert.Equal(t, "2026-W45", h.Tower.Week)
	week45Affixes := append([]string(nil), h.Tower.Affixes...)

	// 跨到周一时战斗尚未结束，sync 不得切周
	_, err = save.HeroApply(HeroAction{Type: "sync"}, 200, nextMonday, 19)
	require.NoError(t, err)
	assert.Equal(t, "2026-W45", h.Tower.Week)
	assert.Equal(t, week45Affixes, h.Tower.Affixes)
	assert.Equal(t, "2026-W45", h.View(save.Sect, 200, nextMonday).Tower.Week)

	// 战斗胜利计入开战的 2026-W45
	stone, essence := save.Sect.Res.Stone, h.Essence
	win := &doufa.Fight{Over: true, Won: true, Tick: 500}
	_, err = save.FinishHeroFight(win, 210)
	require.NoError(t, err)
	_, err = save.FinishHeroFight(win, 211)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, stone+105, save.Sect.Res.Stone)
	assert.Equal(t, essence+16, h.Essence)
	assert.Equal(t, 1, h.TowerWeekFloor("2026-W45"))
	assert.Equal(t, 0, h.TowerWeekFloor("2026-W46"))
	assert.Equal(t, 1, h.TowerBestFloor())

	// 下一周只读预览不改存档，显示已重置为 0 层但保留历史最高层
	preview := h.TowerView("2026-W46")
	require.NotNil(t, preview)
	assert.Equal(t, "2026-W46", preview.Week)
	assert.Equal(t, 0, preview.Floor)
	assert.Equal(t, 1, preview.BestFloor)
	assert.Equal(t, 1, preview.TotalClear)
	assert.NotEqual(t, week45Affixes, preview.Affixes)
	assert.Equal(t, "2026-W45", h.Tower.Week, "TowerView must not mutate save")

	// sync 触发正式切周
	_, err = save.HeroApply(HeroAction{Type: "sync"}, 220, nextMonday, 23)
	require.NoError(t, err)
	assert.Equal(t, "2026-W46", h.Tower.Week)
	assert.Equal(t, 0, h.Tower.Floor)
	assert.Equal(t, 1, h.Tower.BestFloor)
	assert.Equal(t, "2026-W45", h.Tower.BestWeek)
	assert.Equal(t, 1, h.Tower.TotalClear)
}

func TestTowerExclusivityAndRiftIsolation(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h := save.Hero
	h.Realm = MaxRealm
	h.Nodes[StepsUnlock] = &NodeRecord{Clears: 1}

	// 游历中不能挑战星渊
	h.Travel = &Travel{Region: 0, Started: 10}
	_, err := save.HeroApply(HeroAction{Type: "tower"}, 100, weekMonday, 7)
	assert.ErrorIs(t, err, ErrUnavailable)
	h.Travel = nil

	// 打坐中不能挑战星渊
	h.Meditation = &Meditation{Region: 0, Started: 10}
	_, err = save.HeroApply(HeroAction{Type: "tower"}, 100, weekMonday, 7)
	assert.ErrorIs(t, err, ErrUnavailable)
	h.Meditation = nil

	// 正常开战时校验与九幽秘境完全隔离：九幽秘境开局只用 TrialSetup/基础斗法，不受星渊词缀污染
	_, err = save.HeroApply(HeroAction{Type: "tower"}, 100, weekMonday, 7)
	require.NoError(t, err)
	riftTrial := doufa.TrialSetup(h.Class)
	assert.Zero(t, riftTrial.Mods, "star tower affixes must never leak into rift setup")
}

func TestTowerJumpAnchors(t *testing.T) {
	for _, tc := range []struct {
		best, to, stone, essence int
	}{
		{5, 0, 0, 0},
		{6, 5, 775, 120},
		{7, 5, 775, 120},
		{8, 5, 775, 120},
		{9, 5, 775, 120},
		{10, 5, 775, 120},
		{11, 10, 2175, 340},
		{18, 15, 4200, 660},
		{45, 40, 23700, 3760},
		{46, 45, 29475, 4680},
		{100, 45, 29475, 4680},
	} {
		t.Run(fmt.Sprint(tc.best), func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassWarrior)
			h := save.Hero
			h.Steps = TowerUnlockSteps
			// 旧存档只有上周进度，预览须恢复历史最高且不写回。
			h.Tower = &StarTower{Week: "2026-W45", Floor: tc.best}
			view := h.TowerView("2026-W46")
			assert.Equal(t, "2026-W45", h.Tower.Week)
			assert.Equal(t, tc.best, view.BestFloor)
			assert.Equal(t, tc.to > 0, view.CanJump)
			assert.Equal(t, tc.to, view.JumpTo)
			assert.Equal(t, tc.stone, view.JumpStone)
			assert.Equal(t, tc.essence, view.JumpEssence)

			stone, essence := save.Sect.Res.Stone, h.Essence
			w := view.Week
			evs, err := save.HeroApply(HeroAction{Type: "tower_jump", ExpectedWeek: &w}, 0, nextMonday, 0)
			if tc.to == 0 {
				require.ErrorIs(t, err, ErrUnavailable)
				assert.Empty(t, evs)
			} else {
				require.NoError(t, err)
				assert.Equal(t, []Ev{{K: "hero_tower_jump", N: tc.to, Stone: tc.stone, Essence: tc.essence}}, evs)
			}
			assert.Equal(t, stone+tc.stone, save.Sect.Res.Stone)
			assert.Equal(t, essence+tc.essence, h.Essence)
			assert.Equal(t, tc.to, h.TowerWeekFloor("2026-W46"))
			assert.Equal(t, tc.best, h.TowerBestFloor())
			after := h.TowerView("2026-W46")
			assert.False(t, after.CanJump)
			require.NotNil(t, after.NextFloor)
			assert.Equal(t, tc.to+1, after.NextFloor.Floor)
		})
	}
}

func TestTowerJumpWeeklySettlement(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h, s := save.Hero, save.Sect
	h.Steps = TowerUnlockSteps
	h.Tower = &StarTower{Week: "2026-W45", Floor: 9, BestFloor: 18, BestWeek: "2026-W44", TotalClear: 27}
	h.Road = &DaoRoad{Month: "2026-11", Points: 7}
	_, err := save.HeroApply(HeroAction{Type: "sync"}, 0, nextMonday, 0)
	require.NoError(t, err)
	require.True(t, h.TowerView("2026-W46").CanJump)
	before, err := save.Encode()
	require.NoError(t, err)
	w46 := "2026-W46"
	action := HeroAction{Type: "tower_jump", ExpectedWeek: &w46}
	_, err = save.HeroApply(action, 0, nextMonday, 0)
	require.NoError(t, err)

	// 只允许本周进度、两种材料与一次路引积分变化。首通、胜场、九幽和其他奖励均不动。
	want, err := ParseSave(before)
	require.NoError(t, err)
	want.Hero.Tower.Floor = 15
	want.Sect.Res.Stone += 4200
	want.Hero.Essence += 660
	want.Hero.Road.Points += RoadPtsBattle
	expected, err := want.Encode()
	require.NoError(t, err)
	got, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, expected, got)

	evs, err := save.HeroApply(action, 0, nextMonday, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Empty(t, evs)
	assert.Equal(t, want.Sect.Res, s.Res)
	assert.Equal(t, want.Hero.Essence, h.Essence)
	assert.Equal(t, 7+RoadPtsBattle, h.Road.Points)
	assert.True(t, h.TowerView("2026-W47").CanJump)
}

func TestTowerJumpGuards(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	h.Tower = &StarTower{Week: "2026-W45", Floor: 18, BestFloor: 18}
	w46, w45 := "2026-W46", "2026-W45"
	action := HeroAction{Type: "tower_jump", ExpectedWeek: &w46}
	_, err := save.HeroApply(action, 0, nextMonday, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	h.Steps = TowerUnlockSteps
	_, err = save.HeroApply(HeroAction{Type: "tower_jump"}, 0, nextMonday, 0)
	require.ErrorIs(t, err, ErrAction)
	before, err := save.Encode()
	require.NoError(t, err)
	evs, err := save.HeroApply(HeroAction{Type: "tower_jump", ExpectedWeek: &w45}, 3600, nextMonday, 0)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Empty(t, evs)
	after, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after, "跨周拒绝也不能结算闭关修为或改变存档中的周次")

	_, err = save.HeroApply(HeroAction{Type: "tower"}, 0, nextMonday, 7)
	require.NoError(t, err)
	assert.False(t, h.TowerView(w46).CanJump)
	_, err = save.HeroApply(action, 0, nextMonday, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	winHeroBattle(t, save, 0)
	require.Equal(t, 1, h.Tower.Floor)
	assert.False(t, h.TowerView(w46).CanJump)
	_, err = save.HeroApply(action, 0, nextMonday, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, 1, h.Tower.Floor)
}

func TestTowerJumpInventoryLimit(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	h := save.Hero
	h.Steps = TowerUnlockSteps
	h.Tower = &StarTower{Week: "2026-W45", BestFloor: 18}
	save.Sect.Res.Stone, h.Essence = math.MaxInt-10, math.MaxInt-2
	view := h.View(save.Sect, 0, weekMonday).Tower
	assert.Equal(t, 10, view.JumpStone)
	assert.Equal(t, 2, view.JumpEssence)
	w := view.Week
	evs, err := save.HeroApply(HeroAction{Type: "tower_jump", ExpectedWeek: &w}, 0, weekMonday, 0)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "hero_tower_jump", N: 15, Stone: 10, Essence: 2}}, evs)
	assert.Equal(t, math.MaxInt, save.Sect.Res.Stone)
	assert.Equal(t, math.MaxInt, h.Essence)
}

func TestTowerStaleDailyBoardAndFrozenDeadline(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	week := "2026-W53"
	h.Steps = TowerUnlockSteps
	h.Tower = &StarTower{Week: week, BestFloor: 18}
	save.Sect.Daily.Day = "2027-01-04"
	before, err := save.Encode()
	require.NoError(t, err)
	_, err = save.HeroApply(HeroAction{Type: "tower_jump", ExpectedWeek: &week}, 3600, "2027-01-03", 0)
	require.ErrorIs(t, err, ErrStaleState)
	after, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	h.Battle = &HeroBattle{TowerFloor: 1, Week: week}
	view := h.View(save.Sect, 3600, "2027-01-04").Tower
	assert.Equal(t, week, view.Week)
	assert.Zero(t, view.Ends)
}

func TestTowerJumpRejectsImpossibleRecord(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	h := save.Hero
	h.Steps = TowerUnlockSteps
	h.Tower = &StarTower{Week: "2026-W45", Floor: maxTowerFloor + 1}
	week := "2026-W46"
	assert.False(t, h.TowerView(week).CanJump)
	stone := save.Sect.Res.Stone
	_, err := save.HeroApply(HeroAction{Type: "tower_jump", ExpectedWeek: &week}, 0, nextMonday, 0)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, stone, save.Sect.Res.Stone)
	assert.Zero(t, h.Essence)
}

func TestTowerBossOverflowAfterBaseReward(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h, s := save.Hero, save.Sect
	h.Steps = TowerUnlockSteps
	h.Tower = &StarTower{Week: "2026-W45", Floor: 4}
	for i := 1; i <= MaxGearBag; i++ {
		h.GearBag = append(h.GearBag, &Gear{Id: i, Slot: EquipRobe})
	}
	h.NextGear = MaxGearBag
	h.Essence = math.MaxInt - 33
	s.Pills[PillBreak], s.Rare[RareFruit] = math.MaxInt, math.MaxInt
	trialAct(t, save, HeroAction{Type: "tower"}, weekMonday)
	evs := winHeroBattle(t, save, 0)
	assert.Equal(t, 5, h.Tower.Floor)
	assert.Equal(t, math.MaxInt, h.Essence)
	assert.Contains(t, evs, Ev{K: "hero_essence", N: 32})
	assert.Contains(t, evs, Ev{K: "hero_essence", N: 1})
	assert.Equal(t, math.MaxInt, s.Pills[PillBreak])
	assert.Equal(t, math.MaxInt, s.Rare[RareFruit])
	assert.False(t, hasEv(evs, "pill"))
	assert.False(t, hasEv(evs, "rare"))
}
