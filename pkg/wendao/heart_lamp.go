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
	"math/bits"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

const (
	heartLampDomain = "wendao:heart-lamp:v1:"
	lampFull        = 0x1ff
	lampProbeLimit  = 3
	lampTapLimit    = 15
)

// 每行由低到高三位。九个十字是 GF(2) 上的一组基，按两次同一灯相消。
var lampCross = [...]int{
	0b000_001_011, 0b000_010_111, 0b000_100_110,
	0b001_011_001, 0b010_111_010, 0b100_110_100,
	0b011_001_000, 0b111_010_000, 0b110_100_000,
}

func tapLamps(mask int, taps []int) int {
	for _, i := range taps {
		mask ^= lampCross[i]
	}
	return mask
}

func heartLampMAC(userID int, domain, payload string) string {
	key := common.CryptoSecret
	if key == "" {
		key = common.SessionSecret
	}
	return common.GenerateHMACWithKey([]byte(key), fmt.Sprintf("%s%s:%d:%s", heartLampDomain, domain, userID, payload))
}

type lampPuzzle struct {
	initialMask int
	optMask     int
	order       [9]int
}

// 无放回抽取 3..5 个不同灯位，从全亮逆推初盘。抽取次序也固定了照影次序，
// 不按格号揭示，避免从第一盏反推出哪些格子必不在解中。
func dailyHeartLamp(userID int, day string) lampPuzzle {
	seed, _ := hex.DecodeString(heartLampMAC(userID, "board", day))
	p := lampPuzzle{initialMask: lampFull, order: [9]int{0, 1, 2, 3, 4, 5, 6, 7, 8}}
	for i := range 3 + int(seed[0]%3) {
		j := i + int(seed[i+1])%(len(p.order)-i)
		p.order[i], p.order[j] = p.order[j], p.order[i]
		p.optMask |= 1 << p.order[i]
		p.initialMask ^= lampCross[p.order[i]]
	}
	return p
}

// 只有照影请求可以省略 taps。空数组、显式 null 均不能降格为照影。
type HeartLampAction struct {
	RequestID   string `json:"request_id"`
	ExpectedDay string `json:"expected_day"`
	Taps        []int  `json:"taps,omitempty"`
}

func (a HeartLampAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) || (a.Taps != nil && len(a.Taps) == 0) || len(a.Taps) > lampTapLimit {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	for _, i := range a.Taps {
		if i < 0 || i >= len(lampCross) {
			return false
		}
	}
	return true
}

func (a *HeartLampAction) UnmarshalJSON(data []byte) error {
	var raw struct {
		RequestID   string `json:"request_id"`
		ExpectedDay string `json:"expected_day"`
		Taps        []*int `json:"taps"`
	}
	obj := gjson.ParseBytes(data)
	if !utf8.Valid(data) || !validRelicFields(obj, "request_id", "expected_day", "taps") ||
		common.Unmarshal(data, &raw) != nil || len(raw.Taps) > lampTapLimit {
		return ErrStaleState
	}
	step := HeartLampAction{RequestID: raw.RequestID, ExpectedDay: raw.ExpectedDay}
	if raw.Taps != nil {
		step.Taps = make([]int, len(raw.Taps))
		tokens := obj.Get("taps").Array()
		if len(tokens) != len(raw.Taps) {
			return ErrStaleState
		}
		for i, tap := range raw.Taps {
			if tap == nil || len(tokens[i].Raw) != 1 { // -0 不能冒充第零格
				return ErrStaleState
			}
			step.Taps[i] = *tap
		}
	}
	if !step.Valid() {
		return ErrStaleState
	}
	*a = step
	return nil
}

func (a HeartLampAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string          `json:"kind"`
		Body HeartLampAction `json:"body"`
	}{"heart_lamp", a})
}

type HeartLampReward struct {
	Stone int     `json:"stone"`
	Herb  int     `json:"herb"`
	Exp   float64 `json:"exp"`
}

func lampPayout(steps, par, probes int) (string, HeartLampReward) {
	switch {
	case steps == par && probes == 0:
		return "supreme", HeartLampReward{Stone: 36, Herb: 18, Exp: 36}
	case steps <= par+2 && probes <= 1:
		return "refined", HeartLampReward{Stone: 24, Herb: 12, Exp: 24}
	default:
		return "steady", HeartLampReward{Stone: 12, Herb: 6, Exp: 12}
	}
}

type HeartLampState struct {
	Day    string `json:"day"`
	Solves int    `json:"solves"`
	Head   string `json:"head"`
	MAC    string `json:"mac"`
}

// 每张收据绑定窗口内前一步签名，跨日后也能识别被截断的昨日战报。
type HeartLampReport struct {
	Action     HeartLampAction  `json:"action"`
	ProbesUsed int              `json:"probes_used"`
	Solves     int              `json:"solves"`
	Previous   string           `json:"previous,omitempty"`
	Reward     *HeartLampReward `json:"reward,omitempty"`
}

type HeartLampMarks struct {
	Solves     int               `json:"solves"`
	Milestones [3]ArrayMilestone `json:"milestones"`
}

type HeartLampView struct {
	HeartLampMarks
	Day         string           `json:"day"`
	InitialMask int              `json:"initial_mask"`
	Par         int              `json:"par"`
	Done        bool             `json:"done"`
	Full        bool             `json:"full,omitempty"`
	ProbesUsed  int              `json:"probes_used"`
	Hints       []int            `json:"hints,omitempty"`
	Steps       int              `json:"steps,omitempty"`
	Tier        string           `json:"tier,omitempty"`
	Reward      *HeartLampReward `json:"reward,omitempty"`
}

func (p lampPuzzle) view(day string, solves int) *HeartLampView {
	v := &HeartLampView{Day: day, InitialMask: p.initialMask, Par: bits.OnesCount(uint(p.optMask))}
	v.Solves = solves
	for i, at := range [...]int{1, 5, 15} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: solves >= at}
	}
	return v
}

func (s HeartLampState) mac(userID int) string {
	return heartLampMAC(userID, "progress", fmt.Sprintf("%s:%d:%s", s.Day, s.Solves, s.Head))
}

func (r Receipt) heartLampMAC(userID int) (string, error) {
	r.HeartLampMAC = ""
	data, err := common.Marshal(r)
	if err != nil {
		return "", err
	}
	return heartLampMAC(userID, "receipt", string(data)), nil
}

// 原始信封在写回前检查。结构体反序列化会合并重复键、大小写别名，
// 也会把省略的字段与显式零值混为一谈。
func (sv *Save) validHeartLampEnvelope(data string) bool {
	seen := make(map[string]bool)
	valid := true
	gjson.Parse(data).ForEach(func(key, value gjson.Result) bool {
		for _, name := range []string{"heart_lamp", "heart_lamp_archive", "receipts"} {
			if !strings.EqualFold(key.Str, name) {
				continue
			}
			if key.Str != name || seen[name] {
				valid = false
				return false
			}
			seen[name] = true
			switch name {
			case "heart_lamp":
				valid = validRelicFields(value, "day", "solves", "head", "mac") && value.Get("solves").Exists()
			case "heart_lamp_archive":
				valid = value.IsArray() && validLampReceipts(value, sv.HeartLampArchive, true)
			case "receipts":
				if value.Type == gjson.Null {
					valid = sv.HeartLamp == nil && sv.HeartLampArchive == nil
					return valid
				}
				valid = validLampReceipts(value, sv.Receipts, false)
			}
			break
		}
		return valid
	})
	return valid
}

func validLampReceipts(raw gjson.Result, list []Receipt, archive bool) bool {
	items := raw.Array()
	if len(items) != len(list) {
		return false
	}
	for i, item := range items {
		r := &list[i]
		if !archive && !r.hasHeartLamp() {
			found := false
			item.ForEach(func(key, _ gjson.Result) bool {
				found = strings.EqualFold(key.Str, "heart_lamp") || strings.EqualFold(key.Str, "heart_lamp_events") || strings.EqualFold(key.Str, "heart_lamp_mac")
				return !found
			})
			if found {
				return false
			}
			continue
		}
		report := item.Get("heart_lamp")
		if r.HeartLamp == nil || !validRelicFields(item, "id", "sum", "at", "heart_lamp", "heart_lamp_events", "heart_lamp_mac") ||
			!item.Get("at").Exists() || !validRelicFields(report, "action", "solves", "probes_used", "previous", "reward") ||
			!report.Get("solves").Exists() || !report.Get("probes_used").Exists() ||
			report.Get("previous").Exists() != (r.HeartLamp.Previous != "") {
			return false
		}
		if reward := report.Get("reward"); reward.Exists() && (!validRelicFields(reward, "stone", "herb", "exp") || !reward.Get("exp").Exists()) {
			return false
		}
		events := item.Get("heart_lamp_events")
		if events.Exists() != (len(r.HeartLampEvents) > 0) {
			return false
		}
		items := events.Array()
		if len(items) != len(r.HeartLampEvents) {
			return false
		}
		for j, event := range items {
			ev := r.HeartLampEvents[j]
			if !validRelicFields(event, "k", "s", "n", "exp") || event.Get("n").Exists() != (ev.N != 0) ||
				event.Get("s").Exists() != (ev.S != "") || event.Get("exp").Exists() != (ev.Exp != 0) {
				return false
			}
		}
	}
	return true
}

func (r *Receipt) hasHeartLamp() bool {
	return r.HeartLamp != nil || r.HeartLampEvents != nil || r.HeartLampMAC != ""
}

// 只从已签名的原始请求重算评阶、奖品和事件。公开战报不返回手顺或最优解。
func (r *Receipt) heartLampView(userID int) *HeartLampView {
	report := r.HeartLamp
	if report == nil || report.Solves < 0 || report.ProbesUsed < 0 || report.ProbesUsed > lampProbeLimit {
		return nil
	}
	a := report.Action
	if !a.Valid() || r.Id != a.RequestID || time.Unix(r.At, 0).UTC().Format(time.DateOnly) != a.ExpectedDay {
		return nil
	}
	sum, err := a.sum()
	if err != nil || r.Sum != sum {
		return nil
	}
	mac, err := r.heartLampMAC(userID)
	if err != nil || !hmac.Equal([]byte(mac), []byte(r.HeartLampMAC)) {
		return nil
	}
	p := dailyHeartLamp(userID, a.ExpectedDay)
	v := p.view(a.ExpectedDay, report.Solves)
	v.ProbesUsed = report.ProbesUsed
	events := r.HeartLampEvents
	if a.Taps == nil {
		if v.ProbesUsed == 0 || report.Reward != nil || !validHeroSettlement(events) {
			return nil
		}
		v.Hints = slices.Clone(p.order[:v.ProbesUsed])
		return v
	}
	if report.Reward == nil || report.Solves < 1 || tapLamps(v.InitialMask, a.Taps) != lampFull {
		return nil
	}
	tier, want := lampPayout(len(a.Taps), v.Par, v.ProbesUsed)
	got := *report.Reward
	if got.Stone != want.Stone || got.Herb != want.Herb || !(got.Exp >= 0 && got.Exp <= want.Exp) {
		return nil
	}
	gains := []Ev{{K: "res", S: "stone", N: got.Stone}, {K: "res", S: "herb", N: got.Herb}}
	if got.Exp > 0 {
		gains = append(gains, Ev{K: "hero_exp", N: int(got.Exp), Exp: got.Exp})
	}
	n := len(events) - len(gains)
	if n < 0 || !slices.Equal(events[n:], gains) || !validHeroSettlement(events[:n]) {
		return nil
	}
	v.Done, v.Steps, v.Tier, v.Reward = true, len(a.Taps), tier, &got
	return v
}

// 先验签再清理收据。Admit 按先进先出迁移，故先读归档、再读通用窗口。
func (sv *Save) HeartLampView(userID int, now int64) *HeartLampView {
	if sv == nil || sv.Hero == nil || sv.Sect == nil || (common.CryptoSecret == "" && common.SessionSecret == "") {
		return nil
	}
	h, res := sv.Hero, sv.Sect.Res
	if res.Stone < 0 || res.Herb < 0 || res.Ore < 0 || res.Rep < 0 ||
		h.Realm < 0 || h.Realm > MaxRealm || h.Layer < 1 || h.Layer > MaxLayer || !(h.Exp >= 0 && h.Exp <= ExpNeed(h.Realm, h.Layer)) {
		return nil
	}
	s := sv.HeartLamp
	last, solves := "", 0
	if s != nil {
		last, solves = s.Day, s.Solves
		if last == "" || solves < 0 || s.Head == "" || !hmac.Equal([]byte(s.MAC), []byte(s.mac(userID))) {
			return nil
		}
	}
	day := sv.elementBoardDay(userID, now, last)
	if day == "" {
		return nil
	}
	var previous *Receipt
	var latest *HeartLampView
	seen := make(map[string]bool)
	for index, list := range [][]Receipt{sv.HeartLampArchive, sv.Receipts} {
		for i := range list {
			r := &list[i]
			if index == 1 && !r.hasHeartLamp() {
				continue
			}
			if s == nil || seen[r.Id] || r.At < sv.Sect.Created || r.At < 0 || r.At > now {
				return nil
			}
			v := r.heartLampView(userID)
			if v == nil || v.Day > last || v.Solves > solves {
				return nil
			}
			seen[r.Id] = true
			probes := 0
			if previous == nil {
				// 昨日第一步的前驱可能已经过期，今日第一步的前驱仍应在窗口内。
				if v.Day == day && r.HeartLamp.Previous != "" {
					return nil
				}
			} else {
				if r.At < previous.At || r.At/86400 > previous.At/86400+1 ||
					!hmac.Equal([]byte(r.HeartLamp.Previous), []byte(previous.HeartLampMAC)) {
					return nil
				}
				if v.Day == latest.Day {
					if latest.Done {
						return nil
					}
					probes = latest.ProbesUsed
				}
				expected := latest.Solves
				if v.Done {
					expected++
				}
				if v.Solves != expected {
					return nil
				}
			}
			if !v.Done {
				probes++
			}
			if probes != v.ProbesUsed {
				return nil
			}
			previous, latest = r, v
		}
	}
	// 请求号在通用窗口和所有每日归档中共享。同号的其他收据会遮住原始回执，
	// 不能让重放结果取决于窗口淘汰或归档查找顺序。
	for i := range sv.Receipts {
		r := &sv.Receipts[i]
		if seen[r.Id] && !r.hasHeartLamp() {
			return nil
		}
	}
	for _, archive := range sv.dailyReceiptArchives() {
		if archive == &sv.HeartLampArchive {
			continue
		}
		for i := range *archive {
			r := &(*archive)[i]
			if seen[r.Id] || r.hasHeartLamp() {
				return nil
			}
		}
	}
	if latest != nil && (latest.Day != last || latest.Solves != solves ||
		!hmac.Equal([]byte(previous.HeartLampMAC), []byte(s.Head))) {
		return nil
	}
	yesterday := time.Unix(now-86400, 0).UTC().Format(time.DateOnly)
	if last >= yesterday && latest == nil {
		return nil
	}
	if last != day {
		latest = dailyHeartLamp(userID, day).view(day, solves)
	}
	_, top := lampPayout(latest.Par, latest.Par, 0)
	cost := Cost{Stone: top.Stone, Herb: top.Herb}
	latest.Full = !latest.Done && cost.cappedByStock(res) != cost
	return latest
}

func (sv *Save) HeartLampViewForDay(userID int, now int64, gameDay string) *HeartLampView {
	if sv == nil || sv.Hero == nil || sv.Hero.Day > gameDay || sv.dailyAheadOf(gameDay) {
		return nil
	}
	week, _ := WeekOf(gameDay)
	if week == "" || sv.Hero.Tower.aheadOf(week) || (sv.Hero.Weekly != nil && sv.Hero.Weekly.Week > week) {
		return nil
	}
	return sv.HeartLampView(userID, now)
}

// 在同一存档锁内验题、占号、入账。重发只读原步骤，过日或已结算后不再透露照影灯位。
func (sv *Save) ApplyHeartLamp(a HeartLampAction, userID int, now int64, gameDay string) (*HeartLampView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if sv == nil || sv.Sect == nil || sv.Hero == nil {
		return nil, nil, ErrUnavailable
	}
	v := sv.HeartLampViewForDay(userID, now, gameDay)
	if v == nil {
		return nil, nil, ErrStaleState
	}
	sum, err := a.sum()
	if err != nil {
		return nil, nil, err
	}
	r := sv.Receipt(a.RequestID)
	if r == nil {
		r = sv.archivedReceipt(a.RequestID)
	}
	if r != nil && r.HeartLamp != nil && r.At/86400 >= now/86400-1 {
		if r.Sum != sum || r.HeartLamp.Action.ExpectedDay != a.ExpectedDay || !slices.Equal(a.Taps, r.HeartLamp.Action.Taps) {
			return nil, nil, ErrRequestReused
		}
		replay := r.heartLampView(userID)
		if replay == nil {
			return nil, nil, ErrStaleState
		}
		if !replay.Done {
			if v.Done || replay.Day != v.Day {
				replay.Hints = nil
			} else {
				replay.Hints = replay.Hints[replay.ProbesUsed-1:]
			}
		}
		return replay, slices.Clone(r.HeartLampEvents), ErrReplayed
	}
	if v.Day != a.ExpectedDay || v.Done {
		return nil, nil, ErrStaleState
	}
	// 满包时两种新动作一律在试算、清理旧窗口和占用编号前拒绝。
	if v.Full {
		return nil, nil, ErrItemLimit
	}
	if sv.Hero.Battle != nil || (sv.Duels != nil && sv.Duels.Active != nil) {
		return nil, nil, ErrUnavailable
	}
	if a.Taps == nil {
		if v.ProbesUsed >= lampProbeLimit {
			return nil, nil, ErrStaleState
		}
	} else if tapLamps(v.InitialMask, a.Taps) != lampFull {
		return nil, nil, ErrAction
	}
	if err := sv.Admit(a.RequestID, sum, now); err != nil {
		if err == ErrReplayed { // 其他玩法没有可返回的心灯收据。
			return nil, nil, ErrStaleState
		}
		return nil, nil, err
	}
	events, err := sv.HeroApply(HeroAction{Type: "sync"}, now, gameDay, 0)
	if err != nil {
		return nil, nil, err
	}
	a.Taps = slices.Clone(a.Taps)
	report := &HeartLampReport{Action: a, Solves: v.Solves, ProbesUsed: v.ProbesUsed}
	if sv.HeartLamp != nil && sv.HeartLamp.Day >= time.Unix(now-86400, 0).UTC().Format(time.DateOnly) {
		report.Previous = sv.HeartLamp.Head
	}
	if a.Taps == nil {
		report.ProbesUsed++
	} else {
		_, reward := lampPayout(len(a.Taps), v.Par, v.ProbesUsed)
		reward.Exp = min(reward.Exp, sv.Hero.expCapacity())
		events = append(events, sv.Hero.addExp(reward.Exp)...)
		events = append(events, sv.Sect.gain(Cost{Stone: reward.Stone, Herb: reward.Herb})...)
		if reward.Exp > 0 {
			events = append(events, Ev{K: "hero_exp", N: int(reward.Exp), Exp: reward.Exp})
		}
		report.Reward = &reward
		report.Solves++
	}
	r = sv.Receipt(a.RequestID)
	r.HeartLamp, r.HeartLampEvents = report, slices.Clone(events)
	r.HeartLampMAC, err = r.heartLampMAC(userID)
	if err != nil {
		return nil, nil, err
	}
	result := r.heartLampView(userID)
	if result == nil {
		return nil, nil, ErrStaleState
	}
	if !result.Done {
		result.Hints = result.Hints[result.ProbesUsed-1:]
	}
	s := &HeartLampState{Day: v.Day, Solves: report.Solves, Head: r.HeartLampMAC}
	s.MAC = s.mac(userID)
	sv.HeartLamp = s
	return result, events, nil
}
