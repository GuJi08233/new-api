package wendao

import (
	"math"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const (
	AllianceMentorPost     = "mentor_post"
	AllianceMentorLearn    = "mentor_learn"
	AllianceMentorBonusPct = 35
)

type AllianceMentorRequest struct {
	Action             string `json:"action"`
	ExpectedAllianceID int    `json:"expected_alliance_id"`
	ExpectedDay        string `json:"expected_day"`
	RequestID          string `json:"request_id"`
	Element            *int   `json:"element"` // 金为 0，必须区分未选和显式选择金。
	TargetUserID       int    `json:"target_user_id,omitempty"`
}

func (r AllianceMentorRequest) Valid(userID int) bool {
	if userID <= 0 || r.ExpectedAllianceID <= 0 || r.Element == nil || *r.Element < 0 || *r.Element >= Elements ||
		strings.TrimSpace(r.RequestID) == "" || len(r.RequestID) > RequestIdMaxLen {
		return false
	}
	if _, err := time.Parse(time.DateOnly, r.ExpectedDay); err != nil {
		return false
	}
	return (r.Action == AllianceMentorPost && r.TargetUserID == 0) ||
		(r.Action == AllianceMentorLearn && r.TargetUserID > 0 && r.TargetUserID != userID)
}

// 两张个人收据保留完整参数，通用收据被挤出后也不能换盟、换人或换五行重用编号。
type AllianceMentorRecord struct {
	Day            string                 `json:"day"`
	At             int64                  `json:"at"`
	Post           *AllianceMentorRequest `json:"post,omitempty"`
	Learn          *AllianceMentorRequest `json:"learn,omitempty"`
	Gain           *AllianceMentorReward  `json:"gain,omitempty"`
	TaughtToday    int                    `json:"taught_today,omitempty"`
	TotalTaught    int                    `json:"total_taught,omitempty"`
	Feedback       Cost                   `json:"feedback"`
	PendingEssence int                    `json:"pending_essence,omitempty"`
}

type AllianceMentorEntry struct {
	UserID   int  `json:"user_id"`
	Element  *int `json:"element"`
	Learners int  `json:"learners"`
}

type AllianceMentorState struct {
	Day   string                `json:"day"`
	At    int64                 `json:"at"`
	Posts []AllianceMentorEntry `json:"posts"`
}

type AllianceMentorReward struct {
	Cost
	Essence      int   `json:"essence"`
	Contribution int64 `json:"contribution"`
	BonusPct     int   `json:"bonus_pct"`
}

type AllianceMentorView struct {
	Day         string                `json:"day"`
	Posts       []AllianceMentorEntry `json:"posts"`
	Posted      bool                  `json:"posted"`
	Learned     bool                  `json:"learned"`
	Postable    bool                  `json:"postable"`
	Learnable   bool                  `json:"learnable"`
	StockFull   bool                  `json:"stock_full"`
	Locked      bool                  `json:"locked"`
	TaughtToday int                   `json:"taught_today"`
	TotalTaught int                   `json:"total_taught"`
	Feedback    Cost                  `json:"feedback"`
	Generates   [Elements]int         `json:"generates"`
	Reward      AllianceMentorReward  `json:"reward"`
	BonusReward AllianceMentorReward  `json:"bonus_reward"`
	Gain        *AllianceMentorReward `json:"gain,omitempty"`
}

// 只重置明确过期的墙。离盟用空 day 读取原墙，撤帖不能清掉未来日期的防回拨记录。
func ReadAllianceMentor(data, day string) AllianceMentorState {
	empty := AllianceMentorState{Day: day, Posts: []AllianceMentorEntry{}}
	if data == "" {
		return empty
	}
	var state AllianceMentorState
	if len(data) > 65535 || common.UnmarshalJsonStr(data, &state) != nil {
		return AllianceMentorState{}
	}
	if _, err := time.Parse(time.DateOnly, state.Day); err != nil {
		return AllianceMentorState{}
	}
	if state.Day < day {
		// 切日也不能丢掉比当前时钟更晚的写入时间。
		empty.At = state.At
		return empty
	}
	if state.Posts == nil || len(state.Posts) > AllianceCap(AllianceMaxLevel) {
		return AllianceMentorState{}
	}
	seen := make(map[int]bool, len(state.Posts))
	for _, p := range state.Posts {
		if p.UserID <= 0 || seen[p.UserID] || p.Element == nil || *p.Element < 0 || *p.Element >= Elements || p.Learners < 0 {
			return AllianceMentorState{}
		}
		seen[p.UserID] = true
	}
	return state
}

// 同灵脉采集，先逐项四舍五入，再按库存余量截断。旧档尚未创角时由掌门暂存器魂。
func (sv *Save) allianceMentorReward(bonus int) AllianceMentorReward {
	scale := 100 + bonus
	reward := AllianceMentorReward{
		Cost:         Cost{Stone: 80, Herb: 20, Ore: 12}.scale(float64(scale) / 100).cappedByStock(sv.Sect.Res),
		Contribution: int64((6*scale + 50) / 100), BonusPct: bonus,
	}
	essence := 0
	if sv.Hero != nil {
		essence = sv.Hero.Essence
	} else if r := sv.Sect.AllianceMentor; r != nil {
		essence = r.PendingEssence
	}
	reward.Essence = stockGain(essence, (4*scale+50)/100)
	return reward
}

func (state AllianceMentorState) View(userID int, sv *Save, now int64) AllianceMentorView {
	day := time.Unix(now, 0).UTC().Format(time.DateOnly)
	v := AllianceMentorView{Day: day, Posts: []AllianceMentorEntry{}, Locked: true, Generates: generatingElement}
	if userID <= 0 || state.Day != day || state.At > now || sv == nil || sv.Sect == nil || !sv.Sect.IsFounded() || sv.ActivityClockAhead(now) {
		return v
	}
	if r := sv.Sect.AllianceMentor; r != nil {
		// 无效旧日键不永久锁墙，但当天已有写入时不能清掉资格重新参悟。
		if savedGameDay(r.Day) > day || r.At > now ||
			(r.Day != day && r.At > 0 && time.Unix(r.At, 0).UTC().Format(time.DateOnly) == day) {
			return v
		}
		v.TotalTaught = r.TotalTaught
		if r.Day == day {
			v.Posted, v.Learned = r.Post != nil, r.Learn != nil
			if r.Gain != nil {
				v.Gain = new(*r.Gain)
			}
			v.TaughtToday, v.Feedback = r.TaughtToday, r.Feedback
		}
	}
	v.Locked = false
	for _, p := range state.Posts {
		if p.Element != nil {
			p.Element = new(*p.Element)
		}
		v.Posts = append(v.Posts, p)
	}
	v.Reward = sv.allianceMentorReward(0)
	v.BonusReward = sv.allianceMentorReward(AllianceMentorBonusPct)
	v.StockFull = !sv.Sect.Res.nonNegative() || (sv.Hero != nil && sv.Hero.Essence < 0) ||
		(sv.Hero == nil && sv.Sect.AllianceMentor != nil && sv.Sect.AllianceMentor.PendingEssence < 0) ||
		(v.Reward.Cost == (Cost{}) && (sv.Hero == nil || v.Reward.Essence == 0))
	for _, p := range state.Posts {
		if p.UserID == userID {
			v.Posted = true
		} else if p.Learners >= 0 && p.Learners < math.MaxInt && p.Element != nil && *p.Element >= 0 && *p.Element < Elements {
			v.Learnable = !v.Learned && !v.StockFull
		}
	}
	v.Postable = !v.Posted && len(state.Posts) < AllianceCap(AllianceMaxLevel)
	return v
}

// ApplyAllianceMentor 在双方存档和成员归属已锁定后执行。所有校验通过才改动任何一方。
func (sv *Save) ApplyAllianceMentor(state *AllianceMentorState, userID int, teacher *Save, now int64, req AllianceMentorRequest) ([]Ev, error) {
	if state == nil || !req.Valid(userID) {
		return nil, ErrAction
	}
	if sv == nil || sv.Sect == nil || !sv.Sect.IsFounded() {
		return nil, ErrUnavailable
	}
	v := state.View(userID, sv, now)
	record := sv.Sect.AllianceMentor
	if record != nil && record.Day == v.Day {
		for _, prev := range []*AllianceMentorRequest{record.Post, record.Learn} {
			if prev != nil && prev.RequestID == req.RequestID {
				// 从存档读回的五行指针不同，收据按请求内容比较。
				if prev.Action != req.Action || prev.ExpectedAllianceID != req.ExpectedAllianceID ||
					prev.ExpectedDay != req.ExpectedDay || prev.TargetUserID != req.TargetUserID ||
					prev.Element == nil || *prev.Element != *req.Element {
					return nil, ErrRequestReused
				}
				return nil, ErrReplayed
			}
		}
	}
	if v.Locked || req.ExpectedDay != v.Day {
		return nil, ErrStaleState
	}
	req.Element = new(*req.Element)
	if record == nil {
		record = &AllianceMentorRecord{Day: v.Day}
	} else if record.Day != v.Day {
		record = &AllianceMentorRecord{Day: v.Day, TotalTaught: record.TotalTaught, PendingEssence: record.PendingEssence}
	}
	if req.Action == AllianceMentorPost {
		if !v.Postable {
			return nil, ErrUnavailable
		}
		state.Posts = append(state.Posts, AllianceMentorEntry{UserID: userID, Element: new(*req.Element)})
		state.At, record.At, record.Post = now, now, &req
		sv.Sect.AllianceMentor = record
		return []Ev{}, nil
	}
	if v.Learned || teacher == nil || teacher == sv || teacher.Sect == nil || teacher.Sect == sv.Sect || !teacher.Sect.IsFounded() {
		return nil, ErrUnavailable
	}
	author := teacher.Sect.AllianceMentor
	if author == nil || author.Post == nil || author.Post.Action != AllianceMentorPost ||
		author.Post.ExpectedAllianceID != req.ExpectedAllianceID || author.Post.ExpectedDay != v.Day {
		return nil, ErrUnavailable
	}
	if author.Day != v.Day || author.At > now || teacher.ActivityClockAhead(now) {
		return nil, ErrStaleState
	}
	var post *AllianceMentorEntry
	for i := range state.Posts {
		if state.Posts[i].UserID == req.TargetUserID {
			post = &state.Posts[i]
			break
		}
	}
	if post == nil || post.Element == nil || *post.Element < 0 || *post.Element >= Elements ||
		author.Post.Element == nil || *post.Element != *author.Post.Element ||
		post.Learners < 0 || post.Learners != author.TaughtToday || author.TotalTaught < post.Learners || author.TotalTaught == math.MaxInt {
		return nil, ErrUnavailable
	}
	if v.StockFull {
		return nil, ErrItemLimit
	}
	reward := v.Reward
	if generatingElement[*post.Element] == *req.Element {
		reward = v.BonusReward
	}
	gift := Cost{Stone: 20, Herb: 4}.scale(float64(100+reward.BonusPct) / 100).cappedByStock(teacher.Sect.Res)
	if !teacher.Sect.Res.nonNegative() || !author.Feedback.nonNegative() || gift == (Cost{}) || gift.cappedByStock(author.Feedback) != gift {
		return nil, ErrItemLimit
	}

	state.At, record.At, author.At = now, now, now
	post.Learners++
	author.TaughtToday++
	author.TotalTaught++
	author.Feedback.Stone += gift.Stone
	author.Feedback.Herb += gift.Herb
	teacher.Sect.gain(gift)
	record.Learn, record.Gain = &req, &reward
	sv.Sect.AllianceMentor = record
	events := sv.Sect.gain(reward.Cost)
	if reward.Essence > 0 {
		if sv.Hero != nil {
			sv.Hero.Essence += reward.Essence
		} else {
			record.PendingEssence += reward.Essence
		}
		events = append(events, Ev{K: "hero_essence", N: reward.Essence})
	}
	return events, nil
}
