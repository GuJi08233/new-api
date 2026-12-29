package wendao

import (
	"math"
	"time"
)

const incenseCycle = 7

// 顺序即请求中的 kind。灵气按主角平日闭关速度折算，不消耗宗门随机数。
var incenseKinds = [...]struct {
	key             string
	hours           float64
	cost, resources Cost
}{
	{"sandalwood", 0.5, Cost{}, Cost{Stone: 12}},
	{"lotus", 1, Cost{Herb: 12}, Cost{Stone: 24}},
	{"ambergris", 2, Cost{Stone: 30}, Cost{Ore: 12}},
}

var incenseChest = Cost{Stone: 60, Herb: 30, Ore: 15}

type IncenseReward struct {
	Exp       float64 `json:"exp,omitempty"`
	Resources Cost    `json:"resources"`
	Chest     *Cost   `json:"chest,omitempty"`
}

type IncenseOption struct {
	Kind int    `json:"kind"`
	Key  string `json:"key"`
	Cost Cost   `json:"cost"`
	IncenseReward
}

type CaveIncenseView struct {
	Day       string          `json:"day"`
	TotalDays int             `json:"total_days"`
	Progress  int             `json:"progress"`
	Chest     Cost            `json:"chest"`
	Options   []IncenseOption `json:"options,omitempty"`
	Receipt   *IncenseOption  `json:"receipt,omitempty"`
}

// 主角可能已在新 UTC 日结算过闭关，却还没燃香。时钟回拨不能补点旧日的香，
// 即使两次操作在服务器本地仍是同一个记账日。
func (h *Hero) incenseDay(now int64) string {
	day := time.Unix(now, 0).UTC().Format(time.DateOnly)
	if h.IncenseDay > day || h.Last > now {
		return ""
	}
	return day
}

// 预览和实际入账共用同一上限。结算时已先计入离线闭关，九层圆满后仍可得资源。
func incenseReward(kind int, rate, capacity float64, stock Cost) IncenseReward {
	spec := incenseKinds[kind]
	return IncenseReward{
		Exp:       min(math.Round(spec.hours*rate), capacity),
		Resources: spec.resources.cappedByStock(stock),
	}
}

func (h *Hero) CaveIncenseView(s *Sect, now int64) *CaveIncenseView {
	if !h.validCultivation() || s == nil || s.Last > now {
		return nil
	}
	day := h.incenseDay(now)
	if day == "" || (h.IncenseDays == math.MaxInt && h.IncenseDay != day) {
		return nil
	}
	total := max(0, h.IncenseDays)
	v := &CaveIncenseView{Day: day, TotalDays: total, Progress: total % incenseCycle, Chest: incenseChest}
	if h.IncenseDay == day {
		if h.IncenseKind < 0 || h.IncenseKind >= len(incenseKinds) || h.IncenseReward == nil {
			return nil
		}
		spec := incenseKinds[h.IncenseKind]
		v.Receipt = &IncenseOption{Kind: h.IncenseKind, Key: spec.key, Cost: spec.cost, IncenseReward: *h.IncenseReward}
		if h.IncenseReward.Chest != nil {
			chest := *h.IncenseReward.Chest
			v.Receipt.Chest = &chest
			v.Progress = incenseCycle // 领匣当天七珠全亮，次日从零开始。
		}
		return v
	}
	rate, capacity := h.CultivateRate(s), h.expCapacity()
	v.Options = make([]IncenseOption, len(incenseKinds))
	for kind, spec := range incenseKinds {
		v.Options[kind] = IncenseOption{Kind: kind, Key: spec.key, Cost: spec.cost,
			IncenseReward: incenseReward(kind, rate, capacity, s.Res)}
	}
	return v
}

// 拒绝过期、重复或买不起的选择时，不能先切日、推进闭关或用七日礼抵扣。
func (h *Hero) checkIncense(s *Sect, a HeroAction, now int64) error {
	if a.Kind == nil || *a.Kind < 0 || *a.Kind >= len(incenseKinds) || a.ExpectedDay == "" {
		return ErrAction
	}
	day := h.incenseDay(now)
	if a.ExpectedDay != day || h.IncenseDay == day || s.Last > now || !h.validCultivation() {
		return ErrStaleState
	}
	if h.Battle != nil || h.IncenseDays == math.MaxInt {
		return ErrUnavailable
	}
	if !s.afford(incenseKinds[*a.Kind].cost) {
		return ErrCost
	}
	return nil
}

func (h *Hero) lightIncense(s *Sect, kind int, day string) ([]Ev, error) {
	spec := incenseKinds[kind]
	if err := s.pay(spec.cost); err != nil {
		return nil, err
	}
	evs := s.spent(spec.cost)
	reward := incenseReward(kind, h.CultivateRate(s), h.expCapacity(), s.Res)
	evs = append(evs, s.gain(reward.Resources)...)
	if reward.Exp >= 1 {
		evs = append(evs, Ev{K: "hero_exp", N: int(reward.Exp)})
	}
	evs = append(evs, h.addExp(reward.Exp)...)
	h.IncenseDay, h.IncenseKind = day, kind
	h.IncenseDays = max(h.IncenseDays, 0) + 1
	if h.IncenseDays%incenseCycle == 0 {
		chest := incenseChest.cappedByStock(s.Res)
		reward.Chest = &chest
		evs = append(evs, s.gain(chest)...)
		evs = append(evs, Ev{K: "incense_chest", N: h.IncenseDays / incenseCycle})
	}
	h.IncenseReward = &reward
	return append(evs, Ev{K: "light_incense", S: spec.key, N: h.IncenseDays, Exp: reward.Exp}), nil
}
