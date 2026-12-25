package wendao

import (
	"crypto/hmac"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

// 最长的最短解为 4 步。再容纳两个三步循环，所有题都能合法达到三种品阶。
const veinBreathMoveLimit = 4 + 2*3

type VeinBreathAction struct {
	RequestID   string `json:"request_id"`
	ExpectedDay string `json:"expected_day"`
	Moves       []int  `json:"moves"`
}

func (a VeinBreathAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) || len(a.Moves) < 1 || len(a.Moves) > veinBreathMoveLimit {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	for _, move := range a.Moves {
		if move < 0 || move >= 5 {
			return false
		}
	}
	return true
}

func (a *VeinBreathAction) UnmarshalJSON(data []byte) error {
	type stored VeinBreathAction
	var step stored
	if !utf8.Valid(data) || common.Unmarshal(data, &step) != nil || !VeinBreathAction(step).Valid() {
		return ErrStaleState
	}
	obj := gjson.ParseBytes(data)
	if !validRelicFields(obj, "request_id", "expected_day", "moves") {
		return ErrStaleState
	}
	// int 会把 null 和 -0 都解作第零窍。合法下标必须是单个十进制数字。
	moves := obj.Get("moves").Array()
	if len(moves) != len(step.Moves) {
		return ErrStaleState
	}
	for _, m := range moves {
		if len(m.Raw) != 1 || m.Raw[0] < '0' || m.Raw[0] > '4' {
			return ErrStaleState
		}
	}
	*a = VeinBreathAction(step)
	return nil
}

func (a VeinBreathAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string           `json:"kind"`
		Body VeinBreathAction `json:"body"`
	}{"vein_breath", a})
}

type veinBoard [5]int

var veinGoal = veinBoard{1, 1, 1, 1, 1}

// 三窍同升会保持总压模 3 不变。改用循环列 (1,1,-1,0,0)，行列式 11 ≡ 2 (mod 3)。
// 每式次数模 3 唯一，因此异序等价，额外步数只能是 3 的倍数。
func (b veinBoard) move(i, direction int) veinBoard {
	b[i] = (b[i] + 3 + direction) % 3
	b[(i+1)%5] = (b[(i+1)%5] + 3 + direction) % 3
	b[(i+2)%5] = (b[(i+2)%5] + 3 - direction) % 3
	return b
}

func (b veinBoard) solved(moves []int) bool {
	for _, move := range moves {
		b = b.move(move, 1)
	}
	return b == veinGoal
}

type veinPuzzle struct {
	initial  veinBoard
	solution []int
}

// 从终点沿反向边做一次完整 BFS。入队时固定正向最短路，题库顺序不依赖 map 遍历。
var veinPuzzles = func() []veinPuzzle {
	queue := []veinPuzzle{{initial: veinGoal}}
	seen := map[veinBoard]bool{veinGoal: true}
	var daily []veinPuzzle
	for head := 0; head < len(queue); head++ {
		p := queue[head]
		if n := len(p.solution); n >= 2 && n <= 4 {
			daily = append(daily, p)
		}
		for i := range p.initial {
			prev := p.initial.move(i, -1)
			if !seen[prev] {
				seen[prev] = true
				queue = append(queue, veinPuzzle{prev, append([]int{i}, p.solution...)})
			}
		}
	}
	if len(queue) != 243 {
		panic("wendao: incomplete vein breath puzzle graph")
	}
	return daily
}()

func veinBreathMAC(userID int, domain, payload string) string {
	key := common.CryptoSecret
	if key == "" {
		key = common.SessionSecret
	}
	return common.GenerateHMACWithKey([]byte(key), fmt.Sprintf("wendao:vein-breath:%s:%d:%s", domain, userID, payload))
}

func dailyVeinPuzzle(userID int, day string) veinPuzzle {
	digest := veinBreathMAC(userID, "board", day)
	seed, _ := strconv.ParseUint(digest[:16], 16, 64)
	return veinPuzzles[seed%uint64(len(veinPuzzles))]
}

type VeinBreathReward struct {
	Stone int     `json:"stone"`
	Exp   float64 `json:"exp"`
	Qi    int     `json:"qi"`
}

func veinBreathPayout(steps, par int) (string, VeinBreathReward) {
	switch {
	case steps <= par:
		return "supreme", VeinBreathReward{Stone: 48, Exp: 36, Qi: 1}
	case steps <= par+3:
		return "fine", VeinBreathReward{Stone: 32, Exp: 24, Qi: 1}
	default:
		return "plain", VeinBreathReward{Stone: 16, Exp: 12, Qi: 1}
	}
}

// 永久进度独立签名，最近战报退出次日归档后仍可验证。完成状态只从日期推导。
type VeinBreathState struct {
	Day    string `json:"day"`
	Solves int    `json:"solves"`
	Head   string `json:"head"`
	MAC    string `json:"mac"`
}

func (s *VeinBreathState) UnmarshalJSON(data []byte) error {
	type stored VeinBreathState
	var progress stored
	if common.Unmarshal(data, &progress) != nil {
		return ErrStaleState
	}
	// 即使重复键最终解码为原值，也不能让下次写档把歧义字段洗成有效签名。
	if !validRelicFields(gjson.ParseBytes(data), "day", "solves", "head", "mac") {
		progress.MAC = ""
	}
	*s = VeinBreathState(progress)
	return nil
}

func (s *VeinBreathState) mac(userID int) string {
	return veinBreathMAC(userID, "progress", fmt.Sprintf("%s:%d:%s", s.Day, s.Solves, s.Head))
}

// HMAC 校验的是反序列化后重新编码的收据。先拒绝会被解码器丢弃、覆盖或合并的
// 字段，避免重复的根键抹掉进度，也避免在已签名的事件中夹带未认证内容。
func (sv *Save) validVeinBreathEnvelope(data string) bool {
	seen := make(map[string]bool)
	valid := true
	gjson.Parse(data).ForEach(func(key, value gjson.Result) bool {
		for _, name := range []string{"vein_breath", "vein_breath_archive", "receipts"} {
			if !strings.EqualFold(key.Str, name) {
				continue
			}
			if seen[name] || name != key.Str || value.Type == gjson.Null {
				valid = false
				return false
			}
			seen[name] = true
			switch name {
			case "receipts":
				valid = validVeinBreathReceipts(value, sv.Receipts, false)
			case "vein_breath_archive":
				valid = validVeinBreathReceipts(value, sv.VeinBreathArchive, true)
			}
			break
		}
		return valid
	})
	return valid
}

func validVeinBreathReceipts(raw gjson.Result, list []Receipt, archive bool) bool {
	receipts := raw.Array()
	if len(receipts) != len(list) {
		return false
	}
	for i, receipt := range receipts {
		r := &list[i]
		if !archive && r.VeinBreath == nil && r.VeinBreathEvents == nil && r.VeinBreathMAC == "" {
			continue
		}
		if r.VeinBreath == nil || !receipt.Get("at").Exists() ||
			!validRelicFields(receipt, "id", "sum", "at", "vein_breath", "vein_breath_events", "vein_breath_mac") {
			return false
		}
		events := receipt.Get("vein_breath_events").Array()
		if len(events) == 0 || len(events) != len(r.VeinBreathEvents) {
			return false
		}
		// Ev 使用 omitempty，显式注入的零值也会在重新签名时消失。
		for j, event := range events {
			ev := r.VeinBreathEvents[j]
			if !validRelicFields(event, "k", "s", "n", "exp") ||
				event.Get("n").Exists() != (ev.N != 0) || event.Get("s").Exists() != (ev.S != "") ||
				event.Get("exp").Exists() != (ev.Exp != 0) {
				return false
			}
		}
	}
	return true
}

type VeinBreathReport struct {
	Action VeinBreathAction `json:"action"`
	Solves int              `json:"solves"`
	Reward VeinBreathReward `json:"reward"`
}

func (report *VeinBreathReport) UnmarshalJSON(data []byte) error {
	type stored VeinBreathReport
	var snapshot stored
	obj := gjson.ParseBytes(data)
	reward := obj.Get("reward")
	// 瓶颈时实收修为为零，不允许缺字段后靠解码补零通过签名。
	if common.Unmarshal(data, &snapshot) != nil || !validRelicFields(obj, "action", "solves", "reward") ||
		!validRelicFields(reward, "stone", "exp", "qi") || !reward.Get("exp").Exists() {
		return ErrStaleState
	}
	*report = VeinBreathReport(snapshot)
	return nil
}

type VeinBreathView struct {
	Day            string            `json:"day"`
	Initial        [5]int            `json:"initial"`
	Par            int               `json:"par"`
	Done           bool              `json:"done"`
	Full           bool              `json:"full,omitempty"`
	Solves         int               `json:"solves"`
	Milestones     [3]ArrayMilestone `json:"milestones"`
	Moves          []int             `json:"moves,omitempty"`
	ReferenceMoves []int             `json:"reference_moves,omitempty"`
	Tier           string            `json:"tier,omitempty"`
	Reward         *VeinBreathReward `json:"reward,omitempty"`
}

func (p veinPuzzle) view(day string, solves int) *VeinBreathView {
	v := &VeinBreathView{Day: day, Initial: p.initial, Par: len(p.solution), Solves: solves}
	for i, at := range [...]int{3, 10, 25} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: solves >= at}
	}
	return v
}

func (r Receipt) veinBreathMAC(userID int) (string, error) {
	r.VeinBreathMAC = ""
	data, err := common.Marshal(r)
	if err != nil {
		return "", err
	}
	return veinBreathMAC(userID, "receipt", string(data)), nil
}

func (r *Receipt) veinBreathView(userID int) *VeinBreathView {
	report := r.VeinBreath
	if report == nil || report.Solves < 1 {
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
	mac, err := r.veinBreathMAC(userID)
	if err != nil || !hmac.Equal([]byte(r.VeinBreathMAC), []byte(mac)) {
		return nil
	}
	p := dailyVeinPuzzle(userID, a.ExpectedDay)
	tier, want := veinBreathPayout(len(a.Moves), len(p.solution))
	got := report.Reward
	if !p.initial.solved(a.Moves) || got.Stone != want.Stone || got.Qi != want.Qi || !(got.Exp >= 0 && got.Exp <= want.Exp) {
		return nil
	}
	gains := []Ev{{K: "res", S: "stone", N: got.Stone}, {K: "pill", S: PillQi, N: got.Qi}}
	if got.Exp > 0 {
		gains = append(gains, Ev{K: "hero_exp", N: int(got.Exp), Exp: got.Exp})
	}
	events := r.VeinBreathEvents
	n := len(events) - len(gains)
	if n < 0 || !slices.Equal(events[n:], gains) || !validHeroSettlement(events[:n]) {
		return nil
	}
	v := p.view(a.ExpectedDay, report.Solves)
	v.Done, v.Tier, v.Reward = true, tier, &got
	v.Moves, v.ReferenceMoves = slices.Clone(a.Moves), slices.Clone(p.solution)
	return v
}

// 游戏中心按服务器当地日期记账，灵脉题面按 UTC 更新。读写使用同一组回拨检查。
func (sv *Save) VeinBreathViewForDay(userID int, now int64, gameDay string) *VeinBreathView {
	if sv == nil || sv.Hero == nil || sv.Hero.Day > gameDay || sv.dailyAheadOf(gameDay) {
		return nil
	}
	return sv.VeinBreathView(userID, now)
}

func (sv *Save) VeinBreathView(userID int, now int64) *VeinBreathView {
	if sv == nil || sv.Sect == nil || sv.Hero == nil || (common.CryptoSecret == "" && common.SessionSecret == "") {
		return nil
	}
	h, res := sv.Hero, sv.Sect.Res
	if res.Stone < 0 || res.Ore < 0 || res.Herb < 0 || res.Rep < 0 || sv.Sect.Pills[PillQi] < 0 ||
		h.Realm < 0 || h.Realm > MaxRealm || h.Layer < 1 || h.Layer > MaxLayer || !(h.Exp >= 0 && h.Exp <= ExpNeed(h.Realm, h.Layer)) {
		return nil
	}
	last, solves := "", 0
	s := sv.VeinBreath
	if s != nil {
		last, solves = s.Day, s.Solves
		if last == "" || solves < 1 || s.Head == "" || !hmac.Equal([]byte(s.MAC), []byte(s.mac(userID))) {
			return nil
		}
	}
	day := sv.elementBoardDay(userID, now, last)
	if day == "" {
		return nil
	}
	// 清理过期编号之前校验所有战报，含时间戳被改成过去的未来归档。
	var latest *VeinBreathView
	seen := make(map[string]bool)
	for index, list := range [][]Receipt{sv.Receipts, sv.VeinBreathArchive} {
		for i := range list {
			r := &list[i]
			if index == 0 && r.VeinBreath == nil && r.VeinBreathMAC == "" && len(r.VeinBreathEvents) == 0 {
				continue
			}
			if s == nil || r.At < sv.Sect.Created || r.At < 0 || r.At > now {
				return nil
			}
			v := r.veinBreathView(userID)
			if v == nil || seen[v.Day] || v.Day > last || v.Solves > solves {
				return nil
			}
			seen[v.Day] = true
			if v.Day == last {
				if v.Solves != solves || !hmac.Equal([]byte(s.Head), []byte(r.VeinBreathMAC)) {
					return nil
				}
				latest = v
			} else if v.Solves >= solves {
				return nil
			}
		}
	}
	yesterday := time.Unix(now, 0).UTC().AddDate(0, 0, -1).Format(time.DateOnly)
	if last >= yesterday && latest == nil {
		return nil
	}
	if day == last {
		return latest
	}
	v := dailyVeinPuzzle(userID, day).view(day, solves)
	_, top := veinBreathPayout(0, 0)
	v.Full = stockGain(res.Stone, top.Stone) != top.Stone || sv.Sect.Pills[PillQi] > MaxItemStack-top.Qi
	return v
}

// 在存档锁内调用。重放只返回原战报与事件，写入失败或重放均由 UpdateSave 回滚。
func (sv *Save) ApplyVeinBreath(a VeinBreathAction, userID int, now int64, gameDay string) (*VeinBreathView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil, nil, ErrUnavailable
	}
	v := sv.VeinBreathViewForDay(userID, now, gameDay)
	if v == nil {
		return nil, nil, ErrStaleState
	}
	// 未完成的今日盘不可能是重放。按最高奖励统一验仓，失败时连旧收据也不清理。
	// 昨日请求仍可返回已签名战报，不受今天库存影响。
	if v.Full && a.ExpectedDay == v.Day {
		return nil, nil, ErrItemLimit
	}
	sum, err := a.sum()
	if err != nil {
		return nil, nil, err
	}
	if err := sv.pruneAndCheckReceipt(a.RequestID, sum, now); err != nil {
		if err != ErrReplayed {
			return nil, nil, err
		}
		r := sv.Receipt(a.RequestID)
		if r == nil {
			r = sv.archivedReceipt(a.RequestID)
		}
		if r == nil || r.VeinBreath == nil || r.At/86400 < now/86400-1 {
			return nil, nil, ErrStaleState
		}
		replay := r.veinBreathView(userID)
		if replay == nil || replay.Day != a.ExpectedDay || !slices.Equal(replay.Moves, a.Moves) {
			return nil, nil, ErrStaleState
		}
		return replay, slices.Clone(r.VeinBreathEvents), ErrReplayed
	}
	if v.Done || a.ExpectedDay != v.Day {
		return nil, nil, ErrStaleState
	}
	if sv.Hero.Battle != nil || (sv.Duels != nil && sv.Duels.Active != nil) {
		return nil, nil, ErrUnavailable
	}
	if !veinBoard(v.Initial).solved(a.Moves) {
		return nil, nil, ErrAction
	}
	events, err := sv.HeroApply(HeroAction{Type: "sync"}, now, gameDay, 0)
	if err != nil {
		return nil, nil, err
	}
	_, reward := veinBreathPayout(len(a.Moves), v.Par)
	reward.Exp = min(reward.Exp, sv.Hero.expCapacity())
	events = append(events, sv.Hero.addExp(reward.Exp)...)
	events = append(events, sv.Sect.gain(Cost{Stone: reward.Stone})...)
	if sv.Sect.Pills == nil {
		sv.Sect.Pills = make(map[string]int)
	}
	sv.Sect.Pills[PillQi] += reward.Qi
	events = append(events, Ev{K: "pill", S: PillQi, N: reward.Qi})
	if reward.Exp > 0 {
		events = append(events, Ev{K: "hero_exp", N: int(reward.Exp), Exp: reward.Exp})
	}
	a.Moves = slices.Clone(a.Moves)
	report := &VeinBreathReport{Action: a, Solves: v.Solves + 1, Reward: reward}
	r := Receipt{Id: a.RequestID, Sum: sum, At: now, VeinBreath: report, VeinBreathEvents: slices.Clone(events)}
	r.VeinBreathMAC, err = r.veinBreathMAC(userID)
	if err != nil {
		return nil, nil, err
	}
	result := r.veinBreathView(userID)
	if result == nil {
		return nil, nil, ErrStaleState
	}
	s := &VeinBreathState{Day: v.Day, Solves: report.Solves, Head: r.VeinBreathMAC}
	s.MAC = s.mac(userID)
	sv.VeinBreath = s
	sv.recordReceipt(r)
	return result, events, nil
}
