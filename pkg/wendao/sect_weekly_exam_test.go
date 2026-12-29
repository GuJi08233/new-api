package wendao

import (
	"math"
	"strconv"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/pkg/dungeon"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSectWeeklyExamCountsSettledWorkOnly(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC).Unix()
	s := tomeSect(now, 1)
	sv := &Save{Sect: s}
	day := "2026-12-25"
	s.Daily = Daily{Day: day, Tasks: []DailyTask{
		{Key: TaskEvent, Need: 1, Have: 1}, {Key: TaskBuild, Need: 1, Have: 1},
	}}
	_, err := s.Apply(Action{Type: "plant_all", Crop: "qingcao"}, now)
	require.NoError(t, err)
	_, err = s.Apply(Action{Type: "harvest_all"}, now)
	require.ErrorIs(t, err, ErrUnavailable)
	_, err = s.Apply(Action{Type: "sync", Count: 100}, now)
	require.NoError(t, err)
	assert.Zero(t, s.View(now).WeeklyExam.Score)

	now += 3600
	for _, d := range s.Disciples {
		d.Realm = 1
	}
	for _, action := range []Action{
		{Type: "harvest_all", Count: 999},
		{Type: "daily_claim_all"},
		{Type: "tome_study", ExpectedDay: day, RequestId: "read"},
		{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}},
		{Type: "expedition_step", Option: ExpeditionOptExtract},
		{Type: "start_expedition", Key: ExpeditionSiteEmber, Team: []int{1, 2}},
		{Type: "expedition_step", Option: ExpeditionOptSteady},
		{Type: "expedition_step", Option: ExpeditionOptSteady},
		{Type: "expedition_step", Option: ExpeditionOptSteady},
	} {
		_, err := s.Apply(action, now)
		require.NoError(t, err, action.Type)
	}
	tune := Action{Type: "hearth_tune", Flame: FireSteady, ExpectedDay: day, RequestId: "heat"}
	_, err = sv.TuneAlchemyHearth(7, tune, now)
	require.NoError(t, err)
	_, err = sv.TuneAlchemyHearth(7, tune, now)
	require.ErrorIs(t, err, ErrReplayed)
	_, err = s.Apply(Action{Type: "tome_study", ExpectedDay: day, RequestId: "read"}, now)
	require.ErrorIs(t, err, ErrReplayed)
	v := s.View(now).WeeklyExam
	require.NotNil(t, v)
	assert.Equal(t, "2026-W52", v.Week)
	assert.Equal(t, 45, v.Score)
	assert.Equal(t, [5]ActivitySource{
		{Key: "garden", Each: 5, Points: 10, MaxPoints: 20},
		{Key: "study", Each: 5, Points: 5, MaxPoints: 20},
		{Key: "patrol", Each: 5, Points: 15, MaxPoints: 20},
		{Key: "alchemy", Each: 5, Points: 5, MaxPoints: 20},
		{Key: "affairs", Each: 5, Points: 10, MaxPoints: 20},
	}, v.Sources)
	assert.True(t, v.Tiers[0].Claimable)
	assert.False(t, v.Tiers[1].Claimable)
	assert.False(t, v.Tiers[2].Claimable)
}

func TestSectWeeklyExamPerfectWeekBeforeClaimAndISORollover(t *testing.T) {
	monday := time.Date(2026, 12, 28, 12, 0, 0, 0, time.UTC)
	s := NewSect(42, monday.Unix())
	s.WeeklyExamPerfectWeeks = 2
	for day := range 5 {
		at := monday.AddDate(0, 0, day)
		date := at.Format(time.DateOnly)
		for _, action := range []Action{
			{Type: "garden_ward", Bed: new(int), Ward: new(int), ExpectedDay: date},
			{Type: "disciple_study", Disciples: []int{1, 2}, ExpectedDay: date},
			{Type: "patrol_bounty", Disciple: 1, Sector: new(int), RequestId: date, ExpectedDay: date},
			{Type: "spring_draw", ExpectedDay: spiritSpringDay(at.Unix())},
			{Type: "merit_stipend", ExpectedDay: date},
		} {
			_, err := s.Apply(action, at.Unix())
			require.NoError(t, err, action.Type)
		}
		v := s.WeeklyExamView(at.Unix())
		assert.Equal(t, "2026-W53", v.Week)
		assert.Equal(t, min(100, 25*(day+1)), v.Score)
		assert.Equal(t, []int{2, 2, 2, 3, 3}[day], v.PerfectWeeks)
	}
	sunday := time.Date(2027, 1, 3, 23, 59, 59, 0, time.UTC).Unix()
	sv := &Save{Sect: s}
	v := s.WeeklyExamView(sunday)
	assert.Equal(t, sunday+1, v.ResetAt)
	assert.Equal(t, [3]int{3, 8, 16}, v.Milestones)
	tier := 2
	_, receipt, err := sv.ClaimWeeklyExam(&tier, v.Week, "last", sunday)
	require.NoError(t, err)
	assert.Zero(t, receipt.Gain.Essence, "no hero in this legacy save")
	assert.Equal(t, 3, s.WeeklyExamPerfectWeeks)
	before, err := sv.Encode()
	require.NoError(t, err)
	next := s.View(sunday + 1).WeeklyExam
	assert.Equal(t, "2027-W01", next.Week)
	assert.Zero(t, next.Score)
	assert.Equal(t, 3, next.PerfectWeeks)
	assert.False(t, next.Tiers[2].Claimed)
	assert.Equal(t, sunday+1+7*86400, next.ResetAt)
	_, _, err = sv.ClaimWeeklyExam(&tier, v.Week, "stale", sunday+1)
	require.ErrorIs(t, err, ErrStaleState)
	after, err := sv.Encode()
	require.NoError(t, err)
	assert.Equal(t, before, after)
	_, err = s.Apply(Action{Type: "merit_stipend", ExpectedDay: "2027-01-04"}, sunday+1)
	require.NoError(t, err)
	assert.Equal(t, "2027-W01", s.WeeklyExamWeek)
	assert.Zero(t, s.WeeklyExamMask)
	assert.Equal(t, 5, s.WeeklyExamView(sunday+1).Score)
	assert.True(t, s.WeeklyExamView(sunday).ClockStale)
}

func TestSectWeeklyExamThresholdsRewardsAndSave23(t *testing.T) {
	now := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC).Unix()
	sv, err := ParseSave(`{"schema":23,"sect":{"buildings":{"hall":1}}}`)
	require.NoError(t, err)
	sv.Sect.Last = now
	sv.Hero, err = NewHero(dungeon.ClassWarrior, now)
	require.NoError(t, err)
	assert.Zero(t, sv.Sect.WeeklyExamView(now).Score)
	legacy, err := sv.Encode()
	require.NoError(t, err)
	assert.NotContains(t, legacy, "weekly_exam")
	assert.Equal(t, 5, sv.Sect.View(now).WeeklyExam.Tiers[1].Reward.Essence)
	const week = "2026-W52"
	sv.Sect.WeeklyExamWeek = week
	for tier, tc := range []struct {
		score    int
		progress [5]int
		gain     WeeklyExamReward
	}{
		{30, [5]int{4, 2}, WeeklyExamReward{Cost: Cost{Stone: 120, Herb: 60, Rep: 5}}},
		{60, [5]int{4, 4, 4}, WeeklyExamReward{Cost: Cost{Stone: 200, Herb: 80, Ore: 40, Rep: 10}, Essence: 5}},
		{100, [5]int{4, 4, 4, 4, 4}, WeeklyExamReward{Cost: Cost{Stone: 320, Herb: 120, Ore: 80, Rep: 20}, Essence: 10}},
	} {
		s := sv.Sect
		id := strconv.Itoa(tier)
		s.WeeklyExamProgress = tc.progress
		s.WeeklyExamProgress[0]--
		_, _, err := sv.ClaimWeeklyExam(&tier, week, id, now)
		require.ErrorIs(t, err, ErrUnavailable)
		s.WeeklyExamProgress[0]++
		v := s.WeeklyExamView(now)
		assert.Equal(t, tc.score, v.Score)
		assert.True(t, v.Tiers[tier].Claimable)
		_, receipt, err := sv.ClaimWeeklyExam(&tier, week, id, now)
		require.NoError(t, err)
		assert.Equal(t, &WeeklyExamReceipt{Week: week, Tier: tier, Threshold: tc.score, Gain: tc.gain}, receipt)
		data, err := sv.Encode()
		require.NoError(t, err)
		sv, err = ParseSave(data)
		require.NoError(t, err)
		assert.Equal(t, 23, sv.Schema)
		assert.True(t, sv.Sect.WeeklyExamView(now).Tiers[tier].Claimed)
		_, _, err = sv.ClaimWeeklyExam(&tier, week, "again", now)
		require.ErrorIs(t, err, ErrUnavailable)
	}
	assert.Equal(t, Cost{Stone: 640, Herb: 260, Ore: 120, Rep: 35}, sv.Sect.Res)
	assert.Equal(t, 15, sv.Hero.Essence)
	assert.Equal(t, uint8(7), sv.Sect.WeeklyExamMask)
}

func TestSectWeeklyExamBoundsAndClockSafety(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC).Unix()
	s := NewStorehouse(1, now)
	assert.Nil(t, s.View(now).WeeklyExam)
	s.Daily.Tasks = []DailyTask{{Key: TaskEvent, Have: 1, Need: 1}}
	_, err := s.Apply(Action{Type: "daily_claim"}, now)
	require.NoError(t, err)
	assert.Empty(t, s.WeeklyExamWeek)
	sv := &Save{Sect: s}
	_, _, err = sv.ClaimWeeklyExam(new(int), "2026-W52", "test", now)
	require.ErrorIs(t, err, ErrUnavailable)

	s = NewSect(1, now)
	sv.Sect = s
	// 旧动作仍能成功，但不能倒记至心跳之前。
	sv.Seen = now + 1
	_, err = sv.ApplySectAction(Action{Type: "dao_riddle", ExpectedDay: "2026-12-25"}, now)
	require.NoError(t, err)
	assert.Zero(t, s.WeeklyExamView(now).Score)
	sv.Seen = now
	s.WeeklyExamWeek = "2026-W53"
	s.WeeklyExamProgress = [5]int{math.MaxInt, 4, 4, 4, -2}
	s.WeeklyExamPerfectWeeks = math.MaxInt
	v := s.WeeklyExamView(now)
	assert.True(t, v.ClockStale)
	assert.False(t, v.Tiers[0].Claimable)
	_, _, err = sv.ClaimWeeklyExam(new(int), "2026-W52", "retry", now)
	require.ErrorIs(t, err, ErrStaleState)
	_, err = s.Apply(Action{Type: "merit_stipend", ExpectedDay: "2026-12-25"}, now)
	require.NoError(t, err)
	assert.Equal(t, "2026-W53", s.WeeklyExamWeek)
	next := now + 3*86400
	assert.Equal(t, 80, s.WeeklyExamView(next).Score)
	s.WeeklyExamProgress[4] = 3
	_, err = s.Apply(Action{Type: "merit_stipend", ExpectedDay: "2026-12-28"}, next)
	require.NoError(t, err)
	assert.Equal(t, 100, s.WeeklyExamView(next).Score)
	assert.Equal(t, math.MaxInt, s.WeeklyExamPerfectWeeks)
}

func TestWeeklyExamAccountsForPendingProduction(t *testing.T) {
	s := NewSect(1, 0)
	s.WeeklyExamWeek = "1970-W01"
	s.WeeklyExamProgress = [5]int{4, 2}
	s.Res.Stone = math.MaxInt - 120
	before := auditSnapshot(t, s)
	v := s.WeeklyExamView(hour)
	assert.False(t, v.Tiers[0].Claimable)
	assert.True(t, v.Tiers[0].Full)
	_, _, err := (&Save{Sect: s}).ClaimWeeklyExam(new(0), v.Week, "exam", hour)
	require.Error(t, err)
	assert.Equal(t, before, auditSnapshot(t, s))
	s.WeeklyExamWeek = "bad"
	s.WeeklyExamMask = 7
	_, err = s.Apply(Action{Type: "spring_draw", ExpectedDay: spiritSpringDay(hour)}, hour)
	require.NoError(t, err)
	assert.Equal(t, 5, s.WeeklyExamView(hour).Score)
	assert.Zero(t, s.WeeklyExamMask)
}

func TestWeeklyExamInvalidDailyKeysDoNotBlockValidWeek(t *testing.T) {
	now := time.Date(2027, 1, 3, 23, 59, 59, 0, time.UTC).Unix()
	s := NewSect(1, now)
	s.Daily.Day = "zzz"
	s.WeeklyExamWeek = "2026-W53"
	s.WeeklyExamProgress = [5]int{4, 2}
	before := auditSnapshot(t, s)
	v := s.WeeklyExamView(now)
	assert.True(t, v.Tiers[0].Claimable)
	assert.Equal(t, "2027-W01", s.WeeklyExamView(now+1).Week)
	assert.Equal(t, before, auditSnapshot(t, s))
	_, _, err := (&Save{Sect: s}).ClaimWeeklyExam(new(0), v.Week, "current", now)
	require.NoError(t, err)
	assert.Equal(t, uint8(1), s.WeeklyExamMask)
}
