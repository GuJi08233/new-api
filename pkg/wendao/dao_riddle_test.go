package wendao

import (
	"fmt"
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDaoRiddleUTCRotationAndDisclosure(t *testing.T) {
	start := time.Date(2000, 1, 12, 0, 0, 0, 0, time.UTC)
	s := NewSect(23, start.Unix())
	other := NewSect(52, start.Unix())
	first := s.View(start.Unix()).DaoRiddle
	require.NotNil(t, first)
	assert.Equal(t, "q01", first.Key)
	assert.Equal(t, first, other.DaoRiddleView(start.Unix()+86399))
	assert.Equal(t, first.Key, other.DaoRiddleView(start.AddDate(0, 0, 24).Unix()).Key)

	seen := map[string]bool{}
	for i := 0; i < 24; i++ {
		day := start.AddDate(0, 0, i)
		now := day.Unix()
		v := s.View(now).DaoRiddle
		require.NotNil(t, v)
		assert.Equal(t, day.Format(time.DateOnly), v.Day)
		assert.Equal(t, fmt.Sprintf("q%02d", i+1), v.Key)
		assert.Equal(t, other.DaoRiddleView(now+86399).Key, v.Key)
		encoded, err := common.Marshal(v)
		require.NoError(t, err)
		assert.JSONEq(t, fmt.Sprintf(`{"day":%q,"key":%q,"streak":%d,"answered":false}`, v.Day, v.Key, v.Streak), string(encoded))

		_, err = s.Apply(Action{Type: "dao_riddle", ExpectedDay: v.Day, Choice: 0}, now)
		require.NoError(t, err)
		reveal := s.View(now + 86399).DaoRiddle
		require.True(t, reveal.Answered)
		require.NotNil(t, reveal.Choice)
		assert.Zero(t, *reveal.Choice)
		require.NotNil(t, reveal.CorrectChoice)
		assert.Contains(t, []int{0, 1, 2}, *reveal.CorrectChoice)
		assert.Equal(t, *reveal.CorrectChoice == 0, reveal.Streak > 0)
		require.Len(t, reveal.Explanation, 7)
		for _, lang := range []string{"zh-CN", "zh-TW", "en", "ja", "fr", "ru", "vi"} {
			assert.NotEmpty(t, reveal.Explanation[lang], "%s %s", v.Key, lang)
		}
		seen[reveal.Explanation["en"]] = true
	}
	assert.Len(t, seen, 24)
}

func TestDaoRiddleGiftsAndStreak(t *testing.T) {
	// 从火封山门一题开始，依次选择水、土、木、土、火、水、青鹿、玄龟。
	start := time.Date(2000, 1, 12, 0, 0, 0, 0, time.UTC)
	s := NewSect(12, start.Unix())
	for _, tc := range []struct {
		offset, choice, prior, streak, stone, qi int
	}{
		{0, 1, 0, 1, 30, 1}, {1, 0, 1, 2, 30, 1}, {2, 2, 2, 3, 45, 1},
		{3, 1, 3, 4, 30, 1}, {4, 2, 4, 5, 30, 1}, {5, 0, 5, 6, 30, 1},
		{6, 0, 6, 7, 65, 1}, {7, 2, 7, 8, 30, 1},
		{8, 0, 8, 0, 8, 0}, // 答错后重来
		{9, 2, 0, 1, 30, 1},
		{11, 1, 0, 1, 30, 1}, // 漏答一天
	} {
		day := start.AddDate(0, 0, tc.offset)
		now := day.Unix()
		s.Tick(now)
		before, pills := s.Res, s.Pills[PillQi]
		assert.Equal(t, tc.prior, s.DaoRiddleView(now).Streak, day.String())
		a := Action{Type: "dao_riddle", Choice: tc.choice, ExpectedDay: day.Format(time.DateOnly)}
		_, err := s.Apply(a, now)
		require.NoError(t, err)
		v := s.DaoRiddleView(now)
		assert.Equal(t, tc.streak, v.Streak, day.String())
		assert.Equal(t, &DaoRiddleGain{Stone: tc.stone, Qi: tc.qi}, v.Gain)
		before.Stone += tc.stone
		assert.Equal(t, before, s.Res)
		assert.Equal(t, pills+tc.qi, s.Pills[PillQi])
	}
}

func TestDaoRiddleRejectedBeforeTick(t *testing.T) {
	now := time.Date(2000, 1, 12, 0, 0, 0, 0, time.UTC).Unix()
	s := NewSect(3, now-3600)
	original, err := common.Marshal(s)
	require.NoError(t, err)
	for _, tc := range []struct {
		day    string
		choice int
		want   error
	}{
		{"", 0, ErrStaleState}, {"2000-01-11", 1, ErrStaleState}, {"2000-01-13", 2, ErrStaleState},
		{"2000-01-12", -1, ErrAction}, {"2000-01-12", 3, ErrAction},
	} {
		_, err := s.Apply(Action{Type: "dao_riddle", Choice: tc.choice, ExpectedDay: tc.day}, now)
		assert.ErrorIs(t, err, tc.want)
	}
	after, err := common.Marshal(s)
	require.NoError(t, err)
	assert.JSONEq(t, string(original), string(after))
	store := NewStorehouse(7, now)
	assert.Nil(t, store.View(now).DaoRiddle)
	_, err = store.Apply(Action{Type: "dao_riddle", ExpectedDay: "2000-01-12"}, now)
	assert.ErrorIs(t, err, ErrUnavailable)
}

func TestDaoRiddleSchema23AndFullInventory(t *testing.T) {
	save, err := ParseSave(`{"schema":23,"sect":{"version":1,"buildings":{"hall":1},"res":{"herb":28},"spring_streak":5}}`)
	require.NoError(t, err)
	s := save.Sect
	require.NotNil(t, s)
	require.Nil(t, s.DaoRiddle)
	original, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, original, `"dao_riddle"`)

	now := time.Date(2000, 1, 13, 0, 0, 0, 0, time.UTC).Unix()
	s.Last, s.Res.Stone, s.Pills[PillQi] = now, math.MaxInt-3, MaxItemStack
	a := Action{Type: "dao_riddle", Choice: 0, ExpectedDay: "2000-01-13"}
	_, err = s.Apply(a, now)
	require.NoError(t, err)
	assert.Equal(t, MaxItemStack, s.Pills[PillQi])
	assert.Equal(t, math.MaxInt, s.Res.Stone)
	assert.Equal(t, &DaoRiddleGain{Stone: 3}, s.DaoRiddleView(now).Gain)
	encoded, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, encoded, "correct_choice")
	assert.NotContains(t, encoded, "explanation")
	restored, err := ParseSave(encoded)
	require.NoError(t, err)
	assert.Equal(t, 23, restored.Schema)
	assert.Equal(t, 28, restored.Sect.Res.Herb)
	assert.Equal(t, 5, restored.Sect.SpringStreak)
	assert.Equal(t, s.DaoRiddleView(now), restored.Sect.DaoRiddleView(now))
	_, err = restored.Sect.Apply(a, now+3600)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, now, restored.Sect.Last)
}

func TestWorldRiddleRollbackAndSaturatedStreak(t *testing.T) {
	now := time.Date(2026, 12, 31, 23, 0, 1, 0, time.UTC)
	s := NewSect(10, now.Unix())
	s.DaoRiddle = &DaoRiddleRecord{Day: "2026-12-30", Streak: math.MaxInt}
	a := Action{Type: "dao_riddle", ExpectedDay: "2026-12-31", Choice: daoRiddleForDay(now).correct}
	_, err := s.Apply(a, now.Unix()-1)
	require.ErrorIs(t, err, ErrStaleState)
	_, err = s.Apply(a, now.Unix())
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, s.DaoRiddle.Streak)
	v := s.DaoRiddleView(now.Unix())
	*v.Choice = -1
	assert.Equal(t, a.Choice, s.DaoRiddle.Choice)
}

func TestWorldInvalidRiddleKeepsSolutionHidden(t *testing.T) {
	s := NewSect(1, 0)
	s.DaoRiddle = &DaoRiddleRecord{Day: "1970-01-01", Choice: -1}
	v := s.DaoRiddleView(1)
	require.NotNil(t, v)
	assert.Nil(t, v.CorrectChoice)
	assert.Empty(t, v.Explanation)
	_, err := s.answerDaoRiddle(Action{Choice: 1, ExpectedDay: "1970-01-01"}, 1)
	assert.Error(t, err)
}

func TestRiddleMissingPillStock(t *testing.T) {
	s := NewSect(1, 0)
	s.Pills = nil
	_, err := s.answerDaoRiddle(Action{Choice: daoRiddleForDay(time.Unix(100, 0).UTC()).correct, ExpectedDay: "1970-01-01"}, 100)
	require.NoError(t, err)
	assert.Equal(t, 1, s.Pills[PillQi])
}
