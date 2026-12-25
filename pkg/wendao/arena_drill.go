package wendao

import (
	"bytes"
	"fmt"
	"slices"
	"strconv"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const arenaProbeLimit = 2

type ArenaDrillCombo [3]int

// 固定长度数组的默认解码会截断、补零，也会把 null 和 -0 当作破军剑。
func (c *ArenaDrillCombo) UnmarshalJSON(data []byte) error {
	var values []*int
	if bytes.IndexByte(data, '-') >= 0 || common.Unmarshal(data, &values) != nil || len(values) != len(c) {
		return ErrStaleState
	}
	for i, v := range values {
		if v == nil {
			return ErrStaleState
		}
		c[i] = *v
	}
	if !c.valid() {
		return ErrStaleState
	}
	return nil
}

func (c ArenaDrillCombo) valid() bool {
	var seen [4]bool
	for _, v := range c {
		if v < 0 || v >= len(seen) || seen[v] {
			return false
		}
		seen[v] = true
	}
	return true
}

type ArenaDrillAction struct {
	ExpectedDay string          `json:"expected_day"`
	RequestID   string          `json:"request_id"`
	Combo       ArenaDrillCombo `json:"combo"`
	Settle      bool            `json:"-"` // 仅由路由指定
}

func (a ArenaDrillAction) Valid() bool {
	_, err := time.Parse(time.DateOnly, a.ExpectedDay)
	return err == nil && validTemperID(a.RequestID) && a.Combo.valid()
}

func (a ArenaDrillAction) sum() (string, error) {
	kind := "arena_drill_probe"
	if a.Settle {
		kind = "arena_drill_settle"
	}
	a.RequestID = ""
	return RequestSum(struct {
		Kind string           `json:"kind"`
		Body ArenaDrillAction `json:"body"`
	}{kind, a})
}

type ArenaDrillProbe struct {
	Combo     ArenaDrillCombo `json:"combo"`
	Exact     int             `json:"exact"`
	Misplaced int             `json:"misplaced"`
}

type ArenaDrillReward struct {
	Stone   int     `json:"stone"`
	Essence int     `json:"essence"`
	Exp     float64 `json:"exp"`
}

// 到达瓶颈时实收修为可以为零，但结算必须明确记录这个零值。
func (r *ArenaDrillReward) UnmarshalJSON(data []byte) error {
	type stored ArenaDrillReward
	reward := stored{Exp: -1}
	if common.Unmarshal(data, &reward) != nil || reward.Exp < 0 {
		return ErrStaleState
	}
	*r = ArenaDrillReward(reward)
	return nil
}

type arenaDrillMove struct {
	RequestID string          `json:"request_id"`
	Combo     ArenaDrillCombo `json:"combo"`
}

// 存档和逐步收据仅保存玩家出招。末步是试招还是结算由摘要和实收共同确认。
type ArenaDrillState struct {
	Day    string            `json:"day"`
	Seed   uint64            `json:"seed"`
	Moves  []arenaDrillMove  `json:"moves"`
	Reward *ArenaDrillReward `json:"reward,omitempty"`
}

type ArenaDrillView struct {
	Day      string            `json:"day"`
	Probes   []ArenaDrillProbe `json:"probes"`
	Done     bool              `json:"done"`
	Full     bool              `json:"full,omitempty"`
	Final    *ArenaDrillProbe  `json:"final,omitempty"`
	Enemy    *ArenaDrillCombo  `json:"enemy,omitempty"`
	Counters *ArenaDrillCombo  `json:"counters,omitempty"`
	Grade    string            `json:"grade,omitempty"`
	Reward   *ArenaDrillReward `json:"reward,omitempty"`
}

func arenaDrillSeed(userID int, day string) uint64 {
	digest := common.GenerateHMAC(fmt.Sprintf("wendao:arena-drill:%d:%s", userID, day))
	seed, _ := strconv.ParseUint(digest[:16], 16, 64)
	return max(seed, 1)
}

// 依次在余下的 4、3、2 势中选一势，24 个余数与 24 种三连一一对应。
func arenaDrillEnemy(seed uint64) ArenaDrillCombo {
	pool := [4]int{0, 1, 2, 3}
	var enemy ArenaDrillCombo
	for i := range enemy {
		n := uint64(len(pool) - i)
		j := i + int(seed%n)
		pool[i], pool[j] = pool[j], pool[i]
		enemy[i] = pool[i]
		seed /= n
	}
	return enemy
}

func counterOf(enemy int) int {
	return [...]int{1, 3, 0, 2}[enemy]
}

func (enemy ArenaDrillCombo) counters() ArenaDrillCombo {
	return ArenaDrillCombo{counterOf(enemy[0]), counterOf(enemy[1]), counterOf(enemy[2])}
}

func (combo ArenaDrillCombo) probe(answer ArenaDrillCombo) ArenaDrillProbe {
	p := ArenaDrillProbe{Combo: combo}
	for i, move := range combo {
		if move == answer[i] {
			p.Exact++
		} else if slices.Contains(answer[:], move) {
			p.Misplaced++
		}
	}
	return p
}

func arenaDrillPayout(exact int) (string, ArenaDrillReward) {
	switch exact {
	case 3:
		return "perfect", ArenaDrillReward{Stone: 68, Essence: 9, Exp: 50}
	case 2:
		return "break", ArenaDrillReward{Stone: 44, Essence: 5, Exp: 30}
	default:
		return "practice", ArenaDrillReward{Stone: 20, Essence: 2, Exp: 10}
	}
}

// 试招即使全中也没有终局。所有提示均从出招重算，不读取存档中的答案或命中数。
func (s *ArenaDrillState) view() *ArenaDrillView {
	n := len(s.Moves)
	if s.Seed == 0 || n == 0 || n > arenaProbeLimit+1 {
		return nil
	}
	if s.Reward != nil {
		n--
	}
	if n > arenaProbeLimit {
		return nil
	}
	enemy := arenaDrillEnemy(s.Seed)
	answer := enemy.counters()
	v := &ArenaDrillView{Day: s.Day, Probes: make([]ArenaDrillProbe, n)}
	for i, move := range s.Moves {
		if !move.Combo.valid() || !validTemperID(move.RequestID) {
			return nil
		}
		for _, prev := range s.Moves[:i] {
			if prev.RequestID == move.RequestID || (i < n && prev.Combo == move.Combo) {
				return nil
			}
		}
		p := move.Combo.probe(answer)
		if i < n {
			v.Probes[i] = p
			continue
		}
		grade, want := arenaDrillPayout(p.Exact)
		got := *s.Reward
		if got.Stone != want.Stone || got.Essence != want.Essence || !(got.Exp >= 0 && got.Exp <= want.Exp) {
			return nil
		}
		v.Done, v.Enemy, v.Counters, v.Final, v.Grade, v.Reward = true, &enemy, &answer, &p, grade, &got
	}
	return v
}

// 请求摘要只标识动作。另校验玩家和当步实收，换阵后即使只剩一张收据也能发现快照损坏。
// 不用当前密钥重新推导旧种子，避免轮换密钥改变已经给出的线索。
func (r *Receipt) arenaDrillDigest(userID int) (string, error) {
	return RequestSum(struct {
		UserID int
		At     int64
		State  *ArenaDrillState
		Events []Ev `json:",omitempty"`
	}{userID, r.At, r.ArenaDrill, r.ArenaDrillEvents})
}

func (r *Receipt) validArenaDrillStep(userID int, day string, now int64) bool {
	s := r.ArenaDrill
	if s == nil || s.Day != day || r.At > now || time.Unix(r.At, 0).UTC().Format(time.DateOnly) != day || len(s.Moves) == 0 {
		return false
	}
	last := s.Moves[len(s.Moves)-1]
	a := ArenaDrillAction{ExpectedDay: day, RequestID: r.Id, Combo: last.Combo, Settle: s.Reward != nil}
	sum, err := a.sum()
	if err != nil || r.Id != last.RequestID || sum != r.Sum {
		return false
	}
	digest, err := r.arenaDrillDigest(userID)
	if err != nil || digest != r.ArenaDrillDigest {
		return false
	}
	events := r.ArenaDrillEvents
	if reward := s.Reward; reward != nil {
		gains := []Ev{{K: "res", S: "stone", N: reward.Stone}, {K: "hero_essence", N: reward.Essence}}
		if reward.Exp > 0 {
			gains = append(gains, Ev{K: "hero_exp", N: int(reward.Exp), Exp: reward.Exp})
		}
		offset := len(events) - len(gains)
		if offset < 0 || !slices.Equal(events[offset:], gains) {
			return false
		}
		events = events[:offset]
	}
	return validHeroSettlement(events)
}

// ArenaDrillViewForDay 同时校验服务器本地记账日。演武本身始终按 UTC 换阵。
func (sv *Save) ArenaDrillViewForDay(userID int, now int64, gameDay string) *ArenaDrillView {
	if sv == nil || sv.Hero == nil || sv.Hero.Day > gameDay || sv.dailyAheadOf(gameDay) {
		return nil
	}
	return sv.ArenaDrillView(userID, now)
}

func (sv *Save) ArenaDrillView(userID int, now int64) *ArenaDrillView {
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil
	}
	s := sv.ArenaDrill
	last := ""
	if s != nil {
		last = s.Day
		if last == "" {
			return nil
		}
	}
	day := sv.elementBoardDay(userID, now, last)
	res, h := sv.Sect.Res, sv.Hero
	if day == "" || res.Stone < 0 || res.Ore < 0 || res.Herb < 0 || res.Rep < 0 || h.Essence < 0 ||
		h.Layer < 1 || h.Layer > MaxLayer || h.Realm < 0 || h.Realm > MaxRealm || !(h.Exp >= 0 && h.Exp <= ExpNeed(h.Realm, h.Layer)) {
		return nil
	}
	v := sv.arenaDrillHistory(userID, day, now, "")
	if v == nil {
		return nil
	}
	// 统一预留最高档库存。修为遇瓶颈只截到实收，不改变判定结果。
	_, top := arenaDrillPayout(3)
	v.Full = !v.Done && (stockGain(res.Stone, top.Stone) < top.Stone || stockGain(h.Essence, top.Essence) < top.Essence)
	return v
}

// 每一步必须恰有一张真实前缀收据。今日必须有对应存档，昨日若已换阵，以末步收据
// 还原整局并交叉核对，防止损坏的历史快照在重放时给出另一组招式。
func (sv *Save) arenaDrillHistory(userID int, day string, now int64, replayID string) *ArenaDrillView {
	today := time.Unix(now, 0).UTC().Format(time.DateOnly)
	var steps [arenaProbeLimit + 1]*Receipt
	var latest *ArenaDrillState
	for archive, list := range [][]Receipt{sv.Receipts, sv.ArenaDrillArchive} {
		for i := range list {
			r := &list[i]
			step := r.ArenaDrill
			if archive == 0 && step == nil && len(r.ArenaDrillEvents) == 0 && r.ArenaDrillDigest == "" {
				continue
			}
			// 跨日过滤之前拦截未来收据，否则时钟回拨会开放第二次结算。
			if r.At > now || (step != nil && step.Day > today) {
				return nil
			}
			if (step == nil || step.Day != day) && time.Unix(r.At, 0).UTC().Format(time.DateOnly) != day {
				continue
			}
			if step == nil || r.At < sv.Sect.Created {
				return nil
			}
			n := len(step.Moves)
			if n == 0 || n > len(steps) || steps[n-1] != nil || !r.validArenaDrillStep(userID, day, now) {
				return nil
			}
			steps[n-1] = r
			if latest == nil || n > len(latest.Moves) {
				latest = step
			}
		}
	}
	s := sv.ArenaDrill
	if s == nil || s.Day < day {
		if latest != nil || replayID != "" {
			return nil
		}
		return &ArenaDrillView{Day: day, Probes: []ArenaDrillProbe{}}
	}
	if latest == nil {
		return nil
	}
	if s.Day > day {
		s = latest
	}
	v := s.view()
	if v == nil || len(s.Moves) != len(latest.Moves) {
		return nil
	}
	var replay *ArenaDrillState
	for i, receipt := range steps[:len(s.Moves)] {
		if receipt == nil || (i > 0 && steps[i-1].At > receipt.At) {
			return nil
		}
		for _, list := range [][]Receipt{sv.Receipts, sv.ArenaDrillArchive} {
			for j := range list {
				if list[j].Id == receipt.Id && &list[j] != receipt {
					return nil
				}
			}
		}
		step := receipt.ArenaDrill
		if receipt.Id == replayID {
			replay = step
		}
		if step.Seed != s.Seed || !slices.Equal(step.Moves, s.Moves[:i+1]) {
			return nil
		}
		if (step.Reward != nil) != (v.Done && i == len(s.Moves)-1) ||
			(step.Reward != nil && *step.Reward != *v.Reward) {
			return nil
		}
	}
	// 必须从已核验的前缀中取回该步，不能把结算后的整局交给试招重放。
	if replayID != "" {
		if replay == nil {
			return nil
		}
		return replay.view()
	}
	return v
}

// ApplyArenaDrill 在存档写锁内调用，重放时返回当步快照和 ErrReplayed，不提交任何改写。
func (sv *Save) ApplyArenaDrill(a ArenaDrillAction, userID int, now int64, day, yesterday string) (*ArenaDrillView, error) {
	if userID <= 0 || !a.Valid() {
		return nil, ErrAction
	}
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil, ErrUnavailable
	}
	sum, err := a.sum()
	if err != nil {
		return nil, err
	}
	v := sv.ArenaDrillViewForDay(userID, now, day)
	if v == nil {
		return nil, ErrStaleState
	}
	if err = sv.checkReplay(a.RequestID, sum, now); err != nil && err != ErrReplayed {
		return nil, err
	}
	s := sv.ArenaDrill
	if err == ErrReplayed {
		result := sv.arenaDrillHistory(userID, a.ExpectedDay, now, a.RequestID)
		if result == nil || result.Done != a.Settle {
			return nil, ErrStaleState
		}
		return result, ErrReplayed
	}
	if v.Day != a.ExpectedDay || v.Done {
		return nil, ErrStaleState
	}
	if v.Full {
		return nil, ErrItemLimit
	}
	if sv.Hero.Battle != nil {
		return nil, ErrUnavailable
	}
	if !a.Settle {
		if len(v.Probes) >= arenaProbeLimit {
			return nil, ErrStaleState
		}
		for _, p := range v.Probes {
			if p.Combo == a.Combo {
				return nil, ErrStaleState
			}
		}
	}
	sv.RollSaveDaily(day, yesterday)
	events, err := sv.HeroApply(HeroAction{Type: "sync"}, now, day, 0)
	if err != nil {
		return nil, err
	}
	if s == nil || s.Day != v.Day {
		s = &ArenaDrillState{Day: v.Day, Seed: arenaDrillSeed(userID, v.Day)}
		sv.ArenaDrill = s
	}
	s.Moves = append(s.Moves, arenaDrillMove{RequestID: a.RequestID, Combo: a.Combo})
	if a.Settle {
		h := sv.Hero
		_, reward := arenaDrillPayout(a.Combo.probe(arenaDrillEnemy(s.Seed).counters()).Exact)
		reward.Exp = min(reward.Exp, h.expCapacity())
		s.Reward = &reward
		events = append(events, h.addExp(reward.Exp)...)
		events = append(events, sv.Sect.gain(Cost{Stone: reward.Stone})...)
		h.Essence += reward.Essence
		events = append(events, Ev{K: "hero_essence", N: reward.Essence})
		if reward.Exp > 0 {
			events = append(events, Ev{K: "hero_exp", N: int(reward.Exp), Exp: reward.Exp})
		}
	}
	r := sv.recordRequest(a.RequestID, sum, now)
	snapshot := *s
	snapshot.Moves = slices.Clone(s.Moves)
	if s.Reward != nil {
		reward := *s.Reward
		snapshot.Reward = &reward
	}
	r.ArenaDrill, r.ArenaDrillEvents = &snapshot, events
	r.ArenaDrillDigest, err = r.arenaDrillDigest(userID)
	if err != nil {
		return nil, err
	}
	result := sv.ArenaDrillView(userID, now)
	if result == nil {
		return nil, ErrStaleState
	}
	return result, nil
}
