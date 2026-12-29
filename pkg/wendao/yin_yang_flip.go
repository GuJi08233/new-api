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
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

const (
	yinYangFlipExp          = 10
	yinYangFlipPreviousKeys = "WENDAO_YIN_YANG_FLIP_PREVIOUS_KEYS"
)

// 第 4*r+c 位对应第 r 行第 c 列。边角只翻转仍在盘内的斜邻格。
func yinYangFlipMask(r, c int) uint16 {
	mask := uint16(1) << (4*r + c)
	for _, dr := range []int{-1, 1} {
		for _, dc := range []int{-1, 1} {
			row, col := r+dr, c+dc
			if row >= 0 && row < 4 && col >= 0 && col < 4 {
				mask |= 1 << (4*row + col)
			}
		}
	}
	return mask
}

// XOR 自逆，且各步可交换。从全阳逆向按层扩展，只收录最短解为 3–5 步的盘。
// 按行优先遍历，保证不同进程的题库顺序一致。
var yinYangFlipBoards = func() []uint16 {
	const goal = 0xffff
	var seen [1 << 16]bool
	seen[goal] = true
	layer := []uint16{goal}
	var boards []uint16
	for depth := 1; depth <= 5; depth++ {
		var next []uint16
		for _, board := range layer {
			for cell := range 16 {
				b := board ^ yinYangFlipMask(cell/4, cell%4)
				if !seen[b] {
					seen[b] = true
					next = append(next, b)
				}
			}
		}
		if depth >= 3 {
			boards = append(boards, next...)
		}
		layer = next
	}
	return boards
}()

func yinYangFlipBoard(userID int, now int64) [16]int {
	day := now / 86400
	digest := sha256.Sum256([]byte(fmt.Sprintf("wendao:yin-yang-flip:v1:%d:%d", userID, day)))
	// 相邻账号或相邻 UTC 日选取不同奇偶的下标。
	parity := userID&1 ^ int(day&1)
	count := (len(yinYangFlipBoards) + 1 - parity) / 2
	index := int(binary.BigEndian.Uint64(digest[:8])%uint64(count))*2 + parity
	var initial [16]int
	for i := range initial {
		initial[i] = int(yinYangFlipBoards[index] >> i & 1)
	}
	return initial
}

type YinYangFlipAction struct {
	RequestID   string   `json:"request_id"`
	ExpectedDay string   `json:"expected_day"`
	Moves       [][2]int `json:"moves"`
}

func (a YinYangFlipAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) || len(a.Moves) == 0 || len(a.Moves) > 16 {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	var seen [16]bool
	for _, move := range a.Moves {
		r, c := move[0], move[1]
		if r < 0 || r >= 4 || c < 0 || c >= 4 || seen[4*r+c] {
			return false
		}
		seen[4*r+c] = true
	}
	return true
}

func (a *YinYangFlipAction) UnmarshalJSON(data []byte) error {
	type wire YinYangFlipAction
	var decoded wire
	if !utf8.Valid(data) || common.Unmarshal(data, &decoded) != nil || !YinYangFlipAction(decoded).Valid() {
		return ErrStaleState
	}
	obj := gjson.ParseBytes(data)
	if !validRelicFields(obj, "request_id", "expected_day", "moves") {
		return ErrStaleState
	}
	// 定长数组会截断或补零，逐对检查原文，排除 null、-0 和非整数写法。
	for _, move := range obj.Get("moves").Array() {
		pair := move.Array()
		if !move.IsArray() || len(pair) != 2 {
			return ErrStaleState
		}
		for _, coord := range pair {
			if coord.Type != gjson.Number || len(coord.Raw) != 1 {
				return ErrStaleState
			}
		}
	}
	*a = YinYangFlipAction(decoded)
	return nil
}

func (a YinYangFlipAction) solves(initial [16]int) bool {
	var board uint16
	for i, cell := range initial {
		if cell != 0 && cell != 1 {
			return false
		}
		board |= uint16(cell) << i
	}
	if board == 0xffff {
		return false
	}
	for _, move := range a.Moves {
		board ^= yinYangFlipMask(move[0], move[1])
	}
	return board == 0xffff
}

func (a YinYangFlipAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body YinYangFlipAction
	}{"yin_yang_flip", a})
}

type YinYangFlipState = sectSealState
type YinYangFlipReport = sectSealReport[YinYangFlipAction, [16]int]

type YinYangFlipReward struct {
	Exp int `json:"exp"`
}

type YinYangFlipView struct {
	Day     string             `json:"day"`
	Initial [16]int            `json:"initial"`
	Done    bool               `json:"done"`
	Full    bool               `json:"full,omitempty"`
	Solves  int                `json:"solves"`
	Steps   int                `json:"steps,omitempty"`
	Reward  *YinYangFlipReward `json:"reward,omitempty"`
	History *YinYangFlipView   `json:"history,omitempty"`
}

func (r Receipt) yinYangFlipPayload() (string, error) {
	report := *r.YinYangFlip
	report.MAC = ""
	r.YinYangFlip = &report
	data, err := common.Marshal(r)
	return string(data), err
}

func (sv *Save) yinYangFlipLedger() sectSealLedger[YinYangFlipAction, [16]int] {
	return sectSealLedger[YinYangFlipAction, [16]int]{
		save: sv, name: "yin_yang_flip", state: sv.YinYangFlip, archive: &sv.YinYangFlipArchive,
		report:       func(r *Receipt) *YinYangFlipReport { return r.YinYangFlip },
		payload:      Receipt.yinYangFlipPayload,
		validReceipt: func(r Receipt) bool { return r.yinYangFlipView() != nil },
	}
}

func (r Receipt) yinYangFlipView() *YinYangFlipView {
	report := r.YinYangFlip
	if report == nil || report.Solves <= 0 || (report.Solves == 1 && report.Previous != "") {
		return nil
	}
	a := report.Action
	if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) ||
		!a.solves(report.Initial) {
		return nil
	}
	if report.Reward != (sectSealReward{Exp: yinYangFlipExp}) ||
		!report.Reward.matches(report.Events) {
		return nil
	}
	if sum, err := a.sum(); err != nil || sum != r.Sum {
		return nil
	}
	return &YinYangFlipView{
		Day: a.ExpectedDay, Initial: report.Initial, Done: true, Solves: report.Solves,
		Steps: len(a.Moves), Reward: &YinYangFlipReward{Exp: yinYangFlipExp},
	}
}

// 洞府创角后即可挑战。
func (sv *Save) CanPlayYinYangFlip() bool {
	return sv != nil && sv.Hero != nil && sv.Sect != nil
}

func (sv *Save) YinYangFlipViewForDay(userID int, now int64, gameDay string) *YinYangFlipView {
	return sv.yinYangFlipViewForDay(userID, now, gameDay, loadDailySealKeys(yinYangFlipPreviousKeys))
}

func (sv *Save) yinYangFlipViewForDay(userID int, now int64, gameDay string, keys []string) *YinYangFlipView {
	if !sv.CanPlayYinYangFlip() {
		return nil
	}
	day, latest := sv.yinYangFlipLedger().verifiedDay(userID, now, gameDay, keys)
	if day == "" {
		return nil
	}
	v := &YinYangFlipView{Day: day, Initial: yinYangFlipBoard(userID, now)}
	if state := sv.YinYangFlip; state != nil {
		if state.Day == day {
			return latest.yinYangFlipView()
		}
		v.Solves = state.Solves
	}
	if latest != nil {
		v.History = latest.yinYangFlipView()
	}
	preview := *sv.Hero
	preview.tick(sv.Sect, now)
	v.Full = !(preview.expCapacity() >= yinYangFlipExp)
	return v
}

func (sv *Save) ApplyYinYangFlip(a YinYangFlipAction, userID int, now int64, gameDay string) (*YinYangFlipView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if !sv.CanPlayYinYangFlip() {
		return nil, nil, ErrUnavailable
	}
	keys := loadDailySealKeys(yinYangFlipPreviousKeys)
	v := sv.yinYangFlipViewForDay(userID, now, gameDay, keys)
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
	if r != nil && r.At/86400 >= now/86400-1 {
		if r.YinYangFlip == nil || r.Sum != sum || a.ExpectedDay != r.YinYangFlip.Action.ExpectedDay ||
			!slices.Equal(a.Moves, r.YinYangFlip.Action.Moves) {
			return nil, nil, ErrRequestReused
		}
		return r.yinYangFlipView(), slices.Clone(r.YinYangFlip.Events), ErrReplayed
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
	if !a.solves(v.Initial) {
		return nil, nil, ErrStaleState
	}
	if err := sv.Admit(a.RequestID, sum, now); err != nil {
		if err == ErrReplayed {
			return nil, nil, ErrStaleState
		}
		return nil, nil, err
	}
	reward := sectSealReward{Exp: yinYangFlipExp}
	events, err := sv.grantSectSealReward(reward, now, gameDay)
	if err != nil {
		return nil, nil, err
	}
	a.Moves = slices.Clone(a.Moves)
	report := &YinYangFlipReport{
		Action: a, Initial: v.Initial, Solves: v.Solves + 1,
		Reward: reward, Events: slices.Clone(events),
	}
	if v.History != nil {
		report.Previous = sv.YinYangFlip.Head
	}
	r = sv.Receipt(a.RequestID)
	r.YinYangFlip = report
	state, err := sv.yinYangFlipLedger().signedState(r, v.Day, userID, keys[0])
	if err != nil {
		return nil, nil, err
	}
	sv.YinYangFlip = state
	settled := r.yinYangFlipView()
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
