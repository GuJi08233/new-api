package wendao

import (
	"math"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const formationStart = int64(1704067200) // 2024-01-01 00:00 UTC

func TestBeastFormationDailyEnemies(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	before, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, before, "beast_formation")
	board := sv.BeastFormationView(1, formationStart)
	require.NotNil(t, board)
	assert.Equal(t, "2024-01-01", board.Day)
	assert.Equal(t, [3]int{3, 1, 4}, board.Enemies)
	assert.False(t, board.Claimed)
	assert.Nil(t, board.Result)
	assert.Equal(t, board, sv.BeastFormationView(1, formationStart+86399))
	assert.NotEqual(t, board.Enemies, sv.BeastFormationView(2, formationStart).Enemies)
	assert.NotEqual(t, board.Enemies, sv.BeastFormationView(1, formationStart+86400).Enemies)
	assert.Nil(t, sv.BeastFormationView(0, formationStart))
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
}

func TestBeastFormationLaneRewards(t *testing.T) {
	// 固定三位玩家的阵面，覆盖五种相克和相反方向。
	for _, tc := range []struct {
		name           string
		user           int
		enemies, picks [3]int
		broken         [3]bool
		wins, bonus    int
		gain           Cost
		essence        int
	}{
		{"none", 1, [3]int{3, 1, 4}, [3]int{0, 1, 2}, [3]bool{}, 0, 0, Cost{Stone: 40, Herb: 20, Ore: 12}, 5},
		{"metal beats wood", 1, [3]int{3, 1, 4}, [3]int{1, 0, 2}, [3]bool{false, true, false}, 1, 20, Cost{Stone: 48, Herb: 24, Ore: 14}, 6},
		{"water beats fire and wood beats earth", 1, [3]int{3, 1, 4}, [3]int{2, 3, 1}, [3]bool{true, false, true}, 2, 45, Cost{Stone: 58, Herb: 29, Ore: 17}, 7},
		{"all three", 1, [3]int{3, 1, 4}, [3]int{2, 0, 1}, [3]bool{true, true, true}, 3, 80, Cost{Stone: 72, Herb: 36, Ore: 22}, 9},
		{"earth beats water", 2, [3]int{2, 4, 1}, [3]int{4, 1, 0}, [3]bool{true, true, true}, 3, 80, Cost{Stone: 72, Herb: 36, Ore: 22}, 9},
		{"fire beats metal", 3, [3]int{4, 2, 0}, [3]int{1, 4, 3}, [3]bool{true, true, true}, 3, 80, Cost{Stone: 72, Herb: 36, Ore: 22}, 9},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			sv.Hero.Last, sv.Sect.Res = formationStart, Cost{}
			sv.Hero.BeastFormationCount, sv.Hero.BeastFormationPerfect = 9, 2
			a := HeroAction{Type: "beast_formation", UserID: tc.user, RequestId: "first", ExpectedDay: "2024-01-01", Picks: tc.picks[:]}
			evs, err := sv.HeroApply(a, formationStart, "2023-12-31", 0)
			require.NoError(t, err)
			assert.Equal(t, tc.gain, sv.Sect.Res)
			assert.Equal(t, tc.essence, sv.Hero.Essence)
			assert.Contains(t, evs, Ev{K: "hero_essence", N: tc.essence})
			assert.Contains(t, evs, Ev{K: "hero_beast_formation", N: tc.wins, V: tc.bonus})
			v := sv.BeastFormationView(tc.user, formationStart)
			require.NotNil(t, v)
			assert.True(t, v.Claimed)
			assert.Equal(t, &BeastFormationResult{
				Day: a.ExpectedDay, Enemies: tc.enemies, Picks: tc.picks, Broken: tc.broken,
				Wins: tc.wins, BonusPct: tc.bonus, Perfect: tc.wins == 3, Gain: tc.gain, Essence: tc.essence,
			}, v.Result)
			assert.Equal(t, 10, v.Count)
			assert.Equal(t, 2+boolInt(tc.wins == 3), v.Perfect)
			assert.Equal(t, [3]ArrayMilestone{{3, true}, {10, true}, {25, false}}, v.Milestones)
			a.RequestId = "again"
			_, err = sv.HeroApply(a, formationStart+1, "2024-01-01", 0)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Equal(t, v, sv.BeastFormationView(tc.user, formationStart+1))
			assert.Equal(t, tc.gain, sv.Sect.Res)
		})
	}
}

func TestBeastFormationSchema23AndMilestones(t *testing.T) {
	sv, err := ParseSave(`{"schema":23,"sect":{"version":1},"hero":{"class":"warrior","layer":1}}`)
	require.NoError(t, err)
	now := formationStart + 86399
	for i, at := range []int{3, 10, 25} {
		sv.Hero.BeastFormationCount = at - 1
		board := sv.BeastFormationView(1, now)
		require.NotNil(t, board)
		assert.False(t, board.Milestones[i].Lit)
		var picks [3]int
		for lane, enemy := range board.Enemies {
			require.GreaterOrEqual(t, enemy, 0)
			require.Less(t, enemy, 5)
			picks[lane] = [5]int{3, 0, 4, 2, 1}[enemy]
		}
		_, err = sv.HeroApply(HeroAction{Type: "beast_formation", UserID: 1, RequestId: board.Day,
			ExpectedDay: board.Day, Picks: picks[:]}, now, board.Day, 0)
		require.NoError(t, err)
		raw, err := sv.Encode()
		require.NoError(t, err)
		sv, err = ParseSave(raw)
		require.NoError(t, err)
		assert.Equal(t, 23, sv.Schema)
		done := sv.BeastFormationView(1, now)
		require.NotNil(t, done.Result)
		assert.True(t, done.Result.Perfect)
		assert.Equal(t, picks, done.Result.Picks)
		next := sv.BeastFormationView(1, now+1)
		require.NotNil(t, next)
		assert.False(t, next.Claimed)
		assert.Nil(t, next.Result)
		assert.Equal(t, at, next.Count)
		assert.Equal(t, i+1, next.Perfect)
		for j, m := range next.Milestones {
			assert.Equal(t, j <= i, m.Lit)
		}
		now += 86400
	}
}

func TestBeastFormationRejectedBeforeSettlement(t *testing.T) {
	const day = "2024-01-01"
	for _, tc := range []struct {
		name string
		edit func(*Save, *HeroAction)
		want error
	}{
		{"user", func(_ *Save, a *HeroAction) { a.UserID = 0 }, ErrAction},
		{"missing day", func(_ *Save, a *HeroAction) { a.ExpectedDay = "" }, ErrAction},
		{"blank id", func(_ *Save, a *HeroAction) { a.RequestId = " " }, ErrAction},
		{"long id", func(_ *Save, a *HeroAction) { a.RequestId = strings.Repeat("a", RequestIdMaxLen+1) }, ErrAction},
		{"stale", func(_ *Save, a *HeroAction) { a.ExpectedDay = "2023-12-31" }, ErrStaleState},
		{"short", func(_ *Save, a *HeroAction) { a.Picks = []int{0, 1} }, ErrAction},
		{"extra", func(_ *Save, a *HeroAction) { a.Picks = []int{0, 1, 2, 3} }, ErrAction},
		{"duplicate", func(_ *Save, a *HeroAction) { a.Picks = []int{2, 0, 2} }, ErrAction},
		{"negative", func(_ *Save, a *HeroAction) { a.Picks = []int{-1, 1, 2} }, ErrAction},
		{"outside", func(_ *Save, a *HeroAction) { a.Picks = []int{2, 1, 5} }, ErrAction},
		{"battle", func(s *Save, _ *HeroAction) { s.Hero.Battle = &HeroBattle{} }, ErrUnavailable},
		{"full", func(s *Save, _ *HeroAction) {
			s.Sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
			s.Hero.Essence = math.MaxInt
		}, ErrItemLimit},
		{"hero day", func(s *Save, _ *HeroAction) { s.Hero.Day = "2024-01-02" }, ErrStaleState},
		{"daily", func(s *Save, _ *HeroAction) { s.Sect.Daily.Day = "2024-01-02" }, ErrStaleState},
		{"missing report", func(s *Save, _ *HeroAction) { s.Hero.BeastFormationDay = day }, ErrStaleState},
		{"corrupt stamp", func(s *Save, _ *HeroAction) { s.Hero.BeastFormationDay = "2023-12-" }, ErrStaleState},
		{"future stamp", func(s *Save, _ *HeroAction) { s.Hero.BeastFormationDay = "2024-01-02" }, ErrStaleState},
		{"future report", func(s *Save, _ *HeroAction) { s.Hero.BeastFormationResult = &BeastFormationResult{Day: "2024-01-02"} }, ErrStaleState},
		{"seen", func(s *Save, _ *HeroAction) { s.Seen = formationStart + 1 }, ErrStaleState},
		{"hero clock", func(s *Save, _ *HeroAction) { s.Hero.Last = formationStart + 1 }, ErrStaleState},
		{"sect clock", func(s *Save, _ *HeroAction) { s.Sect.Last = formationStart + 1 }, ErrStaleState},
		{"created", func(s *Save, _ *HeroAction) { s.Sect.Created = formationStart + 1 }, ErrStaleState},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			a := HeroAction{Type: "beast_formation", UserID: 1, RequestId: "try", ExpectedDay: day, Picks: []int{0, 1, 2}}
			tc.edit(sv, &a)
			before, err := sv.Encode()
			require.NoError(t, err)
			_, err = sv.HeroApply(a, formationStart, day, 0)
			require.ErrorIs(t, err, tc.want)
			after, err := sv.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}

func TestBeastFormationSaturatedProgressAndPartialStock(t *testing.T) {
	sv := newHeroSave(t, dungeon.ClassWarrior)
	sv.Hero.Last = formationStart
	sv.Sect.Res = Cost{Stone: math.MaxInt - 1, Herb: math.MaxInt, Ore: math.MaxInt - 2}
	sv.Hero.BeastFormationCount, sv.Hero.BeastFormationPerfect, sv.Hero.Essence = math.MaxInt, math.MaxInt, math.MaxInt
	a := HeroAction{Type: "beast_formation", UserID: 1, RequestId: "cap", ExpectedDay: "2024-01-01", Picks: []int{2, 0, 1}}
	evs, err := sv.HeroApply(a, formationStart, a.ExpectedDay, 0)
	require.NoError(t, err)
	r := sv.Hero.BeastFormationResult
	require.NotNil(t, r)
	assert.True(t, r.Capped)
	assert.Equal(t, Cost{Stone: 1, Ore: 2}, r.Gain)
	assert.Zero(t, r.Essence)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: 1}, {K: "res", S: "ore", N: 2}, {K: "hero_beast_formation", N: 3, V: 80}}, evs)
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}, sv.Sect.Res)
	assert.Equal(t, math.MaxInt, sv.Hero.Essence)
	assert.Equal(t, math.MaxInt, sv.Hero.BeastFormationCount)
	assert.Equal(t, math.MaxInt, sv.Hero.BeastFormationPerfect)
}
