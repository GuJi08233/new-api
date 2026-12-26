package wendao

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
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
	graftMoveLimit = 24
	graftNorth     = 1
	graftEast      = 2
	graftSouth     = 4
	graftWest      = 8
)

// 从左上按行编号。四位依次为上、右、下、左，循环左移即顺时针转动。
// 一口端枝、对口直枝、邻口弯枝、三口三叉；没有空格或四叉。
type graftBoard [9]int

func turnBranch(mask int) int { return (mask<<1)&15 | mask>>3 }

func straightBranch(mask int) bool {
	return mask == graftNorth|graftSouth || mask == graftEast|graftWest
}

func (b graftBoard) solved(moves []int) bool {
	for _, cell := range moves {
		if cell < 0 || cell >= len(b) {
			return false
		}
		b[cell] = turnBranch(b[cell])
	}
	// 外侧只允许三果向上、主根向下。只检查右、下两邻即可覆盖每条内边。
	ports := 0
	for i, m := range b {
		if m < 1 || m >= 15 || (i < 3 && m&graftNorth == 0) || (i >= 6 && (m&graftSouth != 0) != (i == 7)) {
			return false
		}
		if (i%3 == 0 && m&graftWest != 0) || (i%3 == 2 && m&graftEast != 0) {
			return false
		}
		if i%3 != 2 && (m&graftEast != 0) != (b[i+1]&graftWest != 0) {
			return false
		}
		if i < 6 && (m&graftSouth != 0) != (b[i+3]&graftNorth != 0) {
			return false
		}
		ports += bits.OnesCount(uint(m))
	}
	// 4 个外口和 8 条内边，连通即为树。仅检查接缝会漏掉独立的闭环。
	if ports != 4+8*2 {
		return false
	}
	queue := make([]int, 1, len(b))
	queue[0] = 7
	seen := [9]bool{7: true}
	for head := 0; head < len(queue); head++ {
		i := queue[head]
		for dir, delta := range [...]int{-3, 1, 3, -1} {
			j := i + delta
			if b[i]&(1<<dir) != 0 && j >= 0 && j < len(b) && !seen[j] {
				seen[j] = true
				queue = append(queue, j)
			}
		}
	}
	return len(queue) == len(b)
}

// 从 12 条候选内边取 8 条，一次枚举全部可用终盘。顺序固定，出题不消费宗门随机数。
var graftTrees = func() []graftBoard {
	var trees []graftBoard
	for edges := range 1 << 12 {
		if bits.OnesCount(uint(edges)) != 8 {
			continue
		}
		b := graftBoard{0: graftNorth, 1: graftNorth, 2: graftNorth, 7: graftSouth}
		// 低六位是每行两条横边，高六位是前两行向下的纵边。
		for e := range 6 {
			if edges&(1<<e) != 0 {
				i := e + e/2
				b[i] |= graftEast
				b[i+1] |= graftWest
			}
			if edges&(1<<(e+6)) != 0 {
				b[e] |= graftSouth
				b[e+3] |= graftNorth
			}
		}
		if b.solved(nil) && slices.ContainsFunc(b[:], straightBranch) {
			trees = append(trees, b)
		}
	}
	return trees
}()

// 格子的端口数和直弯类型不会随旋转变化，读盘和重放只需检查同形终盘。
func (b graftBoard) shapes() [9]byte {
	var shapes [9]byte
	for i, m := range b {
		if straightBranch(m) {
			shapes[i] = 4
		} else {
			shapes[i] = byte(bits.OnesCount(uint(m)))
		}
	}
	return shapes
}

var graftTargets = func() map[[9]byte][]graftBoard {
	targets := make(map[[9]byte][]graftBoard, len(graftTrees))
	for _, tree := range graftTrees {
		shape := tree.shapes()
		targets[shape] = append(targets[shape], tree)
	}
	return targets
}()

// 每格旋转独立，命中目标的第一次即该格最小代价（直枝只需 0 或 1）。
// 对所有可由初盘旋出的合法树取最小总和，不把打乱的逆序当作最优解。
func (b graftBoard) shortest() []int {
	var best []int
	var path [27]int
targets:
	for _, target := range graftTargets[b.shapes()] {
		moves := path[:0]
		for i, mask := range b {
			for turn := 0; mask != target[i]; turn++ {
				if turn == 3 {
					continue targets
				}
				mask = turnBranch(mask)
				moves = append(moves, i)
			}
		}
		if best == nil || len(moves) < len(best) {
			best = slices.Clone(moves)
		}
	}
	return best
}

func dailyGraftBoard(userID int, day string) graftBoard {
	// 与进度、战报分域，不能只凭公开的玩家编号和日期重建终盘与打乱顺序。
	seed, _ := hex.DecodeString(spiritGraftMAC(userID, "board", day))
	return graftBoardFromSeed(seed)
}

func graftBoardFromSeed(seed []byte) graftBoard {
	b := graftTrees[int(binary.LittleEndian.Uint16(seed[:2]))%len(graftTrees)]
	// 无放回抽取 4..12 次逆时针旋转。直枝只放一个签，其他形状放三个，
	// 不会抽满一整圈。多转直枝两次、任意枝四次可分别达到良品和常品。
	cells := make([]int, 0, 27)
	for i, mask := range b {
		cells = append(cells, i)
		if !straightBranch(mask) {
			cells = append(cells, i, i)
		}
	}
	for n := range 4 + int(seed[2]%9) {
		j := int(seed[3+n]) % len(cells)
		i := cells[j]
		b[i] = b[i]>>1 | (b[i]&1)<<3
		cells[j] = cells[len(cells)-1]
		cells = cells[:len(cells)-1]
	}
	return b
}

type SpiritGraftAction struct {
	RequestID   string `json:"request_id"`
	ExpectedDay string `json:"expected_day"`
	Moves       []int  `json:"moves"`
}

func (a SpiritGraftAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) || len(a.Moves) < 1 || len(a.Moves) > graftMoveLimit {
		return false
	}
	for _, cell := range a.Moves {
		if cell < 0 || cell > 8 {
			return false
		}
	}
	_, err := time.Parse(time.DateOnly, a.ExpectedDay)
	return err == nil
}

func (a *SpiritGraftAction) UnmarshalJSON(data []byte) error {
	type stored SpiritGraftAction
	var step stored
	if !utf8.Valid(data) || common.Unmarshal(data, &step) != nil || !SpiritGraftAction(step).Valid() {
		return ErrStaleState
	}
	obj := gjson.ParseBytes(data)
	if !validRelicFields(obj, "request_id", "expected_day", "moves") {
		return ErrStaleState
	}
	// int 会把 null、-0 解作格号 0，逐项校验原始数字。
	moves := obj.Get("moves").Array()
	if len(moves) != len(step.Moves) {
		return ErrStaleState
	}
	for _, m := range moves {
		if len(m.Raw) != 1 || m.Raw[0] < '0' || m.Raw[0] > '8' {
			return ErrStaleState
		}
	}
	*a = SpiritGraftAction(step)
	return nil
}

func (a SpiritGraftAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string            `json:"kind"`
		Body SpiritGraftAction `json:"body"`
	}{"spirit_graft", a})
}

type SpiritGraftReward struct {
	Stone int `json:"stone"`
	Herb  int `json:"herb"`
	Qi    int `json:"qi"`
}

func graftPayout(steps, par int) (string, SpiritGraftReward) {
	switch {
	case steps <= par:
		return "supreme", SpiritGraftReward{Stone: 36, Herb: 18, Qi: 1}
	case steps <= par+2:
		return "fine", SpiritGraftReward{Stone: 24, Herb: 12, Qi: 1}
	default:
		return "plain", SpiritGraftReward{Stone: 12, Herb: 6, Qi: 1}
	}
}

// 最近战报离开次日归档后，仍可独立校验永久道印。
type SpiritGraftState struct {
	Day    string `json:"day"`
	Solves int    `json:"solves"`
	Head   string `json:"head"`
	MAC    string `json:"mac"`
}

type SpiritGraftReport struct {
	Action       SpiritGraftAction `json:"action"`
	Solves       int               `json:"solves"`
	Reward       SpiritGraftReward `json:"reward"`
	BoardVersion int               `json:"board_version,omitempty"`
}

type SpiritGraftView struct {
	Day            string             `json:"day"`
	Initial        graftBoard         `json:"initial"`
	Par            int                `json:"par"`
	Done           bool               `json:"done"`
	Full           bool               `json:"full,omitempty"`
	Solves         int                `json:"solves"`
	Milestones     [3]ArrayMilestone  `json:"milestones"`
	Moves          []int              `json:"moves,omitempty"`
	ReferenceMoves []int              `json:"reference_moves,omitempty"`
	Tier           string             `json:"tier,omitempty"`
	Reward         *SpiritGraftReward `json:"reward,omitempty"`
}

func graftView(day string, initial graftBoard, par, solves int) *SpiritGraftView {
	v := &SpiritGraftView{Day: day, Initial: initial, Par: par, Solves: solves}
	for i, at := range [...]int{3, 10, 25} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: solves >= at}
	}
	return v
}

func spiritGraftMAC(userID int, domain, payload string) string {
	key := common.CryptoSecret
	if key == "" {
		key = common.SessionSecret
	}
	return common.GenerateHMACWithKey([]byte(key), fmt.Sprintf("wendao:spirit-graft:v1:%s:%d:%s", domain, userID, payload))
}

func (s SpiritGraftState) mac(userID int) string {
	return spiritGraftMAC(userID, "progress", fmt.Sprintf("%s:%d:%s", s.Day, s.Solves, s.Head))
}

func (r Receipt) spiritGraftMAC(userID int) (string, error) {
	r.SpiritGraftMAC = ""
	data, err := common.Marshal(r)
	if err != nil {
		return "", err
	}
	return spiritGraftMAC(userID, "receipt", string(data)), nil
}

// 校验会被结构体解码覆盖或丢弃的字段，尤其是重复键与 Ev 的显式零值。
func (sv *Save) validSpiritGraftEnvelope(data string) bool {
	seen := make(map[string]bool)
	valid := true
	gjson.Parse(data).ForEach(func(key, value gjson.Result) bool {
		for _, name := range []string{"spirit_graft", "spirit_graft_archive", "receipts"} {
			if !strings.EqualFold(key.Str, name) {
				continue
			}
			if key.Str != name || seen[name] {
				valid = false
				return false
			}
			seen[name] = true
			if value.Type == gjson.Null {
				// 旧档中的普通文本也可能含有 spirit_graft，保留原有的空收据窗口。
				valid = name == "receipts" && sv.SpiritGraft == nil && sv.SpiritGraftArchive == nil
				return valid
			}
			switch name {
			case "spirit_graft":
				valid = validRelicFields(value, "day", "solves", "head", "mac")
			case "spirit_graft_archive":
				valid = validGraftReceipts(value, sv.SpiritGraftArchive, true)
			case "receipts":
				valid = validGraftReceipts(value, sv.Receipts, false)
			}
			break
		}
		return valid
	})
	return valid
}

func validGraftReceipts(raw gjson.Result, list []Receipt, archive bool) bool {
	receipts := raw.Array()
	if len(receipts) != len(list) {
		return false
	}
	for i, receipt := range receipts {
		r := &list[i]
		if !archive && r.SpiritGraft == nil && r.SpiritGraftEvents == nil && r.SpiritGraftMAC == "" {
			// 空值会被解码器丢弃。一次扫描键名，覆盖大小写别名和转义键。
			var graftField bool
			receipt.ForEach(func(key, _ gjson.Result) bool {
				graftField = strings.EqualFold(key.Str, "spirit_graft") ||
					strings.EqualFold(key.Str, "spirit_graft_events") || strings.EqualFold(key.Str, "spirit_graft_mac")
				return !graftField
			})
			if graftField {
				return false
			}
			continue
		}
		report := receipt.Get("spirit_graft")
		if r.SpiritGraft == nil || !receipt.Get("at").Exists() ||
			!validRelicFields(receipt, "id", "sum", "at", "spirit_graft", "spirit_graft_events", "spirit_graft_mac") ||
			!validRelicFields(report, "action", "solves", "reward", "board_version") ||
			report.Get("board_version").Exists() != (r.SpiritGraft.BoardVersion != 0) ||
			!validRelicFields(report.Get("reward"), "stone", "herb", "qi") {
			return false
		}
		events := receipt.Get("spirit_graft_events").Array()
		if len(events) == 0 || len(events) != len(r.SpiritGraftEvents) {
			return false
		}
		for j, event := range events {
			ev := r.SpiritGraftEvents[j]
			if !validRelicFields(event, "k", "s", "n") || event.Get("n").Exists() != (ev.N != 0) ||
				event.Get("s").Exists() != (ev.S != "") {
				return false
			}
		}
	}
	return true
}

func (r *Receipt) spiritGraftView(userID int) *SpiritGraftView {
	report := r.SpiritGraft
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
	mac, err := r.spiritGraftMAC(userID)
	if err != nil || !hmac.Equal([]byte(r.SpiritGraftMAC), []byte(mac)) {
		return nil
	}
	var initial graftBoard
	switch report.BoardVersion {
	case 1:
		initial = dailyGraftBoard(userID, a.ExpectedDay)
	case 0:
		// 仅在验签通过后重放早期 23 版战报，新题绝不使用旧种子。
		seed := sha256.Sum256([]byte(fmt.Sprintf("wendao:spirit-graft:v1:%d:%s", userID, a.ExpectedDay)))
		initial = graftBoardFromSeed(seed[:])
	default:
		return nil
	}
	solution := initial.shortest()
	tier, reward := graftPayout(len(a.Moves), len(solution))
	if !initial.solved(a.Moves) || report.Reward != reward {
		return nil
	}
	gains := []Ev{
		{K: "res", S: "stone", N: reward.Stone},
		{K: "res", S: "herb", N: reward.Herb},
		{K: "pill", S: PillQi, N: reward.Qi},
	}
	events := r.SpiritGraftEvents
	n := len(events) - len(gains)
	if n < 0 || !slices.Equal(events[n:], gains) || !validHeroSettlement(events[:n]) {
		return nil
	}
	v := graftView(a.ExpectedDay, initial, len(solution), report.Solves)
	v.Done, v.Tier, v.Reward = true, tier, &reward
	v.Moves, v.ReferenceMoves = slices.Clone(a.Moves), solution
	return v
}

// 游戏中心按当地日记账，接枝按 UTC 换题。读写都要防止两种时钟回拨。
func (sv *Save) SpiritGraftViewForDay(userID int, now int64, gameDay string) *SpiritGraftView {
	if sv == nil || sv.Hero == nil || sv.Hero.Day > gameDay || sv.dailyAheadOf(gameDay) {
		return nil
	}
	return sv.SpiritGraftView(userID, now)
}

func (sv *Save) SpiritGraftView(userID int, now int64) *SpiritGraftView {
	if sv == nil || sv.Hero == nil || sv.Sect == nil || (common.CryptoSecret == "" && common.SessionSecret == "") {
		return nil
	}
	h, res := sv.Hero, sv.Sect.Res
	if res.Stone < 0 || res.Ore < 0 || res.Herb < 0 || res.Rep < 0 || sv.Sect.Pills[PillQi] < 0 ||
		h.Realm < 0 || h.Realm > MaxRealm || h.Layer < 1 || h.Layer > MaxLayer || !(h.Exp >= 0 && h.Exp <= ExpNeed(h.Realm, h.Layer)) {
		return nil
	}
	last, solves := "", 0
	s := sv.SpiritGraft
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
	// 必须在清理窗口前验证，包括时间戳被提前的未来归档。
	var latest *SpiritGraftView
	seen := make(map[string]bool)
	for index, list := range [][]Receipt{sv.Receipts, sv.SpiritGraftArchive} {
		for i := range list {
			r := &list[i]
			if index == 0 && r.SpiritGraft == nil && r.SpiritGraftMAC == "" && r.SpiritGraftEvents == nil {
				continue
			}
			if s == nil || r.At < sv.Sect.Created || r.At < 0 || r.At > now {
				return nil
			}
			v := r.spiritGraftView(userID)
			if v == nil || seen[v.Day] || v.Day > last || v.Solves > solves {
				return nil
			}
			seen[v.Day] = true
			if v.Day == last {
				if v.Solves != solves || !hmac.Equal([]byte(s.Head), []byte(r.SpiritGraftMAC)) {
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
	initial := dailyGraftBoard(userID, day)
	v := graftView(day, initial, len(initial.shortest()), solves)
	_, top := graftPayout(0, 0)
	v.Full = stockGain(res.Stone, top.Stone) != top.Stone || stockGain(res.Herb, top.Herb) != top.Herb ||
		sv.Sect.Pills[PillQi] > MaxItemStack-top.Qi
	return v
}

// 在存档锁内调用。重放只返回原战报与事件，写入失败或重放由 UpdateSave 回滚。
func (sv *Save) ApplySpiritGraft(a SpiritGraftAction, userID int, now int64, gameDay string) (*SpiritGraftView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil, nil, ErrUnavailable
	}
	v := sv.SpiritGraftViewForDay(userID, now, gameDay)
	if v == nil {
		return nil, nil, ErrStaleState
	}
	// 当日未完成时先统一按最高奖励验仓，不判断手顺，不占号也不清理旧收据。
	// 昨日已完成的重放不受今日库存影响。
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
			// 只接受上面已核验的接枝归档，不从其他玩法取战报。
			for i := range sv.SpiritGraftArchive {
				if sv.SpiritGraftArchive[i].Id == a.RequestID {
					r = &sv.SpiritGraftArchive[i]
					break
				}
			}
		}
		if r == nil || r.SpiritGraft == nil || r.At/86400 < now/86400-1 {
			return nil, nil, ErrStaleState
		}
		replay := r.spiritGraftView(userID)
		if replay == nil || replay.Day != a.ExpectedDay || !slices.Equal(replay.Moves, a.Moves) {
			return nil, nil, ErrStaleState
		}
		return replay, slices.Clone(r.SpiritGraftEvents), ErrReplayed
	}
	if v.Done || a.ExpectedDay != v.Day {
		return nil, nil, ErrStaleState
	}
	if sv.Hero.Battle != nil || (sv.Duels != nil && sv.Duels.Active != nil) {
		return nil, nil, ErrUnavailable
	}
	if !v.Initial.solved(a.Moves) {
		return nil, nil, ErrAction
	}
	events, err := sv.HeroApply(HeroAction{Type: "sync"}, now, gameDay, 0)
	if err != nil {
		return nil, nil, err
	}
	_, reward := graftPayout(len(a.Moves), v.Par)
	events = append(events, sv.Sect.gain(Cost{Stone: reward.Stone, Herb: reward.Herb})...)
	if sv.Sect.Pills == nil {
		sv.Sect.Pills = make(map[string]int)
	}
	sv.Sect.Pills[PillQi] += reward.Qi
	events = append(events, Ev{K: "pill", S: PillQi, N: reward.Qi})
	a.Moves = slices.Clone(a.Moves)
	report := &SpiritGraftReport{Action: a, Solves: v.Solves + 1, Reward: reward, BoardVersion: 1}
	r := Receipt{Id: a.RequestID, Sum: sum, At: now, SpiritGraft: report, SpiritGraftEvents: slices.Clone(events)}
	r.SpiritGraftMAC, err = r.spiritGraftMAC(userID)
	if err != nil {
		return nil, nil, err
	}
	result := r.spiritGraftView(userID)
	if result == nil {
		return nil, nil, ErrStaleState
	}
	s := &SpiritGraftState{Day: v.Day, Solves: report.Solves, Head: r.SpiritGraftMAC}
	s.MAC = s.mac(userID)
	sv.SpiritGraft = s
	sv.recordReceipt(r)
	return result, events, nil
}
