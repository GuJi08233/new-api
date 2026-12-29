package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/doufa"
	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 2026-11-02 是周一(第 45 周)，11-08 是同一周的周日，11-09 起是第 46 周。
const (
	weekMonday = "2026-11-02"
	weekSunday = "2026-11-08"
	nextMonday = "2026-11-09"
	thirdWeek  = "2026-11-16"
)

func trialAct(t *testing.T, save *Save, a HeroAction, day string) []Ev {
	t.Helper()
	if a.Type == "flee" && save.Hero != nil && save.Hero.Battle != nil {
		a.BattleToken = save.Hero.Battle.Token
	}

	evs, err := save.HeroApply(a, 0, day, 7)
	require.NoError(t, err)
	return evs
}

// winTrial 验证跨周与首次奖励结算；输入重放在接口中核对。
func winTrial(t *testing.T, save *Save, day string) []Ev {
	t.Helper()
	return winHeroBattle(t, save, -1)
}

// 周按服务器本地日期的 ISO 周算，周一换周；不是日期时没有周。
func TestWeekOf(t *testing.T) {
	week, index := WeekOf(weekMonday)
	assert.Equal(t, "2026-W45", week)
	sunday, same := WeekOf(weekSunday)
	assert.Equal(t, week, sunday)
	assert.Equal(t, index, same)
	next, after := WeekOf(nextMonday)
	assert.Equal(t, "2026-W46", next)
	assert.Equal(t, index+1, after)
	none, _ := WeekOf("d1")
	assert.Empty(t, none)

	nextWeek := time.Date(2026, 11, 9, 0, 0, 0, 0, time.Local).Unix()
	assert.Equal(t, nextWeek, WeekEnd(weekMonday))
	assert.Equal(t, nextWeek, WeekEnd(weekSunday))
	assert.Equal(t, time.Date(2026, 11, 16, 0, 0, 0, 0, time.Local).Unix(), WeekEnd(nextMonday))
}

// 打败第一章首领以后开放；三关是这一章的遭遇、强敌与首领，各带一种不同的天象，敌人强度与奖励照天象和节点算。
func TestWeeklyTrialsOpenAfterTheFirstBoss(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	assert.Nil(t, h.View(save.Sect, 0, weekMonday).Weekly)
	_, err := save.HeroApply(HeroAction{Type: "trial", Index: 1}, 0, weekMonday, 1)
	assert.ErrorIs(t, err, ErrUnavailable)

	clearChapters(h, 1)
	trialAct(t, save, HeroAction{Type: "sync"}, weekMonday)
	w := h.Weekly
	require.NotNil(t, w)
	assert.Equal(t, "2026-W45", w.Week)
	assert.Equal(t, 0, w.Chapter)
	assert.Equal(t, []bool{false, false, false}, w.Cleared)
	assert.Equal(t, WeeklyTrial{Kind: NodeCombat, Node: "c1_backhill", Enemies: []string{"slime"}, HP: 90, Dmg: 85,
		Sign: SignBare, Reward: Cost{Stone: 60}}, w.Trials[0])
	assert.Equal(t, WeeklyTrial{Kind: NodeElite, Node: "c1_chief", Enemies: []string{"goblin_chief"}, HP: 140, Dmg: 80,
		Sign: SignIron, Reward: Cost{Stone: 120, Ore: 30, Rep: 5}, Pill: PillQi}, w.Trials[1])
	assert.Equal(t, WeeklyTrial{Kind: NodeBoss, Node: "c1_boss", Enemies: []string{"slime_king", "slime"}, HP: 63, Dmg: 72,
		Sign: SignHorde, Reward: Cost{Stone: 180, Herb: 90, Ore: 48, Rep: 12}, Pill: PillBreak}, w.Trials[2])

	view := h.View(save.Sect, 0, weekMonday).Weekly
	require.NotNil(t, view)
	assert.Equal(t, WeekEnd(weekMonday), view.Ends)

	clearChapters(h, 3)
	trialAct(t, save, HeroAction{Type: "sync"}, weekSunday)
	assert.Equal(t, 0, h.Weekly.Chapter, "the week keeps the trials it started with")
	next := h.View(save.Sect, 0, nextMonday).Weekly
	assert.Equal(t, 2, next.Chapter, "next week draws from the latest chapter whose boss is beaten")
	assert.Equal(t, "2026-W45", h.Weekly.Week, "viewing does not roll the save")
}

// 每关第一次打赢给奖励，过了的关不能再打；三关全过另给洗髓丹与一份灵药，记一周全过。输了可以再来。
func TestWeeklyTrialRewardsOnce(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	s, h := save.Sect, save.Hero
	clearChapters(h, 1)
	trialAct(t, save, HeroAction{Type: "sync"}, weekMonday)

	trialAct(t, save, HeroAction{Type: "trial", Index: 2}, weekMonday)
	require.NotNil(t, h.Battle)
	assert.Equal(t, 2, h.Battle.Trial)
	assert.Equal(t, "2026-W45", h.Battle.Week)
	trialAct(t, save, HeroAction{Type: "flee"}, weekMonday)
	assert.Equal(t, []bool{false, false, false}, h.Weekly.Cleared, "a lost trial can be tried again")

	stone, qi := s.Res.Stone, s.Pills[PillQi]
	trialAct(t, save, HeroAction{Type: "trial", Index: 2}, weekMonday)
	evs := winTrial(t, save, weekMonday)
	assert.True(t, hasEv(evs, "hero_trial"))
	assert.Equal(t, []bool{false, true, false}, h.Weekly.Cleared)
	assert.Equal(t, stone+120, s.Res.Stone)
	assert.Equal(t, qi+1, s.Pills[PillQi])
	_, err := save.HeroApply(HeroAction{Type: "trial", Index: 2}, 0, weekMonday, 3)
	assert.ErrorIs(t, err, ErrUnavailable, "a cleared trial is closed for the week")
	_, err = save.HeroApply(HeroAction{Type: "trial", Index: 4}, 0, weekMonday, 3)
	assert.ErrorIs(t, err, ErrAction)

	marrow := s.Pills[PillMarrow]
	trialAct(t, save, HeroAction{Type: "trial", Index: 1}, weekMonday)
	assert.False(t, hasEv(winTrial(t, save, weekMonday), "hero_trial_week"))
	trialAct(t, save, HeroAction{Type: "trial", Index: 3}, weekMonday)
	evs = winTrial(t, save, weekMonday)
	assert.True(t, hasEv(evs, "hero_trial_week"))
	assert.True(t, hasEv(evs, "rare"))
	assert.Equal(t, marrow+1, s.Pills[PillMarrow])
	assert.Equal(t, 1, h.Weekly.Weeks)
	assert.Equal(t, 0, h.Weekly.left())
}

// 有一场试炼没打完时不换周：周日开战、周一打赢，记在开战那一周；之后的操作才换到新的一周，全过的周数留着。连着换两周也一样。
func TestWeeklyTrialAcrossTheWeekBoundary(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassRanger)
	h := save.Hero
	clearChapters(h, 1)
	trialAct(t, save, HeroAction{Type: "sync"}, weekMonday)
	h.Weekly.Cleared = []bool{true, true, false}

	trialAct(t, save, HeroAction{Type: "trial", Index: 3}, weekSunday)
	trialAct(t, save, HeroAction{Type: "sync"}, nextMonday)
	assert.Equal(t, "2026-W45", h.Weekly.Week, "no rollover while the trial is being fought")
	view := h.View(save.Sect, 0, nextMonday).Weekly
	require.NotNil(t, view)
	assert.Equal(t, "2026-W45", view.Week)
	assert.Zero(t, view.Ends, "a pending trial must not show the new week's deadline")
	evs := winTrial(t, save, nextMonday)
	assert.True(t, hasEv(evs, "hero_trial_week"), "the win counts for the week it started in")
	assert.Equal(t, 1, h.Weekly.Weeks)

	trialAct(t, save, HeroAction{Type: "sync"}, nextMonday)
	assert.Equal(t, "2026-W46", h.Weekly.Week)
	assert.Equal(t, []bool{false, false, false}, h.Weekly.Cleared)
	assert.Equal(t, 1, h.Weekly.Weeks, "the count of fully cleared weeks carries over")
	assert.Equal(t, SignBlessed, h.Weekly.Trials[0].Sign, "the signs rotate every week")

	trialAct(t, save, HeroAction{Type: "sync"}, thirdWeek)
	assert.Equal(t, "2026-W47", h.Weekly.Week)
	assert.Equal(t, 1, h.Weekly.Weeks)
	_, err := save.HeroApply(HeroAction{Type: "trial", Index: 1}, 0, "d1", 3)
	assert.NoError(t, err, "a day that is not a date keeps the stored week")
}

// 空明不带丹符、随行弟子与灵兽；天助让主角开战多些力量与护体。
func TestWeeklySignsChangeTheHeroSide(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	s, h := save.Sect, save.Hero
	clearChapters(h, 1)
	h.Potions[dungeon.PotionFire] = 1
	week, index := WeekOf(weekMonday)
	h.Weekly = newWeekly(week, index, 0)
	require.Equal(t, SignBare, h.Weekly.Trials[0].Sign)

	_, err := save.HeroApply(HeroAction{Type: "trial", Index: 1, Team: []int{s.Disciples[0].Id}}, 0, weekMonday, 3)
	assert.ErrorIs(t, err, ErrAction, "no companions under the bare sign")
	trialAct(t, save, HeroAction{Type: "trial", Index: 1}, weekMonday)
	assert.Empty(t, h.Battle.Carried, "potions stay in the bag")
	assert.Equal(t, 1, h.Potions[dungeon.PotionFire])
	assert.Zero(t, h.Battle.Beast)
	trialAct(t, save, HeroAction{Type: "flee"}, weekMonday)

	h.Weekly = newWeekly(week, index+1, 0)
	require.Equal(t, SignBlessed, h.Weekly.Trials[0].Sign)
	trialAct(t, save, HeroAction{Type: "trial", Index: 1}, weekMonday)
	assert.Equal(t, 5*(h.Strength()+2)+10, h.Battle.Fight.Setup.Mods.Damage)
	assert.Equal(t, h.Block()+12, h.Battle.Fight.Setup.Mods.Vigor)
	assert.Equal(t, []string{dungeon.PotionFire}, h.Battle.Carried, "other signs carry potions as usual")
}

func TestWeeklyStaleTrialDoesNotSpendPotions(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	clearChapters(h, 1)
	h.Potions[dungeon.PotionFire] = 1
	h.Buffs[ElixirGuard] = &Buff{Power: 8, Left: 3}
	trialAct(t, save, HeroAction{Type: "sync"}, weekSunday)
	old := h.Weekly
	require.Equal(t, SignBare, old.Trials[0].Sign)
	action := HeroAction{Type: "trial", Index: 1, ExpectedWeek: &old.Week}
	_, err := save.HeroApply(action, 0, nextMonday, 7)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, h.Battle)
	assert.Equal(t, 1, h.Potions[dungeon.PotionFire])
	assert.Equal(t, 3, h.Buffs[ElixirGuard].Left)

	current := h.View(save.Sect, 0, nextMonday).Weekly
	require.Equal(t, SignBlessed, current.Trials[0].Sign)
	action.ExpectedWeek = &current.Week
	trialAct(t, save, action, nextMonday)
	require.NotNil(t, h.Battle)
	assert.Equal(t, "2026-W46", h.Battle.Week)
	assert.Equal(t, []string{dungeon.PotionFire}, h.Battle.Carried)
	assert.Zero(t, h.Potions[dungeon.PotionFire])
	assert.Equal(t, 2, h.Buffs[ElixirGuard].Left)
}

func TestWeeklyRollbackAcrossISOYear(t *testing.T) {
	const sunday, monday = "2027-01-03", "2027-01-04"
	week, index := WeekOf(sunday)
	require.Equal(t, "2026-W53", week)
	next, nextIndex := WeekOf(monday)
	require.Equal(t, "2027-W01", next)
	assert.Equal(t, index+1, nextIndex)
	save := newHeroSave(t, dungeon.ClassMage)
	h := save.Hero
	clearChapters(h, 1)
	// 旧档只有试炼周次，没有主角日键或星渊塔进度。
	h.Weekly = newWeekly(next, nextIndex, 0)
	h.Weekly.Cleared[0] = true
	before, err := save.Encode()
	require.NoError(t, err)
	view := h.View(save.Sect, 0, sunday).Weekly
	require.NotNil(t, view)
	assert.Equal(t, next, view.Week)
	assert.Zero(t, view.Ends)
	for _, a := range []HeroAction{{Type: "sync"}, {Type: "trial", Index: 1, ExpectedWeek: &week}} {
		_, err = save.HeroApply(a, 3600, sunday, 1)
		require.ErrorIs(t, err, ErrStaleState)
	}
	after, err := save.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	// 第 53 周本身也是有效的回拨屏障，即使没有其他周次或日键。
	h.Weekly = newWeekly(week, index, 0)
	h.Weekly.Cleared[0] = true
	_, err = save.HeroApply(HeroAction{Type: "sync"}, 3600, "2026-12-27", 1)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, week, h.Weekly.Week)
	assert.True(t, h.Weekly.Cleared[0])
	trialAct(t, save, HeroAction{Type: "sync"}, "2026-12-28")
	assert.Equal(t, week, h.Weekly.Week)
	assert.True(t, h.Weekly.Cleared[0])
	// 不存在的第 53 周不应卡住旧档。
	h.Weekly.Week = "2027-W53"
	trialAct(t, save, HeroAction{Type: "sync"}, monday)
	assert.Equal(t, next, h.Weekly.Week)
}

func TestWeeklyInvalidSnapshotCannotStart(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	h := save.Hero
	clearChapters(h, 1)
	trialAct(t, save, HeroAction{Type: "sync"}, weekMonday)
	h.Weekly.Cleared = []bool{false}
	assert.NotContains(t, todoKeys(save.Agenda(0, weekMonday).Todos), "trial")
	h.Potions[dungeon.PotionHeal] = 1
	_, err := save.HeroApply(HeroAction{Type: "trial", Index: 2}, 0, weekMonday, 7)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Nil(t, h.Battle)
	assert.Equal(t, 1, h.Potions[dungeon.PotionHeal])
	h.Weekly.Cleared = []bool{true, false, false}
	h.Weekly.Trials[1].Kind = NodeCombat
	_, err = save.HeroApply(HeroAction{Type: "trial", Index: 2}, 0, weekMonday, 7)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Nil(t, h.Battle)
	assert.Equal(t, 1, h.Potions[dungeon.PotionHeal])
}

func TestWeeklySyncCannotRebuildAnActiveTrial(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassWarrior)
	clearChapters(save.Hero, 1)
	trialAct(t, save, HeroAction{Type: "trial", Index: 3}, weekSunday)
	save.Hero.Weekly = nil
	data, err := save.Encode()
	require.NoError(t, err)
	save, err = ParseSave(data)
	require.NoError(t, err)
	assert.Nil(t, save.Hero.View(save.Sect, 0, weekSunday).Weekly)
	trialAct(t, save, HeroAction{Type: "sync"}, weekSunday)
	assert.Nil(t, save.Hero.Weekly)
	evs, err := save.FinishHeroFight(duelWon, 1)
	require.ErrorIs(t, err, ErrBattleMoved)
	assert.Empty(t, evs)
	assert.Zero(t, save.Hero.Stats.Wins)
	trialAct(t, save, HeroAction{Type: "flee"}, weekSunday)
	trialAct(t, save, HeroAction{Type: "sync"}, nextMonday)
	require.NotNil(t, save.Hero.Weekly)
	assert.Equal(t, "2026-W46", save.Hero.Weekly.Week)
}

func TestWeeklyInvalidSettlementIsAtomic(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*Hero)
	}{
		{"wrong week", func(h *Hero) { h.Battle.Week = "2026-W44" }},
		{"future issue", func(h *Hero) { h.Battle.Fight.Issued = 101 }},
		{"negative payout", func(h *Hero) { h.Weekly.Trials[2].Reward.Stone = -1 }},
		{"different trial", func(h *Hero) { h.Battle.Trial = 1 }},
		{"already cleared", func(h *Hero) { h.Weekly.Cleared[2] = true }},
		{"truncated flags", func(h *Hero) { h.Weekly.Cleared = h.Weekly.Cleared[:2] }},
		{"missing trial", func(h *Hero) { h.Weekly.Trials = h.Weekly.Trials[:2] }},
		{"missing week", func(h *Hero) { h.Weekly = nil }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := newHeroSave(t, dungeon.ClassMage)
			clearChapters(save.Hero, 1)
			trialAct(t, save, HeroAction{Type: "trial", Index: 3}, weekSunday)
			tc.change(save.Hero)
			before, err := save.Encode()
			require.NoError(t, err)
			evs, err := save.FinishHeroFight(&doufa.Fight{Over: true, Won: true}, 100)
			require.ErrorIs(t, err, ErrBattleMoved)
			assert.Empty(t, evs)
			after, err := save.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}

func TestWeeklyChestAtCapacity(t *testing.T) {
	save := newHeroSave(t, dungeon.ClassMage)
	h, s := save.Hero, save.Sect
	clearChapters(h, 1)
	trialAct(t, save, HeroAction{Type: "trial", Index: 3}, weekSunday)
	h.Weekly.Cleared = []bool{true, true, false}
	h.Weekly.Weeks = math.MaxInt
	s.Res = Cost{Stone: math.MaxInt - 1, Herb: math.MaxInt, Ore: math.MaxInt, Rep: math.MaxInt}
	s.Pills[PillMarrow], s.Pills[PillBreak] = math.MaxInt, math.MaxInt
	for _, key := range RareKeys {
		s.Rare[key] = math.MaxInt
	}
	evs := winTrial(t, save, weekSunday)
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt, Rep: math.MaxInt}, s.Res)
	assert.Contains(t, evs, Ev{K: "res", S: "stone", N: 1})
	assert.Equal(t, math.MaxInt, h.Weekly.Weeks)
	assert.True(t, hasEv(evs, "hero_trial_week"))
	assert.False(t, hasEv(evs, "pill"))
	assert.False(t, hasEv(evs, "rare"))
	assert.Equal(t, math.MaxInt, s.Pills[PillMarrow])
	assert.Equal(t, math.MaxInt, s.Pills[PillBreak])
	for _, key := range RareKeys {
		assert.Equal(t, math.MaxInt, s.Rare[key])
	}
}
