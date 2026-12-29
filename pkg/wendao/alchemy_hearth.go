package wendao

import (
	"crypto/sha256"
	"encoding/binary"
	"strconv"
	"strings"
	"time"
)

const (
	hearthAttempts = 3
	hearthGoal     = 4
	hearthGiftExp  = 12
)

var hearthGift = Cost{Herb: 20, Stone: 30}

// AlchemyHearth 只保留一天。用灵韵跨过门槛判定收火，第三次温养仍能拿到本次微礼。
type AlchemyHearth struct {
	Day       string       `json:"day"`
	Turns     []HearthTurn `json:"turns"`
	Resonance int          `json:"resonance"`
	LastExp   float64      `json:"last_exp,omitempty"`
	GiftExp   float64      `json:"gift_exp,omitempty"`
}

// 最多三条。通用收据被其他操作挤出后，同一天重发也不会消耗第二次机会。
type HearthTurn struct {
	RequestId string `json:"id"`
	Flame     string `json:"flame"`
}

type HearthFeedback struct {
	Flame  string  `json:"flame"`
	Grade  string  `json:"grade"`
	Offset int     `json:"offset"` // 正数偏热，负数偏寒
	Points int     `json:"points"`
	Herb   int     `json:"herb"`
	Exp    float64 `json:"exp"`
}

type AlchemyHearthView struct {
	Day       string          `json:"day"`
	Clue      string          `json:"clue"`
	Remaining int             `json:"remaining"`
	Limit     int             `json:"limit"`
	Resonance int             `json:"resonance"`
	Goal      int             `json:"goal"`
	Claimed   bool            `json:"claimed"`
	Gift      Cost            `json:"gift"`
	GiftExp   float64         `json:"gift_exp"`
	Last      *HearthFeedback `json:"last,omitempty"`
}

// 灵候只由服务端的用户编号与 UTC 日期决定，不消耗宗门或炼丹的随机数。
func hearthForecast(userId int, now int64) (string, int) {
	day := time.Unix(now, 0).UTC().Format(time.DateOnly)
	sum := sha256.Sum256([]byte("hearth:" + strconv.Itoa(userId) + ":" + day))
	return day, int(binary.BigEndian.Uint32(sum[:]) % uint32(len(Fires)))
}

func hearthFeedback(flame string, target int) *HearthFeedback {
	index := fireIndex(flame)
	if index < 0 {
		return nil
	}
	f := &HearthFeedback{Flame: flame, Offset: index - target, Points: 1}
	switch f.Offset {
	case 0:
		f.Grade, f.Points, f.Herb, f.Exp = "perfect", 2, 8, 4
	case -1, 1:
		f.Grade, f.Herb = "good", 4
	default:
		f.Grade = "mild"
	}
	return f
}

func (h *AlchemyHearth) valid(target int) bool {
	if len(h.Turns) > hearthAttempts {
		return false
	}
	points := 0
	var lastExp float64
	for i, turn := range h.Turns {
		feedback := hearthFeedback(turn.Flame, target)
		if feedback == nil || turn.RequestId == "" {
			return false
		}
		for _, prev := range h.Turns[:i] {
			if prev.RequestId == turn.RequestId {
				return false
			}
		}
		points += feedback.Points
		lastExp = feedback.Exp
	}
	return points == h.Resonance && h.LastExp >= 0 && h.LastExp <= lastExp &&
		h.GiftExp >= 0 && h.GiftExp <= hearthGiftExp && (points >= hearthGoal || h.GiftExp == 0)
}

// AlchemyHearthView 读档时只给线索和上次实收，跨日预览不会改写存档。
func (s *Sect) AlchemyHearthView(userId int, now int64) *AlchemyHearthView {
	if s == nil || s.Last > now || userId <= 0 {
		return nil
	}
	day, target := hearthForecast(userId, now)
	h := s.AlchemyHearth
	if h != nil && (h.Day > day || (h.Day == day && !h.valid(target))) {
		// 时钟回退时温养会拒绝旧日期，不给页面虚假的三次机会。
		return nil
	}
	v := &AlchemyHearthView{
		Day: day, Clue: [...]string{"dew", "jade", "sun"}[target],
		Remaining: hearthAttempts, Limit: hearthAttempts, Goal: hearthGoal, Gift: hearthGift,
	}
	if h == nil || h.Day != day {
		return v
	}
	v.Remaining = max(0, hearthAttempts-len(h.Turns))
	v.Resonance, v.Claimed, v.GiftExp = h.Resonance, h.Resonance >= hearthGoal, h.GiftExp
	if n := len(h.Turns); n > 0 {
		v.Last = hearthFeedback(h.Turns[n-1].Flame, target)
		if v.Last != nil {
			v.Last.Exp = h.LastExp
		}
	}
	return v
}

// 温养只入账主角闭关修为。旧宗门可能还没有主角，九层圆满时只记实收。
func (h *Hero) hearthExp(exp float64) (float64, []Ev) {
	if h == nil || exp == 0 {
		return 0, nil
	}
	if h.Layer == MaxLayer {
		exp = min(exp, max(0, ExpNeed(h.Realm, h.Layer)-h.Exp))
	}
	return exp, h.addExp(exp)
}

// TuneAlchemyHearth 与普通宗门行动共用存档锁和收据，宗门资源与主角修为一次写回。
func (sv *Save) TuneAlchemyHearth(userId int, a Action, now int64) ([]Ev, error) {
	s := sv.Sect
	if s == nil || !s.IsFounded() {
		return nil, ErrUnavailable
	}
	if userId <= 0 || strings.TrimSpace(a.RequestId) == "" || len(a.RequestId) > RequestIdMaxLen {
		return nil, ErrAction
	}
	day, target := hearthForecast(userId, now)
	h := s.AlchemyHearth
	if sv.ActivityClockAhead(now) || (sv.Hero != nil && !sv.Hero.validCultivation()) || a.ExpectedDay != day ||
		(h != nil && (h.Day > day || (h.Day == day && !h.valid(target)))) {
		return nil, ErrStaleState
	}
	f := hearthFeedback(a.Flame, target)
	if f == nil {
		return nil, ErrAction
	}
	if h == nil || h.Day != day {
		h = &AlchemyHearth{Day: day}
	}
	for _, turn := range h.Turns {
		if turn.RequestId == a.RequestId {
			if turn.Flame != a.Flame {
				return nil, ErrRequestReused
			}
			return nil, ErrReplayed
		}
	}
	if len(h.Turns) >= hearthAttempts {
		return nil, ErrUnavailable
	}

	earnedGift := h.Resonance < hearthGoal && h.Resonance+f.Points >= hearthGoal
	gain := Cost{Herb: f.Herb}
	if earnedGift {
		gain.Herb += hearthGift.Herb
		gain.Stone += hearthGift.Stone
	}
	evs, _, err := s.tickForReward(now, gain, true)
	if err != nil {
		return nil, err
	}
	s.AlchemyHearth = h
	h.Turns = append(h.Turns, HearthTurn{RequestId: a.RequestId, Flame: a.Flame})
	h.Resonance += f.Points
	var levels []Ev
	h.LastExp, levels = sv.Hero.hearthExp(f.Exp)
	evs = append(evs, Ev{K: "hearth_tune", S: f.Grade, N: f.Points, V: f.Offset, Exp: h.LastExp})
	evs = append(evs, s.gain(gain)...)
	evs = append(evs, levels...)
	if earnedGift {
		h.GiftExp, levels = sv.Hero.hearthExp(hearthGiftExp)
		evs = append(evs, Ev{K: "hearth_gift", Exp: h.GiftExp})
		evs = append(evs, levels...)
	}
	sv.recordWeeklyExam("hearth_tune", evs, now)
	return evs, nil
}
