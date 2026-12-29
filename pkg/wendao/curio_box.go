package wendao

import (
	"strings"
	"time"
)

const (
	curioBoxCost       = 20
	curioBoxDailyLimit = 2
	curioBoxPityLimit  = 5
)

// 奖池顺序也是抽签顺序，末档为每五匣必得的上签。公示与抽签共用同一份概率和资源。
type CurioBoxPrize struct {
	Tier   string  `json:"tier"`
	Chance int     `json:"chance"`
	Herb   int     `json:"herb,omitempty"`
	Ore    int     `json:"ore,omitempty"`
	Exp    float64 `json:"exp,omitempty"`
}

var curioBoxPool = [...]CurioBoxPrize{
	{Tier: "herb", Chance: 45, Herb: 40},
	{Tier: "ore", Chance: 30, Ore: 25},
	{Tier: "dew", Chance: 20, Herb: 10, Exp: 25},
	{Tier: "fortune", Chance: 5, Herb: 60, Ore: 40, Exp: 50},
}

// CurioBoxResult 只保留最近一次吉签和实际入账，修为圆满后仍可获得随露附赠的灵草。
type CurioBoxResult struct {
	Tier       string  `json:"tier"`
	Guaranteed bool    `json:"guaranteed,omitempty"`
	Herb       int     `json:"herb,omitempty"`
	Ore        int     `json:"ore,omitempty"`
	Exp        float64 `json:"exp,omitempty"`
}

type CurioBoxState struct {
	Day       string          `json:"day"`
	Opened    int             `json:"opened"`
	Pity      int             `json:"pity"`
	Last      *CurioBoxResult `json:"last,omitempty"`
	RequestId string          `json:"request_id,omitempty"`
}

type CurioBoxView struct {
	CurioBoxState
	CostStone  int                              `json:"cost_stone"`
	DailyLimit int                              `json:"daily_limit"`
	PityLimit  int                              `json:"pity_limit"`
	Pool       [len(curioBoxPool)]CurioBoxPrize `json:"pool"`
}

// curioBoxAt 只读预览 UTC 当日进度。换日只恢复次数，保留保底与吉签，不下发私有的请求编号。
func (h *Hero) curioBoxAt(now int64) *CurioBoxState {
	if h == nil || now < h.Last {
		return nil
	}
	day := time.Unix(now, 0).UTC().Format(time.DateOnly)
	box := &CurioBoxState{Day: day}
	prev := h.CurioBox
	if prev == nil {
		return box
	}
	// 不把损坏的日期当作昨天，否则可能额外发放两次机会。
	if _, err := time.Parse(time.DateOnly, prev.Day); err != nil || prev.Day > day {
		return nil
	}
	if prev.Pity < 0 || prev.Pity >= curioBoxPityLimit || prev.Opened < 0 || prev.Opened > curioBoxDailyLimit {
		return nil
	}
	if prev.Day == day {
		box.Opened = prev.Opened
	}
	box.Pity = prev.Pity
	if prev.Last != nil {
		last := *prev.Last
		box.Last = &last
	}
	return box
}

// CurioBoxView 给全量主角视图和世界心跳提供相同的次数、保底与公示奖池。
func (h *Hero) CurioBoxView(now int64) *CurioBoxView {
	box := h.curioBoxAt(now)
	if box == nil {
		return nil
	}
	return &CurioBoxView{
		CurioBoxState: *box,
		CostStone:     curioBoxCost,
		DailyLimit:    curioBoxDailyLimit,
		PityLimit:     curioBoxPityLimit,
		Pool:          curioBoxPool,
	}
}

// 在切日和闭关结算之前核对资格。通用收据被其他操作挤出时，每日最多两匣，
// 只需记住上一匣的请求编号就能防止首次开匣的重发再次扣费。
func (sv *Save) prepareCurioBox(a HeroAction, now int64, day string) (*CurioBoxState, error) {
	if a.ExpectedDay == "" || a.RequestId == "" || strings.TrimSpace(a.RequestId) != a.RequestId {
		return nil, ErrAction
	}
	if len(a.RequestId) > RequestIdMaxLen {
		return nil, ErrRequestReused
	}
	if prev := sv.Hero.CurioBox; prev != nil && prev.RequestId == a.RequestId {
		if prev.Day != a.ExpectedDay {
			return nil, ErrRequestReused
		}
		return nil, ErrReplayed
	}
	box := sv.Hero.curioBoxAt(now)
	if box == nil || sv.ActivityClockAhead(now) || !sv.Hero.validCultivation() || box.Day != a.ExpectedDay || sv.dailyAheadOf(day) {
		return nil, ErrStaleState
	}
	if sv.Hero.Battle != nil || box.Opened >= curioBoxDailyLimit {
		return nil, ErrUnavailable
	}
	if sv.Sect.Res.Stone < curioBoxCost {
		return nil, ErrCost
	}
	box.RequestId = a.RequestId
	return box, nil
}

// 前四匣自然抽中上签也累计进度，只有第五匣重置。种子只取建档时刻、UTC 日和当日序号，
// 不受重试时间、请求编号或其他玩法随机序列影响。
func (h *Hero) openCurioBox(s *Sect, box *CurioBoxState, now int64) ([]Ev, error) {
	cost := Cost{Stone: curioBoxCost}
	if err := s.pay(cost); err != nil {
		return nil, err
	}
	box.Opened++
	box.Pity++
	guaranteed := box.Pity == curioBoxPityLimit
	prize := curioBoxPool[len(curioBoxPool)-1]
	if guaranteed {
		box.Pity = 0
	} else {
		day := time.Unix(now, 0).UTC().Truncate(24 * time.Hour).Unix()
		rng := Rng{S: uint64(s.Created)<<32 ^ uint64(day) ^ uint64(box.Opened)}
		roll := rng.Intn(100)
		for _, p := range curioBoxPool {
			roll -= p.Chance
			if roll < 0 {
				prize = p
				break
			}
		}
	}

	result := &CurioBoxResult{
		Tier:       prize.Tier,
		Guaranteed: guaranteed,
		Herb:       stockGain(s.Res.Herb, prize.Herb),
		Ore:        stockGain(s.Res.Ore, prize.Ore),
	}
	if prize.Exp > 0 {
		result.Exp = min(h.expCapacity(), prize.Exp)
	}
	box.Last = result
	h.CurioBox = box
	evs := spentEvs(cost)
	evs = append(evs, s.gain(Cost{Herb: result.Herb, Ore: result.Ore})...)
	evs = append(evs, h.addExp(result.Exp)...)
	return append(evs, Ev{K: "curio_box", S: result.Tier, Herb: result.Herb, Ore: result.Ore, Exp: result.Exp}), nil
}
