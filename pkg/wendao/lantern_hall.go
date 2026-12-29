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
	"math/bits"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

const (
	lanternHallExp          = 10
	lanternHallPreviousKeys = "WENDAO_LANTERN_HALL_PREVIOUS_KEYS"
)

type LanternHallGrid [4][4]int

// 公开盘面按行排列。-2 是空格，-1 是无字黑墙，0..4 是带数字的黑墙。
const (
	lanternHallEmpty = -2
	lanternHallWall  = -1
)

// 空格可见自身和四条射线上的空格，黑墙只数紧邻的空格。位号为行号 × 4 + 列号。
func lanternHallSight(initial [16]int, cell int) uint16 {
	var sight uint16
	if initial[cell] == lanternHallEmpty {
		sight = 1 << cell
	}
	for _, d := range [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}} {
		r, c := cell/4+d[0], cell%4+d[1]
		for r >= 0 && r < 4 && c >= 0 && c < 4 && initial[r*4+c] == lanternHallEmpty {
			sight |= 1 << (r*4 + c)
			if initial[cell] != lanternHallEmpty {
				break
			}
			r, c = r+d[0], c+d[1]
		}
	}
	return sight
}

// 先排墙，再依次给尚未照亮的空格点灯。新灯不会直视旧灯，遍历后所有空格必亮。
// 只保留部分墙的邻灯数，生成用的灯位和洗牌顺序都不写入存档或响应。
func lanternHallBoard(userID int, day, key string) [16]int {
	seed, _ := hex.DecodeString(sectSealMAC("lantern_hall", key, userID, "board", day))
	walls := 4 + int(seed[0])%3
	clues := 2 + int(seed[1])%(walls-2)
	var order, initial [16]int
	for i := range order {
		order[i] = i
		initial[i] = lanternHallEmpty
	}
	for i := len(order) - 1; i > 0; i-- {
		j := int(seed[i+1]) % (i + 1)
		order[i], order[j] = order[j], order[i]
	}
	for _, cell := range order[:walls] {
		initial[cell] = lanternHallWall
	}
	var lamps uint16
	for _, cell := range order[walls:] {
		if lanternHallSight(initial, cell)&lamps == 0 {
			lamps |= 1 << cell
		}
	}
	for _, cell := range order[:clues] {
		initial[cell] = bits.OnesCount16(lanternHallSight(initial, cell) & lamps)
	}
	return initial
}

// 提交与签收复核只依赖公开题面。无灯空格可以同时被多盏灯照亮。
func (grid LanternHallGrid) solves(initial [16]int) bool {
	var lamps uint16
	walls, clues := 0, 0
	for i, value := range initial {
		if value < lanternHallEmpty || value > 4 {
			return false
		}
		if value != lanternHallEmpty {
			walls++
			if value >= 0 {
				clues++
			}
		}
		if grid[i/4][i%4] == 1 {
			if value != lanternHallEmpty {
				return false
			}
			lamps |= 1 << i
		}
	}
	if walls < 4 || walls > 6 || clues < 2 || clues >= walls {
		return false
	}
	for i, value := range initial {
		if value == lanternHallWall {
			continue
		}
		n := bits.OnesCount16(lanternHallSight(initial, i) & lamps)
		if value >= 0 {
			if n != value {
				return false
			}
		} else if n == 0 || (grid[i/4][i%4] == 1 && n > 1) {
			return false
		}
	}
	return true
}

type LanternHallAction struct {
	RequestID   string          `json:"request_id"`
	ExpectedDay string          `json:"expected_day"`
	Grid        LanternHallGrid `json:"grid"`
}

func (a LanternHallAction) Valid() bool {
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

func (a *LanternHallAction) UnmarshalJSON(data []byte) error {
	type wire LanternHallAction
	var decoded wire
	if !utf8.Valid(data) || common.Unmarshal(data, &decoded) != nil || !LanternHallAction(decoded).Valid() {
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
	*a = LanternHallAction(decoded)
	return nil
}

func (a LanternHallAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body LanternHallAction
	}{"lantern_hall", a})
}

type LanternHallState = sectSealState
type LanternHallReport = sectSealReport[LanternHallAction, [16]int]

type LanternHallReward struct {
	Exp int `json:"exp"`
}

type LanternHallView struct {
	Day     string             `json:"day"`
	Initial [16]int            `json:"initial"`
	Done    bool               `json:"done"`
	Full    bool               `json:"full,omitempty"`
	Solves  int                `json:"solves"`
	Reward  *LanternHallReward `json:"reward,omitempty"`
	History *LanternHallView   `json:"history,omitempty"`
}

func (r Receipt) lanternHallPayload() (string, error) {
	report := *r.LanternHall
	report.MAC = ""
	r.LanternHall = &report
	data, err := common.Marshal(r)
	return string(data), err
}

func (sv *Save) lanternHallLedger() sectSealLedger[LanternHallAction, [16]int] {
	return sectSealLedger[LanternHallAction, [16]int]{
		save: sv, name: "lantern_hall", state: sv.LanternHall, archive: &sv.LanternHallArchive,
		report:       func(r *Receipt) *LanternHallReport { return r.LanternHall },
		payload:      Receipt.lanternHallPayload,
		validReceipt: func(r Receipt) bool { return r.lanternHallView() != nil },
	}
}

func (r Receipt) lanternHallView() *LanternHallView {
	report := r.LanternHall
	if report == nil || report.Solves <= 0 || (report.Solves == 1 && report.Previous != "") {
		return nil
	}
	a := report.Action
	if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) ||
		!a.Grid.solves(report.Initial) {
		return nil
	}
	if report.Reward != (sectSealReward{Exp: lanternHallExp}) || !report.Reward.matches(report.Events) {
		return nil
	}
	if sum, err := a.sum(); err != nil || sum != r.Sum {
		return nil
	}
	return &LanternHallView{
		Day: a.ExpectedDay, Initial: report.Initial, Done: true, Solves: report.Solves,
		Reward: &LanternHallReward{Exp: lanternHallExp},
	}
}

func (sv *Save) CanPlayLanternHall() bool {
	return sv != nil && sv.Hero != nil && sv.Sect != nil
}

func (sv *Save) LanternHallViewForDay(userID int, now int64, gameDay string) *LanternHallView {
	return sv.lanternHallViewForDay(userID, now, gameDay, loadDailySealKeys(lanternHallPreviousKeys))
}

func (sv *Save) lanternHallViewForDay(userID int, now int64, gameDay string, keys []string) *LanternHallView {
	if !sv.CanPlayLanternHall() {
		return nil
	}
	day, latest := sv.lanternHallLedger().verifiedDay(userID, now, gameDay, keys)
	if day == "" {
		return nil
	}
	if sv.LanternHall != nil && sv.LanternHall.Day == day {
		return latest.lanternHallView()
	}
	v := &LanternHallView{Day: day, Initial: lanternHallBoard(userID, day, keys[len(keys)-1])}
	if state := sv.LanternHall; state != nil {
		v.Solves = state.Solves
	}
	if latest != nil {
		v.History = latest.lanternHallView()
	}
	preview := *sv.Hero
	preview.tick(sv.Sect, now)
	v.Full = !(preview.expCapacity() >= lanternHallExp)
	return v
}

func (sv *Save) ApplyLanternHall(a LanternHallAction, userID int, now int64, gameDay string) (*LanternHallView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if !sv.CanPlayLanternHall() {
		return nil, nil, ErrUnavailable
	}
	keys := loadDailySealKeys(lanternHallPreviousKeys)
	v := sv.lanternHallViewForDay(userID, now, gameDay, keys)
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
		if r.LanternHall == nil || r.Sum != sum || a != r.LanternHall.Action {
			return nil, nil, ErrRequestReused
		}
		return r.lanternHallView(), slices.Clone(r.LanternHall.Events), ErrReplayed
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
	reward := sectSealReward{Exp: lanternHallExp}
	events, err := sv.grantSectSealReward(reward, now, gameDay)
	if err != nil {
		return nil, nil, err
	}
	report := &LanternHallReport{
		Action: a, Initial: v.Initial, Solves: v.Solves + 1,
		Reward: reward, Events: slices.Clone(events),
	}
	if v.History != nil {
		report.Previous = sv.LanternHall.Head
	}
	r = sv.Receipt(a.RequestID)
	r.LanternHall = report
	state, err := sv.lanternHallLedger().signedState(r, v.Day, userID, keys[0])
	if err != nil {
		return nil, nil, err
	}
	sv.LanternHall = state
	settled := r.lanternHallView()
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
