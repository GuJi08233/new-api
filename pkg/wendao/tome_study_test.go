package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func tomeSect(now int64, levels ...int) *Sect {
	s := NewSect(23, now)
	s.Buildings[BuildingHall] = ManualMinHall
	for i, level := range levels {
		s.Manuals = append(s.Manuals, &SectManual{Id: s.NextId, School: ManualSchools[i], Level: level})
		s.NextId++
	}
	return s
}

func TestTomeStudyUTCDailyAndActualGain(t *testing.T) {
	now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC).Unix()
	s := tomeSect(now, 1, 2)
	hero := &Hero{Layer: 1}
	v := s.View(now).TomeStudy
	require.NotNil(t, v)
	assert.Equal(t, "2026-12-25", v.Day)
	assert.Equal(t, now+1, v.ResetAt)
	assert.Zero(t, v.Note)
	assert.False(t, v.StudiedToday)
	a := Action{Type: "tome_study", ExpectedDay: v.Day, RequestId: "friday"}
	before, rng := s.Res, s.Rng
	_, err := s.ApplyWithHero(a, now, hero)
	require.NoError(t, err)
	got := s.View(now).TomeStudy
	assert.True(t, got.StudiedToday)
	assert.Equal(t, 1, got.Days)
	assert.Equal(t, 6, got.Note)
	assert.Equal(t, 18, got.Stone)
	assert.Equal(t, 7.0, got.Exp)
	assert.Equal(t, got.Exp, hero.Exp)
	before.Stone += 18
	assert.Equal(t, before, s.Res)
	assert.Equal(t, rng, s.Rng)

	s.Res = Cost{Stone: 1200, Ore: 400, Rep: 140}
	_, err = s.Apply(Action{Type: "upgrade_manual", Id: s.Manuals[0].Id, ExpectedLevel: 1}, now)
	require.NoError(t, err)
	upgraded := s.View(now).TomeStudy
	assert.Equal(t, 4, upgraded.TotalLevel)
	assert.Equal(t, got.Note, upgraded.Note)
	assert.Equal(t, got.Stone, upgraded.Stone)
	assert.Equal(t, got.Exp, upgraded.Exp)
	a.RequestId = "retry"
	for _, at := range []int64{now, now + 1} {
		_, err = s.ApplyWithHero(a, at, hero)
		assert.ErrorIs(t, err, ErrStaleState)
	}
	assert.Equal(t, now, s.Last)
	assert.Equal(t, 7.0, hero.Exp)
	assert.Zero(t, s.Res)

	next := s.View(now + 1).TomeStudy
	assert.False(t, next.StudiedToday)
	assert.Zero(t, next.Note)
	assert.Equal(t, 1, next.Days)
	assert.Equal(t, 20, next.Stone)
	assert.Equal(t, 8.0, next.Exp)
	hero.Layer = MaxLayer
	hero.Exp = ExpNeed(hero.Realm, hero.Layer) - 0.5
	a.ExpectedDay, a.RequestId = "2026-12-26", "saturday"
	_, err = s.ApplyWithHero(a, now+1, hero)
	require.NoError(t, err)
	assert.Equal(t, 0.5, s.View(now+1).TomeStudy.Exp)
	assert.True(t, hero.Bottleneck())
	assert.Equal(t, 7, s.View(now+1).TomeStudy.Note)

	// 跳过一天仍是累计第三天，境界圆满时只给灵石和批注。
	a.ExpectedDay, a.RequestId = "2026-12-28", "monday"
	_, err = s.ApplyWithHero(a, now+1+2*86400, hero)
	require.NoError(t, err)
	third := s.View(now + 1 + 2*86400).TomeStudy
	assert.Equal(t, 3, third.Days)
	assert.Zero(t, third.Exp)
	assert.NotZero(t, third.Note)
	_, err = s.ApplyWithHero(Action{Type: a.Type, ExpectedDay: v.Day, RequestId: "rollback"}, now, hero)
	assert.ErrorIs(t, err, ErrUnavailable)
}

func TestTomeStudyRequiresManualAndCurrentDayBeforeTick(t *testing.T) {
	const now = int64(946684800)
	s := tomeSect(now-3600, 3)
	s.Buildings[BuildingHall]--
	assert.Nil(t, s.View(now).TomeStudy)
	for _, a := range []Action{
		{Type: "tome_study", ExpectedDay: "2000-01-01", RequestId: "study"},
		{Type: "tome_milestone_claim", Tier: 1, RequestId: "claim"},
	} {
		_, err := s.Apply(a, now)
		assert.ErrorIs(t, err, ErrUnavailable)
		_, err = tomeSect(now).Apply(a, now)
		assert.ErrorIs(t, err, ErrUnavailable)
	}
	s.Buildings[BuildingHall]++
	original, err := common.Marshal(s)
	require.NoError(t, err)
	for _, day := range []string{"", "1999-12-31", "2000-01-02"} {
		_, err = s.Apply(Action{Type: "tome_study", ExpectedDay: day, RequestId: "study"}, now)
		assert.ErrorIs(t, err, ErrStaleState)
	}
	for _, tier := range []int{-1, 0, 4, math.MaxInt} {
		_, err = s.Apply(Action{Type: "tome_milestone_claim", Tier: tier, RequestId: "claim"}, now)
		assert.ErrorIs(t, err, ErrAction)
	}
	after, err := common.Marshal(s)
	require.NoError(t, err)
	assert.JSONEq(t, string(original), string(after))
}

func TestTomeStudyMilestoneThresholdsAndSeals(t *testing.T) {
	const now = int64(946684800)
	for _, tc := range []struct {
		levels                   []int
		tier, total, stone, herb int
	}{
		{[]int{3}, 1, 3, 90, 40},
		{[]int{5, 3}, 2, 8, 180, 90},
		{[]int{5, 5, 5}, 3, 15, 320, 160},
	} {
		s := tomeSect(now, tc.levels...)
		last := s.Manuals[len(s.Manuals)-1]
		last.Level--
		a := Action{Type: "tome_milestone_claim", Tier: tc.tier, RequestId: "claim"}
		before := s.Res
		assert.False(t, s.View(now).TomeStudy.Milestones[tc.tier-1].Claimable)
		_, err := s.Apply(a, now)
		assert.ErrorIs(t, err, ErrUnavailable)
		assert.Equal(t, before, s.Res)

		last.Level++
		v := s.View(now).TomeStudy
		assert.Equal(t, tc.total, v.TotalLevel)
		require.Len(t, v.Milestones, 3)
		assert.True(t, v.Milestones[tc.tier-1].Claimable)
		_, err = s.Apply(a, now)
		require.NoError(t, err)
		before.Stone += tc.stone
		before.Herb += tc.herb
		assert.Equal(t, before, s.Res)
		a.RequestId = "duplicate"
		_, err = s.Apply(a, now+86400)
		assert.ErrorIs(t, err, ErrUnavailable)
		assert.Equal(t, before, s.Res)
		for _, m := range s.View(now + 86400).TomeStudy.Milestones {
			assert.Equal(t, m.Tier == tc.tier, m.Claimed)
			assert.Equal(t, m.Tier < tc.tier, m.Claimable)
		}
	}
}

func TestTomeStudySave23AndStockLimits(t *testing.T) {
	const now = int64(946684800)
	sv := &Save{Sect: tomeSect(now, 5, 3)}
	old, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, old, "tome_study")
	sv, err = ParseSave(old)
	require.NoError(t, err)
	require.Equal(t, 23, sv.Schema)
	s := sv.Sect
	assert.Zero(t, s.View(now).TomeStudy.Days)
	assert.Nil(t, s.TomeStudy)
	s.Res.Herb = math.MaxInt
	claim := Action{Type: "tome_milestone_claim", Tier: 2, RequestId: "claim"}
	_, err = s.Apply(claim, now)
	assert.ErrorIs(t, err, ErrItemLimit)
	assert.True(t, s.View(now).TomeStudy.Milestones[1].Claimable)
	s.Res.Herb = 0
	_, err = s.Apply(claim, now)
	require.NoError(t, err)
	s.Res.Stone = math.MaxInt - 1
	study := Action{Type: "tome_study", ExpectedDay: "2000-01-01", RequestId: "study"}
	_, err = s.Apply(study, now)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, s.Res.Stone)
	assert.Equal(t, 1, s.View(now).TomeStudy.Stone)
	assert.Zero(t, s.View(now).TomeStudy.Exp)
	encoded, err := sv.Encode()
	require.NoError(t, err)
	reloaded, err := ParseSave(encoded)
	require.NoError(t, err)
	assert.Equal(t, 23, reloaded.Schema)
	assert.Equal(t, s.View(now).TomeStudy, reloaded.Sect.View(now).TomeStudy)
	claim.RequestId, study.RequestId = "another-claim", "another-study"
	_, err = reloaded.Sect.Apply(claim, now)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = reloaded.Sect.Apply(study, now)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestTomeStudyReceiptRequiredAndNoPartialSettlement(t *testing.T) {
	const now = int64(946684800)
	s := tomeSect(now-3600, 5, 5, 5)
	for _, a := range []Action{
		{Type: "tome_study", ExpectedDay: "2000-01-01"},
		{Type: "tome_study", ExpectedDay: "2000-01-01", RequestId: "studying", Tier: 1},
		{Type: "tome_milestone_claim", Tier: 1, RequestId: "   "},
	} {
		_, err := s.Apply(a, now)
		assert.ErrorIs(t, err, ErrAction)
	}
	assert.Equal(t, now-3600, s.Last)
	assert.Nil(t, s.TomeStudy)

	// 离线产出已把库存填满时，不能先回绕成负数再发温书奖励。
	s.Res.Stone = math.MaxInt - 1
	_, err := s.Apply(Action{Type: "tome_study", ExpectedDay: "2000-01-01", RequestId: "read"}, now)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, s.Res.Stone)
	assert.Zero(t, s.TomeStudyView(now).Stone)
	_, err = s.Apply(Action{Type: "tome_milestone_claim", Tier: 3, RequestId: "mastery"}, now)
	assert.ErrorIs(t, err, ErrItemLimit)
	assert.True(t, s.TomeStudyView(now).Milestones[2].Claimable)
}

func TestTomeStudyAllSealsSurviveReloadAndNewDay(t *testing.T) {
	const now = int64(946684800)
	sv := &Save{Sect: tomeSect(now, 5, 5, 5)}
	before := sv.Sect.Res
	for _, a := range []Action{
		{Type: "tome_milestone_claim", Tier: 3, RequestId: "third"},
		{Type: "tome_study", ExpectedDay: "2000-01-01", RequestId: "study"},
		{Type: "tome_milestone_claim", Tier: 1, RequestId: "first"},
		{Type: "tome_milestone_claim", Tier: 2, RequestId: "second"},
	} {
		_, err := sv.Sect.Apply(a, now)
		require.NoError(t, err)
		encoded, err := sv.Encode()
		require.NoError(t, err)
		sv, err = ParseSave(encoded)
		require.NoError(t, err)
	}
	before.Stone += 320 + 42 + 90 + 180
	before.Herb += 160 + 40 + 90
	assert.Equal(t, before, sv.Sect.Res)
	for _, m := range sv.Sect.View(now + 86400).TomeStudy.Milestones {
		assert.True(t, m.Claimed)
		assert.False(t, m.Claimable)
		_, err := sv.Sect.Apply(Action{Type: "tome_milestone_claim", Tier: m.Tier, RequestId: "fresh"}, now+86400)
		assert.ErrorIs(t, err, ErrUnavailable)
	}
	assert.Equal(t, before, sv.Sect.Res)
}

func TestWorldTomeRejectsRollbackAndZeroLevels(t *testing.T) {
	s := tomeSect(100, 0, 0, 0)
	assert.False(t, s.TomeStudyView(100).Milestones[0].Claimable)
	s.Manuals[0].Level = 3
	_, err := s.Apply(Action{Type: "tome_milestone_claim", Tier: 1, RequestId: "x"}, 99)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, s.TomeStudy)
}

func TestTomeStalePreviewAndHeartbeatPreserveClaim(t *testing.T) {
	s := tomeSect(100, 3)
	v := s.TomeStudyView(99)
	require.NotNil(t, v)
	assert.Equal(t, 3, v.TotalLevel)
	assert.False(t, v.Milestones[0].Claimable)
	h := &Hero{Layer: 1, Last: 101}
	a := Action{Type: "tome_milestone_claim", Tier: 1, RequestId: "x"}
	_, err := s.ApplyWithHero(a, 100, h)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Nil(t, s.TomeStudy)
	_, err = s.ApplyWithHero(a, 101, h)
	require.NoError(t, err)
	_, err = s.ApplyWithHero(a, 101, h)
	assert.ErrorIs(t, err, ErrReplayed)
}
