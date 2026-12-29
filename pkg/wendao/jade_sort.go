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
	jadeSortExp          = 10
	jadeSortPreviousKeys = "WENDAO_JADE_SORT_PREVIOUS_KEYS"
)

var jadeSortGoal = [5]int{1, 2, 3, 4, 5}

// 每次相邻交换只会改变这一对的先后次序。每步消去一个逆序，恰好达到下界。
func jadeSortInversions(board [5]int) int {
	count := 0
	for i, left := range board {
		for _, right := range board[i+1:] {
			if left > right {
				count++
			}
		}
	}
	return count
}

// 用混合进制展开全部 5! 种排列。按逆序数奇偶分组，使相邻两日不会重复。
var jadeSortBoards = func() [2][][5]int {
	var groups [2][][5]int
	for rank := range 120 {
		board, code := jadeSortGoal, rank
		for i := range board {
			n := len(board) - i
			j := i + code%n
			board[i], board[j] = board[j], board[i]
			code /= n
		}
		if inv := jadeSortInversions(board); inv >= 4 {
			groups[inv%2] = append(groups[inv%2], board)
		}
	}
	return groups
}()

func jadeSortBoard(userID int, now int64) [5]int {
	day := now / 86400
	digest := sha256.Sum256([]byte(fmt.Sprintf("wendao:jade-sort:v1:%d:%d", userID, day)))
	boards := jadeSortBoards[userID&1^int(day&1)]
	return boards[binary.BigEndian.Uint64(digest[:8])%uint64(len(boards))]
}

type JadeSortAction struct {
	RequestID   string `json:"request_id"`
	ExpectedDay string `json:"expected_day"`
	Swaps       []int  `json:"swaps"`
}

func (a JadeSortAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) || len(a.Swaps) < 4 || len(a.Swaps) > 10 {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	for _, index := range a.Swaps {
		if index < 0 || index >= 4 {
			return false
		}
	}
	return true
}

func (a *JadeSortAction) UnmarshalJSON(data []byte) error {
	type wire JadeSortAction
	var decoded wire
	if !utf8.Valid(data) || common.Unmarshal(data, &decoded) != nil || !JadeSortAction(decoded).Valid() {
		return ErrStaleState
	}
	obj := gjson.ParseBytes(data)
	if !validRelicFields(obj, "request_id", "expected_day", "swaps") {
		return ErrStaleState
	}
	// 拒绝 Go 会解成索引 0 的 null 和 -0。
	swaps := obj.Get("swaps").Array()
	if len(swaps) != len(decoded.Swaps) {
		return ErrStaleState
	}
	for _, p := range swaps {
		if p.Type != gjson.Number || len(p.Raw) != 1 {
			return ErrStaleState
		}
	}
	*a = JadeSortAction(decoded)
	return nil
}

func (a JadeSortAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body JadeSortAction
	}{"jade_sort", a})
}

// 调用前先用 Valid 校验索引。步数与终态都必须通过，回执读取也重放同一手顺。
func (a JadeSortAction) solves(board [5]int) bool {
	if len(a.Swaps) != jadeSortInversions(board) {
		return false
	}
	for _, i := range a.Swaps {
		board[i], board[i+1] = board[i+1], board[i]
	}
	return board == jadeSortGoal
}

type JadeSortState = sectSealState
type JadeSortReport = sectSealReport[JadeSortAction, [5]int]

type JadeSortReward struct {
	Exp int `json:"exp"`
}

type JadeSortView struct {
	Day     string          `json:"day"`
	Initial [5]int          `json:"initial"`
	Done    bool            `json:"done"`
	Full    bool            `json:"full,omitempty"`
	Solves  int             `json:"solves"`
	Par     int             `json:"par"`
	Steps   int             `json:"steps,omitempty"`
	Final   *[5]int         `json:"final,omitempty"`
	Reward  *JadeSortReward `json:"reward,omitempty"`
	History *JadeSortView   `json:"history,omitempty"`
}

func (r Receipt) jadeSortPayload() (string, error) {
	report := *r.JadeSort
	report.MAC = ""
	r.JadeSort = &report
	data, err := common.Marshal(r)
	return string(data), err
}

func (sv *Save) jadeSortLedger() sectSealLedger[JadeSortAction, [5]int] {
	return sectSealLedger[JadeSortAction, [5]int]{
		save: sv, name: "jade_sort", state: sv.JadeSort, archive: &sv.JadeSortArchive,
		report:       func(r *Receipt) *JadeSortReport { return r.JadeSort },
		payload:      Receipt.jadeSortPayload,
		validReceipt: func(r Receipt) bool { return r.jadeSortView() != nil },
	}
}

func (r Receipt) jadeSortView() *JadeSortView {
	report := r.JadeSort
	if report == nil || report.Solves <= 0 || (report.Solves == 1 && report.Previous != "") {
		return nil
	}
	a := report.Action
	if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) ||
		!a.solves(report.Initial) {
		return nil
	}
	if report.Reward != (sectSealReward{Exp: jadeSortExp}) ||
		!report.Reward.matches(report.Events) {
		return nil
	}
	if sum, err := a.sum(); err != nil || sum != r.Sum {
		return nil
	}
	final := jadeSortGoal
	return &JadeSortView{
		Day: a.ExpectedDay, Initial: report.Initial, Done: true, Solves: report.Solves,
		Par: len(a.Swaps), Steps: len(a.Swaps), Final: &final, Reward: &JadeSortReward{Exp: jadeSortExp},
	}
}

// 历练创角后即可归序，散修也可参与。
func (sv *Save) CanPlayJadeSort() bool {
	return sv != nil && sv.Hero != nil && sv.Sect != nil
}

func (sv *Save) JadeSortViewForDay(userID int, now int64, gameDay string) *JadeSortView {
	return sv.jadeSortViewForDay(userID, now, gameDay, loadDailySealKeys(jadeSortPreviousKeys))
}

func (sv *Save) jadeSortViewForDay(userID int, now int64, gameDay string, keys []string) *JadeSortView {
	if !sv.CanPlayJadeSort() {
		return nil
	}
	day, latest := sv.jadeSortLedger().verifiedDay(userID, now, gameDay, keys)
	if day == "" {
		return nil
	}
	initial := jadeSortBoard(userID, now)
	v := &JadeSortView{Day: day, Initial: initial, Par: jadeSortInversions(initial)}
	if state := sv.JadeSort; state != nil {
		if state.Day == day {
			return latest.jadeSortView()
		}
		v.Solves = state.Solves
	}
	if latest != nil {
		v.History = latest.jadeSortView()
	}
	preview := *sv.Hero
	preview.tick(sv.Sect, now)
	v.Full = !(preview.expCapacity() >= jadeSortExp)
	return v
}

func (sv *Save) ApplyJadeSort(a JadeSortAction, userID int, now int64, gameDay string) (*JadeSortView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if !sv.CanPlayJadeSort() {
		return nil, nil, ErrUnavailable
	}
	keys := loadDailySealKeys(jadeSortPreviousKeys)
	v := sv.jadeSortViewForDay(userID, now, gameDay, keys)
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
		if r.JadeSort == nil || r.Sum != sum || a.ExpectedDay != r.JadeSort.Action.ExpectedDay ||
			!slices.Equal(a.Swaps, r.JadeSort.Action.Swaps) {
			return nil, nil, ErrRequestReused
		}
		return r.jadeSortView(), slices.Clone(r.JadeSort.Events), ErrReplayed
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
	reward := sectSealReward{Exp: jadeSortExp}
	events, err := sv.grantSectSealReward(reward, now, gameDay)
	if err != nil {
		return nil, nil, err
	}
	a.Swaps = slices.Clone(a.Swaps)
	report := &JadeSortReport{
		Action: a, Initial: v.Initial, Solves: v.Solves + 1,
		Reward: reward, Events: slices.Clone(events),
	}
	if v.History != nil {
		report.Previous = sv.JadeSort.Head
	}
	r = sv.Receipt(a.RequestID)
	r.JadeSort = report
	state, err := sv.jadeSortLedger().signedState(r, v.Day, userID, keys[0])
	if err != nil {
		return nil, nil, err
	}
	sv.JadeSort = state
	settled := r.jadeSortView()
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
