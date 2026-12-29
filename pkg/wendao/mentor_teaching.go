package wendao

import (
	"math"
	"slices"
	"strings"
	"time"
)

const mentorRecordLimit = 3

// MentorRecord 只保存姓名快照和流派内的箴言编号，离宗或切换语言后仍能读到原来的纪要。
type MentorRecord struct {
	Day        string `json:"day"`
	DiscipleId int    `json:"disciple_id"`
	Name       [3]int `json:"name"`
	Style      string `json:"style"`
	Quote      int    `json:"quote"`
}

// normalizeMentorRecords 原地按 UTC 日期从新到旧整理。先合并同日记录再裁剪，避免乱序档丢失当日限次。
func normalizeMentorRecords(records []MentorRecord) []MentorRecord {
	slices.SortStableFunc(records, func(a, b MentorRecord) int {
		return strings.Compare(b.Day, a.Day)
	})
	records = slices.CompactFunc(records, func(a, b MentorRecord) bool {
		return a.Day == b.Day
	})
	return records[:min(len(records), mentorRecordLimit)]
}

type MentorPreview struct {
	DaoExp        int `json:"dao_exp"`
	Exp           int `json:"exp"`
	InsightMax    int `json:"insight_max"`
	MoraleHours   int `json:"morale_hours"`
	ReliefMinutes int `json:"relief_minutes"`
	Stone         int `json:"stone"`
	Herb          int `json:"herb"`
}

var mentorPreview = MentorPreview{
	DaoExp: 300, Exp: 80, InsightMax: 10,
	MoraleHours: 24, ReliefMinutes: 30, Stone: 30, Herb: 12,
}

type MentorTeachingView struct {
	Day         string         `json:"day"`
	ResetAt     int64          `json:"reset_at"`
	TaughtToday bool           `json:"taught_today"`
	Preview     MentorPreview  `json:"preview"`
	Records     []MentorRecord `json:"records"`
}

func (s *Sect) MentorTeachingView(now int64) MentorTeachingView {
	midnight := time.Unix(now, 0).UTC().Truncate(24 * time.Hour)
	day := midnight.Format(time.DateOnly)
	// 视图独立持有纪要，预览和展示时不能改写存档中的日限依据。
	records := normalizeMentorRecords(append([]MentorRecord{}, s.MentorRecords...))
	return MentorTeachingView{
		Day: day, ResetAt: midnight.Add(24 * time.Hour).Unix(),
		TaughtToday: slices.ContainsFunc(records, func(r MentorRecord) bool { return r.Day == day }),
		Preview:     mentorPreview, Records: records,
	}
}

// mentorTeach 先核对在宗资格与 UTC 日限，再结算旧时段，避免悟性或疗伤追溯影响离线修炼。
// 主动出战占用由控制器在同一存档锁内核对。传功单独留卷，不重复写入宗门大事记。
func (s *Sect) mentorTeach(a Action, now int64) ([]Ev, error) {
	if a.Disciple <= 0 || (a.Style != "dao" && a.Style != "body" && a.Style != "craft") {
		return nil, ErrAction
	}
	if !s.IsFounded() || now < s.Last {
		return nil, ErrUnavailable
	}
	d := s.disciple(a.Disciple)
	if d == nil {
		return nil, ErrAction
	}
	if d.Mission != 0 || d.Outpost != 0 || s.inExpedition(d.Id) || (d.Injured > now && a.Style != "body") {
		return nil, ErrUnavailable
	}
	v := s.MentorTeachingView(now)
	if (len(v.Records) > 0 && v.Records[0].Day > v.Day) || (a.ExpectedDay != "" && a.ExpectedDay != v.Day) {
		return nil, ErrStaleState
	}
	if v.TaughtToday {
		return nil, ErrUnavailable
	}

	p := v.Preview
	if a.Style == "body" && now > math.MaxInt64-int64(p.MoraleHours)*3600 {
		return nil, ErrUnavailable
	}
	if !s.canTick(now) {
		return nil, ErrUnavailable
	}
	evs := s.Tick(now)
	exp := p.Exp
	switch a.Style {
	case "dao":
		exp = p.DaoExp
		d.Insight = min(max(d.Insight, 0), p.InsightMax-1) + 1
	case "body":
		d.MoraleUntil = now + int64(p.MoraleHours)*3600
		if d.Injured > now {
			d.Injured = max(now, d.Injured-int64(p.ReliefMinutes)*60)
		}
	case "craft":
		evs = append(evs, s.gain(Cost{Stone: p.Stone, Herb: p.Herb}.cappedByStock(s.Res))...)
	}
	growth := s.addExp(d, float64(exp))
	s.record(now, growth)
	evs = append(evs, growth...)

	// 每派三句。按 UTC 日与师承编号轮换，不消耗宗门随机数。
	quote := 1 + int((uint64(now/86400)+uint64(d.Id)+uint64(d.TeacherId))%3)
	entry := MentorRecord{Day: v.Day, DiscipleId: d.Id, Name: d.Name, Style: a.Style, Quote: quote}
	s.MentorRecords = append([]MentorRecord{entry}, v.Records[:min(len(v.Records), mentorRecordLimit-1)]...)
	return append(evs, Ev{K: "mentor_teach", S: a.Style, Who: &d.Name, N: quote}), nil
}
