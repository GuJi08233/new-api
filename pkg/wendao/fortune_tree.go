package wendao

import (
	"slices"
	"strings"
	"time"
)

const fortuneTreeLimit = 3

// 每个成功请求占一摇，以编号数为当日已用次数。最多三个编号，即使通用收据
// 被其他操作挤出，重发也不会占掉下一摇。只在首次摇动时写入旧档。
type FortuneTreeState struct {
	Day        string             `json:"day"`
	RequestIds []string           `json:"request_ids,omitempty"`
	LastReward *FortuneTreeReward `json:"last_reward,omitempty"`
}

// Amount 是实际入账量，修为按瓶颈前的余量计算，允许不足一点。
type FortuneTreeReward struct {
	Kind   string  `json:"kind"`
	Amount float64 `json:"amount"`
	Golden bool    `json:"golden,omitempty"`
	Capped bool    `json:"capped,omitempty"`
}

type FortuneTreeView struct {
	Day        string             `json:"day"`
	Used       int                `json:"used"`
	Remaining  int                `json:"remaining"`
	Limit      int                `json:"limit"`
	LastReward *FortuneTreeReward `json:"last_reward,omitempty"`
}

// UTC 换日只在视图中恢复次数，查看不会改档。时钟回退时不开放旧日的树。
func (h *Hero) FortuneTreeView(now int64) *FortuneTreeView {
	// 上次结算可能来自别的玩法，即使新的一天还没摇过也不能退回昨天。
	if h == nil || now < 0 || now < h.Last {
		return nil
	}
	day := time.Unix(now, 0).UTC().Format(time.DateOnly)
	if len(day) != len(time.DateOnly) {
		return nil
	}
	v := &FortuneTreeView{Day: day, Limit: fortuneTreeLimit, Remaining: fortuneTreeLimit}
	state := h.FortuneTree
	if state == nil {
		return v
	}
	if state.Day != day {
		// 只有有效的过去日期才可以重置。损坏的日期不能按字典序当成昨天。
		if _, err := time.Parse(time.DateOnly, state.Day); err != nil || state.Day > day {
			return nil
		}
		return v
	}
	v.Used = min(len(state.RequestIds), fortuneTreeLimit)
	v.Remaining -= v.Used
	if v.Used > 0 && state.LastReward != nil {
		reward := *state.LastReward
		v.LastReward = &reward
	}
	return v
}

func (h *Hero) checkFortuneTree(a HeroAction, now int64) error {
	if !h.validCultivation() {
		return ErrUnavailable
	}
	if strings.TrimSpace(a.RequestId) == "" || len(a.RequestId) > RequestIdMaxLen || a.Count < 0 || a.Count > 1 {
		return ErrAction
	}
	v := h.FortuneTreeView(now)
	if v == nil || a.ExpectedDay != v.Day {
		return ErrStaleState
	}
	if v.Used > 0 && slices.Contains(h.FortuneTree.RequestIds, a.RequestId) {
		return ErrReplayed
	}
	if v.Remaining == 0 {
		return ErrUnavailable
	}
	return nil
}

// HeroApply 已在切日和闭关前校验请求。用建档时刻、UTC 日序和摇次独立取宝，
// 不消耗宗门随机数，改变请求编号或摇动时刻也不能重抽。
func (h *Hero) shakeFortuneTree(s *Sect, a HeroAction, now int64) []Ev {
	state := h.FortuneTree
	if state == nil || state.Day != a.ExpectedDay {
		state = &FortuneTreeState{Day: a.ExpectedDay}
		h.FortuneTree = state
	}
	state.RequestIds = append(state.RequestIds, a.RequestId)
	shake := len(state.RequestIds)
	rng := Rng{S: uint64(s.Created)<<32 ^ uint64(now/86400)<<2 ^ uint64(shake)}
	drops := [...]struct {
		kind   string
		amount int
		stock  *int
	}{
		{"stone", 18, &s.Res.Stone},
		{"herb", 10, &s.Res.Herb},
		{"ore", 6, &s.Res.Ore},
		{"exp", 24, nil},
	}
	drop := drops[rng.Intn(len(drops))]
	reward := &FortuneTreeReward{Kind: drop.kind, Golden: shake == fortuneTreeLimit}
	if reward.Golden {
		drop.amount *= 2
	}
	var evs []Ev
	if drop.stock != nil {
		gain := stockGain(*drop.stock, drop.amount)
		*drop.stock += gain
		reward.Amount = float64(gain)
	} else {
		reward.Amount = min(float64(drop.amount), h.expCapacity())
		evs = h.addExp(reward.Amount)
	}
	reward.Capped = reward.Amount < float64(drop.amount)
	state.LastReward = reward
	return append(evs, Ev{K: "fortune_tree", N: shake, FortuneTree: reward})
}
