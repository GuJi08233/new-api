package wendao

import (
	"math"
	"time"
)

// 灵泉顿悟典故固定在规则层，随机顺序由宗门自己的可持久化随机源决定。
var spiritSpringEvents = [...]string{"watch_sword", "hear_pine", "gather_qi", "flash_insight"}

var spiritSpringBase = Cost{Stone: 80, Herb: 40, Ore: 24, Rep: 8}

// SpiritSpringView 是宗门页灵泉卡片所需的紧凑状态。
type SpiritSpringView struct {
	Day         string        `json:"day"`
	DrawnToday  bool          `json:"drawn_today"`
	Streak      int           `json:"streak"`
	NextStreak  int           `json:"next_streak"`
	IsPurpleDay bool          `json:"is_purple_day"`
	Preview     Cost          `json:"preview"`
	LastReport  *SpringReport `json:"last_report,omitempty"`
}

func spiritSpringDay(now int64) string {
	return time.Unix(now, 0).UTC().Format(time.DateOnly)
}

func (s *Sect) lastSpringDay() string {
	day := savedGameDay(s.SpringDay)
	if s.SpringLast != nil && validGameDay(s.SpringLast.Day) {
		day = max(day, s.SpringLast.Day)
	}
	return day
}

func (s *Sect) spiritSpringNextStreak(day string) int {
	last, err := time.Parse(time.DateOnly, s.lastSpringDay())
	if err != nil || last.AddDate(0, 0, 1).Format(time.DateOnly) != day {
		return 1
	}
	if s.SpringStreak >= 7 {
		return 1
	}
	return max(1, s.SpringStreak+1)
}

func spiritSpringMultiplier(streak int) float64 {
	if streak >= 7 {
		return 2
	}
	return 1 + 0.1*float64(max(streak, 0))
}

func (s *Sect) spiritSpringReward(streak int) Cost {
	hall := min(max(s.Buildings[BuildingHall], 1), MaxBuildingLevel)
	// 建筑、仙盟与在册人数都以小步长参与，避免低等级宗门和大宗门之间出现断崖。
	scale := 1 + 0.12*float64(hall-1) + 0.04*float64(min(max(s.AllianceLevel, 0), AllianceMaxLevel)) + 0.03*float64(len(s.Disciples))
	scale *= spiritSpringMultiplier(streak)
	round := func(n int) int { return max(1, int(math.Round(float64(n)*scale))) }
	return Cost{Stone: round(spiritSpringBase.Stone), Herb: round(spiritSpringBase.Herb), Ore: round(spiritSpringBase.Ore), Rep: round(spiritSpringBase.Rep)}
}

// SpiritSpringView 返回当前日可汲取的预览，不会推进随机数或修改存档。
func (s *Sect) SpiritSpringView(now int64) SpiritSpringView {
	day := spiritSpringDay(now)
	drawn := s.clockAhead(now) || s.lastSpringDay() >= day
	var report *SpringReport
	if s.SpringLast != nil {
		report = new(*s.SpringLast)
		if report.DiscipleName != nil {
			report.DiscipleName = new(*report.DiscipleName)
		}
	}
	next := s.spiritSpringNextStreak(day)
	if drawn {
		if s.SpringStreak >= 7 {
			next = 1
		} else {
			next = max(1, s.SpringStreak+1)
		}
	}
	return SpiritSpringView{
		Day: day, DrawnToday: drawn, Streak: s.SpringStreak, NextStreak: next,
		IsPurpleDay: !drawn && next == 7, Preview: s.spiritSpringReward(next).cappedByStock(s.projectedStock(now)), LastReport: report,
	}
}

// drawSpiritSpring 执行每日一次灵泉汲气。调用方必须已在存档锁内刷新 AllianceLevel。
func (s *Sect) drawSpiritSpring(expectedDay string, now int64) ([]Ev, error) {
	day := spiritSpringDay(now)
	if !s.IsFounded() || s.clockAhead(now) {
		return nil, ErrUnavailable
	}
	if err := s.validateSpiritSpringDay(expectedDay, day); err != nil {
		return nil, err
	}
	streak := s.spiritSpringNextStreak(day)
	gain := s.spiritSpringReward(streak).cappedByStock(s.Res)
	if !s.Res.nonNegative() || gain == (Cost{}) {
		return nil, ErrItemLimit
	}
	s.SpringDay, s.SpringStreak = day, streak
	evs := s.gain(gain)
	report := &SpringReport{Day: day, Gain: gain}
	if len(s.Disciples) > 0 {
		d := s.Disciples[s.Rng.Intn(len(s.Disciples))]
		report.DiscipleId = d.Id
		report.DiscipleName = new(d.Name)
		report.Event = spiritSpringEvents[s.Rng.Intn(len(spiritSpringEvents))]
		if d.Realm >= MaxRealm && d.Layer >= MaxLayer {
			report.Gain.Rep += stockGain(s.Res.Rep, 6)
			evs = append(evs, s.gain(Cost{Rep: 6})...)
		} else {
			extra := s.cultivateRate(d, JobCultivate) * 6
			if !d.Bottleneck() {
				capacity := -d.Exp
				for layer := max(d.Layer, 1); layer <= MaxLayer; layer++ {
					capacity += ExpNeed(d.Realm, layer)
				}
				extra = min(extra, capacity)
				report.Exp = max(0, int(math.Round(extra)))
				evs = append(evs, s.addExp(d, extra)...)
			}
		}
	}
	s.SpringLast = report
	return evs, nil
}

func (s *Sect) validateSpiritSpringDay(expectedDay, day string) error {
	if expectedDay == "" || expectedDay != day || s.lastSpringDay() >= day {
		return ErrStaleState
	}
	return nil
}
