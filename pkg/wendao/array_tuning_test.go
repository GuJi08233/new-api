package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestArrayTuningDailyPuzzle(t *testing.T) {
	// 固定公开阵盘与对应的三至五步解，包含首尾相邻、重复点击和五连点回到原位的退步分支。
	for _, tc := range []struct {
		user, date, target int
		nodes              [5]int
		steps              []int
	}{
		{1, 24, 2, [5]int{0, 1, 0, 4, 3}, []int{0, 3, 3, 4}},
		{1, 25, 1, [5]int{4, 0, 4, 4, 4}, []int{4, 1, 3}},
		{2, 25, 3, [5]int{1, 3, 3, 0, 3}, []int{1, 2, 2, 1, 2}},
		{5, 24, 0, [5]int{3, 3, 2, 2, 3}, []int{3, 2, 1, 4}},
		{114, 24, 4, [5]int{0, 4, 4, 0, 0}, []int{4, 4, 4, 4}},
	} {
		sv, err := ParseSave(`{"schema":23,"hero":{"class":"warrior","layer":1},"sect":{"rng":{"s":20}}}`)
		require.NoError(t, err)
		at := time.Date(2026, 12, tc.date, 0, 0, 0, 0, time.UTC)
		sv.Hero.Last = at.Unix()
		rng := sv.Sect.Rng
		v := sv.Hero.ArrayTuningView(sv.Sect, tc.user, at.Unix())
		require.NotNil(t, v)
		assert.Equal(t, at.Format(time.DateOnly), v.Day)
		assert.Equal(t, tc.target, v.Target)
		assert.Equal(t, tc.nodes, v.Nodes)
		assert.False(t, v.Solved)
		assert.Zero(t, v.Solves)
		assert.Equal(t, v, sv.Hero.ArrayTuningView(sv.Sect, tc.user, at.Unix()+86399))
		raw, err := sv.Encode()
		require.NoError(t, err)
		assert.NotContains(t, raw, `"array_day"`)
		assert.NotContains(t, raw, `"array_solves"`)
		a := HeroAction{Type: "tune_array", UserID: tc.user, RequestId: "solve", ExpectedDay: v.Day, Steps: tc.steps}
		evs, err := sv.HeroApply(a, at.Unix(), v.Day, 0)
		require.NoError(t, err)
		assert.Equal(t, []Ev{{K: "res", S: "stone", N: 18}}, evs)
		assert.Equal(t, Cost{Stone: 18}, sv.Sect.Res)
		assert.Equal(t, rng, sv.Sect.Rng)
		raw, err = sv.Encode()
		require.NoError(t, err)
		sv, err = ParseSave(raw)
		require.NoError(t, err)
		assert.Equal(t, 23, sv.Schema)
		v.Solved, v.Solves = true, 1
		assert.Equal(t, v, sv.Hero.ArrayTuningView(sv.Sect, tc.user, at.Unix()))
	}
}

func TestArrayTuningMilestonesAndUTCRollover(t *testing.T) {
	const day = "2026-12-24"
	now := time.Date(2026, 12, 24, 23, 59, 59, 0, time.UTC).Unix()
	for i, at := range []int{3, 7, 14, 30} {
		sv := newHeroSave(t, dungeon.ClassWarrior)
		h := sv.Hero
		h.Last, h.ArraySolves, h.ArrayDay = now, at-1, "2026-12-20"
		sv.Sect.Res.Stone = math.MaxInt - 18
		before := h.ArrayTuningView(sv.Sect, 1, now)
		assert.Equal(t, ArrayMilestone{At: at}, before.Milestones[i])
		a := HeroAction{Type: "tune_array", UserID: 1, RequestId: "today", ExpectedDay: day, Steps: []int{4, 0, 3, 3}}
		_, err := sv.HeroApply(a, now, day, 0)
		require.NoError(t, err)
		assert.Equal(t, math.MaxInt, sv.Sect.Res.Stone)
		h.RollDaily("2026-12-25")
		assert.True(t, h.ArrayTuningView(sv.Sect, 1, now).Solved)
		next := h.ArrayTuningView(sv.Sect, 1, now+1)
		assert.Equal(t, "2026-12-25", next.Day)
		assert.False(t, next.Solved)
		assert.True(t, next.Full)
		assert.Equal(t, at, next.Solves)
		for j, badge := range next.Milestones {
			assert.Equal(t, j <= i, badge.Lit)
		}
		sv.Sect.Res.Stone = 0
		a.ExpectedDay, a.RequestId, a.Steps = next.Day, "tomorrow", []int{4, 1, 3}
		_, err = sv.HeroApply(a, now+1, next.Day, 0)
		require.NoError(t, err)
		assert.Equal(t, at+1, h.ArraySolves)
		assert.Equal(t, 18, sv.Sect.Res.Stone)
	}
}

func TestArrayTuningRejectBeforeTick(t *testing.T) {
	const day = "2026-12-25"
	now := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC).Unix()
	for _, tc := range []struct {
		name   string
		change func(*Save, *HeroAction)
		want   error
	}{
		{"no user", func(_ *Save, a *HeroAction) { a.UserID = 0 }, ErrAction},
		{"no receipt", func(_ *Save, a *HeroAction) { a.RequestId = " " }, ErrAction},
		{"no day", func(_ *Save, a *HeroAction) { a.ExpectedDay = "" }, ErrAction},
		{"old day", func(_ *Save, a *HeroAction) { a.ExpectedDay = "2026-12-24" }, ErrStaleState},
		{"empty", func(_ *Save, a *HeroAction) { a.Steps = nil }, ErrAction},
		{"negative", func(_ *Save, a *HeroAction) { a.Steps[0] = -1 }, ErrAction},
		{"out of ring", func(_ *Save, a *HeroAction) { a.Steps[0] = 5 }, ErrAction},
		{"not aligned", func(_ *Save, a *HeroAction) { a.Steps = []int{4} }, ErrAction},
		{"extra turn", func(_ *Save, a *HeroAction) { a.Steps = append(a.Steps, 0) }, ErrAction},
		{"13 solving moves", func(_ *Save, a *HeroAction) { a.Steps = append(a.Steps, make([]int, 10)...) }, ErrAction},
		{"already solved", func(s *Save, _ *HeroAction) { s.Hero.ArrayDay = day }, ErrStaleState},
		{"future solve", func(s *Save, _ *HeroAction) { s.Hero.ArrayDay = "2026-12-26" }, ErrStaleState},
		{"truncated seal", func(s *Save, _ *HeroAction) { s.Hero.ArrayDay = "2026-12-2" }, ErrStaleState},
		{"invalid seal", func(s *Save, _ *HeroAction) { s.Hero.ArrayDay = "2026-02-31" }, ErrStaleState},
		{"future settlement", func(s *Save, _ *HeroAction) { s.TickHero(now + 86400) }, ErrStaleState},
		{"same day rollback", func(s *Save, _ *HeroAction) { s.TickHero(now + 1) }, ErrStaleState},
		{"future ledger", func(s *Save, _ *HeroAction) { s.Sect.Daily.Day = "2026-12-26" }, ErrStaleState},
		{"count overflow", func(s *Save, _ *HeroAction) { s.Hero.ArraySolves = math.MaxInt }, ErrUnavailable},
		{"partial capacity", func(s *Save, _ *HeroAction) { s.Sect.Res.Stone = math.MaxInt - 17 }, ErrItemLimit},
		{"in combat", func(s *Save, _ *HeroAction) { s.Hero.Battle = &HeroBattle{} }, ErrUnavailable},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sv := newHeroSave(t, dungeon.ClassWarrior)
			sv.Hero.Last = now - 3600
			a := HeroAction{Type: "tune_array", UserID: 1, RequestId: "today", ExpectedDay: day, Steps: []int{4, 1, 3}}
			tc.change(sv, &a)
			before, err := sv.Encode()
			require.NoError(t, err)
			_, err = sv.HeroApply(a, now, day, 0)
			assert.ErrorIs(t, err, tc.want)
			after, err := sv.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}
