/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package wendao

import (
	"crypto/hmac"
	"encoding/hex"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

const (
	pillBalancePreviousKeys = "WENDAO_PILL_BALANCE_PREVIOUS_KEYS"
	pillBalanceProbeLimit   = 2
)

// 当日第一张收据的签名密钥固定重丹。拒绝 252..255，余下每个余数恰好出现 28 次。
func pillBalanceTarget(key string, userID int, day string) int {
	for block := 0; ; block++ {
		mac := sectSealMAC("pill_balance", key, userID, "board", fmt.Sprintf("%s:%d", day, block))
		digest, _ := hex.DecodeString(mac)
		for _, b := range digest {
			if b < 252 {
				return int(b % 9)
			}
		}
	}
}

type PillBalanceAction struct {
	RequestID   string `json:"request_id"`
	ExpectedDay string `json:"expected_day"`
	Left        []int  `json:"left,omitempty"`
	Right       []int  `json:"right,omitempty"`
	Pick        *int   `json:"pick,omitempty"`
}

func (a PillBalanceAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	if a.Pick != nil {
		return *a.Pick >= 0 && *a.Pick < 9 && a.Left == nil && a.Right == nil
	}
	if len(a.Left) < 1 || len(a.Left) > 4 || len(a.Left) != len(a.Right) {
		return false
	}
	var used [9]bool
	for _, pan := range [][]int{a.Left, a.Right} {
		for _, n := range pan {
			if n < 0 || n >= len(used) || used[n] {
				return false
			}
			used[n] = true
		}
	}
	return true
}

func (a *PillBalanceAction) UnmarshalJSON(data []byte) error {
	type wire PillBalanceAction
	var step wire
	obj := gjson.ParseBytes(data)
	if !utf8.Valid(data) || !validRelicFields(obj, "request_id", "expected_day", "left", "right", "pick") ||
		common.Unmarshal(data, &step) != nil || !PillBalanceAction(step).Valid() {
		return ErrStaleState
	}
	// Go 会将数组中的 null 和 -0 解成合法的第零枚。
	for _, name := range []string{"left", "right"} {
		for _, n := range obj.Get(name).Array() {
			if n.Type != gjson.Number || len(n.Raw) != 1 {
				return ErrStaleState
			}
		}
	}
	*a = PillBalanceAction(step)
	return nil
}

func (a PillBalanceAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body PillBalanceAction
	}{"pill_balance", a})
}

type PillBalanceState = sectSealState

// 不保存重丹或额外盘面。每一步签入请求、称量前的进度、窗口内上一步的签名和实收事件。
type PillBalanceReport struct {
	Action       PillBalanceAction `json:"action"`
	Previous     string            `json:"previous,omitempty"`
	ProbesBefore int               `json:"probes_before,omitempty"`
	Solves       int               `json:"solves"`
	Events       []Ev              `json:"events,omitempty"`
	MAC          string            `json:"mac"`
}

type PillBalanceProbe struct {
	Left   []int  `json:"left"`
	Right  []int  `json:"right"`
	Result string `json:"result"`
}

type PillBalanceReward struct {
	Herb int `json:"herb"`
	Exp  int `json:"exp"`
}

func pillBalancePayout(hit bool) PillBalanceReward {
	if hit {
		return PillBalanceReward{Herb: 6, Exp: 10}
	}
	return PillBalanceReward{Herb: 1, Exp: 2}
}

type PillBalanceView struct {
	Day    string             `json:"day"`
	Done   bool               `json:"done"`
	Full   bool               `json:"full,omitempty"`
	Solves int                `json:"solves"`
	Probes []PillBalanceProbe `json:"probes"`
	Pick   *int               `json:"pick,omitempty"`
	Target *int               `json:"target,omitempty"`
	Reward *PillBalanceReward `json:"reward,omitempty"`
}

func pillPanMask(pan []int) int {
	var mask int
	for _, n := range pan {
		mask |= 1 << n
	}
	return mask
}

// 同一称量换序或左右对调也没有新信息。第二称可以继续使用第一称的候选丹。
func (v *PillBalanceView) canWeigh(a PillBalanceAction) bool {
	if len(v.Probes) >= pillBalanceProbeLimit {
		return false
	}
	left, right := pillPanMask(a.Left), pillPanMask(a.Right)
	for _, p := range v.Probes {
		l, r := pillPanMask(p.Left), pillPanMask(p.Right)
		if (left == l && right == r) || (left == r && right == l) {
			return false
		}
	}
	return true
}

// 新动作和重放共用相同的判定。视图与存档不能共享可变切片或指针。
func (v *PillBalanceView) advance(a PillBalanceAction, target int, events []Ev) bool {
	if v.Done {
		return false
	}
	if a.Pick == nil {
		if len(events) != 0 || !v.canWeigh(a) {
			return false
		}
		result := "balanced"
		if slices.Contains(a.Left, target) {
			result = "left"
		} else if slices.Contains(a.Right, target) {
			result = "right"
		}
		v.Probes = append(v.Probes, PillBalanceProbe{slices.Clone(a.Left), slices.Clone(a.Right), result})
		return true
	}
	reward := pillBalancePayout(*a.Pick == target)
	gains := []Ev{{K: "res", S: "herb", N: reward.Herb}, {K: "hero_exp", N: reward.Exp, Exp: float64(reward.Exp)}}
	n := len(events) - len(gains)
	if n < 0 || !slices.Equal(events[n:], gains) || !validHeroSettlement(events[:n]) {
		return false
	}
	v.Done, v.Pick, v.Target, v.Reward = true, new(*a.Pick), &target, &reward
	v.Solves++
	return true
}

func (r Receipt) pillBalancePayload() (string, error) {
	report := *r.PillBalance
	report.MAC = ""
	r.PillBalance = &report
	data, err := common.Marshal(r)
	return string(data), err
}

// 原始信封不能借助重复字段、大小写别名、显式 null 或缺失的零值绕开验签。
func (sv *Save) validPillBalanceEnvelope(data string) bool {
	if !utf8.ValidString(data) {
		return false
	}
	seen := make(map[string]bool)
	valid := true
	gjson.Parse(data).ForEach(func(key, value gjson.Result) bool {
		name := strings.ToLower(strings.ReplaceAll(key.Str, "ſ", "s"))
		if name != "pill_balance" && name != "receipts" && !strings.HasSuffix(name, "_archive") {
			return true
		}
		if name != key.Str || seen[name] {
			valid = false
			return false
		}
		seen[name] = true
		switch name {
		case "pill_balance":
			s := sv.PillBalance
			valid = s != nil && validRelicFields(value, "day", "solves", "head", "mac") &&
				value.Get("solves").Exists() && s.Solves >= 0 && validSectSealMAC(s.Head) && validSectSealMAC(s.MAC)
		case "receipts":
			valid = value.Type == gjson.Null && sv.PillBalance == nil || sv.validPillBalanceReceipts(value, sv.Receipts, false)
		case "pill_balance_archive":
			valid = sv.PillBalance != nil && sv.validPillBalanceReceipts(value, sv.PillBalanceArchive, true)
		default:
			value.ForEach(func(_, item gjson.Result) bool {
				valid = !hasSectSealField(item, "pill_balance")
				return valid
			})
		}
		return valid
	})
	return valid
}

func (sv *Save) validPillBalanceReceipts(raw gjson.Result, list []Receipt, archive bool) bool {
	items := raw.Array()
	if !raw.IsArray() || len(items) != len(list) {
		return false
	}
	for i, item := range items {
		r := &list[i]
		report := r.PillBalance
		if report == nil {
			if archive || hasSectSealField(item, "pill_balance") {
				return false
			}
			continue
		}
		body := item.Get("pill_balance")
		if sv.PillBalance == nil || !validRelicFields(item, "id", "at", "sum", "pill_balance") || !item.Get("at").Exists() ||
			!validRelicFields(body, "action", "previous", "probes_before", "solves", "events", "mac") ||
			body.Get("probes_before").Exists() != (report.ProbesBefore != 0) ||
			!body.Get("solves").Exists() || report.Solves < 0 || !validSectSealMAC(report.MAC) ||
			body.Get("previous").Exists() != (report.Previous != "") ||
			(report.Previous != "" && !validSectSealMAC(report.Previous)) ||
			!report.Action.Valid() || report.Action.RequestID != r.Id || body.Get("events").Exists() != (len(report.Events) > 0) {
			return false
		}
		events := body.Get("events").Array()
		if len(events) != len(report.Events) {
			return false
		}
		for j, event := range events {
			ev := report.Events[j]
			if !validRelicFields(event, "k", "s", "n", "exp") || event.Get("s").Exists() != (ev.S != "") ||
				event.Get("n").Exists() != (ev.N != 0) || event.Get("exp").Exists() != (ev.Exp != 0) ||
				(ev.Exp != 0 && event.Get("exp").Raw != fmt.Sprint(ev.Exp)) {
				return false
			}
		}
	}
	return true
}

type pillBalanceRound struct {
	view, replay *PillBalanceView
	target       int
}

// 先按写入次序验签、复算两日收据，再允许清理窗口。重发只读原步骤的公开视图。
func (sv *Save) checkedPillBalance(userID int, now int64, gameDay, replayID string, keys []string) pillBalanceRound {
	if sv == nil || sv.Sect == nil || sv.Hero == nil || len(keys) == 0 || !sv.sectSealAvailable(gameDay) {
		return pillBalanceRound{}
	}
	verify := func(domain, payload, signature string) string {
		for _, key := range keys {
			if hmac.Equal([]byte(signature), []byte(sectSealMAC("pill_balance", key, userID, domain, payload))) {
				return key
			}
		}
		return ""
	}
	state := sv.PillBalance
	last, solves := "", 0
	if state != nil {
		last, solves = state.Day, state.Solves
		if last == "" || solves < 0 || verify("progress", state.payload(), state.MAC) == "" {
			return pillBalanceRound{}
		}
	}
	day := sv.elementBoardDay(userID, now, last)
	if day == "" {
		return pillBalanceRound{}
	}
	// 编号跨玩法共享。只记收据的操作也构成不可回拨的时间下界。
	ids := make(map[string]bool)
	for _, list := range append(sv.dailyReceiptArchives(), &sv.Receipts) {
		for i := range *list {
			r := &(*list)[i]
			if r.At > now || (r.PillBalance != nil && list != &sv.PillBalanceArchive && list != &sv.Receipts) {
				return pillBalanceRound{}
			}
			if r.PillBalance == nil {
				ids[r.Id] = true
			}
		}
	}
	var v, replay *PillBalanceView
	var head string
	var at int64
	var target int
	for index, list := range [][]Receipt{sv.PillBalanceArchive, sv.Receipts} {
		for i := range list {
			r := &list[i]
			report := r.PillBalance
			if index == 1 && report == nil {
				continue
			}
			if report == nil || state == nil || ids[r.Id] || r.At < at || r.At < sv.Sect.Created {
				return pillBalanceRound{}
			}
			ids[r.Id] = true
			a := report.Action
			if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) {
				return pillBalanceRound{}
			}
			if sum, err := a.sum(); err != nil || r.Sum != sum {
				return pillBalanceRound{}
			}
			payload, err := r.pillBalancePayload()
			key := verify("receipt", payload, report.MAC)
			if err != nil || key == "" {
				return pillBalanceRound{}
			}
			if v == nil || a.ExpectedDay != v.Day {
				if v != nil && (r.At/86400 != at/86400+1 || v.Solves != report.Solves) {
					return pillBalanceRound{}
				}
				v = &PillBalanceView{Day: a.ExpectedDay, Solves: report.Solves, Probes: []PillBalanceProbe{}}
				target = pillBalanceTarget(key, userID, v.Day)
			}
			// 只有昨日（或更早）首步的前驱可能已过期。同日截断由称量次数识别。
			if (head != "" || v.Day == day) && report.Previous != head {
				return pillBalanceRound{}
			}
			if report.ProbesBefore != len(v.Probes) || report.Solves != v.Solves || report.Solves < 0 ||
				!v.advance(a, target, report.Events) {
				return pillBalanceRound{}
			}
			at, head = r.At, report.MAC
			if r.Id == replayID && at/86400 >= now/86400-1 {
				snapshot := *v
				snapshot.Probes = slices.Clip(v.Probes)
				replay = &snapshot
			}
		}
	}
	if v != nil {
		if v.Day != last || v.Solves != solves || head != state.Head {
			return pillBalanceRound{}
		}
	} else if last >= time.Unix(now-86400, 0).UTC().Format(time.DateOnly) {
		return pillBalanceRound{}
	}
	if last != day {
		v = &PillBalanceView{Day: day, Solves: solves, Probes: []PillBalanceProbe{}}
		target = pillBalanceTarget(keys[0], userID, day)
	}
	if !v.Done {
		// 一律检查最高奖励容量，不能通过试探库存判断是否猜中。
		top := pillBalancePayout(true)
		preview := *sv.Hero
		preview.tick(sv.Sect, now)
		v.Full = stockGain(sv.Sect.Res.Herb, top.Herb) < top.Herb || !(preview.expCapacity() >= float64(top.Exp))
	}
	return pillBalanceRound{view: v, replay: replay, target: target}
}

func (sv *Save) PillBalanceViewForDay(userID int, now int64, gameDay string) *PillBalanceView {
	return sv.checkedPillBalance(userID, now, gameDay, "", loadDailySealKeys(pillBalancePreviousKeys)).view
}

// 仅揭晓时结算闭关和发奖。调用方在同一个存档事务中保存收据、进度和实收。
func (sv *Save) ApplyPillBalance(a PillBalanceAction, userID int, now int64, gameDay string) (*PillBalanceView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil, nil, ErrUnavailable
	}
	keys := loadDailySealKeys(pillBalancePreviousKeys)
	round := sv.checkedPillBalance(userID, now, gameDay, a.RequestID, keys)
	v := round.view
	if v == nil {
		return nil, nil, ErrStaleState
	}
	sum, err := a.sum()
	if err != nil {
		return nil, nil, err
	}
	old := sv.Receipt(a.RequestID)
	if old == nil {
		old = sv.archivedReceipt(a.RequestID)
	}
	if old != nil && old.At/86400 >= now/86400-1 {
		if old.Sum != sum || round.replay == nil || old.PillBalance == nil {
			return nil, nil, ErrRequestReused
		}
		original := old.PillBalance.Action
		if a.ExpectedDay != original.ExpectedDay || !slices.Equal(a.Left, original.Left) ||
			!slices.Equal(a.Right, original.Right) || (a.Pick != nil && (original.Pick == nil || *a.Pick != *original.Pick)) {
			return nil, nil, ErrRequestReused
		}
		return round.replay, slices.Clone(old.PillBalance.Events), ErrReplayed
	}
	if a.ExpectedDay != v.Day || v.Done || (a.Pick == nil && !v.canWeigh(a)) {
		return nil, nil, ErrStaleState
	}
	if v.Full {
		return nil, nil, ErrItemLimit
	}
	if sv.Hero.Battle != nil || (sv.Duels != nil && sv.Duels.Active != nil) {
		return nil, nil, ErrUnavailable
	}
	if err := sv.Admit(a.RequestID, sum, now); err != nil {
		return nil, nil, err
	}
	var events []Ev
	if a.Pick != nil {
		a.Pick = new(*a.Pick)
		events, err = sv.HeroApply(HeroAction{Type: "sync"}, now, gameDay, 0)
		if err != nil {
			return nil, nil, err
		}
		reward := pillBalancePayout(*a.Pick == round.target)
		events = append(events, sv.Hero.addExp(float64(reward.Exp))...)
		events = append(events, sv.Sect.gain(Cost{Herb: reward.Herb})...)
		events = append(events, Ev{K: "hero_exp", N: reward.Exp, Exp: float64(reward.Exp)})
	} else {
		a.Left, a.Right = slices.Clone(a.Left), slices.Clone(a.Right)
	}
	report := &PillBalanceReport{Action: a, ProbesBefore: len(v.Probes), Solves: v.Solves, Events: slices.Clone(events)}
	yesterday := time.Unix(now-86400, 0).UTC().Format(time.DateOnly)
	if state := sv.PillBalance; state != nil && state.Day >= yesterday {
		report.Previous = state.Head
	}
	if !v.advance(a, round.target, events) {
		return nil, nil, ErrStaleState
	}
	r := sv.Receipt(a.RequestID)
	r.PillBalance = report
	payload, err := r.pillBalancePayload()
	if err != nil {
		return nil, nil, err
	}
	report.MAC = sectSealMAC("pill_balance", keys[0], userID, "receipt", payload)
	state := &PillBalanceState{Day: v.Day, Solves: v.Solves, Head: report.MAC}
	state.MAC = sectSealMAC("pill_balance", keys[0], userID, "progress", state.payload())
	sv.PillBalance = state
	return v, events, nil
}
