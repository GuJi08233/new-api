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
	"fmt"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

const (
	runeNonogramExp          = 10
	runeNonogramPreviousKeys = "WENDAO_RUNE_NONOGRAM_PREVIOUS_KEYS"
)

type RuneNonogramGrid [4][4]int

// 每条线最多两段。收据按先行后列保存八对段长，第二段缺省为零。
func (g RuneNonogramGrid) clues() [16]int {
	var lines [8][4]int
	for r, row := range g {
		lines[r] = row
		for c, cell := range row {
			lines[4+c][r] = cell
		}
	}
	var clues [16]int
	for i, line := range lines {
		k := 2 * i
		for _, cell := range line {
			if cell == 1 {
				clues[k]++
			} else if clues[2*i] > 0 {
				k = 2*i + 1
			}
		}
	}
	return clues
}

func nontrivialRuneNonogram(clues [16]int) bool {
	lit := 0
	for i := 0; i < len(clues); i += 2 {
		count := clues[i] + clues[i+1]
		if count == 0 || count == 4 {
			return false
		}
		if i < 8 {
			lit += count
		}
	}
	return lit >= 6 && lit <= 10
}

// 只从合格盘取线索。轮换期间沿用最早的出题密钥，签收仍使用当前密钥。
func runeNonogramBoard(userID int, day, key string) RuneNonogramGrid {
	for block := 0; ; block++ {
		digest, _ := hex.DecodeString(sectSealMAC("rune_nonogram", key, userID, "board", fmt.Sprintf("%s:%d", day, block)))
		for i := 0; i < len(digest); i += 2 {
			var grid RuneNonogramGrid
			for cell := range 16 {
				grid[cell/4][cell%4] = int(digest[i+cell/8] >> (cell % 8) & 1)
			}
			if nontrivialRuneNonogram(grid.clues()) {
				return grid
			}
		}
	}
}

type RuneNonogramAction struct {
	RequestID   string           `json:"request_id"`
	ExpectedDay string           `json:"expected_day"`
	Grid        RuneNonogramGrid `json:"grid"`
}

func (a RuneNonogramAction) Valid() bool {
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

func (a *RuneNonogramAction) UnmarshalJSON(data []byte) error {
	type wire RuneNonogramAction
	var decoded wire
	if !utf8.Valid(data) || common.Unmarshal(data, &decoded) != nil || !RuneNonogramAction(decoded).Valid() {
		return ErrStaleState
	}
	obj := gjson.ParseBytes(data)
	grid := obj.Get("grid")
	rows := grid.Array()
	if !validRelicFields(obj, "request_id", "expected_day", "grid") || !grid.IsArray() || len(rows) != 4 {
		return ErrStaleState
	}
	// 定长数组会补零或截断，null 和 -0 也会解码成空格。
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
	*a = RuneNonogramAction(decoded)
	return nil
}

func (a RuneNonogramAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body RuneNonogramAction
	}{"rune_nonogram", a})
}

type RuneNonogramState = sectSealState
type RuneNonogramReport = sectSealReport[RuneNonogramAction, [16]int]

type RuneNonogramReward struct {
	Exp int `json:"exp"`
}

type RuneNonogramView struct {
	Day      string              `json:"day"`
	RowClues [4][]int            `json:"rowClues"`
	ColClues [4][]int            `json:"colClues"`
	Done     bool                `json:"done"`
	Full     bool                `json:"full,omitempty"`
	Solves   int                 `json:"solves"`
	Reward   *RuneNonogramReward `json:"reward,omitempty"`
	History  *RuneNonogramView   `json:"history,omitempty"`
}

func runeNonogramView(day string, clues [16]int) *RuneNonogramView {
	v := &RuneNonogramView{Day: day}
	for i := range 8 {
		line := clues[2*i : 2*i+2 : 2*i+2]
		if line[1] == 0 {
			line = line[:1:1]
		}
		if i < 4 {
			v.RowClues[i] = line
		} else {
			v.ColClues[i-4] = line
		}
	}
	return v
}

func (r Receipt) runeNonogramPayload() (string, error) {
	report := *r.RuneNonogram
	report.MAC = ""
	r.RuneNonogram = &report
	data, err := common.Marshal(r)
	return string(data), err
}

func (sv *Save) runeNonogramLedger() sectSealLedger[RuneNonogramAction, [16]int] {
	return sectSealLedger[RuneNonogramAction, [16]int]{
		save: sv, name: "rune_nonogram", state: sv.RuneNonogram, archive: &sv.RuneNonogramArchive,
		report:       func(r *Receipt) *RuneNonogramReport { return r.RuneNonogram },
		payload:      Receipt.runeNonogramPayload,
		validReceipt: func(r Receipt) bool { return r.runeNonogramView() != nil },
	}
}

func (r Receipt) runeNonogramView() *RuneNonogramView {
	report := r.RuneNonogram
	if report == nil || report.Solves <= 0 || (report.Solves == 1 && report.Previous != "") {
		return nil
	}
	a := report.Action
	if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) ||
		a.Grid.clues() != report.Initial || !nontrivialRuneNonogram(report.Initial) {
		return nil
	}
	if report.Reward != (sectSealReward{Exp: runeNonogramExp}) || !report.Reward.matches(report.Events) {
		return nil
	}
	if sum, err := a.sum(); err != nil || sum != r.Sum {
		return nil
	}
	v := runeNonogramView(a.ExpectedDay, report.Initial)
	v.Done, v.Solves = true, report.Solves
	v.Reward = &RuneNonogramReward{Exp: runeNonogramExp}
	return v
}

func (sv *Save) CanPlayRuneNonogram() bool {
	return sv != nil && sv.Hero != nil && sv.Sect != nil
}

func (sv *Save) RuneNonogramViewForDay(userID int, now int64, gameDay string) *RuneNonogramView {
	return sv.runeNonogramViewForDay(userID, now, gameDay, loadDailySealKeys(runeNonogramPreviousKeys))
}

func (sv *Save) runeNonogramViewForDay(userID int, now int64, gameDay string, keys []string) *RuneNonogramView {
	if !sv.CanPlayRuneNonogram() {
		return nil
	}
	day, latest := sv.runeNonogramLedger().verifiedDay(userID, now, gameDay, keys)
	if day == "" {
		return nil
	}
	if sv.RuneNonogram != nil && sv.RuneNonogram.Day == day {
		return latest.runeNonogramView()
	}
	v := runeNonogramView(day, runeNonogramBoard(userID, day, keys[len(keys)-1]).clues())
	if state := sv.RuneNonogram; state != nil {
		v.Solves = state.Solves
	}
	if latest != nil {
		v.History = latest.runeNonogramView()
	}
	preview := *sv.Hero
	preview.tick(sv.Sect, now)
	v.Full = !(preview.expCapacity() >= runeNonogramExp)
	return v
}

func (sv *Save) ApplyRuneNonogram(a RuneNonogramAction, userID int, now int64, gameDay string) (*RuneNonogramView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if !sv.CanPlayRuneNonogram() {
		return nil, nil, ErrUnavailable
	}
	keys := loadDailySealKeys(runeNonogramPreviousKeys)
	v := sv.runeNonogramViewForDay(userID, now, gameDay, keys)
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
		if r.RuneNonogram == nil || r.Sum != sum || a != r.RuneNonogram.Action {
			return nil, nil, ErrRequestReused
		}
		return r.runeNonogramView(), slices.Clone(r.RuneNonogram.Events), ErrReplayed
	}
	if a.ExpectedDay != v.Day || v.Done {
		return nil, nil, ErrStaleState
	}
	// 只核对公开的八条线索，同一组线索的不同解等价。
	clues := a.Grid.clues()
	candidate := runeNonogramView(v.Day, clues)
	for i := range 4 {
		if !slices.Equal(candidate.RowClues[i], v.RowClues[i]) || !slices.Equal(candidate.ColClues[i], v.ColClues[i]) {
			return nil, nil, ErrStaleState
		}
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
	reward := sectSealReward{Exp: runeNonogramExp}
	events, err := sv.grantSectSealReward(reward, now, gameDay)
	if err != nil {
		return nil, nil, err
	}
	report := &RuneNonogramReport{
		Action: a, Initial: clues, Solves: v.Solves + 1,
		Reward: reward, Events: slices.Clone(events),
	}
	if v.History != nil {
		report.Previous = sv.RuneNonogram.Head
	}
	r = sv.Receipt(a.RequestID)
	r.RuneNonogram = report
	state, err := sv.runeNonogramLedger().signedState(r, v.Day, userID, keys[0])
	if err != nil {
		return nil, nil, err
	}
	sv.RuneNonogram = state
	settled := r.runeNonogramView()
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
