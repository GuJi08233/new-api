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
	"errors"
	"fmt"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

const (
	fourPalaceExp          = 10
	fourPalacePreviousKeys = "WENDAO_FOUR_PALACE_PREVIOUS_KEYS"
)

// ErrFourPalaceRetry 回滚本次事务，仍可返回行、列和宫的冲突。
var ErrFourPalaceRetry = errors.New("wendao: four palace conflicts")

type FourPalaceGrid [4][4]int

// 固定数组的默认解码会截断或补零。题面与提交共用严格的矩阵格式，提交另由 Valid 排除空格。
func (g *FourPalaceGrid) UnmarshalJSON(data []byte) error {
	raw := gjson.ParseBytes(data)
	rows := raw.Array()
	if !raw.IsArray() || len(rows) != 4 {
		return ErrStaleState
	}
	var grid FourPalaceGrid
	for r, row := range rows {
		cells := row.Array()
		if !row.IsArray() || len(cells) != 4 {
			return ErrStaleState
		}
		for c, cell := range cells {
			if cell.Type != gjson.Number || len(cell.Raw) != 1 || cell.Raw[0] < '0' || cell.Raw[0] > '4' {
				return ErrStaleState
			}
			grid[r][c] = int(cell.Raw[0] - '0')
		}
	}
	*g = grid
	return nil
}

// 母盘 12../..../2.../...3 可逐格唯一推导。增补 2–4 格后置换数字、宫带、带内行列和转置，保持唯一解。
func fourPalaceBoard(userID int, now int64) FourPalaceGrid {
	seed := sha256.Sum256([]byte(fmt.Sprintf("wendao:four-palace:v1:%d:%d", userID, now/86400)))
	digits := [4]int{1, 2, 3, 4}
	for i := range digits {
		j := i + int(seed[i])%(4-i)
		digits[i], digits[j] = digits[j], digits[i]
	}
	given := [16]bool{0: true, 1: true, 8: true, 15: true}
	empty := [12]int{2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14}
	for i := 0; i < 2+int(seed[4]%3); i++ {
		j := i + int(seed[5+i])%(len(empty)-i)
		empty[i], empty[j] = empty[j], empty[i]
		given[empty[i]] = true
	}
	var clues FourPalaceGrid
	for i, show := range given {
		if !show {
			continue
		}
		r, c := i/4, i%4
		digit := digits[(2*r+r/2+c)%4]
		// 坐标的高位选择宫带，低位选择带内的行或列。交换宫带必须让两带一起翻转。
		r ^= int(seed[9+r/2]&1 | seed[11]&2)
		c ^= int(seed[12+c/2]&1 | seed[14]&2)
		if seed[15]&1 != 0 {
			r, c = c, r
		}
		clues[r][c] = digit
	}
	return clues
}

type FourPalaceAction struct {
	RequestID   string         `json:"request_id"`
	ExpectedDay string         `json:"expected_day"`
	Grid        FourPalaceGrid `json:"grid"`
}

func (a FourPalaceAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	for _, row := range a.Grid {
		for _, value := range row {
			if value < 1 || value > 4 {
				return false
			}
		}
	}
	return true
}

func (a *FourPalaceAction) UnmarshalJSON(data []byte) error {
	type wire FourPalaceAction
	var decoded wire
	if !utf8.Valid(data) || common.Unmarshal(data, &decoded) != nil || !FourPalaceAction(decoded).Valid() ||
		!validRelicFields(gjson.ParseBytes(data), "request_id", "expected_day", "grid") {
		return ErrStaleState
	}
	*a = FourPalaceAction(decoded)
	return nil
}

func (a FourPalaceAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body FourPalaceAction
	}{"four_palace", a})
}

type FourPalaceConflicts struct {
	Rows    [4]bool `json:"rows"`
	Columns [4]bool `json:"columns"`
	Boxes   [4]bool `json:"boxes"`
}

// 只按公开题面和数独规则验盘。四个 1–4 的符印不重复，等价于每种恰好出现一次。
func (a FourPalaceAction) judge(clues FourPalaceGrid) (FourPalaceConflicts, error) {
	var conflicts FourPalaceConflicts
	var rows, columns, boxes [4][5]bool
	for r, row := range a.Grid {
		for c, value := range row {
			if value < 1 || value > 4 || (clues[r][c] != 0 && clues[r][c] != value) {
				return FourPalaceConflicts{}, ErrAction
			}
			box := 2*(r/2) + c/2
			if rows[r][value] {
				conflicts.Rows[r] = true
			}
			if columns[c][value] {
				conflicts.Columns[c] = true
			}
			if boxes[box][value] {
				conflicts.Boxes[box] = true
			}
			rows[r][value], columns[c][value], boxes[box][value] = true, true, true
		}
	}
	return conflicts, nil
}

type FourPalaceState = sectSealState
type FourPalaceReport = sectSealReport[FourPalaceAction, FourPalaceGrid]

type FourPalaceReward struct {
	Exp int `json:"exp"`
}

type FourPalaceView struct {
	Day       string               `json:"day"`
	Clues     FourPalaceGrid       `json:"clues"`
	Done      bool                 `json:"done"`
	Full      bool                 `json:"full,omitempty"`
	Solves    int                  `json:"solves"`
	Conflicts *FourPalaceConflicts `json:"conflicts,omitempty"`
	Retryable bool                 `json:"retryable,omitempty"`
	Reward    *FourPalaceReward    `json:"reward,omitempty"`
	History   *FourPalaceView      `json:"history,omitempty"`
}

func (r Receipt) fourPalacePayload() (string, error) {
	report := *r.FourPalace
	report.MAC = ""
	r.FourPalace = &report
	data, err := common.Marshal(r)
	return string(data), err
}

func (sv *Save) fourPalaceLedger() sectSealLedger[FourPalaceAction, FourPalaceGrid] {
	return sectSealLedger[FourPalaceAction, FourPalaceGrid]{
		save: sv, name: "four_palace", state: sv.FourPalace, archive: &sv.FourPalaceArchive,
		report:       func(r *Receipt) *FourPalaceReport { return r.FourPalace },
		payload:      Receipt.fourPalacePayload,
		validReceipt: func(r Receipt) bool { return r.fourPalaceView() != nil },
	}
}

func (r Receipt) fourPalaceView() *FourPalaceView {
	report := r.FourPalace
	if report == nil || report.Solves <= 0 || (report.Solves == 1 && report.Previous != "") {
		return nil
	}
	a := report.Action
	if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) {
		return nil
	}
	// 回显历史也只能使用有 6–8 个已知格的公开题面。
	given := 0
	for _, row := range report.Initial {
		for _, n := range row {
			if n != 0 {
				given++
			}
		}
	}
	if given < 6 || given > 8 {
		return nil
	}
	conflicts, err := a.judge(report.Initial)
	if err != nil || conflicts != (FourPalaceConflicts{}) || report.Reward != (sectSealReward{Exp: fourPalaceExp}) ||
		!report.Reward.matches(report.Events) {
		return nil
	}
	if sum, err := a.sum(); err != nil || sum != r.Sum {
		return nil
	}
	return &FourPalaceView{
		Day: a.ExpectedDay, Clues: report.Initial, Done: true, Solves: report.Solves,
		Reward: &FourPalaceReward{Exp: fourPalaceExp},
	}
}

// 创角后即可历练，散修也可解阵。
func (sv *Save) CanPlayFourPalace() bool {
	return sv != nil && sv.Hero != nil && sv.Sect != nil
}

func (sv *Save) FourPalaceViewForDay(userID int, now int64, gameDay string) *FourPalaceView {
	return sv.fourPalaceViewForDay(userID, now, gameDay, loadDailySealKeys(fourPalacePreviousKeys))
}

func (sv *Save) fourPalaceViewForDay(userID int, now int64, gameDay string, keys []string) *FourPalaceView {
	if !sv.CanPlayFourPalace() {
		return nil
	}
	day, latest := sv.fourPalaceLedger().verifiedDay(userID, now, gameDay, keys)
	if day == "" {
		return nil
	}
	v := &FourPalaceView{Day: day, Clues: fourPalaceBoard(userID, now)}
	if state := sv.FourPalace; state != nil {
		if state.Day == day {
			return latest.fourPalaceView()
		}
		v.Solves = state.Solves
	}
	if latest != nil {
		v.History = latest.fourPalaceView()
	}
	preview := *sv.Hero
	preview.tick(sv.Sect, now)
	v.Full = !(preview.expCapacity() >= fourPalaceExp)
	return v
}

func (sv *Save) ApplyFourPalace(a FourPalaceAction, userID int, now int64, gameDay string) (*FourPalaceView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if !sv.CanPlayFourPalace() {
		return nil, nil, ErrUnavailable
	}
	keys := loadDailySealKeys(fourPalacePreviousKeys)
	v := sv.fourPalaceViewForDay(userID, now, gameDay, keys)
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
		if r.FourPalace == nil || r.Sum != sum || a != r.FourPalace.Action {
			return nil, nil, ErrRequestReused
		}
		return r.fourPalaceView(), slices.Clone(r.FourPalace.Events), ErrReplayed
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
	conflicts, err := a.judge(v.Clues)
	if err != nil {
		return nil, nil, err
	}
	if conflicts != (FourPalaceConflicts{}) {
		v.Conflicts, v.Retryable = &conflicts, true
		return v, nil, ErrFourPalaceRetry
	}
	if err := sv.Admit(a.RequestID, sum, now); err != nil {
		if err == ErrReplayed {
			return nil, nil, ErrStaleState
		}
		return nil, nil, err
	}
	reward := sectSealReward{Exp: fourPalaceExp}
	events, err := sv.grantSectSealReward(reward, now, gameDay)
	if err != nil {
		return nil, nil, err
	}
	report := &FourPalaceReport{
		Action: a, Initial: v.Clues, Solves: v.Solves + 1,
		Reward: reward, Events: slices.Clone(events),
	}
	if v.History != nil {
		report.Previous = sv.FourPalace.Head
	}
	r = sv.Receipt(a.RequestID)
	r.FourPalace = report
	state, err := sv.fourPalaceLedger().signedState(r, v.Day, userID, keys[0])
	if err != nil {
		return nil, nil, err
	}
	sv.FourPalace = state
	settled := r.fourPalaceView()
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
