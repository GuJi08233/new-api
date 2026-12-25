package wendao

import "time"

// DivinationState 只存最近一签。跨日先按旧签结清零点前的闭关，今日首签再覆盖。
type DivinationState struct {
	Day      string `json:"day"`
	Lot      int    `json:"lot"` // 0 未求签，1 中平，2 上签，3 上上签
	Blessing string `json:"blessing"`
	Rerolled int    `json:"rerolled"`
}

type DivinationGift struct {
	Stone   int `json:"stone"`
	Herb    int `json:"herb"`
	Essence int `json:"essence"`
}

type DivinationView struct {
	DivinationState
	Bonus      int             `json:"bonus"` // 丹道为品质分，其余为百分比
	CanDraw    bool            `json:"can_draw"`
	CanReroll  bool            `json:"can_reroll"`
	RerollCost int             `json:"reroll_cost"`
	Gift       *DivinationGift `json:"gift,omitempty"`
}

func (h *Hero) divinationBonus(day, blessing string) int {
	d := h.Divination
	if d == nil || day == "" || d.Day != day || d.Blessing != blessing || d.Lot < 1 || d.Lot > 3 {
		return 0
	}
	switch blessing {
	case "alchemy":
		return 2 * d.Lot
	case "cultivate", "travel", "forge":
		return [...]int{0, 10, 18, 28}[d.Lot]
	}
	return 0
}

// DivinationView 按页面日期只读预览，求签与改运复用同一份资格、签礼和报价。
func (h *Hero) DivinationView(s *Sect, day string) *DivinationView {
	if _, err := time.Parse(time.DateOnly, day); err != nil {
		return nil
	}
	scale := 1 + min(max(h.Realm, 0), MaxRealm)
	v := &DivinationView{DivinationState: DivinationState{Day: day}, RerollCost: 60 * scale}
	d := h.Divination
	if d != nil && d.Day > day {
		return v
	}
	if d == nil || d.Day < day || d.Lot == 0 {
		v.CanDraw = true
		v.Gift = &DivinationGift{
			Stone:   stockGain(s.Res.Stone, 30*scale),
			Herb:    stockGain(s.Res.Herb, 12*scale),
			Essence: stockGain(h.Essence, 2*scale),
		}
		return v
	}
	v.DivinationState = *d
	v.Bonus = h.divinationBonus(day, d.Blessing)
	v.CanReroll = v.Bonus > 0 && d.Lot < 3 && d.Rerolled == 0
	return v
}

func (h *Hero) divineLot(s *Sect, reroll bool, day string) ([]Ev, error) {
	v := h.DivinationView(s, day)
	if v == nil || (reroll && !v.CanReroll) || (!reroll && !v.CanDraw) {
		return nil, ErrUnavailable
	}
	var evs []Ev
	if reroll {
		cost := Cost{Stone: v.RerollCost}
		if err := s.pay(cost); err != nil {
			return nil, err
		}
		evs = spentEvs(cost)
	} else {
		evs = s.gain(Cost{Stone: v.Gift.Stone, Herb: v.Gift.Herb})
		if v.Gift.Essence > 0 {
			h.Essence += v.Gift.Essence
			evs = append(evs, Ev{K: "hero_essence", N: v.Gift.Essence})
		}
	}

	// 改运保留原卦，至少提升一档，避免换掉玩家已经选定的养成方向。
	next := &DivinationState{Day: day, Lot: 1 + pickWeighted(&s.Rng, []int{45, 38, 17})}
	if reroll {
		next.Lot = max(next.Lot, v.Lot+1)
		next.Blessing = v.Blessing
		next.Rerolled = 1
	} else {
		blessings := [...]string{"cultivate", "travel", "forge", "alchemy"}
		next.Blessing = blessings[s.Rng.Intn(len(blessings))]
	}
	h.Divination = next
	return evs, nil
}
