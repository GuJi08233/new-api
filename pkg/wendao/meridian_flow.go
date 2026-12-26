package wendao

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

// 节点按任、督、冲、带、阳跷、阴跷、阳维、阴维编号。下标也是星图上的通道编号。
var flowChannels = [...][2]int{
	{1, 2}, {1, 3}, {2, 0}, {3, 0}, {1, 0}, {2, 3},
	{4, 1}, {4, 2}, {5, 1}, {5, 3}, {6, 2}, {6, 0}, {7, 3}, {7, 0},
}

type flowRoute struct {
	nodes [8]int
	edges [7]int
}

// 拓扑固定，一次 DFS 穷举各起点的全部通途。每日只重算各通途的边权和共鸣。
var flowRoutes = func() [8][]flowRoute {
	var routes [8][]flowRoute
	var visit func(flowRoute, int, int)
	visit = func(route flowRoute, depth, seen int) {
		if depth == len(route.nodes) {
			start := route.nodes[0]
			routes[start] = append(routes[start], route)
			return
		}
		current := route.nodes[depth-1]
		for i, pair := range flowChannels {
			from, to := pair[0], pair[1]
			if to == current {
				from, to = to, from
			}
			if from != current || seen&(1<<to) != 0 {
				continue
			}
			route.nodes[depth], route.edges[depth-1] = to, i
			visit(route, depth+1, seen|(1<<to))
		}
	}
	for start := range routes {
		visit(flowRoute{nodes: [8]int{start}}, 1, 1<<start)
	}
	return routes
}()

type MeridianFlowPath []int

// 只接受八个单个十进制数字。普通 []int 解码会把 null 和 -0 也读成任脉。
func (p *MeridianFlowPath) UnmarshalJSON(data []byte) error {
	// 第九项只用于检测超长输入，避免为整份超长数组逐项分配内存。
	var tokens [9]json.RawMessage
	if common.Unmarshal(data, &tokens) != nil || tokens[8] != nil {
		return ErrAction
	}
	path := make(MeridianFlowPath, 8)
	for i, token := range tokens[:8] {
		if len(token) != 1 || token[0] < '0' || token[0] > '7' {
			return ErrAction
		}
		path[i] = int(token[0] - '0')
	}
	*p = path
	return nil
}

func (p MeridianFlowPath) route() *flowRoute {
	if len(p) != 8 || p[0] < 0 || p[0] >= len(flowRoutes) {
		return nil
	}
	for i := range flowRoutes[p[0]] {
		route := &flowRoutes[p[0]][i]
		if slices.Equal(p, route.nodes[:]) {
			return route
		}
	}
	return nil
}

type MeridianFlowAction struct {
	ExpectedDay string           `json:"expected_day"`
	Path        MeridianFlowPath `json:"path"`
	RequestID   string           `json:"request_id,omitempty"`
}

func (a *MeridianFlowAction) UnmarshalJSON(data []byte) error {
	type action MeridianFlowAction
	var decoded action
	if !utf8.Valid(data) || common.Unmarshal(data, &decoded) != nil ||
		!validRelicFields(gjson.ParseBytes(data), "expected_day", "path", "request_id") {
		return ErrAction
	}
	*a = MeridianFlowAction(decoded)
	return nil
}

func (a MeridianFlowAction) Valid() bool {
	_, err := time.Parse(time.DateOnly, a.ExpectedDay)
	return err == nil && validTemperID(a.RequestID) && a.Path.route() != nil
}

func (a MeridianFlowAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string             `json:"kind"`
		Body MeridianFlowAction `json:"body"`
	}{"meridian_flow", a})
}

type MeridianFlowView struct {
	Day           string            `json:"day"`
	Start         int               `json:"start"`
	Weights       [14]int           `json:"weights"`
	Resonance     [2]int            `json:"resonance"`
	Bonus         int               `json:"bonus"`
	BestScore     int               `json:"best_score"`
	GoodScore     int               `json:"good_score"`
	Done          bool              `json:"done"`
	Solves        int               `json:"solves"`
	Milestones    [4]ArrayMilestone `json:"milestones"`
	Path          []int             `json:"path,omitempty"`
	Score         int               `json:"score,omitempty"`
	MinScore      int               `json:"min_score,omitempty"`
	Grade         string            `json:"grade,omitempty"`
	Reward        *Cost             `json:"reward,omitempty"`
	ReferencePath []int             `json:"reference_path,omitempty"`
}

type flowBoard struct {
	MeridianFlowView
	minScore  int
	reference [8]int
}

func (b *flowBoard) score(route *flowRoute) int {
	score := 0
	for _, edge := range route.edges {
		score += b.Weights[edge]
		if edge == b.Resonance[0] || edge == b.Resonance[1] {
			score += b.Bonus
		}
	}
	return score
}

func (b *flowBoard) rank() bool {
	routes := flowRoutes[b.Start]
	scores := make([]int, len(routes))
	b.BestScore = 0
	for i := range routes {
		scores[i] = b.score(&routes[i])
		if scores[i] > b.BestScore {
			b.BestScore, b.reference = scores[i], routes[i].nodes
		}
	}
	slices.Sort(scores)
	distinct := slices.Compact(scores)
	if len(distinct) < 3 {
		return false
	}
	// 用实际可达分数的中位档，保证良品上下各至少有一档。
	b.minScore, b.GoodScore = distinct[0], distinct[len(distinct)/2]
	return true
}

func meridianFlowBoard(userID int, day string) *flowBoard {
	seed := sha256.Sum256([]byte(fmt.Sprintf("wendao:meridian-flow:v1:%d:%s", userID, day)))
	// 任督冲带各只有两条通途，无法分三档。四个外脉各有八条。
	b := &flowBoard{}
	b.Day, b.Start, b.Bonus = day, 4+int(seed[0]%4), 3
	// 从同一条合法路线抽两条不同边，保证两次共鸣可在一笔内同时取得。
	routes := flowRoutes[b.Start]
	edges := routes[int(seed[1])%len(routes)].edges
	first := seed[2] % 7
	edges[0], edges[first] = edges[first], edges[0]
	b.Resonance = [2]int{edges[0], edges[1+seed[3]%6]}
	for i := range b.Weights {
		b.Weights[i] = 1 + int(seed[4+i]%6)
	}
	if !b.ensureGrades() {
		return nil
	}
	return b
}

// 有界兜底：循环权重在四个外脉、任意两条共鸣边下均至少有三档。
func (b *flowBoard) ensureGrades() bool {
	if b.rank() {
		return true
	}
	for i := range b.Weights {
		b.Weights[i] = 1 + i%6
	}
	return b.rank()
}

func (b *flowBoard) payout(score int) (string, Cost) {
	switch {
	case score >= b.BestScore:
		return "supreme", Cost{Stone: 60, Ore: 18}
	case score >= b.GoodScore:
		return "fine", Cost{Stone: 36, Ore: 10}
	default:
		return "plain", Cost{Stone: 18, Ore: 5}
	}
}

type MeridianFlowState struct {
	Day       string           `json:"day"`
	RequestID string           `json:"request_id"`
	Path      MeridianFlowPath `json:"path"`
	Solves    int              `json:"solves"`
	Reward    Cost             `json:"reward"`
	Proof     string           `json:"proof,omitempty"`
}

func (s *MeridianFlowState) UnmarshalJSON(data []byte) error {
	type stored MeridianFlowState
	state := stored{Solves: -1}
	obj := gjson.ParseBytes(data)
	if !validRelicFields(obj, "day", "request_id", "path", "solves", "reward", "proof") ||
		!validRelicFields(obj.Get("reward"), "stone", "ore") || common.Unmarshal(data, &state) != nil {
		return ErrStaleState
	}
	*s = MeridianFlowState(state)
	return nil
}

// 结构体解码会覆盖同名键。主进度、归档和通用窗口中的贯脉收据都要
// 在原始 JSON 中核对，避免其他动作写回时把有歧义的记录变成合法签名。
func (sv *Save) validMeridianFlowEnvelope(data string) bool {
	var progress, archive, receipts gjson.Result
	valid := true
	gjson.Parse(data).ForEach(func(key, value gjson.Result) bool {
		switch {
		case strings.EqualFold(key.Str, "meridian_flow"):
			valid = key.Str == "meridian_flow" && !progress.Exists() && value.IsObject()
			progress = value
		case strings.EqualFold(key.Str, "meridian_flow_archive"):
			valid = key.Str == "meridian_flow_archive" && !archive.Exists() && value.IsArray()
			archive = value
		case strings.EqualFold(key.Str, "receipts"):
			valid = key.Str == "receipts" && !receipts.Exists()
			receipts = value
		}
		return valid
	})
	if !valid || (progress.Exists() && receipts.Exists() && !receipts.IsArray()) {
		return false
	}
	return validFlowReceipts(receipts, sv.Receipts, false) && validFlowReceipts(archive, sv.MeridianFlowArchive, true)
}

func validFlowReceipts(raw gjson.Result, list []Receipt, archive bool) bool {
	// 通用窗口中通常没有本玩法的收据，按需解析，避免每次读档都分配整个数组。
	var items []gjson.Result
	for i := range list {
		r := &list[i]
		if !archive && r.MeridianFlow == nil && r.MeridianFlowEvents == nil {
			continue
		}
		if items == nil {
			items = raw.Array()
			if len(items) != len(list) {
				return false
			}
		}
		item := items[i]
		if r.MeridianFlow == nil || !item.Get("at").Exists() ||
			!validRelicFields(item, "id", "sum", "at", "meridian_flow", "meridian_flow_events") {
			return false
		}
		events := item.Get("meridian_flow_events").Array()
		if len(events) < 3 || len(events) != len(r.MeridianFlowEvents) {
			return false
		}
		// Ev 使用 omitempty，显式零值在重新编码后也会消失。
		for j, event := range events {
			ev := r.MeridianFlowEvents[j]
			if !validRelicFields(event, "k", "s", "n") ||
				event.Get("s").Exists() != (ev.S != "") || event.Get("n").Exists() != (ev.N != 0) {
				return false
			}
		}
	}
	return true
}

// 永久进度和窗口战报分域认证。战报签名还包含收据时间、摘要与所有闭关、孵化、奖励事件。
// 跨重启及多节点部署需持久化并共享 CRYPTO_SECRET（缺省沿用 SESSION_SECRET）。
func (s MeridianFlowState) signature(userID int, r *Receipt) (string, error) {
	s.Proof = ""
	var payload any = s
	kind := "progress"
	if r != nil {
		snapshot := *r
		snapshot.MeridianFlow = &s
		payload, kind = snapshot, "receipt"
	}
	data, err := common.Marshal(payload)
	if err != nil {
		return "", err
	}
	key := common.CryptoSecret
	if key == "" {
		key = common.SessionSecret
	}
	if key == "" {
		return "", ErrStaleState
	}
	return common.GenerateHMACWithKey([]byte(key), fmt.Sprintf("wendao:meridian-flow:v1:%s:%d:%s", kind, userID, data)), nil
}

func (b *flowBoard) view(s *MeridianFlowState) *MeridianFlowView {
	v := b.MeridianFlowView
	if s != nil {
		v.Solves = s.Solves
	}
	for i, at := range [...]int{1, 3, 7, 15} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: v.Solves >= at}
	}
	if s == nil || s.Day != v.Day {
		return &v
	}
	v.Done, v.Path, v.Score = true, slices.Clone(s.Path), b.score(s.Path.route())
	v.MinScore = b.minScore
	v.Grade, _ = b.payout(v.Score)
	reward := s.Reward
	v.Reward, v.ReferencePath = &reward, slices.Clone(b.reference[:])
	return &v
}

func (s *MeridianFlowState) verifiedGrade(userID int, r *Receipt) string {
	a := MeridianFlowAction{s.Day, s.Path, s.RequestID}
	if !a.Valid() || s.Solves < 0 || s.Proof == "" {
		return ""
	}
	proof, err := s.signature(userID, r)
	if err != nil || !hmac.Equal([]byte(proof), []byte(s.Proof)) {
		return ""
	}
	b := meridianFlowBoard(userID, s.Day)
	if b == nil || b.Start != s.Path[0] {
		return ""
	}
	score := b.score(s.Path.route())
	grade, reward := b.payout(score)
	if reward != s.Reward || (grade == "supreme" && s.Solves == 0) {
		return ""
	}
	if r == nil {
		return grade
	}
	sum, err := a.sum()
	if err != nil || r.Id != s.RequestID || r.Sum != sum || time.Unix(r.At, 0).UTC().Format(time.DateOnly) != s.Day {
		return ""
	}
	var preview Sect
	suffix := append(preview.gain(reward), Ev{K: "hero_meridian_flow", S: grade, N: score})
	events := r.MeridianFlowEvents
	n := len(events) - len(suffix)
	if n < 0 || !slices.Equal(events[n:], suffix) || !validHeroSettlement(events[:n]) {
		return ""
	}
	return grade
}

// 先认证两个窗口，再允许判重和过期清理。最近两天内的进度必须有唯一对应战报，
// 即使时间戳被改到窗口外，也不能借清理绕过对未来归档、孤立进度的校验。
func (sv *Save) checkedFlowBoard(userID int, now int64) *flowBoard {
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil
	}
	res := sv.Sect.Res
	if res.Stone < 0 || res.Ore < 0 || res.Herb < 0 || res.Rep < 0 || sv.Hero.Essence < 0 {
		return nil
	}
	s := sv.MeridianFlow
	var last, grade string
	if s != nil {
		grade = s.verifiedGrade(userID, nil)
		if grade == "" {
			return nil
		}
		last = s.Day
	}
	day := sv.elementBoardDay(userID, now, last)
	if day == "" {
		return nil
	}
	yesterday := time.Unix(now-86400, 0).UTC().Format(time.DateOnly)
	// 其他玩法的归档不能藏有本玩法的战报，即使主进度也已被移除。
	for _, archive := range sv.dailyReceiptArchives() {
		if archive == &sv.MeridianFlowArchive {
			continue
		}
		for i := range *archive {
			r := &(*archive)[i]
			if r.MeridianFlow != nil || r.MeridianFlowEvents != nil {
				return nil
			}
		}
	}
	confirmed := make(map[string]*MeridianFlowState, 2)
	for list, receipts := range [][]Receipt{sv.Receipts, sv.MeridianFlowArchive} {
		for i := range receipts {
			r := &receipts[i]
			prev := r.MeridianFlow
			if list == 0 && prev == nil && r.MeridianFlowEvents == nil {
				continue
			}
			if prev == nil || r.At < 0 || r.At < sv.Sect.Created || r.At > now || prev.Day > last ||
				prev.verifiedGrade(userID, r) == "" || confirmed[prev.Day] != nil {
				return nil
			}
			confirmed[prev.Day] = prev
		}
	}
	if record := confirmed[last]; last >= yesterday || record != nil {
		if record == nil || record.RequestID != s.RequestID || record.Reward != s.Reward ||
			record.Solves != s.Solves || !slices.Equal(record.Path, s.Path) {
			return nil
		}
	}
	if prev := confirmed[yesterday]; last == day && prev != nil {
		solves := prev.Solves
		if grade == "supreme" {
			solves += stockGain(solves, 1)
		}
		if prev.RequestID == s.RequestID || solves != s.Solves {
			return nil
		}
	}
	return meridianFlowBoard(userID, day)
}

func (sv *Save) MeridianFlowView(userID int, now int64) *MeridianFlowView {
	b := sv.checkedFlowBoard(userID, now)
	if b == nil {
		return nil
	}
	return b.view(sv.MeridianFlow)
}

// SettleMeridianFlow 在存档锁内调用。盘面以 UTC 切日，日常功课沿用游戏中心本地日期。
func (sv *Save) SettleMeridianFlow(a MeridianFlowAction, userID int, now int64, day, yesterday string) (*MeridianFlowView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil, nil, ErrUnavailable
	}
	b := sv.checkedFlowBoard(userID, now)
	if b == nil || sv.Hero.Day > day || sv.dailyAheadOf(day) {
		return nil, nil, ErrStaleState
	}
	sum, err := a.sum()
	if err != nil {
		return nil, nil, err
	}
	// 只读重发不推进日历、不重新判库存。只认已核验的本玩法收据。
	r := sv.Receipt(a.RequestID)
	if r == nil {
		for i := range sv.MeridianFlowArchive {
			if sv.MeridianFlowArchive[i].Id == a.RequestID {
				r = &sv.MeridianFlowArchive[i]
				break
			}
		}
	}
	if r != nil && r.At/86400 >= now/86400-1 && r.MeridianFlow != nil {
		if r.Sum != sum || r.MeridianFlow.Day != a.ExpectedDay || !slices.Equal(r.MeridianFlow.Path, a.Path) {
			return nil, nil, ErrRequestReused
		}
		original := meridianFlowBoard(userID, a.ExpectedDay)
		return original.view(r.MeridianFlow), slices.Clone(r.MeridianFlowEvents), ErrReplayed
	}
	state := sv.MeridianFlow
	if b.Day != a.ExpectedDay || (state != nil && state.Day == b.Day) {
		return nil, nil, ErrStaleState
	}
	if a.Path[0] != b.Start {
		return nil, nil, ErrAction
	}
	if sv.Hero.Battle != nil {
		return nil, nil, ErrUnavailable
	}
	week, _ := WeekOf(day)
	if week == "" || sv.Hero.Tower.aheadOf(week) {
		return nil, nil, ErrStaleState
	}
	// 在判分及清理窗口前统一预留极品的两项容量，拒绝时连内存中的收据也不改。
	_, top := b.payout(b.BestScore)
	if top.cappedByStock(sv.Sect.Res) != top {
		return nil, nil, ErrItemLimit
	}
	if err := sv.pruneAndCheckReceipt(a.RequestID, sum, now); err != nil {
		if err == ErrReplayed {
			return nil, nil, ErrStaleState
		}
		return nil, nil, err
	}
	score := b.score(a.Path.route())
	grade, reward := b.payout(score)
	s := &MeridianFlowState{Day: b.Day, RequestID: a.RequestID, Path: slices.Clone(a.Path), Reward: reward}
	if state != nil {
		s.Solves = state.Solves
	}
	if grade == "supreme" {
		s.Solves += stockGain(s.Solves, 1)
	}
	s.Proof, err = s.signature(userID, nil)
	if err != nil {
		return nil, nil, err
	}
	sv.RollSaveDaily(day, yesterday)
	events, err := sv.HeroApply(HeroAction{Type: "sync"}, now, day, 0)
	if err != nil {
		return nil, nil, err
	}
	events = append(events, sv.Sect.gain(reward)...)
	events = append(events, Ev{K: "hero_meridian_flow", S: grade, N: score})
	snapshot := *s
	snapshot.Path = slices.Clone(s.Path)
	receipt := Receipt{Id: a.RequestID, Sum: sum, At: now, MeridianFlow: &snapshot, MeridianFlowEvents: slices.Clone(events)}
	snapshot.Proof, err = snapshot.signature(userID, &receipt)
	if err != nil {
		return nil, nil, err
	}
	sv.MeridianFlow = s
	sv.recordReceipt(receipt)
	return b.view(s), events, nil
}
