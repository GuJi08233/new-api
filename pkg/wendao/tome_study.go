package wendao

import (
	"math"
	"strings"
	"time"
)

const tomeMilestoneCount = 3

type tomeReceipt struct {
	Id  string `json:"id"`
	Sum string `json:"sum"`
}

// TomeStudyRecord 保留最近一次实收、累计天数与三枚永久藏经印。
type TomeStudyRecord struct {
	Day   string  `json:"day,omitempty"`
	Days  int     `json:"days,omitempty"`
	Stone int     `json:"stone,omitempty"`
	Exp   float64 `json:"exp,omitempty"`
	Seals uint8   `json:"seals,omitempty"`
	// 通用收据被挤出后仍能识别重发。位置 0 只留最近一次温书，位置 1..3 分别对应三枚印。
	Receipts [1 + tomeMilestoneCount]*tomeReceipt `json:"receipts"`
}

type TomeMilestone struct {
	Tier      int  `json:"tier"`
	Required  int  `json:"required"`
	Reward    Cost `json:"reward"`
	Claimed   bool `json:"claimed"`
	Claimable bool `json:"claimable"`
}

type TomeStudyView struct {
	Day          string                            `json:"day"`
	ResetAt      int64                             `json:"reset_at"`
	Days         int                               `json:"days"`
	TotalLevel   int                               `json:"total_level"`
	StudiedToday bool                              `json:"studied_today"`
	Note         int                               `json:"note,omitempty"`
	Stone        int                               `json:"stone"`
	Exp          float64                           `json:"exp"`
	Milestones   [tomeMilestoneCount]TomeMilestone `json:"milestones"`
}

// TomeStudyView 温书前展示本日微礼上限。温书后即使精进秘卷，也只展示当日实收。
// 批注按 UTC 日轮换，前端按编号取当前语言的句子，不消耗宗门随机数。
func (s *Sect) TomeStudyView(now int64) *TomeStudyView {
	if !s.manualsUnlocked() {
		return nil
	}
	midnight := time.Unix(now, 0).UTC().Truncate(24 * time.Hour)
	v := &TomeStudyView{
		Day: midnight.Format(time.DateOnly), ResetAt: midnight.Add(24 * time.Hour).Unix(),
		TotalLevel: s.ManualTotalLevel(),
		Milestones: [tomeMilestoneCount]TomeMilestone{
			{Tier: 1, Required: 3, Reward: Cost{Stone: 90, Herb: 40}},
			{Tier: 2, Required: 8, Reward: Cost{Stone: 180, Herb: 90}},
			{Tier: 3, Required: 15, Reward: Cost{Stone: 320, Herb: 160}},
		},
	}
	r := s.TomeStudy
	if r != nil {
		if r.Day > v.Day {
			return nil
		}
		v.Days = max(0, r.Days)
		if r.Day == v.Day {
			if !(r.Exp >= 0 && r.Exp <= 4+MaxSectManuals*MaxManualLevel) ||
				r.Stone < 0 || r.Stone > 12+2*MaxSectManuals*MaxManualLevel {
				return nil
			}
			v.StudiedToday = true
			v.Note = int(midnight.Weekday()) + 1
			v.Stone, v.Exp = r.Stone, r.Exp
		}
	}
	if !v.StudiedToday && v.TotalLevel > 0 {
		v.Stone = 12 + 2*v.TotalLevel
		v.Exp = float64(4 + v.TotalLevel)
	}
	for i := range v.Milestones {
		m := &v.Milestones[i]
		m.Claimed = r != nil && r.Seals&(1<<i) != 0
		m.Claimable = !m.Claimed && v.TotalLevel >= m.Required && now >= s.Last
	}
	return v
}

func (s *Sect) applyTomeStudy(a Action, now int64, hero *Hero) ([]Ev, error) {
	if strings.TrimSpace(a.RequestId) == "" || len(a.RequestId) > RequestIdMaxLen {
		return nil, ErrAction
	}
	claim := a.Type == "tome_milestone_claim"
	if (claim && (a.Tier < 1 || a.Tier > tomeMilestoneCount)) || (!claim && a.Tier != 0) {
		return nil, ErrAction
	}
	v := s.TomeStudyView(now)
	if v == nil || v.TotalLevel == 0 {
		return nil, ErrUnavailable
	}
	id := a.RequestId
	a.RequestId = ""
	sum, err := RequestSum(a)
	if err != nil {
		return nil, err
	}
	var r TomeStudyRecord
	if s.TomeStudy != nil {
		r = *s.TomeStudy
		for _, receipt := range r.Receipts {
			if receipt == nil || receipt.Id != id {
				continue
			}
			if receipt.Sum != sum {
				return nil, ErrRequestReused
			}
			return nil, ErrReplayed
		}
	}
	if now < s.Last || (hero != nil && now < hero.Last) {
		return nil, ErrStaleState
	}
	// 只在奖励成功入账后写回副本，拒绝的操作不消耗收据。
	r.Receipts[a.Tier] = &tomeReceipt{Id: id, Sum: sum}
	if claim {
		m := v.Milestones[a.Tier-1]
		if !m.Claimable {
			return nil, ErrUnavailable
		}
		evs, _, err := s.tickForReward(now, m.Reward, true)
		if err != nil {
			return nil, err
		}
		r.Seals |= 1 << (a.Tier - 1)
		s.TomeStudy = &r
		evs = append(evs, s.gain(m.Reward)...)
		return append(evs, Ev{K: a.Type, N: m.Tier}), nil
	}

	if a.ExpectedDay != v.Day || v.StudiedToday || (hero != nil && !hero.validCultivation()) {
		return nil, ErrStaleState
	}
	if !s.canTick(now) {
		return nil, ErrUnavailable
	}
	evs := s.Tick(now)
	r.Day, r.Days = v.Day, min(v.Days, math.MaxInt-1)+1
	r.Stone, r.Exp = stockGain(s.Res.Stone, v.Stone), 0
	if hero != nil {
		r.Exp = min(v.Exp, hero.expCapacity())
		evs = append(evs, hero.addExp(r.Exp)...)
	}
	s.TomeStudy = &r
	evs = append(evs, s.gain(Cost{Stone: r.Stone})...)
	return append(evs, Ev{K: a.Type, N: r.Days, Exp: r.Exp}), nil
}
