package wendao

import (
	"crypto/sha256"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

// 请求用切片保留原始长度，固定长度数组会截掉多余的选择。
type LeylinePicks []int

func (p *LeylinePicks) UnmarshalJSON(data []byte) error {
	// 不能把 null 当成第零个节点，尤其不能误中已结算的收据。
	var picks []*int
	if err := common.Unmarshal(data, &picks); err != nil || len(picks) != 3 {
		return ErrAction
	}
	indices := make(LeylinePicks, 3)
	for i, pick := range picks {
		if pick == nil {
			return ErrAction
		}
		indices[i] = *pick
	}
	if !indices.valid() {
		return ErrAction
	}
	*p = indices
	return nil
}

func (p LeylinePicks) valid() bool {
	if len(p) != 3 {
		return false
	}
	var seen [Elements]bool
	for _, i := range p {
		if i < 0 || i >= Elements || seen[i] {
			return false
		}
		seen[i] = true
	}
	return true
}

type LeylineGatherNode struct {
	Element   int `json:"element"`
	Abundance int `json:"abundance"`
}

// 收据包含原盘选中的五行和实收，跨日重放无需查询新盘或当前库存。
type LeylineGatherResult struct {
	Day       string `json:"day"`
	Picks     [3]int `json:"picks"`
	Elements  [3]int `json:"elements"`
	Abundance int    `json:"abundance"`
	Links     int    `json:"links"`
	BonusPct  int    `json:"bonus_pct"`
	Perfect   bool   `json:"perfect"`
	Gain      Cost   `json:"gain"`
	Essence   int    `json:"essence"`
	Capped    bool   `json:"capped,omitempty"`
}

type LeylineGatherView struct {
	Day        string                      `json:"day"`
	Nodes      [Elements]LeylineGatherNode `json:"nodes"`
	Claimed    bool                        `json:"claimed"`
	Full       bool                        `json:"full,omitempty"`
	Count      int                         `json:"count"`
	Perfect    int                         `json:"perfect"`
	Milestones [3]ArrayMilestone           `json:"milestones"`
	Result     *LeylineGatherResult        `json:"result,omitempty"`
}

// 五行无放回洗牌，保证每日都有三才贯通的路线。丰度独立于五行，不消耗宗门随机数。
func (sv *Save) LeylineGatherView(userID int, now int64) *LeylineGatherView {
	if sv == nil || sv.Hero == nil || sv.Sect == nil || userID <= 0 || now < 0 ||
		sv.ActivityClockAhead(now) || sv.Sect.Created > now {
		return nil
	}
	h := sv.Hero
	day := time.Unix(now, 0).UTC().Format(time.DateOnly)
	if len(day) != len(time.DateOnly) || h.LeylineDay > day {
		return nil
	}
	if h.LeylineDay != "" {
		if _, err := time.Parse(time.DateOnly, h.LeylineDay); err != nil {
			return nil
		}
	}
	if h.LeylineResult != nil && h.LeylineResult.Day != h.LeylineDay {
		return nil
	}
	v := &LeylineGatherView{
		Day: day, Claimed: h.LeylineDay == day,
		Count: max(0, h.LeylineCount), Perfect: max(0, h.LeylinePerfect),
	}
	// 每条路线都产出这四项，任一项能入账即可采集。由服务端判断，避免前端大整数丢失精度。
	res := sv.Sect.Res
	v.Full = !v.Claimed && res.Stone == math.MaxInt && res.Herb == math.MaxInt &&
		res.Ore == math.MaxInt && h.Essence == math.MaxInt
	seed := sha256.Sum256([]byte(fmt.Sprintf("wendao:leyline-gather:%d:%s", userID, day)))
	for i := range v.Nodes {
		j := int(seed[i]) % (i + 1)
		v.Nodes[i] = v.Nodes[j]
		v.Nodes[j] = LeylineGatherNode{Element: i, Abundance: 1 + int(seed[i+Elements])%3}
	}
	for i, at := range [...]int{3, 10, 25} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: v.Count >= at}
	}
	if v.Claimed && h.LeylineResult != nil {
		result := *h.LeylineResult
		v.Result = &result
	}
	return v
}

// UTC 灵脉日期和本地功课日分别检查，过期请求不能先切日或结算闭关。
func (sv *Save) checkLeylineGather(a HeroAction, now int64, day string) (*LeylineGatherView, error) {
	if a.UserID <= 0 || a.ExpectedDay == "" || strings.TrimSpace(a.RequestId) == "" ||
		len(a.RequestId) > RequestIdMaxLen || !a.Picks.valid() {
		return nil, ErrAction
	}
	v := sv.LeylineGatherView(a.UserID, now)
	if v == nil || v.Day != a.ExpectedDay || v.Claimed || sv.Hero.Day > day || sv.dailyAheadOf(day) {
		return nil, ErrStaleState
	}
	if sv.Hero.Battle != nil {
		return nil, ErrUnavailable
	}
	if v.Full {
		return nil, ErrItemLimit
	}
	return v, nil
}

func (h *Hero) applyLeylineGather(s *Sect, v *LeylineGatherView, picks LeylinePicks) []Ev {
	// 元素编号为金木水火土，相生顺序为金→水→木→火→土→金。
	next := [Elements]int{2, 3, 1, 4, 0}
	r := &LeylineGatherResult{Day: v.Day, Picks: [3]int(picks)}
	for i, pick := range picks {
		node := v.Nodes[pick]
		r.Elements[i] = node.Element
		r.Abundance += node.Abundance
		if i > 0 && next[r.Elements[i-1]] == node.Element {
			r.Links++
		}
	}
	r.BonusPct = [...]int{0, 35, 65}[r.Links]
	r.Perfect = r.Links == 2

	// 每点丰度给 8 灵石、5 灵草、3 玄铁和 1 器魂。合计后逐项四舍五入，再按仓位截断。
	units := r.Abundance * (100 + r.BonusPct)
	reward := Cost{Stone: (8*units + 50) / 100, Herb: (5*units + 50) / 100, Ore: (3*units + 50) / 100}
	essence := (units + 50) / 100
	r.Gain = reward.cappedByStock(s.Res)
	r.Essence = stockGain(h.Essence, essence)
	r.Capped = r.Gain != reward || r.Essence != essence

	h.LeylineDay, h.LeylineResult = v.Day, r
	h.LeylineCount = v.Count + stockGain(v.Count, 1)
	if r.Perfect {
		h.LeylinePerfect = v.Perfect + stockGain(v.Perfect, 1)
	}
	evs := s.gain(r.Gain)
	if r.Essence > 0 {
		h.Essence += r.Essence
		evs = append(evs, Ev{K: "hero_essence", N: r.Essence})
	}
	return append(evs, Ev{K: "hero_leyline_gather", N: r.Links, V: r.BonusPct})
}
