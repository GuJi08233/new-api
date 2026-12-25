package wendao

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"math"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const allSealsLit = 0x1ff

// 第 0 位是左上角。每行三位，十字不能越过行边界。
var sealCross = [9]int{
	0b000_001_011, 0b000_010_111, 0b000_100_110,
	0b001_011_001, 0b010_111_010, 0b100_110_100,
	0b011_001_000, 0b111_010_000, 0b110_100_000,
}

type sealPath struct {
	distance int
	cell     int // 从该盘面向全亮走一步
}

// 反转可逆，从全亮出发做一次 BFS 就得到全部 512 个盘面的最短距离。
// 每日生成只查距离，结算通过后才沿父边还原参考走法。
var sealPaths = func() [512]sealPath {
	var paths [512]sealPath
	queue := make([]int, 1, len(paths))
	queue[0] = allSealsLit
	for head := 0; head < len(queue); head++ {
		mask := queue[head]
		for cell, cross := range sealCross {
			next := mask ^ cross
			if next == allSealsLit || paths[next].distance != 0 {
				continue
			}
			paths[next] = sealPath{paths[mask].distance + 1, cell}
			queue = append(queue, next)
		}
	}
	return paths
}()

// 初盘是公开信息。以固定版本、玩家和 UTC 日为种子，生成规则不依赖收据密钥。
func talismanBoard(userID int, day string) (int, int) {
	digest := sha256.Sum256([]byte(fmt.Sprintf("wendao:talisman-seal:v1:%d:%s", userID, day)))
	seed := binary.LittleEndian.Uint64(digest[:8])
	par := 3 + int(seed%2)
	seed /= 2
	mask := allSealsLit
	cells := sealCross
	for i := range par {
		n := uint64(len(cells) - i)
		j := i + int(seed%n)
		seed /= n
		cells[i], cells[j] = cells[j], cells[i]
		mask ^= cells[i]
	}
	if sealPaths[mask].distance != par {
		return 0, 0
	}
	return mask, par
}

type TalismanMoves []int

// 合法格号恰好是一个十进制数字。null、-0、小数和指数写法都不能变成合法落子。
func (m *TalismanMoves) UnmarshalJSON(data []byte) error {
	var raw []json.RawMessage
	if common.Unmarshal(data, &raw) != nil || len(raw) == 0 || len(raw) > 9 {
		return ErrAction
	}
	moves := make(TalismanMoves, len(raw))
	for i, token := range raw {
		if len(token) != 1 || token[0] < '0' || token[0] > '8' {
			return ErrAction
		}
		moves[i] = int(token[0] - '0')
	}
	*m = moves
	return nil
}

type TalismanSealAction struct {
	ExpectedDay string        `json:"expected_day"`
	Moves       TalismanMoves `json:"moves"`
	RequestID   string        `json:"request_id,omitempty"`
}

func (a TalismanSealAction) Valid() bool {
	if !validTemperID(a.RequestID) || len(a.Moves) < 1 || len(a.Moves) > 9 {
		return false
	}
	for _, cell := range a.Moves {
		if cell < 0 || cell >= len(sealCross) {
			return false
		}
	}
	_, err := time.Parse(time.DateOnly, a.ExpectedDay)
	return err == nil
}

func (a TalismanSealAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string             `json:"kind"`
		Body TalismanSealAction `json:"body"`
	}{"talisman_seal", a})
}

type TalismanSealReward struct {
	Stone   int  `json:"stone"`
	Herb    int  `json:"herb"`
	Essence int  `json:"essence"`
	Capped  bool `json:"capped,omitempty"`
}

// 只保存已结算的最后一日。初盘、品阶和最短解都由原始落子重新推演。
type TalismanSealState struct {
	Day       string             `json:"day"`
	RequestID string             `json:"request_id"`
	Moves     TalismanMoves      `json:"moves"`
	Solves    int                `json:"solves"`
	Reward    TalismanSealReward `json:"reward"`
	Proof     string             `json:"proof,omitempty"`
}

// 永久进度和窗口收据分别认证。即使两处实收及事件被一起改写，或收据已过期，
// 也能校验玩家、印序与累计数。收据还绑定时间、请求摘要和完整事件列表。
// 部署节点须共享持久的 CRYPTO_SECRET（缺省使用 SESSION_SECRET）。
func (s TalismanSealState) signature(userID int, r *Receipt) (string, error) {
	s.Proof = ""
	var payload any = s
	kind := "progress"
	if r != nil {
		snapshot := *r
		snapshot.TalismanSeal = &s
		payload, kind = snapshot, "receipt"
	}
	data, err := common.Marshal(payload)
	if err != nil {
		return "", err
	}
	return common.GenerateHMAC(fmt.Sprintf("wendao:talisman-seal:v1:%s:%d:%s", kind, userID, data)), nil
}

func (s *TalismanSealState) UnmarshalJSON(data []byte) error {
	type stored TalismanSealState
	// 零次天工、某项零入库是合法记录，不能把缺失或 null 也当成零。
	state := stored{Solves: -1, Reward: TalismanSealReward{Stone: -1, Herb: -1, Essence: -1}}
	if common.Unmarshal(data, &state) != nil {
		return ErrStaleState
	}
	*s = TalismanSealState(state)
	return nil
}

type TalismanSealView struct {
	Day            string              `json:"day"`
	InitialMask    int                 `json:"initial_mask"`
	Par            int                 `json:"par"`
	Done           bool                `json:"done"`
	Solves         int                 `json:"solves"`
	Milestones     [4]ArrayMilestone   `json:"milestones"`
	Moves          []int               `json:"moves,omitempty"`
	Grade          string              `json:"grade,omitempty"`
	Reward         *TalismanSealReward `json:"reward,omitempty"`
	ReferenceMoves []int               `json:"reference_moves,omitempty"`
}

func sealPayout(mask, par int, moves []int) (string, TalismanSealReward) {
	for _, cell := range moves {
		mask ^= sealCross[cell]
	}
	if mask != allSealsLit {
		return "plain", TalismanSealReward{Stone: 20, Herb: 10, Essence: 2}
	}
	if len(moves) > par {
		return "fine", TalismanSealReward{Stone: 40, Herb: 20, Essence: 5}
	}
	return "supreme", TalismanSealReward{Stone: 68, Herb: 34, Essence: 9}
}

func (s *TalismanSealState) view(userID int, day string) *TalismanSealView {
	mask, par := talismanBoard(userID, day)
	if par == 0 {
		return nil
	}
	v := &TalismanSealView{Day: day, InitialMask: mask, Par: par}
	if s != nil {
		v.Solves = s.Solves
	}
	for i, at := range [...]int{1, 3, 7, 15} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: v.Solves >= at}
	}
	if s == nil || s.Day != day {
		return v
	}
	v.Done, v.Moves = true, slices.Clone(s.Moves)
	v.Grade, _ = sealPayout(mask, par, v.Moves)
	reward := s.Reward
	v.Reward = &reward
	for mask != allSealsLit {
		cell := sealPaths[mask].cell
		v.ReferenceMoves = append(v.ReferenceMoves, cell)
		mask ^= sealCross[cell]
	}
	return v
}

// 只有原始走法、品阶、累计数和实收相符才承认终局。
func (s *TalismanSealState) verifiedGrade(userID int, r *Receipt) string {
	a := TalismanSealAction{s.Day, s.Moves, s.RequestID}
	if !a.Valid() || s.Solves < 0 || s.Proof == "" {
		return ""
	}
	proof, err := s.signature(userID, r)
	if err != nil || !hmac.Equal([]byte(proof), []byte(s.Proof)) {
		return ""
	}
	mask, par := talismanBoard(userID, s.Day)
	grade, want := sealPayout(mask, par, s.Moves)
	got := s.Reward
	if par == 0 || (grade == "supreme" && s.Solves == 0) ||
		got.Stone < 0 || got.Stone > want.Stone || got.Herb < 0 || got.Herb > want.Herb ||
		got.Essence < 0 || got.Essence > want.Essence || got.Stone+got.Herb+got.Essence == 0 ||
		got.Capped != (got.Stone != want.Stone || got.Herb != want.Herb || got.Essence != want.Essence) {
		return ""
	}
	return grade
}

func (s *TalismanSealState) validReceipt(r *Receipt, userID int) bool {
	if r.Id != s.RequestID || time.Unix(r.At, 0).UTC().Format(time.DateOnly) != s.Day {
		return false
	}
	grade := s.verifiedGrade(userID, r)
	if grade == "" {
		return false
	}
	sum, err := (TalismanSealAction{s.Day, s.Moves, s.RequestID}).sum()
	if err != nil || sum != r.Sum {
		return false
	}
	events := r.TalismanSealEvents
	for _, ev := range [...]Ev{
		{K: "hero_talisman_seal", S: grade, N: len(s.Moves)},
		{K: "hero_essence", N: s.Reward.Essence},
		{K: "res", S: "herb", N: s.Reward.Herb},
		{K: "res", S: "stone", N: s.Reward.Stone},
	} {
		if ev.N == 0 {
			continue
		}
		if len(events) == 0 || events[len(events)-1] != ev {
			return false
		}
		events = events[:len(events)-1]
	}
	return validHeroSettlement(events)
}

// 今日和昨日的收据必须与最近一次结印相符。只剩一方、未来归档、重复结算均封盘。
func (sv *Save) TalismanSealView(userID int, now int64) *TalismanSealView {
	if sv == nil || sv.Hero == nil {
		return nil
	}
	s := sv.TalismanSeal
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
	confirmed := make(map[string]*TalismanSealState, 2)
	for list, receipts := range [][]Receipt{sv.Receipts, sv.TalismanSealArchive} {
		for i := range receipts {
			r := &receipts[i]
			prev := r.TalismanSeal
			if prev == nil && list == 0 && len(r.TalismanSealEvents) == 0 {
				continue
			}
			if prev == nil || r.At < 0 || r.At < sv.Sect.Created || r.At > now || prev.Day > last ||
				!prev.validReceipt(r, userID) || confirmed[prev.Day] != nil {
				return nil
			}
			confirmed[prev.Day] = prev
		}
	}
	if record := confirmed[last]; last >= yesterday || record != nil {
		if record == nil || record.RequestID != s.RequestID || record.Reward != s.Reward ||
			record.Solves != s.Solves || !slices.Equal(record.Moves, s.Moves) {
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
	return s.view(userID, day)
}

// SettleTalismanSeal 在存档锁内执行。重发先核对摘要，只回放当日实收，不推进日历或闭关。
func (sv *Save) SettleTalismanSeal(a TalismanSealAction, userID int, now int64, day, yesterday string) (*TalismanSealView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil, nil, ErrUnavailable
	}
	v := sv.TalismanSealView(userID, now)
	if v == nil || sv.Hero.Day > day || sv.dailyAheadOf(day) {
		return nil, nil, ErrStaleState
	}
	// 只有上面视图检查过的两个窗口可以提供战报，不能从其他玩法的归档取出快照。
	r := sv.Receipt(a.RequestID)
	if r == nil {
		for i := range sv.TalismanSealArchive {
			if sv.TalismanSealArchive[i].Id == a.RequestID {
				r = &sv.TalismanSealArchive[i]
				break
			}
		}
	}
	if r != nil && r.TalismanSeal != nil && r.At/86400 >= now/86400-1 {
		// validReceipt 已核验编号和摘要。只读重放，避免清理窗口或移动其他玩法的收据。
		state := r.TalismanSeal
		if state.Day != a.ExpectedDay || !slices.Equal(state.Moves, a.Moves) {
			return nil, nil, ErrRequestReused
		}
		return state.view(userID, a.ExpectedDay), slices.Clone(r.TalismanSealEvents), ErrReplayed
	}
	if v.Done || v.Day != a.ExpectedDay {
		return nil, nil, ErrStaleState
	}
	if sv.Hero.Battle != nil {
		return nil, nil, ErrUnavailable
	}
	week, _ := WeekOf(day)
	if week == "" || sv.Hero.Tower.aheadOf(week) {
		return nil, nil, ErrStaleState
	}
	// 三档共用同一容量门槛。在判分和占用编号前拒绝全满，部分满仓逐项裁剪。
	res, essence := sv.Sect.Res, sv.Hero.Essence
	if res.Stone < 0 || res.Herb < 0 || res.Ore < 0 || res.Rep < 0 || essence < 0 {
		return nil, nil, ErrStaleState
	}
	if res.Stone == math.MaxInt && res.Herb == math.MaxInt && essence == math.MaxInt {
		return nil, nil, ErrItemLimit
	}
	sum, err := a.sum()
	if err != nil {
		return nil, nil, err
	}
	if err := sv.Admit(a.RequestID, sum, now); err != nil {
		if err == ErrReplayed {
			// 仅有通用请求摘要，缺少已认证的结算快照。
			return nil, nil, ErrStaleState
		}
		return nil, nil, err
	}
	sv.RollSaveDaily(day, yesterday)
	events, err := sv.HeroApply(HeroAction{Type: "sync"}, now, day, 0)
	if err != nil {
		return nil, nil, err
	}
	grade, want := sealPayout(v.InitialMask, v.Par, a.Moves)
	got := TalismanSealReward{
		Stone:   stockGain(res.Stone, want.Stone),
		Herb:    stockGain(res.Herb, want.Herb),
		Essence: stockGain(essence, want.Essence),
	}
	got.Capped = got != want
	s := &TalismanSealState{Day: v.Day, RequestID: a.RequestID, Moves: slices.Clone(a.Moves), Solves: v.Solves, Reward: got}
	if grade == "supreme" {
		s.Solves += stockGain(s.Solves, 1)
	}
	s.Proof, err = s.signature(userID, nil)
	if err != nil {
		return nil, nil, err
	}
	events = append(events, sv.Sect.gain(Cost{Stone: got.Stone, Herb: got.Herb})...)
	if got.Essence > 0 {
		sv.Hero.Essence += got.Essence
		events = append(events, Ev{K: "hero_essence", N: got.Essence})
	}
	events = append(events, Ev{K: "hero_talisman_seal", S: grade, N: len(a.Moves)})
	sv.TalismanSeal = s
	snapshot := *s
	snapshot.Moves = slices.Clone(s.Moves)
	r = sv.Receipt(a.RequestID)
	r.TalismanSeal, r.TalismanSealEvents = &snapshot, slices.Clone(events)
	snapshot.Proof, err = snapshot.signature(userID, r)
	if err != nil {
		return nil, nil, err
	}
	return s.view(userID, v.Day), events, nil
}
