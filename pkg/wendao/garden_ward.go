package wendao

import "time"

// GardenWardReport 只保留最近一日的选择与实收。换日不清除记录，防止回拨重领。
type GardenWardReport struct {
	Day     string `json:"day"`
	Bed     int    `json:"bed"`
	Pest    int    `json:"pest"`
	Ward    int    `json:"ward"`
	Matched bool   `json:"matched"`
	Gain    Cost   `json:"gain"`
}

type GardenWardView struct {
	Day         string            `json:"day"`
	ResetAt     int64             `json:"reset_at"`
	Beds        [3]int            `json:"beds"`
	BaseGain    Cost              `json:"base_gain"`
	MatchedGain Cost              `json:"matched_gain"`
	Count       int               `json:"count"`
	Milestones  [3]int            `json:"milestones"`
	LastReport  *GardenWardReport `json:"last_report,omitempty"`
	ClockStale  bool              `json:"clock_stale,omitempty"`
}

// 三种灵虫按 UTC 日轮换畦田，不占用作物地块，也不消耗宗门随机数。
func (s *Sect) GardenWardView(now int64) *GardenWardView {
	if !s.IsFounded() {
		return nil
	}
	midnight := time.Unix(now, 0).UTC().Truncate(24 * time.Hour)
	base := Cost{Herb: 20, Stone: 10}
	v := &GardenWardView{
		Day: midnight.Format(time.DateOnly), ResetAt: midnight.Add(24 * time.Hour).Unix(),
		BaseGain: base.cappedByStock(s.Res), MatchedGain: base.scale(1.4).cappedByStock(s.Res),
		Count: max(0, s.GardenWardCount), Milestones: [3]int{3, 10, 25},
		ClockStale: now < s.Last,
	}
	for bed := range v.Beds {
		v.Beds[bed] = mod(int(midnight.Unix()/86400)+bed, len(v.Beds))
	}
	if last := s.GardenWardLast; last != nil {
		if last.Day > v.Day {
			v.ClockStale = true
		} else if last.Day == v.Day {
			report := *last
			v.LastReport = &report
		}
	}
	return v
}

func (s *Sect) gardenWard(a Action, now int64) ([]Ev, error) {
	v := s.GardenWardView(now)
	if v == nil {
		return nil, ErrUnavailable
	}
	if a.Bed == nil || *a.Bed < 0 || *a.Bed >= len(v.Beds) ||
		a.Ward == nil || *a.Ward < 0 || *a.Ward >= len(v.Beds) {
		return nil, ErrAction
	}
	if v.ClockStale || a.ExpectedDay != v.Day || v.LastReport != nil {
		return nil, ErrStaleState
	}
	// 蚀灵蚜、噬根蚁、寒霜蛾依次由同编号的驱虫符、烈阳散、暖灵露克制。
	pest := v.Beds[*a.Bed]
	matched := pest == *a.Ward
	gain := v.BaseGain
	if matched {
		gain = v.MatchedGain
	}
	if gain == (Cost{}) {
		return nil, ErrUnavailable
	}
	// 离线产出可能恰好填满库存。没有可入账奖励时，整次操作连同收据一起回滚。
	evs := s.Tick(now)
	gain = gain.cappedByStock(s.Res)
	if gain == (Cost{}) {
		return nil, ErrUnavailable
	}
	s.GardenWardCount = v.Count + stockGain(v.Count, 1)
	s.GardenWardLast = &GardenWardReport{
		Day: v.Day, Bed: *a.Bed, Pest: pest, Ward: *a.Ward, Matched: matched, Gain: gain,
	}
	return append(evs, s.gain(gain)...), nil
}
