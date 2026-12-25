package wendao

import (
	"crypto/hmac"
	"fmt"
	"slices"
	"strconv"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

const relicProbeLimit = 3

type RelicDigAction struct {
	RequestID   string `json:"request_id"`
	ExpectedDay string `json:"expected_day"`
	Cell        *int   `json:"cell,omitempty"`
	Target      *int   `json:"target,omitempty"`
}

// 请求和私有快照共用严格字段检查。结构体解码会忽略多余字段、折叠大小写、覆盖重复键，
// 还会把 -0 当成合法的第零格。外层 common.Unmarshal 已校验完整 JSON 和数值类型。
func validRelicFields(obj gjson.Result, fields ...string) bool {
	if !obj.IsObject() {
		return false
	}
	valid := true
	obj.ForEach(func(key, value gjson.Result) bool {
		i := slices.Index(fields, key.Str)
		if i < 0 || value.Type == gjson.Null || value.Raw == "-0" {
			valid = false
			return false
		}
		fields = slices.Delete(fields, i, i+1)
		return true
	})
	return valid
}

func (a *RelicDigAction) UnmarshalJSON(data []byte) error {
	type stored RelicDigAction
	var step stored
	if !utf8.Valid(data) || common.Unmarshal(data, &step) != nil ||
		!validRelicFields(gjson.ParseBytes(data), "request_id", "expected_day", "cell", "target") {
		return ErrStaleState
	}
	*a = RelicDigAction(step)
	return nil
}

func (a RelicDigAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) || (a.Cell == nil) == (a.Target == nil) {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	if a.Cell != nil {
		return *a.Cell >= 0 && *a.Cell < 9
	}
	return *a.Target >= 0 && *a.Target < 9
}

func (a RelicDigAction) clone() RelicDigAction {
	if a.Cell != nil {
		a.Cell = new(*a.Cell)
	}
	if a.Target != nil {
		a.Target = new(*a.Target)
	}
	return a
}

func (a RelicDigAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string         `json:"kind"`
		Body RelicDigAction `json:"body"`
	}{"relic_dig", a})
}

type RelicDigProbe struct {
	Cell       int    `json:"cell"`
	Type       string `json:"type"`
	DistToCore int    `json:"dist_to_core"`
	AdjTraps   int    `json:"adj_traps"`
}

type RelicDigReward struct {
	Gain    Cost `json:"gain"`
	Essence int  `json:"essence"`
	Capped  bool `json:"capped,omitempty"`
}

// 私有存档与收据只记行动和实收。翻格读数、踩雷数、品阶和全盘均由种子复算。
type RelicDigState struct {
	Day    string           `json:"day"`
	Seed   uint64           `json:"seed"`
	Steps  []RelicDigAction `json:"steps"`
	Reward *RelicDigReward  `json:"reward,omitempty"`
	// 仅主进度持有末步凭证，不能通过删掉结算收据、复制已签名的探查快照来重开。
	Head string `json:"head,omitempty"`
}

// 已完成状态只能从最后一步推导。部分入库时 gain 可能是空对象，essence 也可能
// 恰为零，两者仍须显式存在，不能让缺失字段被解码器补齐后通过校验。
func (s *RelicDigState) UnmarshalJSON(data []byte) error {
	type stored RelicDigState
	var state stored
	if common.Unmarshal(data, &state) != nil {
		return ErrStaleState
	}
	obj := gjson.ParseBytes(data)
	// 字段缺失时只封住本盘，不能因其他玩法写回而把损坏的零值修复成合法终局。
	if !validRelicFields(obj, "day", "seed", "steps", "reward", "head") {
		state.Seed = 0
	}
	if state.Reward != nil {
		reward := obj.Get("reward")
		if !validRelicFields(reward, "gain", "essence", "capped") || !reward.Get("essence").Exists() ||
			!validRelicFields(reward.Get("gain"), "stone", "herb", "ore") {
			state.Seed = 0
		}
	}
	*s = RelicDigState(state)
	return nil
}

type RelicDigView struct {
	Day      string          `json:"day"`
	Probes   []RelicDigProbe `json:"probes"`
	TrapsHit int             `json:"traps_hit"`
	Done     bool            `json:"done"`
	Full     bool            `json:"full,omitempty"`
	Target   *int            `json:"target,omitempty"`
	Board    *[9]string      `json:"board,omitempty"`
	Tier     string          `json:"tier,omitempty"`
	Reward   *RelicDigReward `json:"reward,omitempty"`
}

func relicDigSeed(userID int, day string) uint64 {
	digest := common.GenerateHMAC(fmt.Sprintf("wendao:relic-dig:%d:%s", userID, day))
	seed, _ := strconv.ParseUint(digest[:16], 16, 64)
	return max(seed, 1)
}

type relicBoard [9]string

func relicDigLayout(seed uint64) relicBoard {
	var board relicBoard
	board[seed%9] = "core"
	seed /= 9
	// 核心等概率。禁制集中在十字通道，四角较安全但仍可藏雷。
	// 每次从未占用的格子中按权重无放回抽取，精矿等概率。
	for _, kind := range [...]string{"trap", "trap", "vein", "vein"} {
		var weights [9]uint64
		var total uint64
		for cell, occupied := range board {
			if occupied != "" {
				continue
			}
			weights[cell] = 1
			if kind == "trap" && (cell/3 == 1 || cell%3 == 1) {
				weights[cell] = 12
			}
			total += weights[cell]
		}
		pick := seed % total
		seed /= total
		for cell, weight := range weights {
			if pick < weight {
				board[cell] = kind
				break
			}
			pick -= weight
		}
	}
	for cell, kind := range board {
		if kind == "" {
			board[cell] = "stone"
		}
	}
	return board
}

func (b relicBoard) probe(cell int) RelicDigProbe {
	p := RelicDigProbe{Cell: cell, Type: b[cell]}
	for i, kind := range b {
		dr, dc := i/3-cell/3, i%3-cell%3
		d := max(dr, -dr) + max(dc, -dc)
		if kind == "core" {
			p.DistToCore = d
		}
		if kind == "trap" && d == 1 {
			p.AdjTraps++
		}
	}
	return p
}

func relicDigPayout(kind string, traps int) (string, RelicDigReward) {
	switch {
	case kind == "core" && traps == 0:
		return "supreme", RelicDigReward{Gain: Cost{Stone: 68, Herb: 34, Ore: 20}, Essence: 8}
	case kind == "core" || kind == "vein":
		return "fine", RelicDigReward{Gain: Cost{Stone: 40, Herb: 20, Ore: 12}, Essence: 5}
	default:
		return "plain", RelicDigReward{Gain: Cost{Stone: 20, Herb: 10, Ore: 6}, Essence: 3}
	}
}

func (s *RelicDigState) view() *RelicDigView {
	if s == nil || s.Seed == 0 || len(s.Steps) == 0 || len(s.Steps) > relicProbeLimit+1 {
		return nil
	}
	board := relicDigLayout(s.Seed)
	v := &RelicDigView{Day: s.Day, Probes: []RelicDigProbe{}}
	var seen [9]bool
	for i, step := range s.Steps {
		if !step.Valid() || step.ExpectedDay != s.Day {
			return nil
		}
		for _, prev := range s.Steps[:i] {
			if prev.RequestID == step.RequestID {
				return nil
			}
		}
		if step.Cell != nil {
			cell := *step.Cell
			if seen[cell] || i >= relicProbeLimit {
				return nil
			}
			seen[cell] = true
			p := board.probe(cell)
			v.Probes = append(v.Probes, p)
			if p.Type == "trap" {
				v.TrapsHit++
			}
			continue
		}
		if i != len(s.Steps)-1 || s.Reward == nil {
			return nil
		}
		target, got := *step.Target, *s.Reward
		tier, want := relicDigPayout(board[target], v.TrapsHit)
		if got.Gain.Rep != 0 || got.Gain.Stone < 0 || got.Gain.Stone > want.Gain.Stone ||
			got.Gain.Herb < 0 || got.Gain.Herb > want.Gain.Herb || got.Gain.Ore < 0 || got.Gain.Ore > want.Gain.Ore ||
			got.Essence < 0 || got.Essence > want.Essence || (got.Gain == (Cost{}) && got.Essence == 0) ||
			got.Capped != (got.Gain != want.Gain || got.Essence != want.Essence) {
			return nil
		}
		v.Done, v.Board, v.Target, v.Tier, v.Reward = true, (*[9]string)(&board), &target, tier, &got
	}
	if v.Done != (s.Reward != nil) {
		return nil
	}
	return v
}

// 请求摘要只描述输入。另绑定玩家、时间和当步实收，防止同步改写主进度、快照和事件，
// 也保护次日主进度已被替换的历史战报。空事件与落盘时的 omitempty 保持一致。
func (r *Receipt) relicDigMAC(userID int) (string, error) {
	data, err := common.Marshal(struct {
		UserID int            `json:"user_id"`
		At     int64          `json:"at"`
		State  *RelicDigState `json:"state"`
		Events []Ev           `json:"events,omitempty"`
	}{userID, r.At, r.RelicDig, r.RelicDigEvents})
	if err != nil {
		return "", err
	}
	return common.GenerateHMAC("wendao:relic-dig:receipt:" + string(data)), nil
}

func (r *Receipt) relicDigHead() string {
	return common.GenerateHMAC("wendao:relic-dig:head:" + r.RelicDigMAC)
}

func (r *Receipt) relicDigView(userID int) *RelicDigView {
	s := r.RelicDig
	v := s.view()
	if v == nil || s.Head != "" || time.Unix(r.At, 0).UTC().Format(time.DateOnly) != s.Day {
		return nil
	}
	last := s.Steps[len(s.Steps)-1]
	sum, err := last.sum()
	if err != nil || r.Id != last.RequestID || r.Sum != sum {
		return nil
	}
	mac, err := r.relicDigMAC(userID)
	if err != nil || !hmac.Equal([]byte(r.RelicDigMAC), []byte(mac)) {
		return nil
	}
	events := r.RelicDigEvents
	if v.Done {
		var preview Sect
		gains := preview.gain(v.Reward.Gain)
		if v.Reward.Essence > 0 {
			gains = append(gains, Ev{K: "hero_essence", N: v.Reward.Essence})
		}
		n := len(events) - len(gains)
		if n < 0 || !slices.Equal(events[n:], gains) {
			return nil
		}
		events = events[:n]
	}
	if !validHeroSettlement(events) {
		return nil
	}
	return v
}

func sameRelicStep(a, b RelicDigAction) bool {
	return a.RequestID == b.RequestID && a.ExpectedDay == b.ExpectedDay &&
		((a.Cell != nil && b.Cell != nil && *a.Cell == *b.Cell) ||
			(a.Target != nil && b.Target != nil && *a.Target == *b.Target))
}

// 当天每步必须恰好有一张真实前缀收据。即使删掉主进度或伪造结算标志也不能重开或揭盘。
func (sv *Save) RelicDigView(userID int, now int64) *RelicDigView {
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil
	}
	res := sv.Sect.Res
	if res.Stone < 0 || res.Herb < 0 || res.Ore < 0 || res.Rep < 0 || sv.Hero.Essence < 0 {
		return nil
	}
	s := sv.RelicDig
	var last string
	if s != nil {
		last = s.Day
		if last == "" {
			return nil
		}
	}
	day := sv.elementBoardDay(userID, now, last)
	if day == "" {
		return nil
	}
	v := &RelicDigView{Day: day, Probes: []RelicDigProbe{}}
	var confirmed [relicProbeLimit + 1]bool
	if last == day {
		v = s.view()
		if v == nil {
			return nil
		}
	}
	for index, list := range [][]Receipt{sv.Receipts, sv.RelicDigArchive} {
		for i := range list {
			r := &list[i]
			snap := r.RelicDig
			if index == 0 && snap == nil && len(r.RelicDigEvents) == 0 && r.RelicDigMAC == "" {
				continue
			}
			// 先核对归档日和时间戳，不能把未来盘伪装成过期收据交给判重逻辑清除。
			if snap == nil || r.At < 0 || r.At > now || snap.Day != time.Unix(r.At, 0).UTC().Format(time.DateOnly) {
				return nil
			}
			if snap.Day != day {
				continue
			}
			if last != day || snap.Seed != s.Seed || r.relicDigView(userID) == nil {
				return nil
			}
			n := len(snap.Steps)
			if n > len(s.Steps) || confirmed[n-1] || !slices.EqualFunc(snap.Steps, s.Steps[:n], sameRelicStep) ||
				(snap.Reward != nil && (s.Reward == nil || *snap.Reward != *s.Reward)) {
				return nil
			}
			if n == len(s.Steps) && !hmac.Equal([]byte(s.Head), []byte(r.relicDigHead())) {
				return nil
			}
			confirmed[n-1] = true
		}
	}
	if last == day && slices.Contains(confirmed[:len(s.Steps)], false) {
		return nil
	}
	v.Full = !v.Done && sv.elementRewardsFull()
	return v
}

// ApplyRelicDig 在存档锁内执行。先判重再切日，失败时由 UpdateSave 丢弃本次改动。
func (sv *Save) ApplyRelicDig(a RelicDigAction, userID int, now int64, day string) error {
	if userID <= 0 || !a.Valid() {
		return ErrAction
	}
	if sv == nil || sv.Sect == nil || sv.Hero == nil {
		return ErrUnavailable
	}
	sum, err := a.sum()
	if err != nil {
		return err
	}
	v := sv.RelicDigView(userID, now)
	if v == nil {
		return ErrStaleState
	}
	if err := sv.pruneAndCheckReceipt(a.RequestID, sum, now); err != nil {
		return err
	}
	if v.Day != a.ExpectedDay || v.Done || sv.Hero.Day > day || sv.dailyAheadOf(day) {
		return ErrStaleState
	}
	// 每档都给相同四类资源，任一项有余量即可。探查和启宝在看目标格之前共用此判断。
	if v.Full {
		return ErrItemLimit
	}
	if sv.Hero.Battle != nil {
		return ErrUnavailable
	}
	if a.Cell != nil {
		if len(v.Probes) >= relicProbeLimit {
			return ErrStaleState
		}
		for _, p := range v.Probes {
			if p.Cell == *a.Cell {
				return ErrStaleState
			}
		}
	}
	events, err := sv.HeroApply(HeroAction{Type: "sync"}, now, day, 0)
	if err != nil {
		return err
	}
	if sv.RelicDig == nil || sv.RelicDig.Day != v.Day {
		sv.RelicDig = &RelicDigState{Day: v.Day, Seed: relicDigSeed(userID, v.Day)}
	}
	s := sv.RelicDig
	if a.Target != nil {
		_, want := relicDigPayout(relicDigLayout(s.Seed)[*a.Target], v.TrapsHit)
		actual := want
		actual.Gain = want.Gain.cappedByStock(sv.Sect.Res)
		actual.Essence = stockGain(sv.Hero.Essence, want.Essence)
		actual.Capped = actual != want
		events = append(events, sv.Sect.gain(actual.Gain)...)
		if actual.Essence > 0 {
			sv.Hero.Essence += actual.Essence
			events = append(events, Ev{K: "hero_essence", N: actual.Essence})
		}
		s.Reward = &actual
	}
	s.Steps = append(s.Steps, a.clone())
	snapshot := *s
	snapshot.Head = ""
	snapshot.Steps = make([]RelicDigAction, len(s.Steps))
	for i, step := range s.Steps {
		snapshot.Steps[i] = step.clone()
	}
	if s.Reward != nil {
		reward := *s.Reward
		snapshot.Reward = &reward
	}
	r := Receipt{Id: a.RequestID, Sum: sum, At: now, RelicDig: &snapshot, RelicDigEvents: events}
	r.RelicDigMAC, err = r.relicDigMAC(userID)
	if err != nil {
		return err
	}
	s.Head = r.relicDigHead()
	sv.recordReceipt(r)
	return nil
}

// RelicDigReceipt 仅从原步骤快照生成响应。重放探查绝不附带当前主角或终局。
func (sv *Save) RelicDigReceipt(a RelicDigAction, userID int, now int64) (*RelicDigView, []Ev) {
	current := sv.RelicDigView(userID, now)
	if !a.Valid() || current == nil || sv.RelicDig == nil || sv.RelicDig.Day < a.ExpectedDay {
		return nil, nil
	}
	r := sv.Receipt(a.RequestID)
	if r == nil {
		r = sv.archivedReceipt(a.RequestID)
	}
	if r == nil || r.At > now || r.At/86400 < now/86400-1 || r.RelicDig == nil {
		return nil, nil
	}
	v := r.relicDigView(userID)
	steps := r.RelicDig.Steps
	if v == nil || !sameRelicStep(steps[len(steps)-1], a) {
		return nil, nil
	}
	// 今日盘的所有前缀已经在 RelicDigView 中核实。昨日主进度可能已被替换，
	// 必须逐一比对原始探查收据，不能让一张损坏的旧快照凭空多翻几格。
	if current.Day != a.ExpectedDay {
		for i, step := range steps[:len(steps)-1] {
			prev := sv.Receipt(step.RequestID)
			if prev == nil {
				prev = sv.archivedReceipt(step.RequestID)
			}
			if prev == nil || prev.At > r.At || prev.relicDigView(userID) == nil ||
				prev.RelicDig.Seed != r.RelicDig.Seed ||
				!slices.EqualFunc(prev.RelicDig.Steps, steps[:i+1], sameRelicStep) {
				return nil, nil
			}
		}
	}
	return v, append([]Ev{}, r.RelicDigEvents...)
}
