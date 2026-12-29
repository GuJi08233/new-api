package wendao

// 仙盟星盘是一项只使用宗门资源与仙盟贡献的轻量周度共建。个人资格只保存在掌门存档的三个紧凑字段里，
// 仙盟总进度则由 model.SectAlliance 的两个字段保存，避免为了判断奖励读取其他掌门的存档。

import (
	"fmt"
	"time"
)

const (
	AllianceAstrolabeMaxPoints = 15
	AllianceAstrolabeTierCount = 3
	AllianceAstrolabeTierFirst = 1

	// 每次注灵观星给本人的宗门资源。
	AllianceAstrolabeDailyStone = 30
	AllianceAstrolabeDailyRep   = 3
	// AllianceAstrolabeDailyContribution 是每次注灵观星记入本人仙盟贡献的数量。
	AllianceAstrolabeDailyContribution int64 = 6
)

// AllianceAstrolabeTiers 是每周的三档星辉礼。它们只包含宗门资源，不包含游戏币。
var AllianceAstrolabeTiers = [...]struct {
	Target       int
	Reward       Cost
	Contribution int64
}{
	{Target: 3, Reward: Cost{Stone: 50, Herb: 10}, Contribution: 10},
	{Target: 8, Reward: Cost{Stone: 90, Herb: 20}, Contribution: 18},
	{Target: 15, Reward: Cost{Stone: 140, Herb: 35}, Contribution: 30},
}

// AllianceAstrolabeState 是仙盟表上的紧凑周进度。Week 为空或落后当前周时视同新盘。
type AllianceAstrolabeState struct {
	Week   string `json:"week"`
	Points int    `json:"points"`
}

// AstrolabeTier 是面向仙盟页的单档进度。
type AstrolabeTier struct {
	Target       int   `json:"target"`
	Reward       Cost  `json:"reward"`
	Contribution int64 `json:"contribution"`
	Reached      bool  `json:"reached"`
	Claimed      bool  `json:"claimed"`
	Claimable    bool  `json:"claimable"`
}

// AllianceAstrolabeView 是星盘面板的轻量快照。
type AllianceAstrolabeView struct {
	Week               string                                    `json:"week"`
	Day                string                                    `json:"day"`
	Points             int                                       `json:"points"`
	Target             int                                       `json:"target"`
	Infused            bool                                      `json:"infused"`
	Participated       bool                                      `json:"participated"`
	Claimable          bool                                      `json:"claimable"`
	InfuseReward       Cost                                      `json:"infuse_reward"`
	Contribution       int64                                     `json:"contribution"`
	InfuseContribution int64                                     `json:"infuse_contribution"`
	Tiers              [AllianceAstrolabeTierCount]AstrolabeTier `json:"tiers"`
}

// AllianceAstrolabeWeek 返回 UTC 日期对应的 ISO 周，避免星盘跟随服务器本地时区切换。
func AllianceAstrolabeWeek(at time.Time) string {
	year, week := at.UTC().ISOWeek()
	return fmt.Sprintf("%d-W%02d", year, week)
}

// AllianceAstrolabeDay 返回星盘使用的 UTC 自然日。
func AllianceAstrolabeDay(at time.Time) string {
	return at.UTC().Format(time.DateOnly)
}

func cleanAstrolabePoints(points int) int {
	if points < 0 {
		return 0
	}
	return points
}

func (s *Sect) astrolabeMask(week string) int {
	if s == nil || s.AstrolabeWeek != week {
		return 0
	}
	return s.AstrolabeTierMask & ((1 << AllianceAstrolabeTierCount) - 1)
}

func astrolabeDateMatches(week, day string) bool {
	date, err := time.Parse(time.DateOnly, day)
	return err == nil && date.Year() >= 1000 && AllianceAstrolabeWeek(date) == week
}

// AllianceAstrolabeView 按当前 UTC 周和日生成展示快照，不会修改存档。
func (s *Sect) AllianceAstrolabeView(state AllianceAstrolabeState, week, day string) AllianceAstrolabeView {
	points := 0
	if state.Week == week {
		points = cleanAstrolabePoints(state.Points)
	}
	mask := s.astrolabeMask(week)
	participated := s != nil && s.IsFounded() && s.AstrolabeWeek == week && astrolabeDateMatches(week, s.AstrolabeDay) && astrolabeDateMatches(week, day) && s.AstrolabeDay <= day
	view := AllianceAstrolabeView{
		Week: week, Day: day, Points: points, Target: AllianceAstrolabeMaxPoints,
		Infused:      participated && s.AstrolabeDay == day,
		Participated: participated,
		InfuseReward: Cost{Stone: AllianceAstrolabeDailyStone, Rep: AllianceAstrolabeDailyRep},
		Contribution: AllianceAstrolabeDailyContribution, InfuseContribution: AllianceAstrolabeDailyContribution,
	}
	for i, rule := range AllianceAstrolabeTiers {
		view.Tiers[i] = AstrolabeTier{
			Target: rule.Target, Reward: rule.Reward, Reached: points >= rule.Target,
			Contribution: rule.Contribution,
			Claimed:      mask&(AllianceAstrolabeTierFirst<<i) != 0,
		}
		if view.Tiers[i].Reached && view.Participated && !view.Tiers[i].Claimed && s.Res.nonNegative() && rule.Reward.cappedByStock(s.Res) != (Cost{}) {
			view.Tiers[i].Claimable = true
			view.Claimable = true
		}
	}
	return view
}

// InfuseAllianceAstrolabe 记录当日注灵资格并返回本人获得的宗门资源。
// 仙盟总星辉由 model 层在同一事务内加一，这里不接触任何其他掌门的存档。
func (s *Sect) InfuseAllianceAstrolabe(week, day string) ([]Ev, error) {
	if s == nil || !s.IsFounded() || week == "" || day == "" {
		return nil, ErrUnavailable
	}
	if !astrolabeDateMatches(week, day) || isoWeekAhead(s.AstrolabeWeek, week) || (validGameDay(s.AstrolabeDay) && s.AstrolabeDay > day) {
		return nil, ErrStaleState
	}
	reward := Cost{Stone: AllianceAstrolabeDailyStone, Rep: AllianceAstrolabeDailyRep}.cappedByStock(s.Res)
	if !s.Res.nonNegative() || reward == (Cost{}) || s.AstrolabeDay == day {
		return nil, ErrUnavailable
	}
	if s.AstrolabeWeek != week {
		s.AstrolabeWeek = week
		s.AstrolabeTierMask = 0
	}
	s.AstrolabeDay = day
	return s.gain(reward), nil
}

// ClaimAllianceAstrolabe 领取指定档位，tier 为 -1 时合并领取所有已达标档位。
func (s *Sect) ClaimAllianceAstrolabe(week string, points, tier int) ([]Ev, error) {
	if s == nil || !s.IsFounded() || week == "" || tier < -1 || tier >= AllianceAstrolabeTierCount {
		return nil, ErrAction
	}
	if isoWeekAhead(s.AstrolabeWeek, week) {
		return nil, ErrStaleState
	}
	if s.AstrolabeWeek != week || !astrolabeDateMatches(week, s.AstrolabeDay) {
		return nil, ErrUnavailable
	}
	points = cleanAstrolabePoints(points)
	mask := s.astrolabeMask(week)
	var reward Cost
	newMask := mask
	for i, rule := range AllianceAstrolabeTiers {
		if tier != -1 && tier != i || points < rule.Target || mask&(AllianceAstrolabeTierFirst<<i) != 0 {
			continue
		}
		newMask |= AllianceAstrolabeTierFirst << i
		reward.Stone += rule.Reward.Stone
		reward.Herb += rule.Reward.Herb
		reward.Rep += rule.Reward.Rep
	}
	if newMask == mask || !s.Res.nonNegative() || reward.cappedByStock(s.Res) == (Cost{}) {
		return nil, ErrUnavailable
	}
	s.AstrolabeTierMask = newMask
	return s.gain(reward.cappedByStock(s.Res)), nil
}
