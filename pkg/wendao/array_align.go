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

const arrayAlignMaxSteps = 10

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

type ArrayAlignReward = sectSealReward
type ArrayAlignState = sectSealState
type ArrayAlignReport = sectSealReport[ArrayAlignAction, [3]int]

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
		result.Tier, result.Reward = "supreme", ArrayAlignReward{sectSealTopStone, sectSealTopRep, sectSealTopExp}
	case 2:
		result.Tier, result.Reward = "refined", ArrayAlignReward{24, 8, 20}
	case 4:
		result.Tier, result.Reward = "steady", ArrayAlignReward{12, 4, 10}
	}
	return result
}

func (r Receipt) arrayAlignPayload() (string, error) {
	report := *r.ArrayAlign
	report.MAC = ""
	r.ArrayAlign = &report
	data, err := common.Marshal(r)
	return string(data), err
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

func (sv *Save) arrayAlignLedger() sectSealLedger[ArrayAlignAction, [3]int] {
	return sectSealLedger[ArrayAlignAction, [3]int]{
		save: sv, name: "array_align", state: sv.ArrayAlign, archive: &sv.ArrayAlignArchive,
		report:       func(r *Receipt) *ArrayAlignReport { return r.ArrayAlign },
		validReceipt: func(r Receipt) bool { return r.arrayAlignView() != nil },
	}
}

func (sv *Save) validArrayAlignEnvelope(data string) bool {
	return sv.arrayAlignLedger().validEnvelope(data)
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
	if !report.Reward.matches(report.Events) {
		return nil
	}
	v := newArrayAlignView(a.ExpectedDay, report.Solves, report.Initial, opt)
	v.Done, v.ArrayAlignResult = true, &result
	return v
}

func (sv *Save) ArrayAlignViewForDay(userID int, now int64, gameDay string) *ArrayAlignView {
	return sv.arrayAlignViewForDay(userID, now, gameDay, loadArrayAlignKeys())
}

func (sv *Save) arrayAlignViewForDay(userID int, now int64, gameDay string, keys arrayAlignKeyList) *ArrayAlignView {
	if sv == nil || sv.Hero == nil || sv.Sect == nil || len(keys) == 0 || !sv.sectSealAvailable(gameDay) {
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
	chain, ok := sv.arrayAlignLedger().receipts()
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
	v.Full = sv.sectSealFull(now)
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
	events, err := sv.grantSectSealReward(result.Reward, now, gameDay)
	if err != nil {
		return nil, nil, err
	}
	a.Moves = slices.Clone(a.Moves)
	report := &ArrayAlignReport{Action: a, Initial: v.Initial, Solves: v.Solves + 1, Reward: result.Reward, Events: slices.Clone(events)}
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
	head, err := r.sectSealDigest()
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
