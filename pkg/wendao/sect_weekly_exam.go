package wendao

import (
	"strings"
	"time"
)

const (
	examGarden = iota
	examStudy
	examPatrol
	examAlchemy
	examAffairs
	examSubjects
)

const (
	examPoints          = 5
	examLimit           = 4
	WeeklyExamTierCount = 3
)

type WeeklyExamReward struct {
	Cost
	Essence int `json:"essence,omitempty"`
}

type WeeklyExamTier struct {
	Tier      int              `json:"tier"`
	Threshold int              `json:"threshold"`
	Claimed   bool             `json:"claimed"`
	Claimable bool             `json:"claimable"`
	Full      bool             `json:"full,omitempty"`
	Reward    WeeklyExamReward `json:"reward"`
}

type WeeklyExamView struct {
	Week         string                              `json:"week"`
	ResetAt      int64                               `json:"reset_at"`
	Score        int                                 `json:"score"`
	Sources      [examSubjects]ActivitySource        `json:"sources"`
	Tiers        [WeeklyExamTierCount]WeeklyExamTier `json:"tiers"`
	PerfectWeeks int                                 `json:"perfect_weeks"`
	Milestones   [3]int                              `json:"milestones"`
	ClockStale   bool                                `json:"clock_stale,omitempty"`
}

// WeeklyExamReceipt 独立于当前周视图，跨周重发时仍能查到当时的档位和实收。
type WeeklyExamReceipt struct {
	Week      string           `json:"week"`
	Tier      int              `json:"tier"`
	Threshold int              `json:"threshold"`
	Gain      WeeklyExamReward `json:"gain"`
}

// 部分接口只持有从存档拆出的 Sect。随读写刷新预览条件，不保存主角或整份存档的引用。
type weeklyExamContext struct {
	last    int64
	duelDay string
	essence int
	hasHero bool
}

func (sv *Save) weeklyExamContext() weeklyExamContext {
	ctx := weeklyExamContext{last: sv.Seen}
	if sv.Hero != nil {
		ctx.hasHero = true
		ctx.last = max(ctx.last, sv.Hero.Last)
		ctx.essence = sv.Hero.Essence
	}
	if sv.Duels != nil {
		ctx.duelDay = sv.Duels.Day
	}
	return ctx
}

func (s *Sect) weeklyExamClockStale(now int64, ctx weeklyExamContext) bool {
	// 功课和契约按游戏中心本地日切换，仅用于检测回拨。考核计分与重置始终按 UTC。
	return s.clockAhead(now) || now < ctx.last ||
		max(savedGameDay(s.Daily.Day), savedGameDay(ctx.duelDay)) > time.Unix(now, 0).Format(time.DateOnly)
}

// recordWeeklyExam 只在经营成功后调用。批量操作按实际结算的地块、功课计数，
// 远征只计推进的重数，出发、撤离和最后一重的额外结算都不重复计分。
func (sv *Save) recordWeeklyExam(action string, events []Ev, now int64) {
	subject, count := 0, 1
	switch action {
	case "harvest", "harvest_all":
		subject, count = examGarden, countEvs(events, "harvest")
	case "garden_ward", "garden_brew":
		subject = examGarden
	case "tome_study", "disciple_study":
		subject = examStudy
	case "patrol_bounty":
		subject = examPatrol
	case "expedition_step":
		subject, count = examPatrol, countEvs(events, "expedition_step")
	case "spring_draw", "craft", "hearth_tune":
		subject = examAlchemy
	case "daily_claim", "daily_claim_all":
		subject, count = examAffairs, countEvs(events, "daily")
	case "merit_stipend", "event", "resolve_chronicle", "dao_riddle":
		subject = examAffairs
	default:
		return
	}
	s := sv.Sect
	if count == 0 || !s.IsFounded() || s.weeklyExamClockStale(now, sv.weeklyExamContext()) {
		return
	}
	week := ISOWeekKey(time.Unix(now, 0).UTC())
	if isoWeekAhead(s.WeeklyExamWeek, week) {
		return
	}
	if week != s.WeeklyExamWeek {
		s.WeeklyExamWeek, s.WeeklyExamMask = week, 0
		s.WeeklyExamProgress = [examSubjects]int{}
	}

	// 只有本项首次到顶且其余各项也已满时刻印，无需等掌门领奖。
	n := max(0, s.WeeklyExamProgress[subject])
	if n >= examLimit {
		return
	}
	s.WeeklyExamProgress[subject] = min(examLimit, n+count)
	for _, progress := range s.WeeklyExamProgress {
		if progress < examLimit {
			return
		}
	}
	s.WeeklyExamPerfectWeeks += stockGain(s.WeeklyExamPerfectWeeks, 1)
}

// WeeklyExamView 换周只预览空进度，不清除上周的位图或历史满考周数。
func (s *Sect) WeeklyExamView(now int64) *WeeklyExamView {
	if s == nil || !s.IsFounded() {
		return nil
	}
	return s.weeklyExamView(now, s.examContext)
}

func (s *Sect) weeklyExamView(now int64, ctx weeklyExamContext) *WeeklyExamView {
	day := time.Unix(now, 0).UTC().Truncate(24 * time.Hour)
	week := ISOWeekKey(day)
	v := &WeeklyExamView{
		Week: week, ResetAt: day.AddDate(0, 0, 7-(int(day.Weekday())+6)%7).Unix(),
		ClockStale:   isoWeekAhead(s.WeeklyExamWeek, week) || s.weeklyExamClockStale(now, ctx),
		PerfectWeeks: max(0, s.WeeklyExamPerfectWeeks), Milestones: [3]int{3, 8, 16},
		Tiers: [WeeklyExamTierCount]WeeklyExamTier{
			{Threshold: 30, Reward: WeeklyExamReward{Cost: Cost{Stone: 120, Herb: 60, Rep: 5}}},
			{Threshold: 60, Reward: WeeklyExamReward{Cost: Cost{Stone: 200, Herb: 80, Ore: 40, Rep: 10}, Essence: 5}},
			{Threshold: 100, Reward: WeeklyExamReward{Cost: Cost{Stone: 320, Herb: 120, Ore: 80, Rep: 20}, Essence: 10}},
		},
	}
	var progress [examSubjects]int
	var mask uint8
	if week == s.WeeklyExamWeek {
		progress, mask = s.WeeklyExamProgress, s.WeeklyExamMask
	}
	for i, key := range [examSubjects]string{
		examGarden: "garden", examStudy: "study", examPatrol: "patrol", examAlchemy: "alchemy", examAffairs: "affairs",
	} {
		v.Sources[i] = activitySource(key, progress[i], examPoints, examLimit)
		v.Score += v.Sources[i].Points
	}
	stock := s.projectedStock(now)
	for i := range v.Tiers {
		tier := &v.Tiers[i]
		tier.Tier = i
		// 尚无主角的旧宗门只领宗门资源。
		if !ctx.hasHero {
			tier.Reward.Essence = 0
		}
		tier.Claimed = mask&(1<<i) != 0
		tier.Full = !tier.Claimed && (!stock.nonNegative() || ctx.essence < 0 || tier.Reward.Cost.cappedByStock(stock) != tier.Reward.Cost ||
			stockGain(ctx.essence, tier.Reward.Essence) != tier.Reward.Essence)
		tier.Claimable = !v.ClockStale && !tier.Full && !tier.Claimed && v.Score >= tier.Threshold
	}
	return v
}

// ClaimWeeklyExam 在通用收据校验之后执行。位图随本周进度持久化，收据过期也不能重领。
func (sv *Save) ClaimWeeklyExam(tier *int, expectedWeek, requestID string, now int64) ([]Ev, *WeeklyExamReceipt, error) {
	if sv == nil || sv.Sect == nil || !sv.Sect.IsFounded() {
		return nil, nil, ErrUnavailable
	}
	s := sv.Sect

	if tier == nil || *tier < 0 || *tier >= WeeklyExamTierCount || strings.TrimSpace(expectedWeek) == "" ||
		strings.TrimSpace(requestID) == "" || len(requestID) > RequestIdMaxLen {
		return nil, nil, ErrAction
	}
	v := s.weeklyExamView(now, sv.weeklyExamContext())
	if v.ClockStale || expectedWeek != v.Week {
		return nil, nil, ErrStaleState
	}
	t := v.Tiers[*tier]
	if !t.Claimable {
		return nil, nil, ErrUnavailable
	}
	// 预览已按本次离线结算后的库存检查整档容量。
	events := s.Tick(now)
	gain := t.Reward
	events = append(events, s.gain(gain.Cost)...)
	if gain.Essence > 0 {
		sv.Hero.Essence += gain.Essence
		events = append(events, Ev{K: "hero_essence", N: gain.Essence})
	}
	s.WeeklyExamMask |= 1 << t.Tier
	return events, &WeeklyExamReceipt{Week: v.Week, Tier: t.Tier, Threshold: t.Threshold, Gain: gain}, nil
}
