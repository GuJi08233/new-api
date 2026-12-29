package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDiscipleStudyRewardsPairAndLocksUTCDate(t *testing.T) {
	now := time.Date(2026, 12, 25, 23, 30, 0, 0, time.UTC).Unix()
	s := NewSect(17, now)
	s.Disciples[0].Talent, s.Disciples[1].Talent = 4, 2
	s.Disciples[0].Realm, s.Disciples[1].Realm = 2, 1
	s.Disciples[0].Trait, s.Disciples[1].Trait = TraitSteady, TraitSteady
	before := s.Res
	a := Action{Type: "disciple_study", Route: 0, Team: []int{s.Disciples[0].Id, s.Disciples[1].Id}, ExpectedDay: "2026-12-25"}
	events, err := s.Apply(a, now)
	require.NoError(t, err)
	assert.NotEmpty(t, events)
	assert.Equal(t, before.Stone+9, s.Res.Stone)
	assert.Equal(t, before.Herb+32, s.Res.Herb)
	assert.Equal(t, before.Ore+6, s.Res.Ore)
	assert.Zero(t, s.Res.Rep-before.Rep)
	report := s.DiscipleStudyLast
	require.NotNil(t, report)
	assert.Equal(t, "2026-12-25", report.Day)
	assert.Equal(t, 100, report.Fit)
	assert.Equal(t, 1, report.Anecdote)
	assert.True(t, s.View(now).DiscipleStudy.DrawnToday)

	_, err = s.Apply(a, now)
	assert.ErrorIs(t, err, ErrStaleState)
	_, err = s.Apply(Action{Type: "disciple_study", Route: 1, Team: a.Team, ExpectedDay: "2026-12-24"}, now+86400)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestDiscipleStudyValidationAndOldSaveCompatibility(t *testing.T) {
	now := time.Date(2026, 12, 25, 1, 0, 0, 0, time.UTC).Unix()
	s := NewSect(18, now)
	pair := []int{s.Disciples[0].Id, s.Disciples[1].Id}
	for _, a := range []Action{
		{Type: "disciple_study", Route: -1, Team: pair, ExpectedDay: "2026-12-25"},
		{Type: "disciple_study", Route: 3, Team: pair, ExpectedDay: "2026-12-25"},
		{Type: "disciple_study", Route: 0, Team: []int{pair[0], pair[0]}, ExpectedDay: "2026-12-25"},
		{Type: "disciple_study", Route: 0, Team: pair[:1], ExpectedDay: "2026-12-25"},
		{Type: "disciple_study", Team: []int{pair[0], 999}, ExpectedDay: "2026-12-25"},
		{Type: "disciple_study", Team: []int{0, pair[1]}, ExpectedDay: "2026-12-25"},
		{Type: "disciple_study", Team: []int{pair[0], pair[1], 3}, ExpectedDay: "2026-12-25"},
		{Type: "disciple_study", Team: pair, Disciples: pair, ExpectedDay: "2026-12-25"},
	} {
		before := s.Res
		_, err := s.Apply(a, now+3600)
		assert.ErrorIs(t, err, ErrAction)
		assert.Equal(t, now, s.Last)
		assert.Equal(t, before, s.Res)
		assert.Empty(t, s.DiscipleStudyDay)
		assert.Nil(t, s.DiscipleStudyLast)
	}

	loaded, err := ParseSave(`{"schema":23,"sect":{"version":1,"last":1,"buildings":{"hall":1},"res":{"stone":2},"disciples":[],"missions":[],"recruits":[],"log":[]}}`)
	require.NoError(t, err)
	require.NotNil(t, loaded.Sect)
	assert.Empty(t, loaded.Sect.DiscipleStudyDay)
	assert.Nil(t, loaded.Sect.DiscipleStudyLast)
	assert.Equal(t, SaveSchema, loaded.Schema)
}

func TestDiscipleStudyAcceptsZeroBasedPairIndexes(t *testing.T) {
	const now = int64(1_767_225_600) // 2026-01-01 00:00:00 UTC
	s := NewSect(19, now)
	_, err := s.Apply(Action{Type: "disciple_study", Route: 1, Team: []int{0, 1}, ExpectedDay: discipleStudyDay(now)}, now)
	require.NoError(t, err)
	require.NotNil(t, s.DiscipleStudyLast)
	assert.Equal(t, [2]int{s.Disciples[0].Id, s.Disciples[1].Id}, s.DiscipleStudyLast.DiscipleIds)
}

func TestDiscipleStudyAffinityAndDeterministicReport(t *testing.T) {
	now := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC).Unix()
	for _, tc := range []struct {
		route    int
		trait    string
		fit      int
		gain     Cost
		anecdote int
	}{
		{1, TraitBrave, 40, Cost{Stone: 15, Herb: 4, Ore: 19}, 2},
		{1, TraitSteady, 56, Cost{Stone: 16, Herb: 5, Ore: 22}, 0},
		{2, TraitSteady, 56, Cost{Stone: 11, Herb: 11, Ore: 11, Rep: 5}, 1},
	} {
		for _, at := range []int64{now, now + 86399} {
			s := NewSect(21, at)
			s.Res = Cost{}
			first, second := s.Disciples[0], s.Disciples[1]
			first.Talent, second.Talent = 1, 1
			first.Trait, second.Trait = TraitSteady, tc.trait
			rng := s.Rng
			_, err := s.Apply(Action{Type: "disciple_study", Route: tc.route, Team: []int{first.Id, second.Id}, ExpectedDay: "2026-12-25"}, at)
			require.NoError(t, err)
			assert.Equal(t, rng, s.Rng)
			assert.Equal(t, tc.gain, s.Res)
			assert.Equal(t, &DiscipleStudyReport{
				Day: "2026-12-25", Route: tc.route, Fit: tc.fit, Gain: tc.gain, Anecdote: tc.anecdote,
				DiscipleIds: [2]int{first.Id, second.Id}, Names: [2][3]int{first.Name, second.Name},
			}, s.DiscipleStudyLast)
		}
	}
}

func TestDiscipleStudyUTCMidnightReloadAndRollback(t *testing.T) {
	now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC).Unix()
	// 23 版旧档没有游学字段，编号不要求连续。
	save, err := ParseSave(`{"schema":23,"sect":{"version":1,"last":1798243199,"buildings":{"hall":1},"disciples":[{"id":4,"name":[0,1,-1],"talent":1,"layer":1},{"id":9,"name":[2,3,-1],"talent":1,"layer":1}]}}`)
	require.NoError(t, err)
	s := save.Sect
	view := s.DiscipleStudyView(now)
	assert.False(t, view.DrawnToday)
	assert.Equal(t, now+1, view.ResetAt)
	require.Len(t, view.Preview, 3)
	a := Action{Type: "disciple_study", Route: 2, Disciples: []int{4, 9}, ExpectedDay: view.Day}
	_, err = s.Apply(a, now)
	require.NoError(t, err)
	data, err := save.Encode()
	require.NoError(t, err)
	loaded, err := ParseSave(data)
	require.NoError(t, err)
	assert.Equal(t, 23, loaded.Schema)
	s = loaded.Sect
	require.Equal(t, save.Sect.DiscipleStudyLast, s.DiscipleStudyLast)
	report := s.DiscipleStudyView(now).LastReport
	require.NotNil(t, report)
	report.Gain = Cost{}
	assert.NotEqual(t, report.Gain, s.DiscipleStudyLast.Gain)
	view = s.DiscipleStudyView(now + 1)
	assert.False(t, view.DrawnToday)
	assert.Nil(t, view.LastReport)
	assert.Equal(t, "2026-12-26", view.Day)
	before := s.Res
	_, err = s.Apply(a, now+1)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, before, s.Res)
	assert.Equal(t, now, s.Last)
	a.ExpectedDay = view.Day
	_, err = s.Apply(a, now+1)
	require.NoError(t, err)
	assert.Equal(t, view.Day, s.DiscipleStudyLast.Day)
	before = s.Res
	a.ExpectedDay = "2026-12-25"
	_, err = s.Apply(a, now)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, before, s.Res)
	assert.Equal(t, view.Day, s.DiscipleStudyDay)
}

func TestDiscipleStudyRequiresAvailableRoster(t *testing.T) {
	now := time.Date(2026, 12, 25, 2, 0, 0, 0, time.UTC).Unix()
	s := NewSect(22, now)
	a := Action{Type: "disciple_study", Team: []int{1, 2}, ExpectedDay: "2026-12-25"}
	_, err := s.Apply(a, now-1)
	assert.ErrorIs(t, err, ErrUnavailable)
	for _, tc := range []struct {
		mission, outpost int
		injured          int64
		expedition       *Expedition
	}{
		{mission: 7},
		{outpost: 2},
		{injured: now + 1},
		{expedition: &Expedition{Team: []int{1}}},
	} {
		occupied := NewSect(22, now)
		d := occupied.Disciples[1]
		d.Mission, d.Outpost, d.Injured = tc.mission, tc.outpost, tc.injured
		occupied.Expedition = tc.expedition
		_, err := occupied.Apply(a, now)
		assert.ErrorIs(t, err, ErrUnavailable, "%+v", tc)
		assert.Nil(t, occupied.DiscipleStudyLast)
	}
	_, err = s.Apply(Action{Type: "dismiss", Disciple: 1}, now)
	require.NoError(t, err)
	_, err = s.Apply(a, now)
	assert.ErrorIs(t, err, ErrAction)
	s.addDisciple(s.Recruits[0], now)
	// 离宗的 1 恰好是新弟子的下标，旧请求仍须拒绝。
	_, err = s.Apply(a, now)
	assert.ErrorIs(t, err, ErrAction)
	assert.Nil(t, s.DiscipleStudyLast)
	a.Team[0] = s.Disciples[1].Id
	_, err = s.Apply(a, now)
	require.NoError(t, err)
}

func TestDiscipleStudyFullStockRecordsOnlyActualGain(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC).Unix()
	full := Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt, Rep: math.MaxInt}
	s := NewSect(23, now)
	s.Res = full
	s.Res.Stone -= 2
	s.Res.Rep--
	a := Action{Type: "disciple_study", Team: []int{1, 2}, Route: 2, ExpectedDay: "2026-12-25"}
	evs, err := s.Apply(a, now)
	require.NoError(t, err)
	assert.Equal(t, full, s.Res)
	assert.Equal(t, Cost{Stone: 2, Rep: 1}, s.DiscipleStudyLast.Gain)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: 2}, {K: "res", S: "rep", N: 1}}, evs)
	a.ExpectedDay = "2026-12-26"
	_, err = s.Apply(a, now+86400)
	require.NoError(t, err)
	assert.Equal(t, full, s.Res)
	assert.Equal(t, Cost{}, s.DiscipleStudyLast.Gain)
	assert.True(t, s.DiscipleStudyView(now+86400).DrawnToday)
}

func TestDiscipleStudyBattleAndClock(t *testing.T) {
	sv := newHeroSave(t, "warrior")
	s := sv.Sect
	s.Last = 2
	assert.True(t, s.DiscipleStudyView(1).DrawnToday)
	sv.Hero.Battle = &HeroBattle{Team: []int{1}}
	before := auditSnapshot(t, sv)
	_, err := sv.ApplySectAction(Action{Type: "disciple_study", Team: []int{1, 2}, ExpectedDay: discipleStudyDay(2)}, 2)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, before, auditSnapshot(t, sv))
	assert.Equal(t, 100, discipleStudyFit(&Disciple{Talent: math.MaxInt, Realm: math.MaxInt}, &Disciple{Talent: 5, Realm: MaxRealm}))
}

func TestSectCorruptDailyKeysDoNotPermanentlyLockActions(t *testing.T) {
	s := NewSect(1, 0)
	s.DiscipleStudyDay = "zzz"
	s.GardenWardLast = &GardenWardReport{Day: "zzz"}
	assert.False(t, s.DiscipleStudyView(0).DrawnToday)
	assert.False(t, s.GardenWardView(0).ClockStale)
	_, err := s.Apply(Action{Type: "disciple_study", ExpectedDay: "1970-01-01", Team: []int{1, 2}}, 0)
	require.NoError(t, err)
	_, err = s.Apply(Action{Type: "garden_ward", ExpectedDay: "1970-01-01", Bed: new(0), Ward: new(0)}, 0)
	require.NoError(t, err)
}

func TestDiscipleStudyDamagedStockCannotCreateReport(t *testing.T) {
	s := NewSect(23, 0)
	s.Res.Ore = -1
	before := auditSnapshot(t, s)
	_, err := s.Apply(Action{Type: "disciple_study", Team: []int{1, 2}, Route: 1, ExpectedDay: "1970-01-01"}, hour)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Equal(t, before, auditSnapshot(t, s))
}
