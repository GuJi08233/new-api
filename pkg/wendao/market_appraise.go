package wendao

import (
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

type MarketAppraiseAction struct {
	Action      string `json:"action"`
	Slot        *int   `json:"slot"`
	Method      string `json:"method,omitempty"`
	ExpectedDay string `json:"expected_day"`
	RequestID   string `json:"request_id,omitempty"`
}

type MarketAppraiseProbe struct {
	Slot   int    `json:"slot"`
	Method string `json:"method"`
	Clue   string `json:"clue"`
}

type MarketAppraiseReward struct {
	Gain   Cost `json:"gain"`
	Capped bool `json:"capped,omitempty"`
}

// 视图和每一步的收据只包含已公开的线索。落刀前不生成可序列化的成色表。
type MarketAppraiseResult struct {
	Day    string                `json:"day"`
	Probes []MarketAppraiseProbe `json:"probes"`
	Done   bool                  `json:"done"`
	Opened *int                  `json:"opened,omitempty"`
	Grades *[3]string            `json:"grades,omitempty"`
	Reward *MarketAppraiseReward `json:"reward,omitempty"`
}

type MarketAppraiseView struct {
	MarketAppraiseResult
	Full       bool              `json:"full,omitempty"`
	Count      int               `json:"count"`
	Milestones [4]ArrayMilestone `json:"milestones"`
}

// 仅在第一次操作时固定私有种子，密钥轮换不改变已探出的线索。请求号按探查、落刀的顺序记录。
type MarketAppraiseState struct {
	MarketAppraiseResult
	Seed       uint64   `json:"seed,omitempty"`
	RequestIDs []string `json:"request_ids,omitempty"`
	Count      int      `json:"count,omitempty"`
}

func (a MarketAppraiseAction) Valid() bool {
	if a.Slot == nil || *a.Slot < 0 || *a.Slot > 2 ||
		a.RequestID == "" || len(a.RequestID) > RequestIdMaxLen || strings.TrimSpace(a.RequestID) != a.RequestID {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	switch a.Action {
	case "probe":
		return a.Method == "weigh" || a.Method == "sense" || a.Method == "tap"
	case "open":
		return a.Method == ""
	}
	return false
}

func marketAppraiseSeed(userID int, day string) uint64 {
	digest := common.GenerateHMAC(fmt.Sprintf("wendao:market-appraise:%d:%s", userID, day))
	seed, _ := strconv.ParseUint(digest[:16], 16, 64)
	return max(seed, 1)
}

// 以 0、1、2 表示凡铁、良玉、仙品。灵重和灵纹随品阶递增，玉与仙珍的回声都清越。
type appraisalBoard [3]int

func marketAppraiseBoard(seed uint64) appraisalBoard {
	return [...]appraisalBoard{
		{0, 1, 2}, {0, 2, 1}, {1, 0, 2}, {1, 2, 0}, {2, 0, 1}, {2, 1, 0},
	}[seed%6]
}

func (b appraisalBoard) grades() [3]string {
	names := [...]string{"common", "fine", "supreme"}
	return [3]string{names[b[0]], names[b[1]], names[b[2]]}
}

// 灵秤与后一枚比较，探纹与前一枚比较，首尾相接。每条线索至少对应两种排列。
func (b appraisalBoard) clue(slot int, method string) string {
	switch method {
	case "weigh":
		if b[slot] > b[(slot+1)%3] {
			return "heavier"
		}
		return "lighter"
	case "sense":
		if b[slot] > b[(slot+2)%3] {
			return "brighter"
		}
		return "dimmer"
	case "tap":
		if b[slot] > 0 {
			return "clear"
		}
		return "dull"
	}
	return ""
}

func (b appraisalBoard) payout(slot int) Cost {
	return [...]Cost{
		{Stone: 20, Herb: 10, Ore: 6},
		{Stone: 40, Herb: 20, Ore: 12},
		{Stone: 68, Herb: 34, Ore: 20},
	}[b[slot]]
}

// 三档均有这三种资源。只要任一种还有余量就可玩，逐项裁剪，不以成色决定是否拒绝。
func (s *Sect) marketAppraiseFull() bool {
	r := s.Res
	return r.Stone < 0 || r.Herb < 0 || r.Ore < 0 || r.Rep < 0 ||
		r.Stone == math.MaxInt && r.Herb == math.MaxInt && r.Ore == math.MaxInt
}

func (r MarketAppraiseResult) validFor(b appraisalBoard) bool {
	if r.Probes == nil || len(r.Probes) > 2 {
		return false
	}
	for i, p := range r.Probes {
		if p.Slot < 0 || p.Slot > 2 || p.Clue == "" || p.Clue != b.clue(p.Slot, p.Method) ||
			i == 1 && (p.Slot == r.Probes[0].Slot || p.Method == r.Probes[0].Method) {
			return false
		}
	}
	if !r.Done {
		return len(r.Probes) > 0 && r.Opened == nil && r.Grades == nil && r.Reward == nil
	}
	if r.Opened == nil || *r.Opened < 0 || *r.Opened > 2 || r.Grades == nil || *r.Grades != b.grades() || r.Reward == nil {
		return false
	}
	want, got := b.payout(*r.Opened), r.Reward.Gain
	return got != (Cost{}) && got.Rep == 0 && got.Stone >= 0 && got.Stone <= want.Stone &&
		got.Herb >= 0 && got.Herb <= want.Herb && got.Ore >= 0 && got.Ore <= want.Ore &&
		r.Reward.Capped == (got != want)
}

func (m *MarketAppraiseState) valid() bool {
	n := len(m.Probes)
	if m.Done {
		n++
	}
	if m.Seed == 0 || len(m.RequestIDs) != n || !m.validFor(marketAppraiseBoard(m.Seed)) {
		return false
	}
	for i, id := range m.RequestIDs {
		if id == "" || len(id) > RequestIdMaxLen || strings.TrimSpace(id) != id || slices.Contains(m.RequestIDs[:i], id) {
			return false
		}
	}
	return true
}

func (s *Sect) normalizeMarketAppraise() {
	m := s.MarketAppraise
	if m == nil {
		return
	}
	m.Count = max(0, m.Count)
	baseline := max(s.Last, s.Created)
	baselineDay := time.Unix(baseline, 0).UTC().Format(time.DateOnly)
	if baseline == 0 && m.Day != "" {
		// A playable board always advances Sect.Last on its first action. A
		// non-empty board in a zero-clock save cannot be authentic.
		m.Day = baselineDay
		m.Seed = 0
	} else if _, err := time.Parse(time.DateOnly, m.Day); err != nil {
		m.Day = baselineDay
		m.Seed = 0
	} else if baseline > 0 && m.Day > baselineDay {
		// A saved puzzle can only advance its day together with Sect.Last. A
		// future day is therefore a hand-edited or otherwise damaged snapshot.
		// Move it behind the clock and invalidate the private board so it cannot
		// reveal a fabricated arrangement when the wall clock catches up.
		m.Day = baselineDay
		m.Seed = 0
	}
	if !m.valid() {
		// 损坏的当日记录既不能揭晓，也不能重置后再领奖。保留日期和永久次数，次日正常换石。
		resetMarketAppraiseState(m)
	}
}

func resetMarketAppraiseState(m *MarketAppraiseState) {
	if m == nil {
		return
	}
	*m = MarketAppraiseState{
		MarketAppraiseResult: MarketAppraiseResult{Day: m.Day},
		Count:                max(0, m.Count),
	}
}

func marketAppraiseResultEqual(a, b *MarketAppraiseResult) bool {
	if a == nil || b == nil || a.Day != b.Day || a.Done != b.Done || !slices.Equal(a.Probes, b.Probes) {
		return false
	}
	if (a.Opened == nil) != (b.Opened == nil) || a.Opened != nil && *a.Opened != *b.Opened {
		return false
	}
	if (a.Grades == nil) != (b.Grades == nil) || a.Grades != nil && *a.Grades != *b.Grades {
		return false
	}
	if (a.Reward == nil) != (b.Reward == nil) {
		return false
	}
	return a.Reward == nil || *a.Reward == *b.Reward
}

// A completed board must have the open receipt that recorded the settlement.
// Without this link, a hand-edited opened/grades/reward tuple could be exposed
// as if it were an authentic result after the save is reloaded.
func (sv *Save) normalizeMarketAppraiseReceipt() {
	if sv == nil || sv.Sect == nil || sv.Sect.MarketAppraise == nil {
		return
	}
	m := sv.Sect.MarketAppraise
	if !m.Done {
		return
	}
	if len(m.RequestIDs) == 0 {
		resetMarketAppraiseState(m)
		return
	}
	id := m.RequestIDs[len(m.RequestIDs)-1]
	r := sv.Receipt(id)
	if r == nil {
		r = sv.archivedReceipt(id)
	}
	if r == nil || r.MarketAppraise == nil || !marketAppraiseResultEqual(r.MarketAppraise, &m.MarketAppraiseResult) {
		resetMarketAppraiseState(m)
	}
}

func (s *Sect) MarketAppraiseView(now int64) *MarketAppraiseView {
	if s == nil || !s.IsFounded() || now < s.Last || now < s.Created {
		return nil
	}
	day := time.Unix(now, 0).UTC().Format(time.DateOnly)
	v := &MarketAppraiseView{MarketAppraiseResult: MarketAppraiseResult{Day: day, Probes: []MarketAppraiseProbe{}}}
	if m := s.MarketAppraise; m != nil {
		if m.Day > day || m.Day == day && !m.valid() {
			return nil
		}
		v.Count = max(0, m.Count)
		if m.Day == day {
			v.MarketAppraiseResult = m.MarketAppraiseResult
		}
	}
	v.Full = !v.Done && s.marketAppraiseFull()
	for i, at := range [...]int{1, 3, 7, 21} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: v.Count >= at}
	}
	return v
}

// ApplyMarketAppraise 在存档锁内、Admit 成功后调用。只有开宝入账，探查不触碰库存。
func (sv *Save) ApplyMarketAppraise(userID int, a MarketAppraiseAction, now int64) (*MarketAppraiseResult, []Ev, error) {
	s := sv.Sect
	if s == nil || !s.IsFounded() {
		return nil, nil, ErrUnavailable
	}
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	v := s.MarketAppraiseView(now)
	if sv.ActivityClockAhead(now) || v == nil || v.Day != a.ExpectedDay {
		return nil, nil, ErrStaleState
	}
	m := s.MarketAppraise
	if m != nil && m.Day == v.Day && slices.Contains(m.RequestIDs, a.RequestID) {
		return nil, nil, ErrRequestReused
	}
	if v.Done || a.Action == "probe" && len(v.Probes) >= 2 {
		return nil, nil, ErrStaleState
	}
	slot := *a.Slot
	if a.Action == "probe" {
		for _, p := range v.Probes {
			if slot == p.Slot || a.Method == p.Method {
				return nil, nil, ErrStaleState
			}
		}
	}
	if v.Full {
		return nil, nil, ErrItemLimit
	}
	events := s.Tick(now)
	if s.marketAppraiseFull() {
		return nil, nil, ErrItemLimit
	}
	if m == nil || m.Day != v.Day {
		m = &MarketAppraiseState{MarketAppraiseResult: v.MarketAppraiseResult, Count: v.Count, Seed: marketAppraiseSeed(userID, v.Day)}
		s.MarketAppraise = m
	}
	board := marketAppraiseBoard(m.Seed)
	m.RequestIDs = append(m.RequestIDs, a.RequestID)
	if a.Action == "probe" {
		m.Probes = append(m.Probes, MarketAppraiseProbe{Slot: slot, Method: a.Method, Clue: board.clue(slot, a.Method)})
	} else {
		grades := board.grades()
		want := board.payout(slot)
		gain := want.cappedByStock(s.Res)
		events = append(events, s.gain(gain)...)
		m.Done, m.Opened, m.Grades = true, &slot, &grades
		m.Reward = &MarketAppraiseReward{Gain: gain, Capped: gain != want}
		m.Count = v.Count + stockGain(v.Count, 1)
	}
	result := m.MarketAppraiseResult
	result.Probes = slices.Clone(m.Probes)
	return &result, events, nil
}

// MarketAppraiseReceipt 只在 Admit 已核对请求摘要之后调用。探查重放仍只返回当时的前缀，
// 不能把后一步的线索或终局混入收据。昨日的旧盘被替换后也要检查其结果自洽。
func (sv *Save) MarketAppraiseReceipt(a MarketAppraiseAction, now int64) *Receipt {
	r := sv.Receipt(a.RequestID)
	if r == nil {
		r = sv.archivedReceipt(a.RequestID)
	}
	if r == nil || r.MarketAppraise == nil || r.At > now || !a.Valid() ||
		time.Unix(r.At, 0).UTC().Format(time.DateOnly) != a.ExpectedDay ||
		sv.Sect == nil || !sv.Sect.IsFounded() || sv.Sect.Created > now || sv.ActivityClockAhead(now) {
		return nil
	}
	m, result := sv.Sect.MarketAppraise, r.MarketAppraise
	if m == nil || m.Day < a.ExpectedDay || m.Day > time.Unix(now, 0).UTC().Format(time.DateOnly) ||
		result.Day != a.ExpectedDay || result.Done != (a.Action == "open") || !result.validEvents(r.MarketAppraiseEvents) {
		return nil
	}
	n := len(result.Probes)
	if result.Done {
		if result.Opened == nil || *result.Opened != *a.Slot {
			return nil
		}
	} else if n == 0 || result.Probes[n-1].Slot != *a.Slot || result.Probes[n-1].Method != a.Method {
		return nil
	}
	if m.Day != result.Day {
		for seed := range uint64(6) {
			if result.validFor(marketAppraiseBoard(seed)) {
				return r
			}
		}
		return nil
	}
	if !m.valid() || !result.validFor(marketAppraiseBoard(m.Seed)) ||
		n > len(m.Probes) || !slices.Equal(result.Probes, m.Probes[:n]) {
		return nil
	}
	if result.Done {
		if !m.Done || n != len(m.Probes) || m.RequestIDs[n] != a.RequestID ||
			*m.Opened != *result.Opened || *m.Reward != *result.Reward {
			return nil
		}
	} else if m.RequestIDs[n-1] != a.RequestID {
		return nil
	}
	return r
}

// 宗门 Tick 只可能产生弟子升层和瓶颈。入库事件必须与本次实收逐项相符。
func (r MarketAppraiseResult) validEvents(events []Ev) bool {
	if r.Reward != nil {
		var preview Sect
		gains := preview.gain(r.Reward.Gain)
		if len(events) < len(gains) || !slices.Equal(events[len(events)-len(gains):], gains) {
			return false
		}
		events = events[:len(events)-len(gains)]
	}
	for _, ev := range events {
		layer := ev.K == "layer" && ev.N > 0 && ev.N <= MaxLayer
		bottleneck := ev.K == "bottleneck" && ev.N == 0
		if (!layer && !bottleneck) || ev.Who == nil || ev != (Ev{K: ev.K, N: ev.N, Who: ev.Who}) {
			return false
		}
	}
	return true
}
