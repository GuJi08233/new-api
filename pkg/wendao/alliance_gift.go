package wendao

import (
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const (
	AllianceGiftSend               = "send"
	AllianceGiftClaim              = "claim"
	AllianceGiftClaimLimit         = 3
	AllianceGiftContribution int64 = 2
	allianceGiftRecent             = 8
	// 即使反复换人，未领队列连同摘要也能装进 MySQL TEXT。
	allianceGiftCapacity = 2048
)

var AllianceGiftReward = Cost{Stone: 20, Herb: 5}

// 礼物留在投赠时的仙盟。队列只记赠礼人，近期摘要不随领取消失。
type AllianceGiftState struct {
	Day        string `json:"day"`
	Pending    []int  `json:"pending"`
	Recent     []int  `json:"recent"`
	clockStale bool
}

// 每天至多四张收据。通用收据被挤出后，日期、操作和请求号仍能识别同一次领取。
type AllianceGiftRecord struct {
	Day      string   `json:"day"`
	SendID   string   `json:"send_id,omitempty"`
	ClaimIDs []string `json:"claim_ids,omitempty"`
}

type AllianceGiftRequest struct {
	Action             string `json:"-"`
	ExpectedAllianceID *int   `json:"expected_alliance_id,omitempty"`
	ExpectedDay        string `json:"expected_day"`
	RequestID          string `json:"request_id"`
}

type AllianceGiftView struct {
	Day          string `json:"day"`
	Remaining    int    `json:"remaining"`
	Sent         bool   `json:"sent"`
	Sendable     bool   `json:"sendable"`
	Claimed      int    `json:"claimed"`
	ClaimLimit   int    `json:"claim_limit"`
	Claimable    bool   `json:"claimable"`
	StockFull    bool   `json:"stock_full"`
	Contribution int64  `json:"contribution"`
	Reward       Cost   `json:"reward"`
	Recent       []int  `json:"recent"`
}

// 仅空列和明确过期的礼池可初始化。读取损坏行时不给奖，也不能用新投赠覆盖未领的礼。
func ReadAllianceGift(data, day string) AllianceGiftState {
	empty := AllianceGiftState{Day: day, Pending: []int{}, Recent: []int{}}
	if data == "" {
		return empty
	}
	var state AllianceGiftState
	if len(data) > 64*1024 || common.UnmarshalJsonStr(data, &state) != nil {
		return AllianceGiftState{}
	}
	if _, err := time.Parse(time.DateOnly, state.Day); err != nil {
		return AllianceGiftState{}
	}
	if state.Day != day {
		// 回拨时也以当前 UTC 日展示，等到零点可自动重读，不提前展示或改动未来的礼。
		empty.clockStale = state.Day > day
		return empty
	}
	if state.Pending == nil || len(state.Pending) > allianceGiftCapacity || len(state.Recent) > allianceGiftRecent {
		return AllianceGiftState{}
	}
	seen := make(map[int]bool, len(state.Pending))
	for _, ids := range [][]int{state.Pending, state.Recent} {
		clear(seen)
		for _, id := range ids {
			if id <= 0 || seen[id] {
				return AllianceGiftState{}
			}
			seen[id] = true
		}
	}
	return state
}

func (state AllianceGiftState) hasSent(userID int, record *AllianceGiftRecord) bool {
	return (record != nil && record.Day == state.Day && record.SendID != "") ||
		slices.Contains(state.Pending, userID) || slices.Contains(state.Recent, userID)
}

// 从队首先取其他同门的礼。正常队列里每人最多一次，至多检查两项。
func (state AllianceGiftState) eligibleIndex(userID int) int {
	for i, sender := range state.Pending {
		if sender > 0 && sender != userID {
			return i
		}
	}
	return len(state.Pending)
}

func (state AllianceGiftState) View(userID int, sect *Sect) AllianceGiftView {
	view := AllianceGiftView{
		Day: state.Day, Remaining: len(state.Pending), Recent: slices.Clone(state.Recent),
		ClaimLimit: AllianceGiftClaimLimit, Contribution: AllianceGiftContribution, Reward: AllianceGiftReward,
	}
	if userID <= 0 || !validGameDay(state.Day) || state.clockStale || sect == nil || !sect.IsFounded() {
		return view
	}
	record := sect.AllianceGift
	if record != nil && savedGameDay(record.Day) > state.Day {
		return view
	}
	if record != nil && record.Day == state.Day {
		view.Claimed = len(record.ClaimIDs)
	}
	view.Sent = state.hasSent(userID, record)
	view.Sendable = !view.Sent && view.Remaining < allianceGiftCapacity
	view.StockFull = !sect.Res.nonNegative() || AllianceGiftReward.cappedByStock(sect.Res) == (Cost{})
	view.Claimable = !view.StockFull && view.Claimed < view.ClaimLimit && state.eligibleIndex(userID) < view.Remaining
	return view
}

func (s *Sect) ApplyAllianceGift(state *AllianceGiftState, userID int, day string, req AllianceGiftRequest) ([]Ev, error) {
	if s == nil || !s.IsFounded() {
		return nil, ErrUnavailable
	}
	if state == nil || userID <= 0 || !validGameDay(day) || (req.ExpectedAllianceID != nil && *req.ExpectedAllianceID <= 0) || strings.TrimSpace(req.RequestID) == "" || len(req.RequestID) > RequestIdMaxLen {
		return nil, ErrAction
	}
	record := s.AllianceGift
	// 昨日请求只由仍在有效期内的通用收据重放，避免旧编号永久占用。
	if record != nil && record.Day == day {
		var prior string
		switch {
		case record.SendID == req.RequestID:
			prior = AllianceGiftSend
		case slices.Contains(record.ClaimIDs, req.RequestID):
			prior = AllianceGiftClaim
		}
		if prior != "" {
			if prior != req.Action || req.ExpectedDay != day {
				return nil, ErrRequestReused
			}
			return nil, ErrReplayed
		}
	}
	if state.Day == "" {
		return nil, ErrUnavailable
	}
	if day != req.ExpectedDay || state.clockStale || day != state.Day || (record != nil && savedGameDay(record.Day) > day) {
		return nil, ErrStaleState
	}
	if record == nil || record.Day != day {
		record = &AllianceGiftRecord{Day: day}
	}
	switch req.Action {
	case AllianceGiftSend:
		if state.hasSent(userID, record) || len(state.Pending) >= allianceGiftCapacity {
			return nil, ErrUnavailable
		}
		state.Pending = append(state.Pending, userID)
		state.Recent = append([]int{userID}, state.Recent[:min(len(state.Recent), allianceGiftRecent-1)]...)
		record.SendID = req.RequestID
		s.AllianceGift = record
		return []Ev{}, nil
	case AllianceGiftClaim:
		index := state.eligibleIndex(userID)
		gain := AllianceGiftReward.cappedByStock(s.Res)
		if !s.Res.nonNegative() || len(record.ClaimIDs) >= AllianceGiftClaimLimit || index >= len(state.Pending) || gain == (Cost{}) {
			return nil, ErrUnavailable
		}
		state.Pending = slices.Delete(state.Pending, index, index+1)
		record.ClaimIDs = append(record.ClaimIDs, req.RequestID)
		s.AllianceGift = record
		return s.gain(gain), nil
	default:
		return nil, ErrAction
	}
}
