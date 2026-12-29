package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGardenWardDailyBedsAndRewards(t *testing.T) {
	now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC).Unix()
	s := NewSect(17, now-3600)
	rng := s.Rng
	today := s.View(now).GardenWard
	require.NotNil(t, today)
	assert.Equal(t, "2026-12-25", today.Day)
	assert.Equal(t, now+1, today.ResetAt)
	assert.ElementsMatch(t, []int{0, 1, 2}, today.Beds[:])
	assert.Equal(t, today, s.GardenWardView(now-3600))
	tomorrow := s.GardenWardView(now + 1)
	assert.Equal(t, "2026-12-26", tomorrow.Day)
	assert.NotEqual(t, today.Beds, tomorrow.Beds)
	assert.Equal(t, rng, s.Rng)
	assert.Nil(t, s.GardenWardLast)

	for bed, pest := range today.Beds {
		for ward := range 3 {
			sect := NewSect(17, now)
			sect.Res = Cost{}
			a := Action{Type: "garden_ward", Bed: &bed, Ward: &ward, ExpectedDay: today.Day}
			evs, err := sect.Apply(a, now)
			require.NoError(t, err)
			want := Cost{Herb: 20, Stone: 10}
			if pest == ward {
				want = Cost{Herb: 28, Stone: 14}
				assert.Equal(t, want, today.MatchedGain)
			} else {
				assert.Equal(t, want, today.BaseGain)
			}
			assert.Equal(t, want, sect.Res)
			assert.Equal(t, []Ev{{K: "res", S: "stone", N: want.Stone}, {K: "res", S: "herb", N: want.Herb}}, evs)
			v := sect.View(now).GardenWard
			assert.Equal(t, 1, v.Count)
			assert.Equal(t, &GardenWardReport{
				Day: today.Day, Bed: bed, Pest: pest, Ward: ward, Matched: pest == ward, Gain: want,
			}, v.LastReport)
			a.Bed = new((bed + 1) % 3)
			_, err = sect.Apply(a, now)
			require.ErrorIs(t, err, ErrStaleState)
			assert.Equal(t, want, sect.Res)
			assert.Equal(t, 1, sect.GardenWardCount)
		}
	}
}

func TestGardenWardRejectsInvalidAndStaleBeforeTick(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC).Unix()
	a := Action{Type: "garden_ward", Bed: new(0), Ward: new(0), ExpectedDay: "2026-12-25"}
	store := NewStorehouse(7, now-3600)
	assert.Nil(t, store.View(now).GardenWard)
	_, err := store.Apply(a, now)
	require.ErrorIs(t, err, ErrUnavailable)

	s := NewSect(7, now-3600)
	for _, invalid := range []*int{nil, new(-1), new(3)} {
		bad := a
		bad.Bed = invalid
		_, err = s.Apply(bad, now)
		require.ErrorIs(t, err, ErrAction)
		bad.Bed, bad.Ward = a.Bed, invalid
		_, err = s.Apply(bad, now)
		require.ErrorIs(t, err, ErrAction)
	}
	for _, day := range []string{"", "2026-12-24", "2026-12-26"} {
		bad := a
		bad.ExpectedDay = day
		_, err = s.Apply(bad, now)
		require.ErrorIs(t, err, ErrStaleState)
	}
	_, err = s.Apply(a, s.Last-1)
	require.ErrorIs(t, err, ErrStaleState)
	assert.True(t, s.GardenWardView(s.Last-1).ClockStale)
	assert.Equal(t, now-3600, s.Last)
	assert.Zero(t, s.GardenWardCount)
	assert.Nil(t, s.GardenWardLast)
}

func TestGardenWardSchema23MilestonesAndRollback(t *testing.T) {
	save, err := ParseSave(`{"schema":23,"sect":{"version":1,"buildings":{"hall":1}}}`)
	require.NoError(t, err)
	require.NotNil(t, save.Sect)
	encoded, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, encoded, "garden_ward")
	now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC).Unix()
	s := save.Sect
	s.Last = now
	v := s.GardenWardView(now)
	assert.Equal(t, [3]int{3, 10, 25}, v.Milestones)
	assert.Zero(t, v.Count)
	a := Action{Type: "garden_ward", Bed: new(0), Ward: new(0), ExpectedDay: v.Day}
	for _, target := range v.Milestones {
		s.GardenWardCount = target - 1
		_, err = s.Apply(a, now)
		require.NoError(t, err)
		encoded, err = save.Encode()
		require.NoError(t, err)
		save, err = ParseSave(encoded)
		require.NoError(t, err)
		assert.Equal(t, 23, save.Schema)
		s = save.Sect
		assert.Equal(t, target, s.GardenWardView(now).Count)
		require.NotNil(t, s.GardenWardView(now).LastReport)
		_, err = s.Apply(a, now)
		require.ErrorIs(t, err, ErrStaleState)
		now = s.GardenWardView(now).ResetAt
		next := s.GardenWardView(now)
		assert.Nil(t, next.LastReport)
		assert.Equal(t, target, next.Count)
		_, err = s.Apply(a, now)
		require.ErrorIs(t, err, ErrStaleState)
		a.ExpectedDay = next.Day
	}
	// 即使旧档丢失了宗门结算时间，跨日回拨也不能绕过最近一次护园记录。
	s.Last = 0
	earlier := now - 86401
	rolled := s.GardenWardView(earlier)
	assert.True(t, rolled.ClockStale)
	a.ExpectedDay = rolled.Day
	_, err = s.Apply(a, earlier)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, 25, s.GardenWardCount)
}

func TestGardenWardStockAndCounterNeverWrap(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC).Unix()
	s := NewSect(17, now-3600)
	s.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt}
	a := Action{Type: "garden_ward", Bed: new(0), Ward: new(0), ExpectedDay: "2026-12-25"}
	_, err := s.Apply(a, now)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Nil(t, s.GardenWardLast)
	assert.Zero(t, s.GardenWardCount)
	assert.Equal(t, now-3600, s.Last)

	s.Last = now
	s.Res.Herb -= 3
	s.GardenWardCount = math.MaxInt
	evs, err := s.Apply(a, now)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "res", S: "herb", N: 3}}, evs)
	assert.Equal(t, math.MaxInt, s.Res.Herb)
	assert.Equal(t, math.MaxInt, s.GardenWardCount)
	assert.Equal(t, Cost{Herb: 3}, s.GardenWardLast.Gain)
}

func TestGardenWardPendingProductionFillsStock(t *testing.T) {
	s := NewSect(1, 0)
	s.Res = Cost{Stone: math.MaxInt - 1, Herb: math.MaxInt - 1}
	before := auditSnapshot(t, s)
	v := s.GardenWardView(hour)
	assert.Equal(t, Cost{}, v.MatchedGain)
	_, err := s.Apply(Action{Type: "garden_ward", ExpectedDay: v.Day, Bed: new(0), Ward: new(v.Beds[0])}, hour)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, before, auditSnapshot(t, s))
}
