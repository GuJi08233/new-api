package wendao

import (
	"crypto/hmac"
	"crypto/sha256"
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
	arrayAlignMaxSteps = 10
	arrayAlignTopStone = 36
	arrayAlignTopRep   = 12
	arrayAlignTopExp   = 30
)

// ArrayAlignMove is one turn of one of the three coupled eyes. Dir is +1 or -1.
type ArrayAlignMove struct {
	Lever int `json:"lever"`
	Dir   int `json:"dir"`
}

var arrayAlignMatrix = [3][3]int{{1, 1, 0}, {0, 1, 1}, {1, 0, 2}}

func arrayAlignStep(state [3]int, move ArrayAlignMove) [3]int {
	for ring, delta := range arrayAlignMatrix[move.Lever] {
		state[ring] = (state[ring] + move.Dir*delta + 8) % 8
	}
	return state
}

func replayArrayAlign(initial [3]int, moves []ArrayAlignMove) [3]int {
	for _, move := range moves {
		initial = arrayAlignStep(initial, move)
	}
	return initial
}

// Every state is reachable. The table is deliberately generated from the six legal
// moves so the answer length is independent of a hand-maintained list.
var arrayAlignDistance = func() [512]int {
	const unknown = 99
	distance := [512]int{}
	for i := range distance {
		distance[i] = unknown
	}
	queue := make([][3]int, 1, 512)
	queue[0] = [3]int{}
	distance[0] = 0
	for head := 0; head < len(queue); head++ {
		state := queue[head]
		for lever := 0; lever < 3; lever++ {
			for _, dir := range []int{-1, 1} {
				next := arrayAlignStep(state, ArrayAlignMove{Lever: lever, Dir: dir})
				i := arrayAlignIndex(next)
				if distance[i] == unknown {
					distance[i] = distance[arrayAlignIndex(state)] + 1
					queue = append(queue, next)
				}
			}
		}
	}
	return distance
}()

func arrayAlignIndex(state [3]int) int { return state[0]*64 + state[1]*8 + state[2] }
func arrayAlignOpt(state [3]int) int {
	if state[0] < 0 || state[0] > 7 || state[1] < 0 || state[1] > 7 || state[2] < 0 || state[2] > 7 {
		return -1
	}
	return arrayAlignDistance[arrayAlignIndex(state)]
}

type arrayAlignKeyList []string

func loadArrayAlignKeys() arrayAlignKeyList {
	return loadDailySealKeys("WENDAO_ARRAY_ALIGN_PREVIOUS_KEYS")
}

func arrayAlignMAC(key string, userID int, domain, payload string) string {
	return common.GenerateHMACWithKey([]byte(key), fmt.Sprintf("wendao:array-align:v1:%s:%d:%s", domain, userID, payload))
}

func (keys arrayAlignKeyList) verify(userID int, domain, payload, signature string) bool {
	for _, key := range keys {
		if hmac.Equal([]byte(signature), []byte(arrayAlignMAC(key, userID, domain, payload))) {
			return true
		}
	}
	return false
}

func (keys arrayAlignKeyList) board(userID int, day string) ([3]int, int) {
	for block := 0; ; block++ {
		digest, _ := hex.DecodeString(arrayAlignMAC(keys[len(keys)-1], userID, "board", fmt.Sprintf("%s:%d", day, block)))
		for i := 0; i+2 < len(digest); i += 3 {
			state := [3]int{int(digest[i] & 7), int(digest[i+1] & 7), int(digest[i+2] & 7)}
			if opt := arrayAlignOpt(state); opt >= 4 && opt <= 6 {
				return state, opt
			}
		}
	}
}

type ArrayAlignAction struct {
	RequestID   string           `json:"request_id"`
	ExpectedDay string           `json:"expected_day"`
	Moves       []ArrayAlignMove `json:"moves"`
}

func (a ArrayAlignAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) || len(a.Moves) == 0 || len(a.Moves) > arrayAlignMaxSteps {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	for _, move := range a.Moves {
		if move.Lever < 0 || move.Lever > 2 || (move.Dir != -1 && move.Dir != 1) {
			return false
		}
	}
	return true
}

func (a *ArrayAlignAction) UnmarshalJSON(data []byte) error {
	type wire ArrayAlignAction
	var decoded wire
	if !utf8.Valid(data) || common.Unmarshal(data, &decoded) != nil || !ArrayAlignAction(decoded).Valid() {
		return ErrStaleState
	}
	obj := gjson.ParseBytes(data)
	if !validRelicFields(obj, "request_id", "expected_day", "moves") {
		return ErrStaleState
	}
	// lever 的零值是合法阵眼，不能让缺失字段被 Go 补成第一个阵眼。
	items := obj.Get("moves").Array()
	if len(items) != len(decoded.Moves) {
		return ErrStaleState
	}
	for _, item := range items {
		if !validRelicFields(item, "lever", "dir") || !item.Get("lever").Exists() || !item.Get("dir").Exists() {
			return ErrStaleState
		}
	}
	*a = ArrayAlignAction(decoded)
	return nil
}

func (a ArrayAlignAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body ArrayAlignAction
	}{"array_align", a})
}

type ArrayAlignReward struct {
	Stone int     `json:"stone"`
	Rep   int     `json:"rep"`
	Exp   float64 `json:"exp"`
}

type ArrayAlignResult struct {
	Final  [3]int           `json:"final"`
	Steps  int              `json:"steps"`
	Tier   string           `json:"tier"`
	Reward ArrayAlignReward `json:"reward"`
}

func arrayAlignResult(initial [3]int, opt int, moves []ArrayAlignMove) ArrayAlignResult {
	final := replayArrayAlign(initial, moves)
	result := ArrayAlignResult{Final: final, Steps: len(moves)}
	if final != [3]int{} {
		return result
	}
	// 三个阵眼的净步数模 8 唯一。多走的步数只能成对抵消。
	switch len(moves) - opt {
	case 0:
		result.Tier, result.Reward = "supreme", ArrayAlignReward{arrayAlignTopStone, arrayAlignTopRep, arrayAlignTopExp}
	case 2:
		result.Tier, result.Reward = "refined", ArrayAlignReward{24, 8, 20}
	case 4:
		result.Tier, result.Reward = "steady", ArrayAlignReward{12, 4, 10}
	}
	return result
}

type ArrayAlignState struct {
	Day    string `json:"day"`
	Solves int    `json:"solves"`
	Head   string `json:"head"`
	MAC    string `json:"mac"`
}

func (s ArrayAlignState) payload() string { return fmt.Sprintf("%s:%d:%s", s.Day, s.Solves, s.Head) }

type ArrayAlignReport struct {
	Action   ArrayAlignAction `json:"action"`
	Initial  [3]int           `json:"initial"`
	Solves   int              `json:"solves"`
	Previous string           `json:"previous,omitempty"`
	Reward   ArrayAlignReward `json:"reward"`
	Events   []Ev             `json:"events,omitempty"`
	MAC      string           `json:"mac"`
}

func (r Receipt) arrayAlignPayload() (string, error) {
	report := *r.ArrayAlign
	report.MAC = ""
	r.ArrayAlign = &report
	data, err := common.Marshal(r)
	return string(data), err
}

func (r *Receipt) arrayAlignDigest() (string, error) {
	data, err := common.Marshal(r)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:]), nil
}

type ArrayAlignView struct {
	Day        string            `json:"day"`
	Initial    [3]int            `json:"initial"`
	Par        int               `json:"par"`
	Done       bool              `json:"done"`
	Full       bool              `json:"full,omitempty"`
	Solves     int               `json:"solves"`
	Milestones [3]ArrayMilestone `json:"milestones"`
	*ArrayAlignResult
	History *ArrayAlignView `json:"history,omitempty"`
}

func newArrayAlignView(day string, solves int, initial [3]int, opt int) *ArrayAlignView {
	v := &ArrayAlignView{Day: day, Initial: initial, Par: opt, Solves: solves}
	for i, at := range [...]int{1, 5, 15} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: solves >= at}
	}
	return v
}

func hasArrayAlignKey(data string) bool {
	if strings.Contains(data, `\u`) || strings.Contains(data, "ſ") {
		return true
	}
	for {
		before, after, ok := strings.Cut(data, "_")
		if !ok {
			return false
		}
		if len(before) >= 6 && len(after) >= 5 && strings.EqualFold(before[len(before)-6:], `"array`) && strings.EqualFold(after[:5], "align") {
			return true
		}
		data = after
	}
}

func validArrayAlignMAC(value string) bool {
	if len(value) != 64 {
		return false
	}
	_, err := hex.DecodeString(value)
	return err == nil
}

func hasArrayAlignField(item gjson.Result) bool {
	found := false
	item.ForEach(func(k, _ gjson.Result) bool {
		found = strings.EqualFold(k.Str, "array_align")
		return !found
	})
	return found
}

func (sv *Save) validArrayAlignEnvelope(data string) bool {
	seen := make(map[string]bool)
	if !utf8.ValidString(data) {
		return false
	}
	valid := true
	gjson.Parse(data).ForEach(func(key, value gjson.Result) bool {
		name := strings.ToLower(strings.ReplaceAll(key.Str, "ſ", "s"))
		if name != "array_align" && name != "array_align_archive" && name != "receipts" && !strings.HasSuffix(name, "_archive") {
			return true
		}
		if seen[name] || name != key.Str {
			valid = false
			return false
		}
		seen[name] = true
		switch name {
		case "array_align":
			state := sv.ArrayAlign
			if state == nil || !validRelicFields(value, "day", "solves", "head", "mac") || state.Solves <= 0 ||
				!validArrayAlignMAC(state.Head) || !validArrayAlignMAC(state.MAC) {
				valid = false
				return false
			}
			_, err := time.Parse(time.DateOnly, state.Day)
			valid = err == nil
		case "array_align_archive":
			valid = sv.ArrayAlign != nil && value.IsArray() && sv.validArrayAlignReceipts(value, sv.ArrayAlignArchive, true)
		case "receipts":
			valid = value.Type == gjson.Null && sv.ArrayAlign == nil || value.IsArray() && sv.validArrayAlignReceipts(value, sv.Receipts, false)
		default:
			value.ForEach(func(_, item gjson.Result) bool {
				valid = !hasArrayAlignField(item)
				return valid
			})
		}
		return valid
	})
	if !valid {
		return false
	}
	_, ok := sv.arrayAlignReceipts()
	return ok
}

func (sv *Save) validArrayAlignReceipts(raw gjson.Result, list []Receipt, archive bool) bool {
	items := raw.Array()
	if len(items) != len(list) {
		return false
	}
	for i, item := range items {
		r := &list[i]
		report := r.ArrayAlign
		if report == nil {
			if archive || hasArrayAlignField(item) {
				return false
			}
			continue
		}
		body := item.Get("array_align")
		reward := body.Get("reward")
		// 固定数组解码会截断多余元素、为缺项和 null 补零。
		initial := body.Get("initial")
		phases := initial.Array()
		if !initial.IsArray() || len(phases) != 3 {
			return false
		}
		for _, phase := range phases {
			if phase.Type != gjson.Number || phase.Raw == "-0" {
				return false
			}
		}
		if sv.ArrayAlign == nil || !item.Get("at").Exists() || !validRelicFields(item, "id", "sum", "at", "array_align") ||
			!validRelicFields(body, "action", "initial", "solves", "previous", "reward", "events", "mac") ||
			!validRelicFields(body.Get("action"), "request_id", "expected_day", "moves") ||
			!validRelicFields(reward, "stone", "rep", "exp") || !reward.Get("exp").Exists() || !validArrayAlignMAC(report.MAC) ||
			(report.Previous != "" && !validArrayAlignMAC(report.Previous)) ||
			body.Get("previous").Exists() != (report.Previous != "") || r.arrayAlignView() == nil {
			return false
		}
		events := body.Get("events").Array()
		if len(events) != len(report.Events) {
			return false
		}
		for j, event := range events {
			ev := report.Events[j]
			if !validRelicFields(event, "k", "s", "n", "exp") || event.Get("s").Exists() != (ev.S != "") ||
				event.Get("n").Exists() != (ev.N != 0) || event.Get("exp").Exists() != (ev.Exp != 0) {
				return false
			}
		}
	}
	return true
}

func (r Receipt) arrayAlignView() *ArrayAlignView {
	if r.ArrayAlign == nil || r.ArrayAlign.Solves <= 0 {
		return nil
	}
	report := r.ArrayAlign
	a := report.Action
	if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) {
		return nil
	}
	opt := arrayAlignOpt(report.Initial)
	if opt < 4 || opt > 6 || (report.Solves == 1 && report.Previous != "") {
		return nil
	}
	result := arrayAlignResult(report.Initial, opt, a.Moves)
	if result.Tier == "" || report.Reward != result.Reward {
		return nil
	}
	if sum, err := a.sum(); err != nil || sum != r.Sum {
		return nil
	}
	gains := []Ev{
		{K: "res", S: "stone", N: report.Reward.Stone},
		{K: "res", S: "rep", N: report.Reward.Rep},
		{K: "hero_exp", N: int(report.Reward.Exp), Exp: report.Reward.Exp},
	}
	n := len(report.Events) - len(gains)
	if n < 0 || !validHeroSettlement(report.Events[:n]) || !slices.Equal(report.Events[n:], gains) {
		return nil
	}
	v := newArrayAlignView(a.ExpectedDay, report.Solves, report.Initial, opt)
	v.Done, v.ArrayAlignResult = true, &result
	return v
}

func (sv *Save) arrayAlignReceipts() ([]*Receipt, bool) {
	state := sv.ArrayAlign
	if state != nil && (sv.Sect == nil || sv.Hero == nil) {
		return nil, false
	}
	ids := make(map[string]bool)
	var chain []*Receipt
	var head string
	for index, list := range [][]Receipt{sv.ArrayAlignArchive, sv.Receipts} {
		for i := range list {
			r := &list[i]
			if index == 1 && r.ArrayAlign == nil {
				continue
			}
			if r.ArrayAlign == nil || state == nil || ids[r.Id] || len(chain) >= 2 ||
				r.At < 0 || r.At < sv.Sect.Created || r.At > sv.Hero.Last {
				return nil, false
			}
			if len(chain) > 0 {
				prev := chain[len(chain)-1]
				if r.At/86400 != prev.At/86400+1 || r.ArrayAlign.Solves != prev.ArrayAlign.Solves+1 || r.ArrayAlign.Previous != head {
					return nil, false
				}
			}
			digest, err := r.arrayAlignDigest()
			if err != nil {
				return nil, false
			}
			head = digest
			ids[r.Id] = true
			chain = append(chain, r)
		}
	}
	for i := range sv.Receipts {
		if r := &sv.Receipts[i]; ids[r.Id] && r.ArrayAlign == nil {
			return nil, false
		}
	}
	for _, archive := range sv.dailyReceiptArchives() {
		if archive == &sv.ArrayAlignArchive {
			continue
		}
		for i := range *archive {
			if r := &(*archive)[i]; ids[r.Id] || r.ArrayAlign != nil {
				return nil, false
			}
		}
	}
	// 仅在存档时间确已跨过保留窗口时，才允许缺少道印指向的收据或前驱。
	if state != nil {
		asOf := max(sv.Seen, sv.Hero.Last, sv.Sect.Last)
		for i := range sv.Receipts {
			asOf = max(asOf, sv.Receipts[i].At)
		}
		day, err := time.Parse(time.DateOnly, state.Day)
		if err != nil || day.Unix() > sv.Hero.Last || int64(state.Solves) > day.Unix()/86400-sv.Sect.Created/86400+1 ||
			(len(chain) == 0 && asOf/86400 <= day.Unix()/86400+1) ||
			(len(chain) == 1 && asOf/86400 <= day.Unix()/86400 && chain[0].ArrayAlign.Previous != "") {
			return nil, false
		}
	}
	if len(chain) > 0 {
		last := chain[len(chain)-1].ArrayAlign
		if last.Action.ExpectedDay != state.Day || last.Solves != state.Solves || head != state.Head {
			return nil, false
		}
	}
	return chain, true
}

func (sv *Save) ArrayAlignViewForDay(userID int, now int64, gameDay string) *ArrayAlignView {
	return sv.arrayAlignViewForDay(userID, now, gameDay, loadArrayAlignKeys())
}

func (sv *Save) arrayAlignViewForDay(userID int, now int64, gameDay string, keys arrayAlignKeyList) *ArrayAlignView {
	if sv == nil || sv.Hero == nil || sv.Sect == nil || len(keys) == 0 {
		return nil
	}
	h, res := sv.Hero, sv.Sect.Res
	week, _ := WeekOf(gameDay)
	if week == "" || h.Day > gameDay || sv.dailyAheadOf(gameDay) || h.Tower.aheadOf(week) ||
		(h.Weekly != nil && h.Weekly.Week > week) || res.Stone < 0 || res.Ore < 0 || res.Herb < 0 || res.Rep < 0 ||
		h.Realm < 0 || h.Realm > MaxRealm || h.Layer < 1 || h.Layer > MaxLayer || !(h.Exp >= 0 && h.Exp <= ExpNeed(h.Realm, h.Layer)) {
		return nil
	}
	state := sv.ArrayAlign
	last, solves := "", 0
	if state != nil {
		last, solves = state.Day, state.Solves
		if last == "" || solves <= 0 || !keys.verify(userID, "progress", state.payload(), state.MAC) {
			return nil
		}
	}
	day := sv.elementBoardDay(userID, now, last)
	if day == "" {
		return nil
	}
	chain, ok := sv.arrayAlignReceipts()
	if !ok {
		return nil
	}
	var latest *ArrayAlignView
	for _, r := range chain {
		if r.At > now || (last == day && len(chain) == 1 && r.ArrayAlign.Previous != "") {
			return nil
		}
		payload, err := r.arrayAlignPayload()
		if err != nil || !keys.verify(userID, "receipt", payload, r.ArrayAlign.MAC) {
			return nil
		}
		latest = r.arrayAlignView()
		if latest == nil {
			return nil
		}
	}
	yesterday := time.Unix(now-86400, 0).UTC().Format(time.DateOnly)
	if latest == nil && last >= yesterday {
		return nil
	}
	if last == day {
		return latest
	}
	initial, opt := keys.board(userID, day)
	v := newArrayAlignView(day, solves, initial, opt)
	if last == yesterday {
		v.History = latest
	}
	// 闭关先于奖励结算。只在副本上推进修为，容量不足时不动收据、时间或资源。
	preview := *h
	preview.tick(sv.Sect, now)
	top := Cost{Stone: arrayAlignTopStone, Rep: arrayAlignTopRep}
	v.Full = top.cappedByStock(res) != top || !(preview.expCapacity() >= arrayAlignTopExp)
	return v
}

func (sv *Save) ApplyArrayAlign(a ArrayAlignAction, userID int, now int64, gameDay string) (*ArrayAlignView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil, nil, ErrUnavailable
	}
	keys := loadArrayAlignKeys()
	v := sv.arrayAlignViewForDay(userID, now, gameDay, keys)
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
	if r != nil && r.ArrayAlign != nil && r.At/86400 >= now/86400-1 {
		old := r.ArrayAlign.Action
		if r.Sum != sum || a.ExpectedDay != old.ExpectedDay || !slices.Equal(a.Moves, old.Moves) {
			return nil, nil, ErrRequestReused
		}
		return r.arrayAlignView(), slices.Clone(r.ArrayAlign.Events), ErrReplayed
	}
	if a.ExpectedDay != v.Day || v.Done {
		return nil, nil, ErrStaleState
	}
	if v.Full {
		return nil, nil, ErrItemLimit
	}
	if sv.Hero.Battle != nil || (sv.Duels != nil && sv.Duels.Active != nil) {
		return nil, nil, ErrUnavailable
	}
	result := arrayAlignResult(v.Initial, v.Par, a.Moves)
	if result.Tier == "" {
		return nil, nil, ErrStaleState
	}
	if err := sv.Admit(a.RequestID, sum, now); err != nil {
		if err == ErrReplayed {
			return nil, nil, ErrStaleState
		}
		return nil, nil, err
	}
	events, err := sv.HeroApply(HeroAction{Type: "sync"}, now, gameDay, 0)
	if err != nil {
		return nil, nil, err
	}
	reward := result.Reward
	if !(sv.Hero.expCapacity() >= reward.Exp) {
		return nil, nil, ErrItemLimit
	}
	events = append(events, sv.Hero.addExp(reward.Exp)...)
	events = append(events, sv.Sect.gain(Cost{Stone: reward.Stone, Rep: reward.Rep})...)
	events = append(events, Ev{K: "hero_exp", N: int(reward.Exp), Exp: reward.Exp})
	a.Moves = slices.Clone(a.Moves)
	report := &ArrayAlignReport{Action: a, Initial: v.Initial, Solves: v.Solves + 1, Reward: reward, Events: slices.Clone(events)}
	if v.History != nil {
		report.Previous = sv.ArrayAlign.Head
	}
	r = sv.Receipt(a.RequestID)
	r.ArrayAlign = report
	payload, err := r.arrayAlignPayload()
	if err != nil {
		return nil, nil, err
	}
	report.MAC = arrayAlignMAC(keys[0], userID, "receipt", payload)
	head, err := r.arrayAlignDigest()
	if err != nil {
		return nil, nil, err
	}
	state := &ArrayAlignState{Day: v.Day, Solves: report.Solves, Head: head}
	state.MAC = arrayAlignMAC(keys[0], userID, "progress", state.payload())
	sv.ArrayAlign = state
	settled := r.arrayAlignView()
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
