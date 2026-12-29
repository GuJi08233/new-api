package wendao

import "time"

const (
	ForgePityMax     = 5
	forgeHighQuality = 3 // 灵宝及以上
)

// ForgePityView 只预览本命法器的锻造进度。温炉按 UTC 切日，独立于宗门的本地记账日。
type ForgePityView struct {
	Points   int    `json:"points"`
	Max      int    `json:"max"`
	Day      string `json:"day"`
	Tempered bool   `json:"tempered"`
	Reward   Cost   `json:"reward"`
}

func (h *Hero) forgePityView(s *Sect, now int64) ForgePityView {
	day := time.Unix(now, 0).UTC().Format(time.DateOnly)
	// 已结算到下一个 UTC 日时，不能再补领前一天的温炉奖励。
	if h.Last > now && time.Unix(h.Last, 0).UTC().Format(time.DateOnly) > day {
		day = ""
	}
	return ForgePityView{
		Points: h.ForgePity, Max: ForgePityMax, Day: day,
		Tempered: h.ForgeTemperDay >= day,
		Reward:   Cost{Stone: 30, Ore: 15}.cappedByStock(s.Res),
	}
}

// 只有实际锻造入袋才结算共鸣。提前出灵宝或仙器也会结束这轮累计。
func (h *Hero) settleForgePity(quality int) bool {
	resonated := h.ForgePity >= ForgePityMax
	if resonated || quality >= forgeHighQuality {
		h.ForgePity = 0
	} else {
		h.ForgePity++
	}
	return resonated
}

func (h *Hero) temperForge(s *Sect, view ForgePityView) []Ev {
	h.ForgeTemperDay = view.Day
	// 满槽仍可领取材料，不消耗已就绪的天火共鸣。
	h.ForgePity = min(h.ForgePity+1, ForgePityMax)
	evs := []Ev{{K: "hero_forge_temper", N: h.ForgePity}}
	return append(evs, s.gain(view.Reward)...)
}
