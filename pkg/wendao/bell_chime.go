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

const bellChimeMaxSteps = 10

// 羽、商、宫依次为 0、1、2。敲钟推进自身及左右邻钟，逆推初盘时每次加 2。
var bellChimeGoal = [5]int{2, 2, 2, 2, 2}

func bellChimeStep(board [5]int, bell, delta int) [5]int {
	for _, i := range [...]int{(bell + 4) % 5, bell, (bell + 1) % 5} {
		board[i] = (board[i] + delta) % 3
	}
	return board
}

func replayBellChime(initial [5]int, moves []int) [5]int {
	for _, bell := range moves {
		initial = bellChimeStep(initial, bell, 1)
	}
	return initial
}

// 三邻矩阵行列式为 3，模 3 不可逆。从全宫沿逆边 BFS，首次到达即最少正向敲击数。
// 依固定钟序收集 60 个 3–4 步初盘，抽题顺序不能依赖 map 遍历。
var bellChimeDistance, bellChimeBoards = func() (map[[5]int]int, [][5]int) {
	distance := map[[5]int]int{bellChimeGoal: 0}
	queue := [][5]int{bellChimeGoal}
	var boards [][5]int
	for head := 0; head < len(queue); head++ {
		board := queue[head]
		for bell := range board {
			next := bellChimeStep(board, bell, 2)
			if _, seen := distance[next]; seen {
				continue
			}
			distance[next] = distance[board] + 1
			queue = append(queue, next)
			if distance[next] >= 3 && distance[next] <= 4 {
				boards = append(boards, next)
			}
		}
	}
	return distance, boards
}()

type bellChimeKeyList []string

func loadBellChimeKeys() bellChimeKeyList {
	return loadDailySealKeys("WENDAO_BELL_CHIME_PREVIOUS_KEYS")
}

func bellChimeMAC(key string, userID int, domain, payload string) string {
	return common.GenerateHMACWithKey([]byte(key), fmt.Sprintf("wendao:bell-chime:v1:%s:%d:%s", domain, userID, payload))
}

func (keys bellChimeKeyList) verify(userID int, domain, payload, signature string) bool {
	for _, key := range keys {
		if hmac.Equal([]byte(signature), []byte(bellChimeMAC(key, userID, domain, payload))) {
			return true
		}
	}
	return false
}

func (keys bellChimeKeyList) board(userID int, day string) ([5]int, int) {
	n := len(bellChimeBoards)
	for block := 0; ; block++ {
		digest, _ := hex.DecodeString(bellChimeMAC(keys[len(keys)-1], userID, "board", fmt.Sprintf("%s:%d", day, block)))
		for _, sample := range digest {
			if int(sample) < 256/n*n {
				initial := bellChimeBoards[int(sample)%n]
				return initial, bellChimeDistance[initial]
			}
		}
	}
}

type BellChimeAction struct {
	RequestID   string `json:"request_id"`
	ExpectedDay string `json:"expected_day"`
	Moves       []int  `json:"moves"`
}

func (a BellChimeAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) || len(a.Moves) == 0 || len(a.Moves) > bellChimeMaxSteps {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	for _, bell := range a.Moves {
		if bell < 0 || bell >= 5 {
			return false
		}
	}
	return true
}

func (a *BellChimeAction) UnmarshalJSON(data []byte) error {
	type wire BellChimeAction
	var decoded wire
	if !utf8.Valid(data) || common.Unmarshal(data, &decoded) != nil || !BellChimeAction(decoded).Valid() {
		return ErrStaleState
	}
	obj := gjson.ParseBytes(data)
	if !validRelicFields(obj, "request_id", "expected_day", "moves") {
		return ErrStaleState
	}
	// null 和 -0 解码到 int 后都会变成合法的第 0 口钟。
	items := obj.Get("moves").Array()
	if len(items) != len(decoded.Moves) {
		return ErrStaleState
	}
	for _, bell := range items {
		if bell.Type != gjson.Number || bell.Raw == "-0" {
			return ErrStaleState
		}
	}
	*a = BellChimeAction(decoded)
	return nil
}

func (a BellChimeAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body BellChimeAction
	}{"bell_chime", a})
}

type BellChimeReward = sectSealReward
type BellChimeState = sectSealState
type BellChimeReport = sectSealReport[BellChimeAction, [5]int]

type BellChimeResult struct {
	Final  [5]int          `json:"final"`
	Steps  int             `json:"steps"`
	Tier   string          `json:"tier"`
	Reward BellChimeReward `json:"reward"`
}

func bellChimeResult(initial [5]int, par int, moves []int) BellChimeResult {
	final := replayBellChime(initial, moves)
	result := BellChimeResult{Final: final, Steps: len(moves)}
	if final != bellChimeGoal {
		return result
	}
	// 同一口钟连敲三次可还原，但不同的解也可能只相差一步。
	switch len(moves) - par {
	case 0:
		result.Tier, result.Reward = "supreme", BellChimeReward{sectSealTopStone, sectSealTopRep, sectSealTopExp}
	case 1, 2, 3:
		result.Tier, result.Reward = "refined", BellChimeReward{24, 8, 20}
	case 4, 5, 6:
		result.Tier, result.Reward = "steady", BellChimeReward{12, 4, 10}
	}
	return result
}

func (r Receipt) bellChimePayload() (string, error) {
	report := *r.BellChime
	report.MAC = ""
	r.BellChime = &report
	data, err := common.Marshal(r)
	return string(data), err
}

type BellChimeView struct {
	Day        string            `json:"day"`
	Initial    [5]int            `json:"initial"`
	Par        int               `json:"par"`
	Done       bool              `json:"done"`
	Full       bool              `json:"full,omitempty"`
	Solves     int               `json:"solves"`
	Milestones [3]ArrayMilestone `json:"milestones"`
	*BellChimeResult
	History *BellChimeView `json:"history,omitempty"`
}

func newBellChimeView(day string, solves int, initial [5]int, opt int) *BellChimeView {
	v := &BellChimeView{Day: day, Initial: initial, Par: opt, Solves: solves}
	for i, at := range [...]int{1, 5, 15} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: solves >= at}
	}
	return v
}

func hasBellChimeKey(data string) bool {
	if strings.Contains(data, `\u`) || strings.Contains(data, "ſ") {
		return true
	}
	for {
		before, after, ok := strings.Cut(data, "_")
		if !ok {
			return false
		}
		if len(before) >= 5 && len(after) >= 5 && strings.EqualFold(before[len(before)-5:], `"bell`) && strings.EqualFold(after[:5], "chime") {
			return true
		}
		data = after
	}
}

func (sv *Save) bellChimeLedger() sectSealLedger[BellChimeAction, [5]int] {
	return sectSealLedger[BellChimeAction, [5]int]{
		save: sv, name: "bell_chime", state: sv.BellChime, archive: &sv.BellChimeArchive,
		report:       func(r *Receipt) *BellChimeReport { return r.BellChime },
		validReceipt: func(r Receipt) bool { return r.bellChimeView() != nil },
	}
}

func (sv *Save) validBellChimeEnvelope(data string) bool {
	return sv.bellChimeLedger().validEnvelope(data)
}

func (r Receipt) bellChimeView() *BellChimeView {
	if r.BellChime == nil || r.BellChime.Solves <= 0 {
		return nil
	}
	report := r.BellChime
	a := report.Action
	if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) {
		return nil
	}
	opt := bellChimeDistance[report.Initial]
	if opt < 3 || opt > 4 || (report.Solves == 1 && report.Previous != "") {
		return nil
	}
	result := bellChimeResult(report.Initial, opt, a.Moves)
	if result.Tier == "" || report.Reward != result.Reward {
		return nil
	}
	if sum, err := a.sum(); err != nil || sum != r.Sum {
		return nil
	}
	if !report.Reward.matches(report.Events) {
		return nil
	}
	v := newBellChimeView(a.ExpectedDay, report.Solves, report.Initial, opt)
	v.Done, v.BellChimeResult = true, &result
	return v
}

// CanPlayBellChime 与宗门概览的开宗条件一致。散修的储物处也有 Sect，但没有主殿。
func (sv *Save) CanPlayBellChime() bool {
	return sv != nil && sv.Hero != nil && sv.Sect != nil && sv.Sect.IsFounded()
}

func (sv *Save) BellChimeViewForDay(userID int, now int64, gameDay string) *BellChimeView {
	return sv.bellChimeViewForDay(userID, now, gameDay, loadBellChimeKeys())
}

func (sv *Save) bellChimeViewForDay(userID int, now int64, gameDay string, keys bellChimeKeyList) *BellChimeView {
	if !sv.CanPlayBellChime() || len(keys) == 0 || !sv.sectSealAvailable(gameDay) {
		return nil
	}
	state := sv.BellChime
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
	// 有些操作只记收据，不推进 Seen、Hero.Last 或 Sect.Last。回拨时不能补领旧盘或重放过期奖励。
	for _, list := range append(sv.dailyReceiptArchives(), &sv.Receipts) {
		for i := range *list {
			if (*list)[i].At > now {
				return nil
			}
		}
	}
	chain, ok := sv.bellChimeLedger().receipts()
	if !ok {
		return nil
	}
	var latest *BellChimeView
	for _, r := range chain {
		if last == day && len(chain) == 1 && r.BellChime.Previous != "" {
			return nil
		}
		payload, err := r.bellChimePayload()
		if err != nil || !keys.verify(userID, "receipt", payload, r.BellChime.MAC) {
			return nil
		}
		latest = r.bellChimeView()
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
	v := newBellChimeView(day, solves, initial, opt)
	if last == yesterday {
		v.History = latest
	}
	v.Full = sv.sectSealFull(now)
	return v
}

func (sv *Save) ApplyBellChime(a BellChimeAction, userID int, now int64, gameDay string) (*BellChimeView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if !sv.CanPlayBellChime() {
		return nil, nil, ErrUnavailable
	}
	keys := loadBellChimeKeys()
	v := sv.bellChimeViewForDay(userID, now, gameDay, keys)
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
	if r != nil && r.BellChime != nil && r.At/86400 >= now/86400-1 {
		old := r.BellChime.Action
		if r.Sum != sum || a.ExpectedDay != old.ExpectedDay || !slices.Equal(a.Moves, old.Moves) {
			return nil, nil, ErrRequestReused
		}
		return r.bellChimeView(), slices.Clone(r.BellChime.Events), ErrReplayed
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
	result := bellChimeResult(v.Initial, v.Par, a.Moves)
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
	report := &BellChimeReport{Action: a, Initial: v.Initial, Solves: v.Solves + 1, Reward: result.Reward, Events: slices.Clone(events)}
	if v.History != nil {
		report.Previous = sv.BellChime.Head
	}
	r = sv.Receipt(a.RequestID)
	r.BellChime = report
	payload, err := r.bellChimePayload()
	if err != nil {
		return nil, nil, err
	}
	report.MAC = bellChimeMAC(keys[0], userID, "receipt", payload)
	head, err := r.sectSealDigest()
	if err != nil {
		return nil, nil, err
	}
	state := &BellChimeState{Day: v.Day, Solves: report.Solves, Head: head}
	state.MAC = bellChimeMAC(keys[0], userID, "progress", state.payload())
	sv.BellChime = state
	settled := r.bellChimeView()
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
