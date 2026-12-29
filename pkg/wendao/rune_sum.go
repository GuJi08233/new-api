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

	"github.com/QuantumNous/new-api/common"
)

const (
	runeSumExp          = 10
	runeSumPreviousKeys = "WENDAO_RUNE_SUM_PREVIOUS_KEYS"
)

// 四宫道阵的请求格式同样要求严格的 4×4 整数矩阵。这里只共用解码与取值范围，行列之外没有宫限制。
type RuneSumAction FourPalaceAction

func (a RuneSumAction) Valid() bool { return FourPalaceAction(a).Valid() }

func (a *RuneSumAction) UnmarshalJSON(data []byte) error {
	return (*FourPalaceAction)(a).UnmarshalJSON(data)
}

type RuneSumCage struct {
	Cells  []int  `json:"cells"`
	Op     string `json:"op"`
	Target int    `json:"target"`
}

// 置换行、列和数字得到拉丁方。每个笼从第一个空格起沿空闲的正交邻格生长，首笼至少两格。
// 只留下算笼。第一个格保存目标（负数表示绝对差），其余格用 16 + 首格下标指回该笼。
func runeSumBoard(userID int, day, key string) [16]int {
	seed, _ := hex.DecodeString(sectSealMAC("rune_sum", key, userID, "board", day))
	perms := [3][4]int{{0, 1, 2, 3}, {0, 1, 2, 3}, {1, 2, 3, 4}}
	for p := range perms {
		for i := 0; i < 3; i++ {
			j := i + int(seed[3*p+i])%(4-i)
			perms[p][i], perms[p][j] = perms[p][j], perms[p][i]
		}
	}
	var digits, board [16]int
	for i := range digits {
		r, c := perms[0][i/4], perms[1][i%4]
		k := (r + c) % 4
		if seed[9]&1 != 0 {
			k = r ^ c
		}
		digits[i] = perms[2][k]
	}
	for i := range board {
		if board[i] != 0 {
			continue
		}
		board[i] = digits[i]
		b := seed[10+i]
		if i != 0 && b&7 == 0 {
			continue
		}
		last, size := i, 1
		for step := 0; step < 1+int(b&1); step++ {
			directions := [2]int{1, 4}
			if b&(8<<step) != 0 {
				directions = [2]int{4, 1}
			}
			next := last
			for _, d := range directions {
				j := last + d
				if j < 16 && (d == 4 || last/4 == j/4) && board[j] == 0 {
					next = j
					break
				}
			}
			if next == last {
				break
			}
			board[next] = 16 + i
			board[i] += digits[next]
			last = next
			size++
		}
		if size == 2 && b&128 != 0 {
			board[i] = min(digits[i], digits[last]) - max(digits[i], digits[last])
		}
	}
	return board
}

// 解码签收题面。至多三格时，格间正交边数等于格数减一即可证明连通。
func runeSumCages(board [16]int) []RuneSumCage {
	// 每个小于 16 的值是一个笼首。一次分配所有笼及各自最多三个格位。
	count := 0
	for _, value := range board {
		if value < 16 {
			count++
		}
	}
	if count == len(board) {
		return nil
	}
	cages := make([]RuneSumCage, 0, count)
	cells := make([][3]int, count)
	var roots [16]int
	for i, value := range board {
		if value >= 16 {
			root := value - 16
			if root >= i || board[root] >= 16 {
				return nil
			}
			cage := &cages[roots[root]]
			if len(cage.Cells) == 3 {
				return nil
			}
			cage.Cells = append(cage.Cells, i)
			continue
		}
		if value < -3 || value == 0 || value > 12 {
			return nil
		}
		index := len(cages)
		roots[i] = index
		cells[index][0] = i
		cages = append(cages, RuneSumCage{Cells: cells[index][:1], Target: value})
	}
	for i := range cages {
		cage := &cages[i]
		size := len(cage.Cells)
		edges := 0
		for j, cell := range cage.Cells {
			for _, prev := range cage.Cells[:j] {
				if cell-prev == 4 || (cell-prev == 1 && prev/4 == cell/4) {
					edges++
				}
			}
		}
		if edges != size-1 {
			return nil
		}
		switch {
		case cage.Target < 0 && size == 2:
			cage.Op, cage.Target = "-", -cage.Target
		case size == 1 && cage.Target >= 1 && cage.Target <= 4:
			cage.Op = "="
		case size >= 2 && cage.Target >= size && cage.Target <= 4*size:
			cage.Op = "+"
		default:
			return nil
		}
	}
	return cages
}

// 只验公开的笼和拉丁方。出题时用过的数字不参与判定，允许不同的合法解。
func (a RuneSumAction) solves(cages []RuneSumCage) bool {
	if len(cages) == 0 {
		return false
	}
	var rows, cols [4][5]bool
	for r, row := range a.Grid {
		for c, n := range row {
			if n < 1 || n > 4 || rows[r][n] || cols[c][n] {
				return false
			}
			rows[r][n], cols[c][n] = true, true
		}
	}
	for _, cage := range cages {
		first := cage.Cells[0]
		result := a.Grid[first/4][first%4]
		for _, i := range cage.Cells[1:] {
			n := a.Grid[i/4][i%4]
			if cage.Op == "-" {
				result = max(result, n) - min(result, n)
			} else {
				result += n
			}
		}
		if result != cage.Target {
			return false
		}
	}
	return true
}

func (a RuneSumAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body RuneSumAction
	}{"rune_sum", a})
}

type RuneSumState = sectSealState
type RuneSumReport = sectSealReport[RuneSumAction, [16]int]

type RuneSumReward struct {
	Exp int `json:"exp"`
}

type RuneSumView struct {
	Day     string         `json:"day"`
	Cages   []RuneSumCage  `json:"cages"`
	Done    bool           `json:"done"`
	Full    bool           `json:"full,omitempty"`
	Solves  int            `json:"solves"`
	Reward  *RuneSumReward `json:"reward,omitempty"`
	History *RuneSumView   `json:"history,omitempty"`

	initial [16]int // 与 Cages 等价的定长收据编码，仅供结算签名。
}

func (r Receipt) runeSumPayload() (string, error) {
	report := *r.RuneSum
	report.MAC = ""
	r.RuneSum = &report
	data, err := common.Marshal(r)
	return string(data), err
}

func (sv *Save) runeSumLedger() sectSealLedger[RuneSumAction, [16]int] {
	return sectSealLedger[RuneSumAction, [16]int]{
		save: sv, name: "rune_sum", state: sv.RuneSum, archive: &sv.RuneSumArchive,
		report:       func(r *Receipt) *RuneSumReport { return r.RuneSum },
		payload:      Receipt.runeSumPayload,
		validReceipt: func(r Receipt) bool { return r.runeSumView() != nil },
	}
}

func (r Receipt) runeSumView() *RuneSumView {
	report := r.RuneSum
	if report == nil || report.Solves <= 0 || (report.Solves == 1 && report.Previous != "") {
		return nil
	}
	a := report.Action
	cages := runeSumCages(report.Initial)
	if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) ||
		!a.solves(cages) {
		return nil
	}
	if report.Reward != (sectSealReward{Exp: runeSumExp}) || !report.Reward.matches(report.Events) {
		return nil
	}
	if sum, err := a.sum(); err != nil || sum != r.Sum {
		return nil
	}
	return &RuneSumView{
		Day: a.ExpectedDay, Cages: cages, initial: report.Initial, Done: true, Solves: report.Solves,
		Reward: &RuneSumReward{Exp: runeSumExp},
	}
}

func (sv *Save) CanPlayRuneSum() bool {
	return sv != nil && sv.Hero != nil && sv.Sect != nil
}

func (sv *Save) RuneSumViewForDay(userID int, now int64, gameDay string) *RuneSumView {
	return sv.runeSumViewForDay(userID, now, gameDay, loadDailySealKeys(runeSumPreviousKeys))
}

func (sv *Save) runeSumViewForDay(userID int, now int64, gameDay string, keys []string) *RuneSumView {
	if !sv.CanPlayRuneSum() {
		return nil
	}
	day, latest := sv.runeSumLedger().verifiedDay(userID, now, gameDay, keys)
	if day == "" {
		return nil
	}
	if sv.RuneSum != nil && sv.RuneSum.Day == day {
		return latest.runeSumView()
	}
	board := runeSumBoard(userID, day, keys[len(keys)-1])
	v := &RuneSumView{Day: day, Cages: runeSumCages(board), initial: board}
	if state := sv.RuneSum; state != nil {
		v.Solves = state.Solves
	}
	if latest != nil {
		v.History = latest.runeSumView()
	}
	preview := *sv.Hero
	preview.tick(sv.Sect, now)
	v.Full = !(preview.expCapacity() >= runeSumExp)
	return v
}

func (sv *Save) ApplyRuneSum(a RuneSumAction, userID int, now int64, gameDay string) (*RuneSumView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if !sv.CanPlayRuneSum() {
		return nil, nil, ErrUnavailable
	}
	keys := loadDailySealKeys(runeSumPreviousKeys)
	v := sv.runeSumViewForDay(userID, now, gameDay, keys)
	if v == nil {
		return nil, nil, ErrStaleState
	}
	sum, err := a.sum()
	if err != nil {
		return nil, nil, err
	}
	if r := sv.retainedReceipt(a.RequestID, now); r != nil {
		if r.RuneSum == nil || r.Sum != sum || a != r.RuneSum.Action {
			return nil, nil, ErrRequestReused
		}
		return r.runeSumView(), slices.Clone(r.RuneSum.Events), ErrReplayed
	}
	if a.ExpectedDay != v.Day || v.Done || !a.solves(v.Cages) {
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
	reward := sectSealReward{Exp: runeSumExp}
	events, err := sv.grantSectSealReward(reward, now, gameDay)
	if err != nil {
		return nil, nil, err
	}
	report := &RuneSumReport{
		Action: a, Initial: v.initial, Solves: v.Solves + 1,
		Reward: reward, Events: slices.Clone(events),
	}
	if v.History != nil {
		report.Previous = sv.RuneSum.Head
	}
	r := sv.Receipt(a.RequestID)
	r.RuneSum = report
	state, err := sv.runeSumLedger().signedState(r, v.Day, userID, keys[0])
	if err != nil {
		return nil, nil, err
	}
	sv.RuneSum = state
	settled := r.runeSumView()
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
