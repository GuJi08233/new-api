/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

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
	"encoding/hex"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

const (
	lotusBalanceExp          = 10
	lotusBalancePreviousKeys = "WENDAO_LOTUS_BALANCE_PREVIOUS_KEYS"
)

type LotusBalanceGrid [4][4]int

// 以 0011 的四个循环移位为行，列也是四个不同的循环移位。
// 独立打乱行列后仍然均衡且互异。按另一次洗牌的顺序各留三枚阴阳，其余用 -1 表示空格。
func lotusBalanceBoard(userID int, day, key string) LotusBalanceGrid {
	seed, _ := hex.DecodeString(sectSealMAC("lotus_balance", key, userID, "board", day))
	rows, cols := [4]int{0, 1, 2, 3}, [4]int{0, 1, 2, 3}
	var order [16]int
	for i := range order {
		order[i] = i
	}
	for _, perm := range [][]int{rows[:], cols[:], order[:]} {
		for i := len(perm) - 1; i > 0; i-- {
			j := int(seed[0]) % (i + 1)
			seed = seed[1:]
			perm[i], perm[j] = perm[j], perm[i]
		}
	}
	var initial LotusBalanceGrid
	var kept [2]int
	for _, i := range order {
		r, c := i/4, i%4
		value := (rows[r] + cols[c]) % 4 / 2
		initial[r][c] = -1
		if kept[value] < 3 {
			initial[r][c] = value
			kept[value]++
		}
	}
	return initial
}

// 只核对公开提示与规则。四格中阴阳各二也就排除了任何连续三枚相同的情况。
func (grid LotusBalanceGrid) solves(initial LotusBalanceGrid) bool {
	var fixed [2]int
	var columns LotusBalanceGrid
	for r, row := range grid {
		for c, value := range row {
			if value != 0 && value != 1 {
				return false
			}
			if clue := initial[r][c]; clue != -1 {
				if clue != value {
					return false
				}
				fixed[value]++
			}
			columns[c][r] = value
		}
	}
	if fixed != [2]int{3, 3} {
		return false
	}
	for _, lines := range [2]LotusBalanceGrid{grid, columns} {
		for i, line := range lines {
			if line[0]+line[1]+line[2]+line[3] != 2 || slices.Contains(lines[:i], line) {
				return false
			}
		}
	}
	return true
}

type LotusBalanceAction struct {
	RequestID   string           `json:"request_id"`
	ExpectedDay string           `json:"expected_day"`
	Grid        LotusBalanceGrid `json:"grid"`
}

func (a LotusBalanceAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	for _, row := range a.Grid {
		for _, cell := range row {
			if cell != 0 && cell != 1 {
				return false
			}
		}
	}
	return true
}

func (a *LotusBalanceAction) UnmarshalJSON(data []byte) error {
	type wire LotusBalanceAction
	var decoded wire
	if !utf8.Valid(data) || common.Unmarshal(data, &decoded) != nil || !LotusBalanceAction(decoded).Valid() {
		return ErrStaleState
	}
	obj := gjson.ParseBytes(data)
	grid := obj.Get("grid")
	rows := grid.Array()
	if !validRelicFields(obj, "request_id", "expected_day", "grid") || !grid.IsArray() || len(rows) != 4 {
		return ErrStaleState
	}
	// 定长数组会补零或截断，null 和 -0 也会解码成灵阴。
	for _, row := range rows {
		cells := row.Array()
		if !row.IsArray() || len(cells) != 4 {
			return ErrStaleState
		}
		for _, cell := range cells {
			if cell.Raw != "0" && cell.Raw != "1" {
				return ErrStaleState
			}
		}
	}
	*a = LotusBalanceAction(decoded)
	return nil
}

func (a LotusBalanceAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body LotusBalanceAction
	}{"lotus_balance", a})
}

type LotusBalanceState = sectSealState
type LotusBalanceReport = sectSealReport[LotusBalanceAction, [16]int]

type LotusBalanceReward struct {
	Exp int `json:"exp"`
}

type LotusBalanceView struct {
	Day     string              `json:"day"`
	Initial LotusBalanceGrid    `json:"initial"`
	Done    bool                `json:"done"`
	Full    bool                `json:"full,omitempty"`
	Solves  int                 `json:"solves"`
	Reward  *LotusBalanceReward `json:"reward,omitempty"`
	History *LotusBalanceView   `json:"history,omitempty"`
}

func (r Receipt) lotusBalancePayload() (string, error) {
	report := *r.LotusBalance
	report.MAC = ""
	r.LotusBalance = &report
	data, err := common.Marshal(r)
	return string(data), err
}

func (sv *Save) lotusBalanceLedger() sectSealLedger[LotusBalanceAction, [16]int] {
	return sectSealLedger[LotusBalanceAction, [16]int]{
		save: sv, name: "lotus_balance", state: sv.LotusBalance, archive: &sv.LotusBalanceArchive,
		report:       func(r *Receipt) *LotusBalanceReport { return r.LotusBalance },
		payload:      Receipt.lotusBalancePayload,
		validReceipt: func(r Receipt) bool { return r.lotusBalanceView() != nil },
	}
}

func (r Receipt) lotusBalanceView() *LotusBalanceView {
	report := r.LotusBalance
	if report == nil || report.Solves <= 0 || (report.Solves == 1 && report.Previous != "") {
		return nil
	}
	var initial LotusBalanceGrid
	for i, value := range report.Initial {
		initial[i/4][i%4] = value
	}
	a := report.Action
	if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) ||
		!a.Grid.solves(initial) {
		return nil
	}
	if report.Reward != (sectSealReward{Exp: lotusBalanceExp}) || !report.Reward.matches(report.Events) {
		return nil
	}
	if sum, err := a.sum(); err != nil || sum != r.Sum {
		return nil
	}
	return &LotusBalanceView{
		Day: a.ExpectedDay, Initial: initial, Done: true, Solves: report.Solves,
		Reward: &LotusBalanceReward{Exp: lotusBalanceExp},
	}
}

func (sv *Save) CanPlayLotusBalance() bool {
	return sv != nil && sv.Hero != nil && sv.Sect != nil && sv.Sect.IsFounded()
}

func (sv *Save) LotusBalanceViewForDay(userID int, now int64, gameDay string) *LotusBalanceView {
	return sv.lotusBalanceViewForDay(userID, now, gameDay, loadDailySealKeys(lotusBalancePreviousKeys))
}

func (sv *Save) lotusBalanceViewForDay(userID int, now int64, gameDay string, keys []string) *LotusBalanceView {
	if !sv.CanPlayLotusBalance() {
		return nil
	}
	day, latest := sv.lotusBalanceLedger().verifiedDay(userID, now, gameDay, keys)
	if day == "" {
		return nil
	}
	if sv.LotusBalance != nil && sv.LotusBalance.Day == day {
		return latest.lotusBalanceView()
	}
	v := &LotusBalanceView{Day: day, Initial: lotusBalanceBoard(userID, day, keys[len(keys)-1])}
	if state := sv.LotusBalance; state != nil {
		v.Solves = state.Solves
	}
	if latest != nil {
		v.History = latest.lotusBalanceView()
	}
	preview := *sv.Hero
	preview.tick(sv.Sect, now)
	v.Full = !(preview.expCapacity() >= lotusBalanceExp)
	return v
}

func (sv *Save) ApplyLotusBalance(a LotusBalanceAction, userID int, now int64, gameDay string) (*LotusBalanceView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if !sv.CanPlayLotusBalance() {
		return nil, nil, ErrUnavailable
	}
	keys := loadDailySealKeys(lotusBalancePreviousKeys)
	v := sv.lotusBalanceViewForDay(userID, now, gameDay, keys)
	if v == nil {
		return nil, nil, ErrStaleState
	}
	sum, err := a.sum()
	if err != nil {
		return nil, nil, err
	}
	if r := sv.retainedReceipt(a.RequestID, now); r != nil {
		if r.LotusBalance == nil || r.Sum != sum || a != r.LotusBalance.Action {
			return nil, nil, ErrRequestReused
		}
		return r.lotusBalanceView(), slices.Clone(r.LotusBalance.Events), ErrReplayed
	}
	if a.ExpectedDay != v.Day || v.Done || !a.Grid.solves(v.Initial) {
		return nil, nil, ErrStaleState
	}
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
	reward := sectSealReward{Exp: lotusBalanceExp}
	events, err := sv.grantSectSealReward(reward, now, gameDay)
	if err != nil {
		return nil, nil, err
	}
	report := &LotusBalanceReport{
		Action: a, Solves: v.Solves + 1,
		Reward: reward, Events: slices.Clone(events),
	}
	// 道印收据用一维定长数组，复用逐格原始数字校验。
	for i := range report.Initial {
		report.Initial[i] = v.Initial[i/4][i%4]
	}
	if v.History != nil {
		report.Previous = sv.LotusBalance.Head
	}
	r := sv.Receipt(a.RequestID)
	r.LotusBalance = report
	state, err := sv.lotusBalanceLedger().signedState(r, v.Day, userID, keys[0])
	if err != nil {
		return nil, nil, err
	}
	sv.LotusBalance = state
	settled := r.lotusBalanceView()
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
