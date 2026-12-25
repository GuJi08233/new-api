package wendao

import (
	"cmp"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const (
	compassWidth = 4
	compassLimit = 4
)

type RealmCompassCell struct {
	Row int `json:"row"`
	Col int `json:"col"`
}

func (c RealmCompassCell) valid() bool {
	return c.Row >= 0 && c.Row < compassWidth && c.Col >= 0 && c.Col < compassWidth
}

// ValidRealmCompassCell 在摘要匹配前区分合法的零坐标与缺参。
func (a *HeroAction) ValidRealmCompassCell() bool {
	return a.Row != nil && a.Col != nil && (RealmCompassCell{*a.Row, *a.Col}).valid()
}

type RealmCompassAttempt struct {
	RealmCompassCell
	Dist    int    `json:"dist"`
	Dir     string `json:"dir"`
	VeinHit bool   `json:"vein_hit"`
}

type realmCompassRecord struct {
	RealmCompassAttempt
	RequestID string `json:"request_id"`
}

type RealmCompassReward struct {
	BonusPct int  `json:"bonus_pct"`
	Gain     Cost `json:"gain"`
	Essence  int  `json:"essence"`
	Capped   bool `json:"capped,omitempty"`
}

// 每次只公开截至当步的线索。终局坐标和实收必须一同出现。
type RealmCompassResult struct {
	Day      string                `json:"day"`
	Attempts []RealmCompassAttempt `json:"attempts"`
	Done     bool                  `json:"done"`
	Solved   bool                  `json:"solved"`
	Treasure *RealmCompassCell     `json:"treasure,omitempty"`
	Veins    *[2]RealmCompassCell  `json:"veins,omitempty"`
	Reward   *RealmCompassReward   `json:"reward,omitempty"`
}

type RealmCompassView struct {
	RealmCompassResult
	Full       bool              `json:"full,omitempty"`
	Solves     int               `json:"solves"`
	Milestones [3]ArrayMilestone `json:"milestones"`
}

type realmCompassBoard struct {
	treasure RealmCompassCell
	veins    [2]RealmCompassCell
}

// 首次勘探后固定服务端种子，换密钥不改变已有线索，也不推进宗门随机序列。
func realmCompassSeed(userID int, day string) uint64 {
	digest := common.GenerateHMAC(fmt.Sprintf("wendao:realm-compass:%d:%s", userID, day))
	seed, _ := strconv.ParseUint(digest[:16], 16, 64)
	// 存档省略零值，保留 0 表示缺失，避免坏档按固定的零种子继续勘探。
	return max(seed, 1)
}

func realmCompassLayout(seed uint64) realmCompassBoard {
	var cells [compassWidth * compassWidth]RealmCompassCell
	for i := range cells {
		cells[i] = RealmCompassCell{i / compassWidth, i % compassWidth}
	}
	// 洗牌前三格，无放回地取主秘宝与两处副灵泉。
	for i := range 3 {
		n := uint64(len(cells) - i)
		j := i + int(seed%n)
		cells[i], cells[j] = cells[j], cells[i]
		seed /= n
	}
	return realmCompassBoard{cells[0], [2]RealmCompassCell{cells[1], cells[2]}}
}

func (b realmCompassBoard) probe(cell RealmCompassCell) RealmCompassAttempt {
	dr, dc := b.treasure.Row-cell.Row, b.treasure.Col-cell.Col
	directions := [3][3]string{{"NW", "N", "NE"}, {"W", "HIT", "E"}, {"SW", "S", "SE"}}
	return RealmCompassAttempt{
		RealmCompassCell: cell,
		Dist:             max(dr, -dr) + max(dc, -dc),
		Dir:              directions[1+cmp.Compare(dr, 0)][1+cmp.Compare(dc, 0)],
		VeinHit:          slices.Contains(b.veins[:], cell),
	}
}

// 基础奖同古碑，未寻获按半份，每处灵泉额外加基础奖的 15%，合计后逐项四舍五入。
func (r *RealmCompassResult) payout() RealmCompassReward {
	bonus, pct := 0, 50
	if r.Solved {
		bonus = [...]int{70, 70, 35, 0}[len(r.Attempts)-1]
		pct = 100
	}
	for _, a := range r.Attempts {
		if a.VeinHit {
			bonus += 15
		}
	}
	pct += bonus
	return RealmCompassReward{
		BonusPct: bonus,
		Gain:     Cost{Stone: (40*pct + 50) / 100, Herb: (20*pct + 50) / 100, Ore: (12*pct + 50) / 100},
		Essence:  (5*pct + 50) / 100,
	}
}

// ValidForDay 同时校验公开盘面和历史收据，不能仅凭损坏的终局标记揭晓坐标。
func (r *RealmCompassResult) ValidForDay(day string) bool {
	if r == nil || r.Day != day || len(r.Attempts) == 0 || len(r.Attempts) > compassLimit {
		return false
	}
	n := len(r.Attempts)
	if r.Solved != (r.Attempts[n-1].Dist == 0) || r.Done != (r.Solved || n == compassLimit) ||
		r.Done != (r.Treasure != nil) || r.Done != (r.Veins != nil) || r.Done != (r.Reward != nil) {
		return false
	}
	var board realmCompassBoard
	if r.Done {
		board = realmCompassBoard{*r.Treasure, *r.Veins}
		if !board.treasure.valid() || !board.veins[0].valid() || !board.veins[1].valid() ||
			board.veins[0] == board.veins[1] || slices.Contains(board.veins[:], board.treasure) {
			return false
		}
		// 满仓不能结案。部分入库时实收也必须在本档各项奖励的范围内。
		want, got := r.payout(), *r.Reward
		if got.BonusPct != want.BonusPct || got.Gain.Rep != 0 ||
			got.Gain.Stone < 0 || got.Gain.Stone > want.Gain.Stone ||
			got.Gain.Herb < 0 || got.Gain.Herb > want.Gain.Herb ||
			got.Gain.Ore < 0 || got.Gain.Ore > want.Gain.Ore ||
			got.Essence < 0 || got.Essence > want.Essence ||
			(got.Gain == (Cost{}) && got.Essence == 0) ||
			got.Capped != (got.Gain != want.Gain || got.Essence != want.Essence) {
			return false
		}
	}
	var seen [compassWidth][compassWidth]bool
	hits := 0
	for i, a := range r.Attempts {
		if !a.valid() || seen[a.Row][a.Col] || (i+1 < n && a.Dist == 0) {
			return false
		}
		seen[a.Row][a.Col] = true
		if a.VeinHit {
			hits++
		}
		if r.Done {
			if a != board.probe(a.RealmCompassCell) {
				return false
			}
		} else if a.Dist < 1 || a.Dist > 6 || !slices.Contains([]string{"N", "NE", "E", "SE", "S", "SW", "W", "NW"}, a.Dir) {
			return false
		}
	}
	return hits <= len(board.veins)
}

func (h *Hero) realmCompassResult() RealmCompassResult {
	n := len(h.RealmCompassAttempts)
	r := RealmCompassResult{Day: h.RealmCompassDay, Attempts: make([]RealmCompassAttempt, n), Done: h.RealmCompassDone}
	for i, record := range h.RealmCompassAttempts {
		r.Attempts[i] = record.RealmCompassAttempt
	}
	if r.Done && n > 0 {
		board := realmCompassLayout(h.RealmCompassSeed)
		r.Solved = r.Attempts[n-1].Dist == 0
		r.Treasure, r.Veins = &board.treasure, &board.veins
		if h.RealmCompassReward != nil {
			reward := *h.RealmCompassReward
			r.Reward = &reward
		}
	}
	return r
}

func (sv *Save) RealmCompassView(userID int, now int64) *RealmCompassView {
	if sv == nil || sv.Hero == nil {
		return nil
	}
	h := sv.Hero
	day := sv.elementBoardDay(userID, now, h.RealmCompassDay)
	if day == "" {
		return nil
	}
	// 旧档没有任何盘面字段。有进度却丢失日期时，不能当作首次勘探重新发奖。
	if h.RealmCompassDay == "" && (h.RealmCompassDone || h.RealmCompassReward != nil ||
		h.RealmCompassSeed != 0 || len(h.RealmCompassAttempts) != 0) {
		return nil
	}
	v := &RealmCompassView{
		RealmCompassResult: RealmCompassResult{Day: day, Attempts: []RealmCompassAttempt{}},
		Solves:             max(0, h.RealmCompassSolves),
	}
	if h.RealmCompassDay == day {
		if h.RealmCompassSeed == 0 || len(h.RealmCompassAttempts) > compassLimit ||
			h.RealmCompassDone != (h.RealmCompassReward != nil) {
			return nil
		}
		v.RealmCompassResult = h.realmCompassResult()
		if !v.ValidForDay(day) {
			return nil
		}
		if !v.Done {
			board := realmCompassLayout(h.RealmCompassSeed)
			for _, a := range v.Attempts {
				if a != board.probe(a.RealmCompassCell) {
					return nil
				}
			}
		}
	}
	v.Full = !v.Done && sv.elementRewardsFull()
	for i, at := range [...]int{3, 10, 25} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: v.Solves >= at}
	}
	return v
}

// 收据的事件也是公开响应的一部分。只接受当步的实收、线索以及操作前的闭关和孵化事件。
func (r *RealmCompassResult) validEvents(events []Ev) bool {
	last := r.Attempts[len(r.Attempts)-1]
	if len(events) == 0 || events[len(events)-1] != (Ev{K: "hero_realm_compass", N: last.Dist, S: last.Dir}) {
		return false
	}
	events = events[:len(events)-1]
	if reward := r.Reward; reward != nil {
		var preview Sect
		gains := preview.gain(reward.Gain)
		if reward.Essence > 0 {
			gains = append(gains, Ev{K: "hero_essence", N: reward.Essence})
		}
		if len(events) < len(gains) || !slices.Equal(events[len(events)-len(gains):], gains) {
			return false
		}
		events = events[:len(events)-len(gains)]
	}
	for _, ev := range events {
		switch ev.K {
		case "hero_layer":
			if ev.N < 1 || ev.N > MaxLayer || ev != (Ev{K: ev.K, N: ev.N}) {
				return false
			}
		case "hero_bottleneck":
			if ev != (Ev{K: ev.K}) {
				return false
			}
		case "hero_beast_hatch":
			if ev.N < 1 || !slices.Contains(BeastKinds, ev.S) || ev != (Ev{K: ev.K, S: ev.S, N: ev.N}) {
				return false
			}
		default:
			return false
		}
	}
	return true
}

// RealmCompassReceipt 只在 Admit 匹配摘要后读取。当前盘的收据还须与落盘进度逐步吻合。
func (sv *Save) RealmCompassReceipt(id, day string, now int64) *Receipt {
	r := sv.Receipt(id)
	if r == nil {
		r = sv.archivedReceipt(id)
	}
	h := sv.Hero
	if r == nil || r.At > now || time.Unix(r.At, 0).UTC().Format(time.DateOnly) != day ||
		!r.RealmCompass.ValidForDay(day) || !r.RealmCompass.validEvents(r.RealmCompassEvents) ||
		h == nil || sv.Sect == nil || sv.Sect.Created > now || sv.ActivityClockAhead(now) ||
		h.RealmCompassDay < day || h.RealmCompassDay > time.Unix(now, 0).UTC().Format(time.DateOnly) {
		return nil
	}
	if h.RealmCompassDay == day {
		result := r.RealmCompass
		n := len(result.Attempts)
		if h.RealmCompassSeed == 0 || n > len(h.RealmCompassAttempts) || h.RealmCompassAttempts[n-1].RequestID != id ||
			result.Done != (h.RealmCompassDone && n == len(h.RealmCompassAttempts)) {
			return nil
		}
		board := realmCompassLayout(h.RealmCompassSeed)
		for i, a := range result.Attempts {
			if a != h.RealmCompassAttempts[i].RealmCompassAttempt || a != board.probe(a.RealmCompassCell) {
				return nil
			}
		}
		if result.Done && (h.RealmCompassReward == nil || *result.Reward != *h.RealmCompassReward ||
			*result.Treasure != board.treasure || *result.Veins != board.veins) {
			return nil
		}
	}
	return r
}

func (sv *Save) checkRealmCompass(a HeroAction, now int64, day string) error {
	if a.UserID <= 0 || a.ExpectedDay == "" || strings.TrimSpace(a.RequestId) == "" ||
		len(a.RequestId) > RequestIdMaxLen || !a.ValidRealmCompassCell() {
		return ErrAction
	}
	h := sv.Hero
	v := sv.RealmCompassView(a.UserID, now)
	if v == nil || v.Day != a.ExpectedDay || h.Day > day || sv.dailyAheadOf(day) {
		return ErrStaleState
	}
	cell := RealmCompassCell{*a.Row, *a.Col}
	for _, prev := range h.RealmCompassAttempts {
		if prev.RequestID == a.RequestId {
			if h.RealmCompassDay != v.Day || prev.RealmCompassCell != cell {
				return ErrRequestReused
			}
			return ErrReplayed
		}
	}
	if v.Done {
		return ErrStaleState
	}
	// 对所有新坐标统一拒绝，不能通过满仓错误提前试出宝物所在。
	if v.Full {
		return ErrItemLimit
	}
	if h.Battle != nil {
		return ErrUnavailable
	}
	for _, prev := range v.Attempts {
		if prev.RealmCompassCell == cell {
			return ErrStaleState
		}
	}
	return nil
}

func (sv *Save) applyRealmCompass(a HeroAction, settlement []Ev) []Ev {
	h := sv.Hero
	if h.RealmCompassDay != a.ExpectedDay {
		h.RealmCompassDay = a.ExpectedDay
		h.RealmCompassSeed = realmCompassSeed(a.UserID, a.ExpectedDay)
		h.RealmCompassAttempts, h.RealmCompassReward = nil, nil
	}
	board := realmCompassLayout(h.RealmCompassSeed)
	attempt := board.probe(RealmCompassCell{*a.Row, *a.Col})
	h.RealmCompassAttempts = append(h.RealmCompassAttempts, realmCompassRecord{attempt, a.RequestId})
	h.RealmCompassDone = attempt.Dist == 0 || len(h.RealmCompassAttempts) == compassLimit
	result := h.realmCompassResult()
	var evs []Ev
	if result.Done {
		if result.Solved {
			solves := max(0, h.RealmCompassSolves)
			h.RealmCompassSolves = solves + stockGain(solves, 1)
		}
		reward := result.payout()
		actual := reward
		actual.Gain = reward.Gain.cappedByStock(sv.Sect.Res)
		actual.Essence = stockGain(h.Essence, reward.Essence)
		actual.Capped = actual != reward
		h.RealmCompassReward = &actual
		snapshot := actual
		result.Reward = &snapshot
		evs = sv.Sect.gain(actual.Gain)
		if actual.Essence > 0 {
			h.Essence += actual.Essence
			evs = append(evs, Ev{K: "hero_essence", N: actual.Essence})
		}
	}
	evs = append(evs, Ev{K: "hero_realm_compass", N: attempt.Dist, S: attempt.Dir})
	if receipt := sv.Receipt(a.RequestId); receipt != nil {
		receipt.RealmCompass = &result
		receipt.RealmCompassEvents = append(slices.Clone(settlement), evs...)
	}
	return evs
}
