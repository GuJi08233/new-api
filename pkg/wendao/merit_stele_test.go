package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestMeritSteleDerivedBreakdown(t *testing.T) {
	now := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC).Unix()
	s := NewSect(17, now)
	initial := s.View(now).MeritStele
	require.NotNil(t, initial)
	assert.Equal(t, 60, initial.Score)
	assert.Equal(t, 0, initial.Tier)
	assert.Equal(t, [5]int{0, 100, 300, 600, 1000}, initial.Thresholds)
	assert.False(t, initial.Claimed)
	assert.Nil(t, initial.Gain)

	s.Buildings[BuildingHall] = 4
	s.Buildings["unknown"] = math.MaxInt
	s.Disciples[0].Realm = 2
	s.Garden.Harvests = map[string]int{"qingcao": 18, "xueshen": 2, "unknown": math.MaxInt}
	s.Garden.Almanac = map[string]int{"qingcao": 4, "xueshen": 5}
	s.Manuals = []*SectManual{{Id: 3, School: ManualSchoolSword, Level: 3}, {Id: 4, School: ManualSchoolBody, Level: 1}}
	before, err := common.Marshal(s)
	require.NoError(t, err)
	v := s.ViewForUser(9, now).MeritStele
	require.NotNil(t, v)
	assert.Equal(t, MeritBreakdown{Buildings: 60, Disciples: 20, Grades: 18, Harvests: 23, Manuals: 40}, v.Breakdown)
	assert.Equal(t, 161, v.Score)
	assert.Equal(t, 1, v.Tier)
	assert.Equal(t, v, s.View(now).MeritStele)
	after, err := common.Marshal(s)
	require.NoError(t, err)
	assert.JSONEq(t, string(before), string(after))

	s.Garden.Harvests["xueshen"] = math.MaxInt
	s.Disciples = s.Disciples[1:]
	s.Buildings[BuildingHall] = 3
	assert.Equal(t, MeritBreakdown{Buildings: 50, Disciples: 10, Grades: 4, Harvests: 200}, s.MeritSteleView(now).Breakdown)
}

func TestMeritSteleThresholdsAndStipends(t *testing.T) {
	now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC).Unix()
	for _, tc := range []struct {
		level, harvests, score, tier, stone, herb int
	}{
		{1, 9, 99, 0, 20, 10},
		{1, 10, 100, 1, 30, 15},
		{4, 29, 299, 1, 30, 15},
		{4, 30, 300, 2, 40, 20},
		{9, 29, 599, 2, 40, 20},
		{9, 30, 600, 3, 50, 25},
		{10, 199, 999, 3, 50, 25},
		{10, 200, 1000, 4, 60, 30},
	} {
		s := NewSect(17, now)
		for _, key := range BuildingOrder {
			s.Buildings[key] = tc.level
		}
		if tc.level == 10 {
			s.Disciples = append(s.Disciples, &Disciple{Id: 3, Talent: 3, Realm: 1, Layer: 1})
			s.Manuals = []*SectManual{
				{School: ManualSchoolSword, Level: 5}, {School: ManualSchoolBody, Level: 5}, {School: ManualSchoolSpirit, Level: 5},
			}
		}
		s.Garden.Harvests["qingcao"] = tc.harvests
		v := s.MeritSteleView(now)
		require.Equal(t, tc.score, v.Score)
		assert.Equal(t, tc.tier, v.Tier, "score %d", tc.score)
		assert.Equal(t, Cost{Stone: tc.stone, Herb: tc.herb}, v.Preview)
		before := s.Res
		evs, err := s.Apply(Action{Type: "merit_stipend", ExpectedDay: "2026-12-25"}, now)
		require.NoError(t, err)
		assert.Equal(t, []Ev{{K: "res", S: "stone", N: tc.stone}, {K: "res", S: "herb", N: tc.herb}}, evs)
		before.Stone += tc.stone
		before.Herb += tc.herb
		assert.Equal(t, before, s.Res)
		assert.Equal(t, &v.Preview, s.MeritSteleView(now).Gain)
	}
}

func TestMeritSteleUTCAndRejectionBeforeTick(t *testing.T) {
	now := time.Date(2026, 12, 25, 23, 59, 59, 0, time.UTC).Unix()
	a := Action{Type: "merit_stipend", ExpectedDay: "2026-12-25"}
	store := NewStorehouse(17, now-3600)
	assert.Nil(t, store.View(now).MeritStele)
	_, err := store.Apply(a, now)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Equal(t, now-3600, store.Last)

	s := NewSect(17, now-3600)
	for _, day := range []string{"", "2026-12-24", "2026-12-26"} {
		_, err := s.Apply(Action{Type: a.Type, ExpectedDay: day}, now)
		require.ErrorIs(t, err, ErrStaleState)
	}
	assert.Equal(t, now-3600, s.Last)
	assert.Empty(t, s.MeritDay)
	_, err = s.Apply(a, now)
	require.NoError(t, err)
	assert.Equal(t, now, s.Last)
	s.Garden.Harvests["qingcao"] = 40
	claimed := s.View(now).MeritStele
	assert.True(t, claimed.Claimed)
	assert.Equal(t, 1, claimed.Tier)
	assert.Equal(t, &Cost{Stone: 20, Herb: 10}, claimed.Gain)
	_, err = s.Apply(a, now+1)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, now, s.Last)
	next := s.View(now + 1).MeritStele
	assert.Equal(t, "2026-12-26", next.Day)
	assert.False(t, next.Claimed)
	assert.Nil(t, next.Gain)
	_, err = s.Apply(Action{Type: a.Type, ExpectedDay: next.Day}, now+1)
	require.NoError(t, err)
	assert.Equal(t, &Cost{Stone: 30, Herb: 15}, s.MeritGain)
	_, err = s.Apply(a, now)
	assert.ErrorIs(t, err, ErrStaleState, "clock rollback cannot reopen yesterday")
}

func TestMeritSteleSchema23AndStockLimit(t *testing.T) {
	save, err := ParseSave(`{"schema":23,"sect":{"version":1,"buildings":{"hall":1},"garden":{"harvests":{"qingcao":90}}}}`)
	require.NoError(t, err)
	s := save.Sect
	require.NotNil(t, s)
	before, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, before, `"merit_`)
	now := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC).Unix()
	s.Last, s.Res = now-3600, Cost{Stone: math.MaxInt, Herb: math.MaxInt}
	a := Action{Type: "merit_stipend", ExpectedDay: "2026-12-25"}
	_, err = s.Apply(a, now)
	require.ErrorIs(t, err, ErrUnavailable)
	assert.Empty(t, s.MeritDay)
	assert.Equal(t, now-3600, s.Last)
	s.Last = now
	s.Res.Stone -= 3
	evs, err := s.Apply(a, now)
	require.NoError(t, err)
	assert.Equal(t, []Ev{{K: "res", S: "stone", N: 3}}, evs)
	assert.Equal(t, math.MaxInt, s.Res.Stone)
	encoded, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, encoded, `"merit_stele"`)
	assert.NotContains(t, encoded, `"merit_score"`)
	restored, err := ParseSave(encoded)
	require.NoError(t, err)
	assert.Equal(t, 23, restored.Schema)
	v := restored.Sect.MeritSteleView(now)
	assert.Equal(t, 100, v.Score)
	assert.Equal(t, &Cost{Stone: 3}, v.Gain)
	assert.True(t, v.Claimed)
	_, err = restored.Sect.Apply(a, now+3600)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, now, restored.Sect.Last)
}

func TestMeritSteleRollbackBeforeFirstClaim(t *testing.T) {
	now := time.Date(2026, 12, 26, 0, 0, 0, 0, time.UTC).Unix()
	s := NewSect(17, now-3600)
	s.Tick(now)
	before := s.Res
	v := s.MeritSteleView(now - 1)
	assert.True(t, v.ClockStale)
	assert.False(t, v.Claimed)
	_, err := s.Apply(Action{Type: "merit_stipend", ExpectedDay: "2026-12-25"}, now-1)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, before, s.Res)
	assert.Empty(t, s.MeritDay)
	_, err = s.Apply(Action{Type: "merit_stipend", ExpectedDay: "2026-12-26"}, now)
	require.NoError(t, err)
	// 即使旧档没有结算时间，最近领俸日期也不能倒退。
	s.Last = 0
	_, err = s.Apply(Action{Type: "merit_stipend", ExpectedDay: "2026-12-25"}, now-1)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, "2026-12-26", s.MeritDay)
}

func TestMeritSteleCapacityAfterOfflineProduction(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC).Unix()
	s := NewSect(17, now-3600)
	s.Res = Cost{Stone: math.MaxInt - 1}
	require.Equal(t, Cost{Stone: 1, Herb: 10}, s.MeritSteleView(now).Preview)
	evs, err := s.Apply(Action{Type: "merit_stipend", ExpectedDay: "2026-12-25"}, now)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, s.Res.Stone)
	assert.Equal(t, &Cost{Herb: 10}, s.MeritGain)
	assert.Contains(t, evs, Ev{K: "res", S: "herb", N: 10})
	assert.NotContains(t, evs, Ev{K: "res", S: "stone", N: 1})
}

func TestWorldMeritSkipsMissingDisciple(t *testing.T) {
	s := NewSect(1, 10)
	before := s.MeritSteleView(10)
	s.Disciples = append(s.Disciples, nil)
	assert.Equal(t, before, s.MeritSteleView(10))
}

func TestMeritReceiptHasIndependentStorage(t *testing.T) {
	s := NewSect(1, 0)
	_, err := s.claimMeritStipend("1970-01-01", 100)
	require.NoError(t, err)
	v := s.MeritSteleView(100)
	require.NotNil(t, v.Gain)
	original := *s.MeritGain
	v.Gain.Stone++
	assert.Equal(t, original, *s.MeritGain)
}
