package wendao

import (
	"math"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestMentorTeachDaoKeepsLineageAndSettlesBeforeInsight(t *testing.T) {
	save := newLineageSave(t)
	s := save.Sect
	teacher := s.Disciples[0]
	d := lineageRecruit(t, save, 0, teacher.Id, 0)
	_, err := s.Apply(Action{Type: "mentor_teach", Disciple: d.Id, Style: "dao"}, hour)
	require.NoError(t, err)
	// 旧一小时为 50 × 1.15，讲经 300 修为照常升层，不再叠加师承。
	assert.Equal(t, 3, d.Layer)
	assert.InDelta(t, 137.5, d.Exp, 1e-9)
	assert.Equal(t, 1, d.Insight)
	assert.Equal(t, teacher.Id, d.TeacherId)
	assert.Equal(t, 2, d.Generation)
	v := s.View(hour)
	student := v.Disciples[len(v.Disciples)-1]
	assert.Equal(t, 1, student.Insight)
	assert.Equal(t, 15, student.TeachingPct)
	assert.Equal(t, 58.1, student.Rate)
	s.Tick(2 * hour)
	assert.Equal(t, 4, d.Layer)
	assert.InDelta(t, 55.575, d.Exp, 1e-9)
}

func TestMentorTeachBodySoothesInjuryAfterSettlement(t *testing.T) {
	for _, tc := range []struct {
		name            string
		injury, wantEnd int64
		wantExp         float64
	}{
		{"healthy", 0, 0, 130},
		{"short injury", hour + 60, hour, 95},
		{"long injury", 2 * hour, hour + 1800, 95},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := newLineageSave(t).Sect
			d := s.Disciples[0]
			d.Injured = tc.injury
			_, err := s.Apply(Action{Type: "mentor_teach", Disciple: d.Id, Style: "body"}, hour)
			require.NoError(t, err)
			assert.Equal(t, tc.wantEnd, d.Injured)
			assert.Equal(t, tc.wantExp, d.Exp)
			assert.EqualValues(t, 25*hour, s.View(hour).Disciples[0].MoraleUntil)
			assert.Zero(t, d.Insight)
		})
	}
}

func TestMentorTeachCraftAndDailyLimitSurviveDismissalAndReload(t *testing.T) {
	now := time.Date(2026, 12, 31, 23, 59, 59, 0, time.UTC).Unix()
	save := &Save{Sect: NewSect(81, now)}
	data, err := save.Encode()
	require.NoError(t, err)
	assert.NotContains(t, data, "mentor_records")
	save, err = ParseSave(data)
	require.NoError(t, err)
	require.Equal(t, 23, save.Schema)
	s := save.Sect
	d := s.Disciples[0]
	v := s.View(now).MentorTeaching
	assert.Equal(t, "2026-12-31", v.Day)
	assert.Equal(t, now+1, v.ResetAt)
	assert.False(t, v.TaughtToday)
	assert.Empty(t, v.Records)
	rng := s.Rng
	a := Action{Type: "mentor_teach", Disciple: d.Id, Style: "craft", ExpectedDay: v.Day}
	evs, err := s.Apply(a, now)
	require.NoError(t, err)
	assert.Equal(t, Cost{Stone: 230, Herb: 112}, s.Res)
	assert.Equal(t, 80.0, d.Exp)
	assert.Equal(t, rng, s.Rng)
	assert.Contains(t, evs, Ev{K: "res", S: "stone", N: 30})
	assert.Contains(t, evs, Ev{K: "res", S: "herb", N: 12})
	require.Len(t, s.MentorRecords, 1)
	record := s.MentorRecords[0]
	assert.Equal(t, d.Name, record.Name)
	assert.Equal(t, d.Id, record.DiscipleId)
	assert.Equal(t, "craft", record.Style)
	assert.Equal(t, v.Day, record.Day)
	assert.Contains(t, evs, Ev{K: "mentor_teach", S: "craft", Who: &d.Name, N: record.Quote})
	_, err = s.Apply(Action{Type: "dismiss", Disciple: d.Id}, now)
	require.NoError(t, err)
	data, err = save.Encode()
	require.NoError(t, err)
	s, err = ParseSect(data)
	require.NoError(t, err)
	v = s.View(now).MentorTeaching
	assert.True(t, v.TaughtToday)
	assert.Equal(t, []MentorRecord{record}, v.Records)
	a.Disciple, a.Style = s.Disciples[0].Id, "dao"
	_, err = s.Apply(a, now)
	assert.ErrorIs(t, err, ErrUnavailable)
	_, err = s.Apply(a, now+1)
	assert.ErrorIs(t, err, ErrStaleState)
	assert.Equal(t, now, s.Last)
	assert.False(t, s.View(now+1).MentorTeaching.TaughtToday)
	a.ExpectedDay = "2027-01-01"
	_, err = s.Apply(a, now+1)
	require.NoError(t, err)
	assert.Len(t, s.MentorRecords, 2)
	assert.Equal(t, 1, s.Disciples[0].Insight)
}

func TestMentorTeachDeterministicScrollAndGrowthCaps(t *testing.T) {
	s := NewSect(32, 0)
	d := s.Disciples[0]
	d.Layer, d.Exp, d.Insight = MaxLayer, ExpNeed(d.Realm, MaxLayer)-1, 9
	a := Action{Type: "mentor_teach", Disciple: d.Id, Style: "dao"}
	for day := int64(0); day < 4; day++ {
		_, err := s.Apply(a, day*86400)
		require.NoError(t, err)
	}
	assert.True(t, d.Bottleneck())
	assert.Equal(t, ExpNeed(d.Realm, MaxLayer), d.Exp)
	assert.Equal(t, 10, d.Insight)
	records := s.View(3 * 86400).MentorTeaching.Records
	require.Len(t, records, 3)
	assert.Equal(t, "1970-01-04", records[0].Day)
	assert.Equal(t, "1970-01-03", records[1].Day)
	assert.Equal(t, "1970-01-02", records[2].Day)
	assert.ElementsMatch(t, []int{1, 2, 3}, []int{records[0].Quote, records[1].Quote, records[2].Quote})
	other := NewSect(99, 3*86400)
	_, err := other.Apply(a, 3*86400+1)
	require.NoError(t, err)
	assert.Equal(t, records[0].Quote, other.MentorRecords[0].Quote)
}

func TestMentorTeachRestoreLatestRecordsAndDailyLimit(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC).Unix()
	s := NewSect(51, now)
	d := s.Disciples[0]
	// 还原乱序、同日重复且超长的纪要，今日传功不能在读档时被挤掉。
	for _, day := range []string{"2026-12-21", "2026-12-23", "2026-12-22", "2026-12-25", "2026-12-24", "2026-12-24"} {
		s.MentorRecords = append(s.MentorRecords, MentorRecord{Day: day, DiscipleId: d.Id, Name: d.Name, Style: "dao", Quote: 1})
	}
	want := []MentorRecord{s.MentorRecords[3], s.MentorRecords[4], s.MentorRecords[1]}
	save := &Save{Schema: 23, Sect: s}
	raw, err := common.Marshal(save)
	require.NoError(t, err)
	restored, err := ParseSave(string(raw))
	require.NoError(t, err)
	assert.Equal(t, want, restored.Sect.MentorRecords)
	assert.True(t, restored.Sect.View(now).MentorTeaching.TaughtToday)
	_, err = restored.Sect.Apply(Action{Type: "mentor_teach", Disciple: s.Disciples[1].Id, Style: "craft"}, now)
	assert.ErrorIs(t, err, ErrUnavailable)

	// 直接预览与写档也要守住三条上限，不能依赖下次读档或前端裁剪。
	assert.Equal(t, want, s.View(now).MentorTeaching.Records)
	encoded, err := save.Encode()
	require.NoError(t, err)
	var written Save
	require.NoError(t, common.UnmarshalJsonStr(encoded, &written))
	require.NotNil(t, written.Sect)
	assert.Equal(t, want, written.Sect.MentorRecords)
}

func TestMentorTeachRejectsInvalidOrUnavailableDisciple(t *testing.T) {
	for _, tc := range []struct {
		name string
		want error
	}{
		{"missing", ErrAction}, {"dismissed", ErrAction}, {"empty style", ErrAction}, {"unknown style", ErrAction},
		{"mission", ErrUnavailable}, {"outpost", ErrUnavailable}, {"expedition", ErrUnavailable},
		{"injured dao", ErrUnavailable}, {"injured craft", ErrUnavailable}, {"unfounded", ErrUnavailable},
	} {
		t.Run(tc.name, func(t *testing.T) {
			save := &Save{Sect: NewSect(11, 0)}
			s := save.Sect
			d := s.Disciples[0]
			a := Action{Type: "mentor_teach", Disciple: d.Id, Style: "body"}
			switch tc.name {
			case "missing":
				a.Disciple = 0
			case "dismissed":
				_, err := s.Apply(Action{Type: "dismiss", Disciple: d.Id}, 0)
				require.NoError(t, err)
			case "empty style":
				a.Style = ""
			case "unknown style":
				a.Style = "other"
			case "mission":
				d.Mission = 3
			case "outpost":
				d.Outpost = 1
			case "expedition":
				s.Expedition = &Expedition{Team: []int{d.Id}}
			case "injured dao":
				d.Injured, a.Style = 2*hour, "dao"
			case "injured craft":
				d.Injured, a.Style = 2*hour, "craft"
			case "unfounded":
				s.Buildings[BuildingHall] = 0
			}
			before, err := save.Encode()
			require.NoError(t, err)
			_, err = s.Apply(a, hour)
			assert.ErrorIs(t, err, tc.want)
			after, err := save.Encode()
			require.NoError(t, err)
			assert.Equal(t, before, after)
		})
	}
}

func TestWorldMentorLedgerAndRewardBounds(t *testing.T) {
	s := NewSect(10, 100)
	a := Action{Type: "mentor_teach", Disciple: 1, Style: "craft"}
	s.MentorRecords = []MentorRecord{{Day: "1970-01-02"}}
	_, err := s.Apply(a, 100)
	assert.ErrorIs(t, err, ErrStaleState)
	s.MentorRecords = nil
	s.Res.Stone = math.MaxInt
	_, err = s.Apply(a, 100)
	require.NoError(t, err)
	assert.Equal(t, math.MaxInt, s.Res.Stone)
	s.Disciples[0].Insight = math.MaxInt
	a.Style = "dao"
	_, err = s.Apply(a, 86500)
	require.NoError(t, err)
	assert.Equal(t, 10, s.Disciples[0].Insight)
}
