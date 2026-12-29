package wendao

import (
	"errors"
	"math"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func springDay(now int64) string { return time.Unix(now, 0).UTC().Format(time.DateOnly) }

func drawSpring(t *testing.T, s *Sect, now int64) Cost {
	t.Helper()
	_, err := s.Apply(Action{Type: "spring_draw", ExpectedDay: springDay(now)}, now)
	require.NoError(t, err)
	return s.SpringLast.Gain
}

func TestSectSpringDrawAndDiscipleInsight(t *testing.T) {
	now := int64(1_700_000_000)
	s := NewSect(42, now)
	before := make(map[int]float64, len(s.Disciples))
	for _, d := range s.Disciples {
		before[d.Id] = d.Exp
	}
	gain := drawSpring(t, s, now)
	assert.Equal(t, 1, s.SpringStreak)
	assert.Equal(t, springDay(now), s.SpringDay)
	require.NotNil(t, s.SpringLast)
	assert.Greater(t, s.disciple(s.SpringLast.DiscipleId).Exp, before[s.SpringLast.DiscipleId], "a disciple should receive insight experience")
	assert.NotEmpty(t, s.SpringLast.Event)
	assert.Equal(t, gain, Cost{Stone: s.SpringLast.Gain.Stone, Herb: s.SpringLast.Gain.Herb, Ore: s.SpringLast.Gain.Ore, Rep: s.SpringLast.Gain.Rep})
	_, err := s.Apply(Action{Type: "spring_draw", ExpectedDay: springDay(now)}, now)
	assert.ErrorIs(t, err, ErrStaleState)
}

func TestSectSpringStaleDayHasNoSideEffects(t *testing.T) {
	now := int64(1_700_000_000)
	s := NewSect(43, now)
	s.Last = now - 3600
	before := *s
	beforeRes, beforeCarry := s.Res, s.Carry
	beforeExp := make([]float64, len(s.Disciples))
	for i, d := range s.Disciples {
		beforeExp[i] = d.Exp
	}
	_, err := s.Apply(Action{Type: "spring_draw", ExpectedDay: springDay(now - 86400)}, now)
	require.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, before.Last, s.Last)
	assert.Equal(t, before.SpringDay, s.SpringDay)
	assert.Equal(t, before.SpringStreak, s.SpringStreak)
	assert.Equal(t, beforeRes, s.Res)
	assert.Equal(t, beforeCarry, s.Carry)
	for i, d := range s.Disciples {
		assert.Equal(t, beforeExp[i], d.Exp)
	}
}

func TestSectSpringStreakPurpleAndBreak(t *testing.T) {
	now := int64(1_700_000_000)
	s := NewSect(7, now)
	first := drawSpring(t, s, now)
	var seventh Cost
	for day := 1; day < 7; day++ {
		seventh = drawSpring(t, s, now+int64(day)*86400)
	}
	assert.Equal(t, 7, s.SpringStreak)
	base := s.spiritSpringReward(0)
	assert.InDelta(t, base.Stone*2, seventh.Stone, 1)
	assert.Greater(t, seventh.Stone, first.Stone)
	eighth := drawSpring(t, s, now+7*86400)
	assert.Equal(t, 1, s.SpringStreak)
	assert.Less(t, eighth.Stone, seventh.Stone)

	broken := NewSect(8, now)
	drawSpring(t, broken, now)
	drawSpring(t, broken, now+3*86400)
	assert.Equal(t, 1, broken.SpringStreak)
}

func TestSectSpringExpectedDayReceiptAndEmptySect(t *testing.T) {
	now := int64(1_700_000_000)
	s := NewSect(9, now)
	_, err := s.Apply(Action{Type: "spring_draw", ExpectedDay: springDay(now - 86400)}, now)
	assert.ErrorIs(t, err, ErrStaleState)

	s.Disciples = nil
	_, err = s.Apply(Action{Type: "spring_draw", ExpectedDay: springDay(now)}, now)
	require.NoError(t, err)
	require.NotNil(t, s.SpringLast)
	assert.Equal(t, 0, s.SpringLast.DiscipleId)

	s2 := NewSect(10, now)
	save := &Save{Schema: SaveSchema, Sect: s2}
	a := Action{Type: "spring_draw", ExpectedDay: springDay(now)}
	sum, err := RequestSum(struct {
		Kind string `json:"kind"`
		Body Action `json:"body"`
	}{Kind: "sect", Body: a})
	require.NoError(t, err)
	require.NoError(t, save.Admit("spring-receipt", sum, now))
	drawSpring(t, s2, now)
	assert.ErrorIs(t, save.Admit("spring-receipt", sum, now), ErrReplayed)
}

func TestSectSpringMaxLevelConvertsInsightToReputation(t *testing.T) {
	now := int64(1_700_000_000)
	s := NewSect(12, now)
	s.Disciples = s.Disciples[:1]
	d := s.Disciples[0]
	d.Realm, d.Layer, d.Exp = MaxRealm, MaxLayer, ExpNeed(MaxRealm, MaxLayer)
	before := s.Res.Rep
	drawSpring(t, s, now)
	require.NotNil(t, s.SpringLast)
	assert.Equal(t, 0, s.SpringLast.Exp)
	assert.Equal(t, 6, s.SpringLast.Gain.Rep-s.spiritSpringReward(1).Rep)
	assert.Equal(t, before+s.spiritSpringReward(1).Rep+6, s.Res.Rep)
}

func TestSectSpringDoesNotTouchRift(t *testing.T) {
	now := int64(1_700_000_000)
	s := NewSect(11, now)
	s.Rng = Rng{S: 99}
	before := s.Rng
	drawSpring(t, s, now)
	assert.NotEqual(t, before, s.Rng, "the sect random source is consumed for the disciple event")

	_, err := s.Apply(Action{Type: "spring_draw", ExpectedDay: springDay(now)}, now)
	assert.True(t, errors.Is(err, ErrStaleState))
}

func TestSectSpringKeepsSaveSchema23OldSavesReadable(t *testing.T) {
	loaded, err := ParseSave(`{"schema":23,"sect":{"version":1,"rng":{"s":1},"created":1,"last":1,"buildings":{"hall":1},"res":{},"pills":{},"disciples":[],"next_id":1,"missions":[],"recruits":[],"log":[]}}`)
	require.NoError(t, err)
	require.NotNil(t, loaded.Sect)
	assert.Equal(t, SaveSchema, loaded.Schema)
	assert.Equal(t, 0, loaded.Sect.SpringStreak)
	assert.Nil(t, loaded.Sect.SpringLast)
}

func TestSpringUTCAndReportIntegrity(t *testing.T) {
	local := time.Local
	time.Local = time.FixedZone("UTC-8", -8*3600)
	t.Cleanup(func() { time.Local = local })
	now := time.Date(2027, 1, 4, 0, 0, 0, 0, time.UTC).Unix()
	s := NewSect(7, now)
	s.Res = Cost{Stone: math.MaxInt - 1, Herb: math.MaxInt, Ore: math.MaxInt, Rep: math.MaxInt}
	assert.Equal(t, "2027-01-04", s.SpiritSpringView(now).Day)
	_, err := s.Apply(Action{Type: "spring_draw", ExpectedDay: "2027-01-04"}, now)
	require.NoError(t, err)
	assert.Equal(t, Cost{Stone: 1}, s.SpringLast.Gain)
	v := s.SpiritSpringView(now)
	before := auditSnapshot(t, s)
	v.LastReport.Day = ""
	v.LastReport.DiscipleName[0] = -1
	assert.Equal(t, before, auditSnapshot(t, s))
}

func TestSpringCannotReopenEarlierDay(t *testing.T) {
	for _, tc := range []string{"future", "report", "clock", "full"} {
		t.Run(tc, func(t *testing.T) {
			s := NewSect(3, 0)
			switch tc {
			case "future":
				s.SpringDay = "1970-01-02"
			case "report":
				s.SpringLast = &SpringReport{Day: "1970-01-01"}
			case "clock":
				s.Last = hour + 1
			case "full":
				s.Res = Cost{Stone: math.MaxInt, Herb: math.MaxInt, Ore: math.MaxInt, Rep: math.MaxInt}
			}
			before := auditSnapshot(t, s)
			_, err := s.Apply(Action{Type: "spring_draw", ExpectedDay: spiritSpringDay(hour)}, hour)
			require.Error(t, err)
			assert.Equal(t, before, auditSnapshot(t, s))
		})
	}
}
