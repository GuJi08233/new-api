/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

package wendao

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"os"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

const (
	towerSealLimit = 16
	towerSealStone = 36
	towerSealOre   = 18
)

// 洛书的四次旋转及其镜像。目标与最短手顺都不进入未定印的视图。
var loShu = [8][9]int{
	{8, 1, 6, 3, 5, 7, 4, 9, 2}, {4, 3, 8, 9, 5, 1, 2, 7, 6},
	{2, 9, 4, 7, 5, 3, 6, 1, 8}, {6, 7, 2, 1, 5, 9, 8, 3, 4},
	{6, 1, 8, 7, 5, 3, 2, 9, 4}, {8, 3, 4, 1, 5, 9, 6, 7, 2},
	{4, 9, 2, 3, 5, 7, 8, 1, 6}, {2, 7, 6, 9, 5, 1, 4, 3, 8},
}

// 对每个目标，长度 k 的置换环恰需 k-1 次对调。非法排列返回 -1。
func towerSealPar(board [9]int) int {
	var positions [10]int
	var seen [10]bool
	for i, n := range board {
		if n < 1 || n > 9 || seen[n] {
			return -1
		}
		positions[n], seen[n] = i, true
	}
	best := 9
	for _, goal := range loShu {
		var visited [9]bool
		distance := 9
		for i := range goal {
			if visited[i] {
				continue
			}
			distance--
			for j := i; !visited[j]; j = positions[goal[j]] {
				visited[j] = true
			}
		}
		best = min(best, distance)
	}
	return best
}

func towerSealInitial(board [9]int) (int, bool) {
	par := towerSealPar(board)
	if par < 3 || par > 5 {
		return 0, false
	}
	missing := 0
	for _, line := range [...][3]int{
		{0, 1, 2}, {3, 4, 5}, {6, 7, 8}, {0, 3, 6}, {1, 4, 7}, {2, 5, 8}, {0, 4, 8}, {2, 4, 6},
	} {
		if board[line[0]]+board[line[1]]+board[line[2]] != 15 {
			missing++
		}
	}
	return par, missing >= 4
}

// 首项签名，末项固定出题，整组用于验签。配置不合法时不能悄悄换盘。
type towerSealKeys []string

func loadTowerSealKeys() towerSealKeys {
	return loadDailySealKeys("WENDAO_TOWER_SEAL_PREVIOUS_KEYS")
}

// 各玩法独立配置旧密钥，末项用于保持轮换当日的初盘稳定。
func loadDailySealKeys(previousEnv string) []string {
	active := common.CryptoSecret
	if active == "" {
		active = common.SessionSecret
	}
	var old []string
	if raw := os.Getenv(previousEnv); raw != "" {
		raw = strings.TrimSpace(raw)
		// 兼容原 JSON 数组。损坏的数组不能降级成逗号分隔的出题密钥。
		switch {
		case strings.HasPrefix(raw, "["):
			if common.UnmarshalJsonStr(raw, &old) != nil {
				return nil
			}
		case raw == "null" || strings.ContainsAny(raw, `"{}]`):
			return nil
		default:
			old = strings.Split(raw, ",")
			for i := range old {
				old[i] = strings.TrimSpace(old[i])
			}
		}
	}
	keys := append([]string{active}, old...)
	for _, key := range keys {
		if strings.TrimSpace(key) == "" || len(key) > 256 || !utf8.ValidString(key) ||
			strings.ContainsRune(key, utf8.RuneError) || strings.IndexFunc(key, unicode.IsControl) >= 0 {
			return nil
		}
	}
	return keys
}

func towerSealMAC(key string, userID int, domain, payload string) string {
	return common.GenerateHMACWithKey([]byte(key), fmt.Sprintf("wendao:tower-seal:v1:%s:%d:%s", domain, userID, payload))
}

func (keys towerSealKeys) verify(userID int, domain, payload, signature string) bool {
	for _, key := range keys {
		if hmac.Equal([]byte(signature), []byte(towerSealMAC(key, userID, domain, payload))) {
			return true
		}
	}
	return false
}

// 以 9! 为基数拒绝取模余段，再按混合进位制做 Fisher-Yates 对调。
func (keys towerSealKeys) board(userID int, day string) ([9]int, int) {
	const permutations = 362880
	for block := 0; ; block++ {
		digest, _ := hex.DecodeString(towerSealMAC(keys[len(keys)-1], userID, "board", fmt.Sprintf("%s:%d", day, block)))
		for len(digest) >= 4 {
			n := binary.BigEndian.Uint32(digest)
			digest = digest[4:]
			if n >= (1<<32)/permutations*permutations {
				continue
			}
			board := [9]int{1, 2, 3, 4, 5, 6, 7, 8, 9}
			for size := uint32(9); size > 1; size-- {
				j := n % size
				board[size-1], board[j] = board[j], board[size-1]
				n /= size
			}
			if par, ok := towerSealInitial(board); ok {
				return board, par
			}
		}
	}
}

type TowerSealAction struct {
	RequestID   string   `json:"request_id"`
	ExpectedDay string   `json:"day"`
	Swaps       [][2]int `json:"swaps"`
}

func (a TowerSealAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) || a.Swaps == nil || len(a.Swaps) > towerSealLimit {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	for _, pair := range a.Swaps {
		i, j := pair[0], pair[1]
		if i < 0 || i > 8 || j < 0 || j > 8 || i == j {
			return false
		}
	}
	return true
}

func (a *TowerSealAction) UnmarshalJSON(data []byte) error {
	type wire TowerSealAction
	var decoded struct {
		wire
		Expected string `json:"expected_day"`
	}
	obj := gjson.ParseBytes(data)
	// 新请求与其他每日玩法统一用 expected_day。旧版 day 仍可重放，
	// 两者不能同时出现。收据和请求摘要沿用 day，保证旧签名不变。
	dayKey := "day"
	if obj.Get("expected_day").Exists() {
		dayKey = "expected_day"
	}
	if !utf8.Valid(data) || !validRelicFields(obj, "request_id", dayKey, "swaps") ||
		common.Unmarshal(data, &decoded) != nil {
		return ErrStaleState
	}
	if dayKey == "expected_day" {
		decoded.ExpectedDay = decoded.Expected
	}
	if !TowerSealAction(decoded.wire).Valid() {
		return ErrStaleState
	}
	// 固定数组解码会截断或补零，逐项查原始长度并拒绝 null 和 -0。
	pairs := obj.Get("swaps").Array()
	if len(pairs) != len(decoded.Swaps) {
		return ErrStaleState
	}
	for _, pair := range pairs {
		tokens := pair.Array()
		if !pair.IsArray() || len(tokens) != 2 {
			return ErrStaleState
		}
		for _, token := range tokens {
			if token.Type != gjson.Number || len(token.Raw) != 1 {
				return ErrStaleState
			}
		}
	}
	*a = TowerSealAction(decoded.wire)
	return nil
}

func (a TowerSealAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body TowerSealAction
	}{"tower_seal", a})
}

type TowerSealReward struct {
	Stone int     `json:"stone"`
	Ore   int     `json:"ore"`
	Exp   float64 `json:"exp"`
}

type TowerSealResult struct {
	Final  [9]int          `json:"final"`
	Steps  int             `json:"steps"`
	Tier   string          `json:"tier"`
	Reward TowerSealReward `json:"reward"`
}

func towerSealResult(initial [9]int, par int, swaps [][2]int) TowerSealResult {
	for _, pair := range swaps {
		i, j := pair[0], pair[1]
		initial[i], initial[j] = initial[j], initial[i]
	}
	result := TowerSealResult{Final: initial, Steps: len(swaps)}
	solved := slices.Contains(loShu[:], initial)
	switch {
	case solved && result.Steps <= par:
		result.Tier, result.Reward = "supreme", TowerSealReward{towerSealStone, towerSealOre, 30}
	case solved && result.Steps <= par+2:
		result.Tier, result.Reward = "refined", TowerSealReward{24, 12, 20}
	default:
		result.Tier, result.Reward = "steady", TowerSealReward{12, 6, 10}
	}
	return result
}

// 进度在归档过期后保留。每次定印的私有手顺和结算事件只保存在收据中。
type TowerSealState struct {
	Day    string `json:"day"`
	Solves int    `json:"solves"`
	Head   string `json:"head"`
	MAC    string `json:"mac"`
}

func (s TowerSealState) payload() string {
	return fmt.Sprintf("%s:%d:%s", s.Day, s.Solves, s.Head)
}

type TowerSealReport struct {
	Action TowerSealAction `json:"action"`
	// 将出题时的初盘签入收据，出题密钥轮换后仍能按原盘重算战报。
	Board    [9]int          `json:"board"`
	Solves   int             `json:"solves"`
	Previous string          `json:"previous,omitempty"`
	Reward   TowerSealReward `json:"reward"`
	Events   []Ev            `json:"events,omitempty"`
	MAC      string          `json:"mac"`
}

func (r Receipt) towerSealPayload() (string, error) {
	report := *r.TowerSeal
	report.MAC = ""
	r.TowerSeal = &report
	data, err := common.Marshal(r)
	return string(data), err
}

// 链接完整的已签收据。即使 ParseSave 没有账号密钥，也能发现内容被单独改写，
// 例如把闭关升层数改成另一个仍在合法范围内的数值。对外读写仍逐张验签。
func (r *Receipt) towerSealDigest() (string, error) {
	data, err := common.Marshal(r)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:]), nil
}

type TowerSealView struct {
	Day        string            `json:"day"`
	Initial    [9]int            `json:"initial"`
	Par        int               `json:"par"`
	Done       bool              `json:"done"`
	Full       bool              `json:"full,omitempty"`
	Solves     int               `json:"solves"`
	Milestones [3]ArrayMilestone `json:"milestones"`
	*TowerSealResult
	History *TowerSealView `json:"history,omitempty"`
}

func newTowerSealView(day string, solves int, initial [9]int, par int) *TowerSealView {
	v := &TowerSealView{Day: day, Initial: initial, Par: par, Solves: solves}
	for i, at := range [...]int{1, 5, 15} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: solves >= at}
	}
	return v
}

// 避免对没有九宫字段的旧档再次解析 JSON。大小写别名、转义键以及被 null
// 覆盖的收据可能不会出现在解码后的结构体里，也需要检查原文。
func hasTowerSealKey(data string) bool {
	if strings.Contains(data, `\u`) || strings.Contains(data, "ſ") {
		return true
	}
	for {
		before, after, ok := strings.Cut(data, "_")
		if !ok {
			return false
		}
		if len(before) >= 6 && len(after) >= 4 && strings.EqualFold(before[len(before)-6:], `"tower`) &&
			strings.EqualFold(after[:4], "seal") {
			return true
		}
		data = after
	}
}

// 在结构体解码吞掉重复键、未知字段和显式零值之前核对原始信封。
func (sv *Save) validTowerSealEnvelope(data string) bool {
	seen := make(map[string]bool)
	if !utf8.ValidString(data) {
		return false
	}
	valid := true
	gjson.Parse(data).ForEach(func(key, value gjson.Result) bool {
		// encoding/json 在匹配字段时也会把长 s (ſ) 折叠为 S。
		name := strings.ToLower(strings.ReplaceAll(key.Str, "ſ", "s"))
		if name != "tower_seal" && name != "receipts" && !strings.HasSuffix(name, "_archive") {
			return true
		}
		if seen[name] || name != key.Str {
			valid = false
			return false
		}
		seen[name] = true
		switch name {
		case "tower_seal":
			state := sv.TowerSeal
			if state == nil || !validRelicFields(value, "day", "solves", "head", "mac") ||
				state.Solves <= 0 || !validWardMAC(state.Head) || !validWardMAC(state.MAC) {
				valid = false
				return false
			}
			_, err := time.Parse(time.DateOnly, state.Day)
			valid = err == nil
		case "tower_seal_archive":
			valid = sv.TowerSeal != nil && value.IsArray() && sv.validTowerSealReceipts(value, sv.TowerSealArchive, true)
		case "receipts":
			valid = value.Type == gjson.Null && sv.TowerSeal == nil ||
				value.IsArray() && sv.validTowerSealReceipts(value, sv.Receipts, false)
		default:
			// 其他归档中连被 null、重复键或大小写掩盖的九宫收据也不能出现。
			value.ForEach(func(_, item gjson.Result) bool {
				valid = !hasTowerSealField(item)
				return valid
			})
		}
		return valid
	})
	if !valid {
		return false
	}
	_, ok := sv.towerSealReceipts()
	return ok
}

func hasTowerSealField(item gjson.Result) bool {
	found := false
	item.ForEach(func(k, _ gjson.Result) bool {
		found = strings.EqualFold(k.Str, "tower_seal")
		return !found
	})
	return found
}

func (sv *Save) validTowerSealReceipts(raw gjson.Result, list []Receipt, archive bool) bool {
	items := raw.Array()
	if len(items) != len(list) {
		return false
	}
	for i, item := range items {
		r := &list[i]
		report := r.TowerSeal
		if report == nil {
			if archive || hasTowerSealField(item) {
				return false
			}
			continue
		}
		body := item.Get("tower_seal")
		board := body.Get("board")
		reward := body.Get("reward")
		if sv.TowerSeal == nil || !item.Get("at").Exists() || !validRelicFields(item, "id", "sum", "at", "tower_seal") ||
			!validRelicFields(body, "action", "board", "solves", "previous", "reward", "events", "mac") ||
			!validRelicFields(body.Get("action"), "request_id", "day", "swaps") ||
			!board.IsArray() || len(board.Array()) != 9 || !validWardMAC(report.MAC) ||
			(report.Previous != "" && !validWardMAC(report.Previous)) ||
			body.Get("previous").Exists() != (report.Previous != "") ||
			!validRelicFields(reward, "stone", "ore", "exp") || !reward.Get("exp").Exists() ||
			r.towerSealView() == nil {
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

// ParseSave 无账号上下文，先核对日期、摘要和实收。读盘、重放和定印还须按当前账号验签。
func (r *Receipt) towerSealView() *TowerSealView {
	report := r.TowerSeal
	if report == nil || report.Solves <= 0 || (report.Solves == 1 && report.Previous != "") {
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
	initial := report.Board
	par, ok := towerSealInitial(initial)
	if !ok {
		return nil
	}
	v := newTowerSealView(report.Action.ExpectedDay, report.Solves, initial, par)
	result := towerSealResult(initial, par, report.Action.Swaps)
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
	v.Done, v.TowerSealResult = true, &result
	return v
}

// 通用窗口和专属归档合起来至多两日。先检查归属和前驱，防止其他动作的 Admit 清掉异常记录。
func (sv *Save) towerSealReceipts() ([]*Receipt, bool) {
	state := sv.TowerSeal
	if state != nil && (sv.Sect == nil || sv.Hero == nil) {
		return nil, false
	}
	ids := make(map[string]bool)
	var chain []*Receipt
	var head string
	for index, list := range [][]Receipt{sv.TowerSealArchive, sv.Receipts} {
		for i := range list {
			r := &list[i]
			if index == 1 && r.TowerSeal == nil {
				continue
			}
			// 定印先同步闭关，主角结算时间不可能早于任何一张定印收据。
			if r.TowerSeal == nil || state == nil || ids[r.Id] || len(chain) >= 2 ||
				r.At < 0 || r.At < sv.Sect.Created || r.At > sv.Hero.Last {
				return nil, false
			}
			if len(chain) > 0 {
				prev := chain[len(chain)-1]
				if r.At/86400 != prev.At/86400+1 || r.TowerSeal.Solves != prev.TowerSeal.Solves+1 ||
					r.TowerSeal.Previous != head {
					return nil, false
				}
			}
			digest, err := r.towerSealDigest()
			if err != nil {
				return nil, false
			}
			head = digest
			ids[r.Id] = true
			chain = append(chain, r)
		}
	}
	for i := range sv.Receipts {
		if r := &sv.Receipts[i]; ids[r.Id] && r.TowerSeal == nil {
			return nil, false
		}
	}
	for _, archive := range sv.dailyReceiptArchives() {
		if archive == &sv.TowerSealArchive {
			continue
		}
		for i := range *archive {
			if r := &(*archive)[i]; ids[r.Id] || r.TowerSeal != nil {
				return nil, false
			}
		}
	}
	// 存档中可见的最新收据给出清理窗口的下界。前驱仍在窗口时不允许单独删掉它。
	if state != nil {
		asOf := max(sv.Seen, sv.Hero.Last, sv.Sect.Last, sv.latestReceiptAt())
		day, err := time.Parse(time.DateOnly, state.Day)
		if err != nil || day.Unix() > sv.Hero.Last || int64(state.Solves) > day.Unix()/86400-sv.Sect.Created/86400+1 ||
			(len(chain) == 0 && asOf/86400 <= day.Unix()/86400+1) ||
			(len(chain) == 1 && asOf/86400 <= day.Unix()/86400 && chain[0].TowerSeal.Previous != "") {
			return nil, false
		}
	}
	if len(chain) > 0 {
		last := chain[len(chain)-1].TowerSeal
		if last.Action.ExpectedDay != state.Day || last.Solves != state.Solves || head != state.Head {
			return nil, false
		}
	}
	return chain, true
}

// 先核对归档，再核对通用窗口，最后才允许 Admit 淘汰过期收据。
func (sv *Save) TowerSealViewForDay(userID int, now int64, gameDay string) *TowerSealView {
	return sv.towerSealViewForDay(userID, now, gameDay, loadTowerSealKeys())
}

func (sv *Save) towerSealViewForDay(userID int, now int64, gameDay string, keys towerSealKeys) *TowerSealView {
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
	state := sv.TowerSeal
	last, solves := "", 0
	if state != nil {
		last, solves = state.Day, state.Solves
		if last == "" || solves <= 0 || state.Head == "" || !keys.verify(userID, "progress", state.payload(), state.MAC) {
			return nil
		}
	}
	day := sv.elementBoardDay(userID, now, last)
	if day == "" {
		return nil
	}
	chain, ok := sv.towerSealReceipts()
	if !ok {
		return nil
	}
	var latest *TowerSealView
	for _, r := range chain {
		// 昨日的前驱可能已经过期，今日的前驱一定还在窗口里。
		if r.At > now || (last == day && len(chain) == 1 && r.TowerSeal.Previous != "") {
			return nil
		}
		payload, err := r.towerSealPayload()
		if err != nil || !keys.verify(userID, "receipt", payload, r.TowerSeal.MAC) {
			return nil
		}
		latest = r.towerSealView()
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
	initial, par := keys.board(userID, day)
	v := newTowerSealView(day, solves, initial, par)
	if last == yesterday {
		v.History = latest
	}
	top := Cost{Stone: towerSealStone, Ore: towerSealOre}
	v.Full = top.cappedByStock(res) != top
	return v
}

func (sv *Save) ApplyTowerSeal(a TowerSealAction, userID int, now int64, gameDay string) (*TowerSealView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if sv == nil || sv.Hero == nil || sv.Sect == nil {
		return nil, nil, ErrUnavailable
	}
	keys := loadTowerSealKeys()
	v := sv.towerSealViewForDay(userID, now, gameDay, keys)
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
	if r != nil && r.TowerSeal != nil && r.At/86400 >= now/86400-1 {
		old := r.TowerSeal.Action
		if r.Sum != sum || a.ExpectedDay != old.ExpectedDay || !slices.Equal(a.Swaps, old.Swaps) {
			return nil, nil, ErrRequestReused
		}
		return r.towerSealView(), slices.Clone(r.TowerSeal.Events), ErrReplayed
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
	result := towerSealResult(v.Initial, v.Par, a.Swaps)
	reward := &result.Reward
	reward.Exp = min(reward.Exp, sv.Hero.expCapacity())
	events = append(events, sv.Hero.addExp(reward.Exp)...)
	events = append(events, sv.Sect.gain(Cost{Stone: reward.Stone, Ore: reward.Ore})...)
	if reward.Exp > 0 {
		events = append(events, Ev{K: "hero_exp", N: int(reward.Exp), Exp: reward.Exp})
	}
	a.Swaps = slices.Clone(a.Swaps)
	report := &TowerSealReport{Action: a, Board: v.Initial, Solves: v.Solves + 1, Reward: *reward, Events: slices.Clone(events)}
	if v.History != nil {
		report.Previous = sv.TowerSeal.Head
	}
	r = sv.Receipt(a.RequestID)
	r.TowerSeal = report
	payload, err := r.towerSealPayload()
	if err != nil {
		return nil, nil, err
	}
	key := keys[0]
	report.MAC = towerSealMAC(key, userID, "receipt", payload)
	head, err := r.towerSealDigest()
	if err != nil {
		return nil, nil, err
	}
	state := &TowerSealState{Day: v.Day, Solves: report.Solves, Head: head}
	state.MAC = towerSealMAC(key, userID, "progress", state.payload())
	sv.TowerSeal = state
	settled := r.towerSealView()
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
