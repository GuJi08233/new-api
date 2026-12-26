package wendao

import (
	"crypto/hmac"
	"encoding/hex"
	"fmt"
	"os"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

const (
	wardMoveLimit = 16
	wardTopStone  = 36
	wardTopOre    = 18
)

// 行为乾坤震巽，列为东南西北。行列式为 1，在 Z/4Z 上可逆。
var wardSeals = [4][4]int{
	{1, 1, 0, 0},
	{0, 1, 1, 0},
	{0, 0, 1, 1},
	{1, 1, 0, 1},
}

func replayWard(initial [4]int, moves []int) [4]int {
	for _, seal := range moves {
		for i, delta := range wardSeals[seal] {
			initial[i] = (initial[i] + delta) % 4
		}
	}
	return initial
}

type wardKey string

func activeWardKey() wardKey {
	if common.CryptoSecret != "" {
		return wardKey(common.CryptoSecret)
	}
	return wardKey(common.SessionSecret)
}

func (key wardKey) mac(userID int, domain, payload string) string {
	return common.GenerateHMACWithKey([]byte(key), fmt.Sprintf("wendao:tribulation-ward:v1:%s:%d:%s", domain, userID, payload))
}

// 轮换时将刚换下的密钥加到列表头。列表尾保留原出题密钥，直到 UTC 换日再移除。
// 这样只读 GET 和随后的 POST 跨节点、跨签名密钥仍使用同一盘。
func previousWardKeys() ([]wardKey, bool) {
	raw := os.Getenv("WENDAO_TRIBULATION_WARD_PREVIOUS_KEYS")
	if raw == "" {
		return nil, true
	}
	var keys []wardKey
	if !utf8.ValidString(raw) || common.UnmarshalJsonStr(raw, &keys) != nil || keys == nil {
		return nil, false
	}
	for _, key := range keys {
		if key == "" || strings.ContainsRune(string(key), utf8.RuneError) {
			return nil, false
		}
	}
	return keys, true
}

func wardBoardKey() wardKey {
	keys, ok := previousWardKeys()
	if !ok {
		return ""
	}
	if len(keys) != 0 {
		return keys[len(keys)-1]
	}
	return activeWardKey()
}

// 收据和进度始终用当前密钥签名；验签也接受仍受信任的历史密钥。
func verifiedWardKey(userID int, domain, payload, signature string) wardKey {
	key := activeWardKey()
	if key == "" || signature == "" {
		return ""
	}
	if hmac.Equal([]byte(signature), []byte(key.mac(userID, domain, payload))) {
		return key
	}
	previous, ok := previousWardKeys()
	if !ok {
		return ""
	}
	for _, old := range previous {
		if hmac.Equal([]byte(signature), []byte(old.mac(userID, domain, payload))) {
			return old
		}
	}
	return ""
}

// 每个字节恰好编码一个解向量。拒绝范围外的步数，从零逆推初盘，
// 在 135 个合格盘面间等概率选择。解向量只存在于出题过程中。
func (key wardKey) board(userID int, day string) ([4]int, int) {
	for block := 0; ; block++ {
		digest, _ := hex.DecodeString(key.mac(userID, "board", fmt.Sprintf("%s:%d", day, block)))
		for _, b := range digest {
			var initial [4]int
			par := 0
			for _, row := range wardSeals {
				n := int(b % 4)
				b >>= 2
				par += n
				for i, delta := range row {
					initial[i] = (initial[i] + 4 - n*delta) % 4
				}
			}
			if par >= 3 && par <= 6 {
				return initial, par
			}
		}
	}
}

// 从初始相位解出四枚镇印唯一的模四次数。任一非负解只能在此基础上加整轮。
func wardPar(initial [4]int) int {
	kun := (initial[0] - initial[1] + 4) % 4
	zhen := (8 - initial[2] - kun) % 4
	xun := (8 - initial[3] - zhen) % 4
	qian := (8 - initial[0] - xun) % 4
	return qian + kun + zhen + xun
}

type TribulationWardAction struct {
	RequestID   string `json:"request_id"`
	ExpectedDay string `json:"expected_day"`
	Moves       []int  `json:"moves"`
}

func (a TribulationWardAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) || a.Moves == nil || len(a.Moves) > wardMoveLimit {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	for _, n := range a.Moves {
		if n < 0 || n >= len(wardSeals) {
			return false
		}
	}
	return true
}

func (a *TribulationWardAction) UnmarshalJSON(data []byte) error {
	type wire TribulationWardAction
	var decoded wire
	obj := gjson.ParseBytes(data)
	if !utf8.Valid(data) || !validRelicFields(obj, "request_id", "expected_day", "moves") ||
		common.Unmarshal(data, &decoded) != nil || !TribulationWardAction(decoded).Valid() {
		return ErrStaleState
	}
	// [] 是主动保底，缺省、null、[null] 和 [-0] 均不能替代合法操作。
	tokens := obj.Get("moves").Array()
	if len(tokens) != len(decoded.Moves) {
		return ErrStaleState
	}
	for _, token := range tokens {
		if token.Type != gjson.Number || len(token.Raw) != 1 {
			return ErrStaleState
		}
	}
	*a = TribulationWardAction(decoded)
	return nil
}

func (a TribulationWardAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body TribulationWardAction
	}{"tribulation_ward", a})
}

type TribulationWardReward struct {
	Stone int     `json:"stone"`
	Ore   int     `json:"ore"`
	Exp   float64 `json:"exp"`
}

type TribulationWardResult struct {
	Final  [4]int                `json:"final"`
	Steps  int                   `json:"steps"`
	Tier   string                `json:"tier"`
	Reward TribulationWardReward `json:"reward"`
}

func wardResult(initial [4]int, par int, moves []int) TribulationWardResult {
	result := TribulationWardResult{Final: replayWard(initial, moves), Steps: len(moves)}
	// 同一终态下，每枚镇印的次数只能相差 4 的倍数。多一整轮是第一个非最优解。
	switch {
	case result.Final == [4]int{} && result.Steps <= par:
		result.Tier, result.Reward = "supreme", TribulationWardReward{wardTopStone, wardTopOre, 30}
	case result.Final == [4]int{} && result.Steps <= par+4:
		result.Tier, result.Reward = "refined", TribulationWardReward{24, 12, 20}
	default:
		result.Tier, result.Reward = "steady", TribulationWardReward{12, 6, 10}
	}
	return result
}

// 进度在归档过期后保留。每次定阵的私有手顺和结算事件只保存在收据中。
type TribulationWardState struct {
	Day    string `json:"day"`
	Solves int    `json:"solves"`
	Head   string `json:"head"`
	MAC    string `json:"mac"`
}

func (s TribulationWardState) payload() string {
	return fmt.Sprintf("%s:%d:%s", s.Day, s.Solves, s.Head)
}

type TribulationWardReport struct {
	Action TribulationWardAction `json:"action"`
	// 两位一门，签入初始相位而非解。旧收据没有该字段，沿用验签密钥复算。
	Board    uint8                 `json:"board,omitempty"`
	Solves   int                   `json:"solves"`
	Previous string                `json:"previous,omitempty"`
	Reward   TribulationWardReward `json:"reward"`
	Events   []Ev                  `json:"events,omitempty"`
	MAC      string                `json:"mac"`
}

func (r Receipt) wardPayload() (string, error) {
	report := *r.TribulationWard
	report.MAC = ""
	r.TribulationWard = &report
	data, err := common.Marshal(r)
	return string(data), err
}

type TribulationWardView struct {
	Day        string            `json:"day"`
	Initial    [4]int            `json:"initial"`
	Par        int               `json:"par"`
	Done       bool              `json:"done"`
	Full       bool              `json:"full,omitempty"`
	Solves     int               `json:"solves"`
	Milestones [3]ArrayMilestone `json:"milestones"`
	*TribulationWardResult
	History *TribulationWardView `json:"history,omitempty"`
}

func newWardView(day string, solves int, initial [4]int, par int) *TribulationWardView {
	v := &TribulationWardView{Day: day, Initial: initial, Par: par, Solves: solves}
	for i, at := range [...]int{1, 5, 15} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: solves >= at}
	}
	return v
}

func validWardMAC(value string) bool {
	if len(value) != 64 {
		return false
	}
	_, err := hex.DecodeString(value)
	return err == nil
}

// 在结构体解码吞掉重复键、未知字段和显式零值之前核对原始信封。
func (sv *Save) validWardEnvelope(data string) bool {
	seen := make(map[string]bool)
	valid := utf8.ValidString(data)
	gjson.Parse(data).ForEach(func(key, value gjson.Result) bool {
		for _, name := range []string{"tribulation_ward", "tribulation_ward_archive", "receipts"} {
			if !strings.EqualFold(key.Str, name) {
				continue
			}
			if seen[name] || name != key.Str || !valid {
				valid = false
				return false
			}
			seen[name] = true
			switch name {
			case "tribulation_ward":
				s := sv.TribulationWard
				if s == nil {
					valid = false
					return false
				}
				_, err := time.Parse(time.DateOnly, s.Day)
				valid = err == nil && s.Solves > 0 && validWardMAC(s.Head) && validWardMAC(s.MAC) &&
					validRelicFields(value, "day", "solves", "head", "mac")
			case "tribulation_ward_archive":
				valid = value.IsArray() && sv.TribulationWard != nil && sv.validWardReceipts(value, sv.TribulationWardArchive, true)
			case "receipts":
				valid = value.Type == gjson.Null && sv.TribulationWard == nil ||
					value.IsArray() && sv.validWardReceipts(value, sv.Receipts, false)
			}
			break
		}
		return valid
	})
	if !valid {
		return false
	}
	_, ok := sv.wardReceipts()
	return ok
}

func (sv *Save) validWardReceipts(raw gjson.Result, list []Receipt, archive bool) bool {
	items := raw.Array()
	if len(items) != len(list) {
		return false
	}
	for i, item := range items {
		report := list[i].TribulationWard
		if report == nil && !archive {
			hidden := false
			item.ForEach(func(key, _ gjson.Result) bool {
				hidden = strings.EqualFold(key.Str, "tribulation_ward")
				return !hidden
			})
			if hidden {
				return false
			}
			continue
		}
		body := item.Get("tribulation_ward")
		reward := body.Get("reward")
		if report == nil || sv.TribulationWard == nil || report.Action.RequestID != list[i].Id || list[i].Sum == "" ||
			!item.Get("at").Exists() || !validRelicFields(item, "id", "sum", "at", "tribulation_ward") ||
			!validRelicFields(body, "action", "board", "solves", "previous", "reward", "events", "mac") ||
			body.Get("board").Exists() != (report.Board != 0) ||
			!report.Action.Valid() || report.Solves <= 0 || !validWardMAC(report.MAC) ||
			(report.Previous != "" && !validWardMAC(report.Previous)) ||
			body.Get("previous").Exists() != (report.Previous != "") ||
			!validRelicFields(reward, "stone", "ore", "exp") || !reward.Get("exp").Exists() ||
			report.Reward.Stone <= 0 || report.Reward.Ore <= 0 || len(report.Events) < 2 {
			return false
		}
		sum, err := report.Action.sum()
		if err != nil || sum != list[i].Sum || report.Action.ExpectedDay != time.Unix(list[i].At, 0).UTC().Format(time.DateOnly) {
			return false
		}
		if report.Board != 0 && report.view(report.initial()) == nil {
			return false
		}
		events := body.Get("events").Array()
		if len(events) != len(report.Events) {
			return false
		}
		for j, event := range events {
			ev := report.Events[j]
			if ev.K == "" || !validRelicFields(event, "k", "s", "n", "exp") || event.Get("s").Exists() != (ev.S != "") ||
				event.Get("n").Exists() != (ev.N != 0) || event.Get("exp").Exists() != (ev.Exp != 0) {
				return false
			}
		}
	}
	return true
}

// 只从已验签的收据重放，返回当时的公开战报，不带手顺和后续进度。
func (r *Receipt) wardView(userID int) *TribulationWardView {
	report := r.TribulationWard
	if report == nil || report.Solves <= 0 {
		return nil
	}
	a := report.Action
	if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) {
		return nil
	}
	sum, err := a.sum()
	if err != nil || sum != r.Sum {
		return nil
	}
	payload, err := r.wardPayload()
	if err != nil {
		return nil
	}
	key := verifiedWardKey(userID, "receipt", payload, report.MAC)
	if key == "" {
		return nil
	}
	initial := report.initial()
	if report.Board == 0 {
		initial, _ = key.board(userID, a.ExpectedDay)
	}
	return report.view(initial)
}

func (report *TribulationWardReport) initial() (initial [4]int) {
	for i := range initial {
		initial[i] = int(report.Board >> (2 * i) & 3)
	}
	return initial
}

// ParseSave 没有账号上下文，也能按已存初盘核验档位、奖励和事件。对外返回前仍须验签。
func (report *TribulationWardReport) view(initial [4]int) *TribulationWardView {
	par := wardPar(initial)
	if par < 3 || par > 6 {
		return nil
	}
	v := newWardView(report.Action.ExpectedDay, report.Solves, initial, par)
	result := wardResult(initial, par, report.Action.Moves)
	got, want := report.Reward, result.Reward
	if got.Stone != want.Stone || got.Ore != want.Ore || !(got.Exp >= 0 && got.Exp <= want.Exp) {
		return nil
	}
	gains := []Ev{{K: "res", S: "stone", N: got.Stone}, {K: "res", S: "ore", N: got.Ore}}
	if got.Exp > 0 {
		gains = append(gains, Ev{K: "hero_exp", N: int(got.Exp), Exp: got.Exp})
	}
	n := len(report.Events) - len(gains)
	if n < 0 || !validHeroSettlement(report.Events[:n]) || !slices.Equal(report.Events[n:], gains) {
		return nil
	}
	result.Reward = got
	v.Done, v.TribulationWardResult = true, &result
	return v
}

// 通用窗口和专属归档合起来至多两日。先检查归属和前驱，防止其他动作的 Admit 清掉异常记录。
func (sv *Save) wardReceipts() ([]*Receipt, bool) {
	state := sv.TribulationWard
	ids := make(map[string]bool)
	var chain []*Receipt
	for index, list := range [][]Receipt{sv.TribulationWardArchive, sv.Receipts} {
		for i := range list {
			r := &list[i]
			if index == 1 && r.TribulationWard == nil {
				continue
			}
			if r.TribulationWard == nil || state == nil || ids[r.Id] || len(chain) >= 2 ||
				r.At < 0 || sv.Sect == nil || r.At < sv.Sect.Created {
				return nil, false
			}
			if len(chain) > 0 {
				prev := chain[len(chain)-1]
				if r.At/86400 != prev.At/86400+1 || r.TribulationWard.Solves != prev.TribulationWard.Solves+1 ||
					r.TribulationWard.Previous != prev.TribulationWard.MAC {
					return nil, false
				}
			}
			ids[r.Id] = true
			chain = append(chain, r)
		}
	}
	for i := range sv.Receipts {
		if r := &sv.Receipts[i]; ids[r.Id] && r.TribulationWard == nil {
			return nil, false
		}
	}
	for _, archive := range sv.dailyReceiptArchives() {
		if archive == &sv.TribulationWardArchive {
			continue
		}
		for i := range *archive {
			if r := &(*archive)[i]; ids[r.Id] || r.TribulationWard != nil {
				return nil, false
			}
		}
	}
	if len(chain) > 0 {
		last := chain[len(chain)-1].TribulationWard
		if last.Action.ExpectedDay != state.Day || last.Solves != state.Solves || last.MAC != state.Head {
			return nil, false
		}
	}
	return chain, true
}

// 先核对归档，再核对通用窗口，最后才允许 Admit 淘汰过期收据。
func (sv *Save) TribulationWardViewForDay(userID int, now int64, gameDay string) *TribulationWardView {
	if sv == nil || sv.Hero == nil || sv.Sect == nil || activeWardKey() == "" {
		return nil
	}
	h, res := sv.Hero, sv.Sect.Res
	week, _ := WeekOf(gameDay)
	if week == "" || h.Day > gameDay || sv.dailyAheadOf(gameDay) || h.Tower.aheadOf(week) ||
		(h.Weekly != nil && h.Weekly.Week > week) || res.Stone < 0 || res.Ore < 0 || res.Herb < 0 || res.Rep < 0 ||
		h.Realm < 0 || h.Realm > MaxRealm || h.Layer < 1 || h.Layer > MaxLayer || !(h.Exp >= 0 && h.Exp <= ExpNeed(h.Realm, h.Layer)) {
		return nil
	}
	state := sv.TribulationWard
	last, solves := "", 0
	if state != nil {
		last, solves = state.Day, state.Solves
		if last == "" || solves <= 0 || state.Head == "" || verifiedWardKey(userID, "progress", state.payload(), state.MAC) == "" {
			return nil
		}
	}
	day := sv.elementBoardDay(userID, now, last)
	if day == "" {
		return nil
	}
	chain, ok := sv.wardReceipts()
	if !ok {
		return nil
	}
	var latest *TribulationWardView
	for _, r := range chain {
		// 昨日的前驱可能已经过期，今日的前驱一定还在窗口里。
		if r.At > now || (last == day && len(chain) == 1 && r.TribulationWard.Previous != "") {
			return nil
		}
		latest = r.wardView(userID)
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
	key := wardBoardKey()
	if key == "" {
		return nil
	}
	initial, par := key.board(userID, day)
	v := newWardView(day, solves, initial, par)
	if last == yesterday {
		v.History = latest
	}
	top := Cost{Stone: wardTopStone, Ore: wardTopOre}
	v.Full = top.cappedByStock(res) != top
	return v
}

func (sv *Save) ApplyTribulationWard(a TribulationWardAction, userID int, now int64, gameDay string) (*TribulationWardView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil, nil, ErrUnavailable
	}
	v := sv.TribulationWardViewForDay(userID, now, gameDay)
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
	if r != nil && r.TribulationWard != nil && r.At/86400 >= now/86400-1 {
		old := r.TribulationWard.Action
		if r.Sum != sum || a.ExpectedDay != old.ExpectedDay || !slices.Equal(a.Moves, old.Moves) {
			return nil, nil, ErrRequestReused
		}
		return r.wardView(userID), slices.Clone(r.TribulationWard.Events), ErrReplayed
	}
	if a.ExpectedDay != v.Day || v.Done {
		return nil, nil, ErrStaleState
	}
	// 未到试算步骤就按最高档统一拒绝，不能用满包反复探测，也不清理旧窗口。
	if v.Full {
		return nil, nil, ErrItemLimit
	}
	if sv.Hero.Battle != nil || (sv.Duels != nil && sv.Duels.Active != nil) {
		return nil, nil, ErrUnavailable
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
	result := wardResult(v.Initial, v.Par, a.Moves)
	reward := &result.Reward
	reward.Exp = min(reward.Exp, sv.Hero.expCapacity())
	events = append(events, sv.Hero.addExp(reward.Exp)...)
	events = append(events, sv.Sect.gain(Cost{Stone: reward.Stone, Ore: reward.Ore})...)
	if reward.Exp > 0 {
		events = append(events, Ev{K: "hero_exp", N: int(reward.Exp), Exp: reward.Exp})
	}
	a.Moves = slices.Clone(a.Moves)
	report := &TribulationWardReport{Action: a, Solves: v.Solves + 1, Reward: *reward, Events: slices.Clone(events)}
	for i, phase := range v.Initial {
		report.Board |= uint8(phase) << (2 * i)
	}
	if v.History != nil {
		report.Previous = sv.TribulationWard.Head
	}
	r = sv.Receipt(a.RequestID)
	r.TribulationWard = report
	payload, err := r.wardPayload()
	if err != nil {
		return nil, nil, err
	}
	key := activeWardKey()
	report.MAC = key.mac(userID, "receipt", payload)
	state := &TribulationWardState{Day: v.Day, Solves: report.Solves, Head: report.MAC}
	state.MAC = key.mac(userID, "progress", state.payload())
	sv.TribulationWard = state
	settled := r.wardView(userID)
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
