package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const mentorDay = "2027-01-05"

func mentorPair(t *testing.T, element int) (*Save, *Save, AllianceMentorState, AllianceMentorRequest, int64) {
	t.Helper()
	now := time.Date(2027, 1, 5, 0, 1, 0, 0, time.UTC).Unix()
	teacher, err := ParseSave(`{"schema":23,"sect":{"buildings":{"hall":1}}}`)
	require.NoError(t, err)
	learner, err := ParseSave(`{"schema":23,"sect":{"buildings":{"hall":1}},"hero":{"class":"warrior"}}`)
	require.NoError(t, err)
	state := ReadAllianceMentor("", mentorDay)
	req := AllianceMentorRequest{Action: AllianceMentorPost, ExpectedAllianceID: 7, ExpectedDay: mentorDay, RequestID: "post", Element: new(element)}
	events, err := teacher.ApplyAllianceMentor(&state, 1, nil, now, req)
	require.NoError(t, err)
	assert.Empty(t, events)
	assert.False(t, state.View(1, teacher, now).Learnable)
	req.Action, req.RequestID, req.TargetUserID = AllianceMentorLearn, "learn", 1
	return teacher, learner, state, req, now
}

func TestAllianceMentorGeneratingCycleAndFeedback(t *testing.T) {
	for _, tc := range []struct {
		from, to int
		bonus    bool
	}{
		{0, 2, true}, {2, 1, true}, {1, 3, true}, {3, 4, true}, {4, 0, true},
		{0, 1, false}, {2, 0, false}, {1, 2, false}, {3, 3, false}, {4, 3, false},
	} {
		teacher, learner, state, req, now := mentorPair(t, tc.from)
		req.Element = new(tc.to)
		events, err := learner.ApplyAllianceMentor(&state, 2, teacher, now, req)
		require.NoError(t, err)
		want := AllianceMentorReward{Cost: Cost{Stone: 80, Herb: 20, Ore: 12}, Essence: 4, Contribution: 6}
		feedback := Cost{Stone: 20, Herb: 4}
		if tc.bonus {
			want = AllianceMentorReward{Cost: Cost{Stone: 108, Herb: 27, Ore: 16}, Essence: 5, Contribution: 8, BonusPct: 35}
			feedback = Cost{Stone: 27, Herb: 5}
		}
		view := state.View(2, learner, now)
		assert.Equal(t, &want, view.Gain, "%d → %d", tc.from, tc.to)
		assert.Equal(t, want.Cost, learner.Sect.Res)
		assert.Equal(t, want.Essence, learner.Hero.Essence)
		assert.Contains(t, events, Ev{K: "hero_essence", N: want.Essence})
		assert.True(t, view.Learned)
		assert.False(t, view.Learnable)
		assert.True(t, view.Postable)
		assert.Equal(t, feedback, teacher.Sect.Res)
		own := state.View(1, teacher, now)
		assert.Equal(t, feedback, own.Feedback)
		assert.Equal(t, 1, own.Posts[0].Learners)
		assert.Equal(t, 1, own.TaughtToday)
		assert.Equal(t, 1, own.TotalTaught)
	}
}

func TestAllianceMentorSchema23ReceiptsAndRollover(t *testing.T) {
	teacher, learner, state, req, now := mentorPair(t, 0)
	before, err := learner.Encode()
	require.NoError(t, err)
	assert.NotContains(t, before, "alliance_mentor")
	_, err = learner.ApplyAllianceMentor(&state, 2, teacher, now, req)
	require.NoError(t, err)
	post := AllianceMentorRequest{Action: AllianceMentorPost, ExpectedAllianceID: 8, ExpectedDay: mentorDay, RequestID: "other", Element: new(3)}
	other := ReadAllianceMentor("", mentorDay)
	_, err = learner.ApplyAllianceMentor(&other, 2, nil, now, post)
	require.NoError(t, err)
	data, err := learner.Encode()
	require.NoError(t, err)
	assert.Contains(t, data, `"schema":23`)
	learner, err = ParseSave(data)
	require.NoError(t, err)
	for _, prev := range []AllianceMentorRequest{post, req} {
		_, err = learner.ApplyAllianceMentor(&other, 2, nil, now, prev)
		assert.ErrorIs(t, err, ErrReplayed)
		prev.Element = new(*prev.Element + 1)
		_, err = learner.ApplyAllianceMentor(&other, 2, nil, now, prev)
		assert.ErrorIs(t, err, ErrRequestReused)
	}
	req.TargetUserID++
	_, err = learner.ApplyAllianceMentor(&other, 2, teacher, now, req)
	assert.ErrorIs(t, err, ErrAction) // 不能参悟自己的帖
	req.TargetUserID++
	_, err = learner.ApplyAllianceMentor(&other, 2, teacher, now, req)
	assert.ErrorIs(t, err, ErrRequestReused)
	after, err := learner.Encode()
	require.NoError(t, err)
	assert.Equal(t, data, after)
	fresh := ReadAllianceMentor("", "2027-01-06")
	v := fresh.View(1, teacher, now+86400)
	assert.Equal(t, 1, v.TotalTaught)
	assert.Zero(t, v.TaughtToday)
	assert.Empty(t, v.Feedback)
	assert.True(t, v.Postable)
	assert.False(t, v.Posted)
	assert.False(t, fresh.View(2, learner, now+86400).Learned)
	post.ExpectedDay = fresh.Day
	_, err = teacher.ApplyAllianceMentor(&fresh, 1, nil, now+86400, post)
	require.NoError(t, err)
	assert.Equal(t, 1, teacher.Sect.AllianceMentor.TotalTaught)
}

func TestAllianceMentorCapacityAndClock(t *testing.T) {
	teacher, learner, state, req, now := mentorPair(t, 4)
	learner.Sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
	learner.Hero.Essence = math.MaxInt
	assert.True(t, state.View(2, learner, now).StockFull)
	_, err := learner.ApplyAllianceMentor(&state, 2, teacher, now, req)
	assert.ErrorIs(t, err, ErrItemLimit)
	assert.Nil(t, learner.Sect.AllianceMentor)
	assert.Zero(t, teacher.Sect.AllianceMentor.TotalTaught)
	learner.Hero.Essence--
	teacher.Sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt}
	_, err = learner.ApplyAllianceMentor(&state, 2, teacher, now, req)
	assert.ErrorIs(t, err, ErrItemLimit)
	assert.Nil(t, learner.Sect.AllianceMentor)
	assert.Zero(t, state.Posts[0].Learners)
	teacher.Sect.Res.Stone--
	_, err = learner.ApplyAllianceMentor(&state, 2, teacher, now-1, req)
	assert.ErrorIs(t, err, ErrStaleState)
	events, err := learner.ApplyAllianceMentor(&state, 2, teacher, now, req)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "hero_essence", N: 1}}, events)
	assert.Equal(t, math.MaxInt, learner.Hero.Essence)
	assert.Equal(t, math.MaxInt, teacher.Sect.Res.Stone)
	assert.Equal(t, Cost{Stone: 1}, teacher.Sect.AllianceMentor.Feedback)
	assert.Equal(t, Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}, learner.Sect.Res)
}

func TestAllianceMentorInvalidWallCannotPayOrBeOverwritten(t *testing.T) {
	teacher, learner, _, req, now := mentorPair(t, 0)
	for _, raw := range []string{
		`{`, `{"day":"bad"}`, `{"day":"2027-01-05","posts":null}`,
		`{"day":"2027-01-05","posts":[{"user_id":1}]}`,
		`{"day":"2027-01-05","posts":[{"user_id":1,"element":null}]}`,
		`{"day":"2027-01-04","at":9223372036854775807,"posts":[]}`,
		`{"day":"2027-01-05","posts":[{"user_id":1,"element":5}]}`,
		`{"day":"2027-01-05","posts":[{"user_id":1,"element":0},{"user_id":1,"element":1}]}`,
		`{"day":"2027-01-05","posts":[{"user_id":1,"element":0,"learners":-1}]}`,
		`{"day":"2027-01-06","posts":[{"user_id":1,"element":0}]}`,
	} {
		state := ReadAllianceMentor(raw, mentorDay)
		view := state.View(2, learner, now)
		assert.True(t, view.Locked)
		assert.Empty(t, view.Posts)
		_, err := learner.ApplyAllianceMentor(&state, 2, teacher, now, req)
		assert.ErrorIs(t, err, ErrStaleState)
		post := req
		post.Action, post.TargetUserID = AllianceMentorPost, 0
		_, err = learner.ApplyAllianceMentor(&state, 2, nil, now, post)
		assert.ErrorIs(t, err, ErrStaleState)
	}
	assert.Nil(t, learner.Sect.AllianceMentor)
	assert.Empty(t, teacher.Sect.Res)
}

func TestAllianceMentorClocksAndCountersDoNotRollBack(t *testing.T) {
	teacher, learner, wall, req, now := mentorPair(t, 4)
	teacher.Hero = &Hero{Last: now + 1}
	_, err := learner.ApplyAllianceMentor(&wall, 2, teacher, now, req)
	assert.ErrorIs(t, err, ErrStaleState)
	teacher.Hero.Last = now
	learner.Seen = now + 1
	_, err = learner.ApplyAllianceMentor(&wall, 2, teacher, now, req)
	assert.ErrorIs(t, err, ErrStaleState)
	learner.Seen = now
	teacher.Sect.AllianceMentor.TotalTaught = math.MaxInt
	_, err = learner.ApplyAllianceMentor(&wall, 2, teacher, now, req)
	assert.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, math.MaxInt, teacher.Sect.AllianceMentor.TotalTaught)
	assert.Zero(t, wall.Posts[0].Learners)
	assert.Nil(t, learner.Sect.AllianceMentor)
	assert.Empty(t, teacher.Sect.Res)
	assert.Empty(t, learner.Sect.Res)
}

func TestAllianceMentorPendingEssenceSaturatesBeforeCreation(t *testing.T) {
	teacher, learner, wall, req, now := mentorPair(t, 0)
	learner.Hero = nil
	learner.Sect.AllianceMentor = &AllianceMentorRecord{Day: "2027-01-04", PendingEssence: math.MaxInt - 1}
	events, err := learner.ApplyAllianceMentor(&wall, 2, teacher, now, req)
	require.NoError(t, err)
	assert.Contains(t, events, Ev{K: "hero_essence", N: 1})
	assert.Equal(t, 1, learner.Sect.AllianceMentor.Gain.Essence)
	assert.Equal(t, math.MaxInt, learner.Sect.AllianceMentor.PendingEssence)
	_, err = learner.HeroApply(HeroAction{Type: "create", Class: "warrior"}, now, mentorDay, 1)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, learner.Hero.Essence)
	assert.Zero(t, learner.Sect.AllianceMentor.PendingEssence)
}

func TestAllianceMentorEssenceBeforeHeroCreation(t *testing.T) {
	teacher, learner, wall, req, now := mentorPair(t, 0)
	learner.Hero = nil
	req.Element = new(2)
	_, err := learner.ApplyAllianceMentor(&wall, 2, teacher, now, req)
	require.NoError(t, err)
	require.Nil(t, learner.Hero)
	assert.Equal(t, 5, learner.Sect.AllianceMentor.PendingEssence)
	data, err := learner.Encode()
	require.NoError(t, err)
	learner, err = ParseSave(data)
	require.NoError(t, err)
	next := ReadAllianceMentor("", "2027-01-06")
	post := AllianceMentorRequest{Action: AllianceMentorPost, ExpectedDay: next.Day, ExpectedAllianceID: 9, RequestID: "next", Element: new(0)}
	_, err = learner.ApplyAllianceMentor(&next, 2, nil, now+86400, post)
	require.NoError(t, err)
	_, err = learner.HeroApply(HeroAction{Type: "create", Class: "warrior"}, now+86400, next.Day, 1)
	require.NoError(t, err)
	assert.Equal(t, 5, learner.Hero.Essence)
	assert.Zero(t, learner.Sect.AllianceMentor.PendingEssence)
}

func TestAllianceMentorRejectsAliasedAndDamagedSaves(t *testing.T) {
	for _, tc := range []string{"alias", "negative", "essence", "preview"} {
		t.Run(tc, func(t *testing.T) {
			teacher, learner, state, req, now := mentorPair(t, 0)
			switch tc {
			case "alias":
				learner.Sect = teacher.Sect
			case "negative":
				teacher.Sect.AllianceMentor.TotalTaught = -1
			case "essence":
				learner.Hero.Essence = -1
			case "preview":
				v := state.View(2, learner, now)
				*v.Posts[0].Element = 4
				assert.Zero(t, *state.Posts[0].Element)
				assert.Zero(t, *teacher.Sect.AllianceMentor.Post.Element)
				return
			}
			before := auditSnapshot(t, []any{teacher, learner, state})
			_, err := learner.ApplyAllianceMentor(&state, 2, teacher, now, req)
			require.Error(t, err)
			assert.Equal(t, before, auditSnapshot(t, []any{teacher, learner, state}))
		})
	}
}

func TestAllianceMentorCannotLearnFromExhaustedPost(t *testing.T) {
	_, learner, state, _, now := mentorPair(t, 0)
	state.Posts[0].Learners = math.MaxInt
	assert.False(t, state.View(2, learner, now).Learnable)
}

func TestAllianceMentorMalformedPersonalDayDoesNotLockFutureWall(t *testing.T) {
	_, learner, state, req, now := mentorPair(t, 0)
	learner.Sect.AllianceMentor = &AllianceMentorRecord{Day: "zzz", At: now - 86400, TotalTaught: 9}
	before := auditSnapshot(t, learner)
	v := state.View(2, learner, now)
	assert.False(t, v.Locked)
	assert.Equal(t, before, auditSnapshot(t, learner))
	req.Action, req.TargetUserID = AllianceMentorPost, 0
	_, err := learner.ApplyAllianceMentor(&state, 2, nil, now, req)
	require.NoError(t, err)
	assert.Equal(t, 9, learner.Sect.AllianceMentor.TotalTaught)
	assert.Equal(t, mentorDay, learner.Sect.AllianceMentor.Day)
}

func TestAllianceMentorFullSectWithoutHeroCannotConsumeLesson(t *testing.T) {
	teacher, learner, state, req, now := mentorPair(t, 0)
	learner.Hero = nil
	learner.Sect.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt}
	before := auditSnapshot(t, []any{learner, teacher, state})
	v := state.View(2, learner, now)
	assert.True(t, v.StockFull)
	assert.False(t, v.Learnable)
	_, err := learner.ApplyAllianceMentor(&state, 2, teacher, now, req)
	require.ErrorIs(t, err, ErrItemLimit)
	assert.Equal(t, before, auditSnapshot(t, []any{learner, teacher, state}))
	learner.Sect.Res.Ore--
	_, err = learner.ApplyAllianceMentor(&state, 2, teacher, now, req)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, learner.Sect.Res.Ore)
	assert.Positive(t, learner.Sect.AllianceMentor.PendingEssence)
}
