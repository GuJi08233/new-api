package wendao

import (
	"slices"
	"strings"
)

// 悬赏下标也是个人领取位图的位号，跨周、跨盟均固定。
const (
	AllianceBountyDonate = iota
	AllianceBountyAssist
	AllianceBountyAttack
	AllianceBountyCount
)

// AllianceBountyState 和仙盟的 Week 一起保存。只记本盟实际出力的人，
// 不从跨盟延续的讨伐次数或可消费的个人贡献推算活跃资格。
type AllianceBountyState struct {
	Progress     [AllianceBountyCount]int `json:"progress"`
	Contributors []int                    `json:"contributors"`
}

func (state *AllianceBountyState) Record(index, userID int) {
	if state == nil || index < 0 || index >= AllianceBountyCount || userID <= 0 || state.Progress[index] < 0 || stockGain(state.Progress[index], 1) == 0 {
		return
	}
	state.Progress[index]++
	if !state.Active(userID) {
		state.Contributors = append(state.Contributors, userID)
	}
}

func (state AllianceBountyState) Active(userID int) bool {
	return userID > 0 && slices.Contains(state.Contributors, userID)
}

type AllianceBounty struct {
	Index        int    `json:"index"`
	Kind         string `json:"kind"`
	Target       int    `json:"target"`
	Progress     int    `json:"progress"`
	Reward       Cost   `json:"reward"`
	Contribution int64  `json:"contribution"`
	Completed    bool   `json:"completed"`
	Claimed      bool   `json:"claimed"`
	Claimable    bool   `json:"claimable"`
}

// AllianceBounties 每周轮换三份赏赐，目标保持六次，不要求击杀首领。
// 预览与领取使用相同的本盟进度和跨盟领取记录。
func (s *Sect) AllianceBounties(week string, state AllianceBountyState, userID int) [AllianceBountyCount]AllianceBounty {
	kinds := [AllianceBountyCount]string{
		AllianceBountyDonate: "donate", AllianceBountyAssist: "assist", AllianceBountyAttack: "attack",
	}
	rewards := [AllianceBountyCount]Cost{
		{Stone: 120, Herb: 30, Rep: 12},
		{Stone: 160, Herb: 40, Rep: 16},
		{Stone: 200, Herb: 50, Rep: 20},
	}
	mask := 0
	active := s != nil && s.IsFounded() && state.Active(userID) && validGameWeek(week) && s.Res.nonNegative()
	if active && s.AllianceBoss != nil {
		rec := s.AllianceBoss
		if rec.BountyWeek == week {
			mask = rec.BountyMask
		}
		if isoWeekAhead(rec.BountyWeek, week) {
			active = false
		}
	}
	const target = 6
	offset := allianceWeekOffset(week)
	var board [AllianceBountyCount]AllianceBounty
	for i, kind := range kinds {
		reward := rewards[mod(i+offset, len(rewards))]
		completed := state.Progress[i] >= target
		claimed := mask&(1<<i) != 0
		board[i] = AllianceBounty{
			Index: i, Kind: kind, Target: target, Progress: state.Progress[i],
			Reward: reward, Contribution: 20,
			Completed: completed, Claimed: claimed, Claimable: active && completed && !claimed && reward.cappedByStock(s.Res) != (Cost{}),
		}
	}
	return board
}

// ClaimAllianceBounty 只结算可领的档位，-1 合并为一笔宗门资源和个人贡献。贡献由成员行同事务入账。
func (s *Sect) ClaimAllianceBounty(week string, state AllianceBountyState, userID, index int, requestID string) (int64, []Ev, error) {
	if s == nil || !s.IsFounded() {
		return 0, nil, ErrUnavailable
	}
	if !validGameWeek(week) || userID <= 0 || index < -1 || index >= AllianceBountyCount || strings.TrimSpace(requestID) == "" || len(requestID) > RequestIdMaxLen {
		return 0, nil, ErrAction
	}
	if rec := s.AllianceBoss; rec != nil {
		if isoWeekAhead(rec.BountyWeek, week) {
			return 0, nil, ErrStaleState
		}
		if previous, ok := rec.BountyReceipts[requestID]; ok && week == rec.BountyWeek {
			if previous != index {
				return 0, nil, ErrRequestReused
			}
			return 0, nil, ErrReplayed
		}
	}
	var reward Cost
	var contribution int64
	mask := 0
	for i, bounty := range s.AllianceBounties(week, state, userID) {
		if !bounty.Claimable || (index != -1 && i != index) {
			continue
		}
		mask |= 1 << i
		reward.Stone += bounty.Reward.Stone
		reward.Herb += bounty.Reward.Herb
		reward.Rep += bounty.Reward.Rep
		contribution += bounty.Contribution
	}
	if mask == 0 {
		return 0, nil, ErrUnavailable
	}
	if s.AllianceBoss == nil {
		s.AllianceBoss = &AllianceBossRecord{}
	}
	rec := s.AllianceBoss
	if week != rec.BountyWeek {
		rec.BountyWeek, rec.BountyMask, rec.BountyReceipts = week, 0, nil
	}
	if rec.BountyReceipts == nil {
		rec.BountyReceipts = make(map[string]int)
	}
	rec.BountyReceipts[requestID] = index
	rec.BountyMask |= mask
	return contribution, s.gain(reward), nil
}
