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
	qiSlideExp          = 10
	qiSlidePreviousKeys = "WENDAO_QI_SLIDE_PREVIOUS_KEYS"
)

var qiSlideGoal = [9]int{1, 2, 3, 4, 5, 6, 7, 8, 0}

// qiSlideAdjacent is deliberately ordered by board index. Go and the browser
// use the same click-index representation for every move.
var qiSlideAdjacent = [9][]int{
	{1, 3}, {0, 2, 4}, {1, 5},
	{0, 4, 6}, {1, 3, 5, 7}, {2, 4, 8},
	{3, 7}, {4, 6, 8}, {5, 7},
}

type qiSlideBoardEntry struct {
	board [9]int
	depth int
}

// Build the small, deterministic puzzle catalogue once. Every board is
// reached from the goal by exactly depth moves, so the first visit is its BFS
// shortest distance. The catalogue excludes the goal and keeps only the
// player-friendly 4..8 move band.
var qiSlideBoards = func() []qiSlideBoardEntry {
	seen := map[[9]int]bool{qiSlideGoal: true}
	queue := []qiSlideBoardEntry{{board: qiSlideGoal}}
	boards := make([]qiSlideBoardEntry, 0)
	for head := 0; head < len(queue); head++ {
		entry := queue[head]
		if entry.depth >= 8 {
			continue
		}
		blank := slices.Index(entry.board[:], 0)
		for _, cell := range qiSlideAdjacent[blank] {
			next := entry.board
			next[blank], next[cell] = next[cell], next[blank]
			if seen[next] {
				continue
			}
			seen[next] = true
			nextEntry := qiSlideBoardEntry{board: next, depth: entry.depth + 1}
			queue = append(queue, nextEntry)
			if nextEntry.depth >= 4 {
				boards = append(boards, nextEntry)
			}
		}
	}
	return boards
}()

func qiSlideBoard(userID int, now int64) [9]int {
	day := now / 86400
	digest := sha256.Sum256([]byte(fmt.Sprintf("wendao:qi-slide:v1:%d:%d", userID, day)))
	return qiSlideBoards[binary.BigEndian.Uint64(digest[:8])%uint64(len(qiSlideBoards))].board
}

func qiSlideDistance(initial [9]int) int {
	seen := map[[9]int]bool{initial: true}
	queue := []qiSlideBoardEntry{{board: initial}}
	for head := 0; head < len(queue); head++ {
		entry := queue[head]
		if entry.board == qiSlideGoal {
			return entry.depth
		}
		blank := slices.Index(entry.board[:], 0)
		for _, cell := range qiSlideAdjacent[blank] {
			next := entry.board
			next[blank], next[cell] = next[cell], next[blank]
			if !seen[next] {
				seen[next] = true
				queue = append(queue, qiSlideBoardEntry{board: next, depth: entry.depth + 1})
			}
		}
	}
	return -1
}

func qiSlideValidBoard(board [9]int) bool {
	var seen [9]bool
	for _, value := range board {
		if value < 0 || value > 8 || seen[value] {
			return false
		}
		seen[value] = true
	}
	return true
}

type QiSlideAction struct {
	RequestID   string `json:"request_id"`
	ExpectedDay string `json:"expected_day"`
	Moves       []int  `json:"moves"`
}

func (a QiSlideAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) || len(a.Moves) < 4 || len(a.Moves) > 8 {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	for _, move := range a.Moves {
		if move < 0 || move >= 9 {
			return false
		}
	}
	return true
}

func (a *QiSlideAction) UnmarshalJSON(data []byte) error {
	type wire QiSlideAction
	var decoded wire
	if !utf8.Valid(data) || common.Unmarshal(data, &decoded) != nil || !QiSlideAction(decoded).Valid() {
		return ErrStaleState
	}
	obj := gjson.ParseBytes(data)
	if !validRelicFields(obj, "request_id", "expected_day", "moves") {
		return ErrStaleState
	}
	items := obj.Get("moves").Array()
	if len(items) != len(decoded.Moves) {
		return ErrStaleState
	}
	for _, item := range items {
		if item.Type != gjson.Number || len(item.Raw) != 1 || item.Raw[0] < '0' || item.Raw[0] > '8' {
			return ErrStaleState
		}
	}
	*a = QiSlideAction(decoded)
	return nil
}

func (a QiSlideAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body QiSlideAction
	}{"qi_slide", a})
}

func (a QiSlideAction) solves(initial [9]int) bool {
	if !qiSlideValidBoard(initial) || initial == qiSlideGoal || len(a.Moves) != qiSlideDistance(initial) {
		return false
	}
	board := initial
	blank := slices.Index(board[:], 0)
	for _, cell := range a.Moves {
		if !slices.Contains(qiSlideAdjacent[blank], cell) {
			return false
		}
		board[blank], board[cell] = board[cell], board[blank]
		blank = cell
	}
	return board == qiSlideGoal
}

type QiSlideState = sectSealState
type QiSlideReport = sectSealReport[QiSlideAction, [9]int]

type QiSlideReward struct {
	Exp int `json:"exp"`
}

type QiSlideView struct {
	Day     string         `json:"day"`
	Initial [9]int         `json:"initial"`
	Done    bool           `json:"done"`
	Full    bool           `json:"full,omitempty"`
	Solves  int            `json:"solves"`
	Par     int            `json:"par"`
	Steps   int            `json:"steps,omitempty"`
	Final   *[9]int        `json:"final,omitempty"`
	Reward  *QiSlideReward `json:"reward,omitempty"`
	History *QiSlideView   `json:"history,omitempty"`
}

func (r Receipt) qiSlidePayload() (string, error) {
	report := *r.QiSlide
	report.MAC = ""
	r.QiSlide = &report
	data, err := common.Marshal(r)
	return string(data), err
}

func (sv *Save) qiSlideLedger() sectSealLedger[QiSlideAction, [9]int] {
	return sectSealLedger[QiSlideAction, [9]int]{
		save: sv, name: "qi_slide", state: sv.QiSlide, archive: &sv.QiSlideArchive,
		report:       func(r *Receipt) *QiSlideReport { return r.QiSlide },
		payload:      Receipt.qiSlidePayload,
		validReceipt: func(r Receipt) bool { return r.qiSlideView() != nil },
	}
}

func (r Receipt) qiSlideView() *QiSlideView {
	report := r.QiSlide
	if report == nil || report.Solves <= 0 || (report.Solves == 1 && report.Previous != "") {
		return nil
	}
	a := report.Action
	if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) ||
		!a.solves(report.Initial) {
		return nil
	}
	if report.Reward != (sectSealReward{Exp: qiSlideExp}) || !report.Reward.matches(report.Events) {
		return nil
	}
	if sum, err := a.sum(); err != nil || sum != r.Sum {
		return nil
	}
	final := qiSlideGoal
	return &QiSlideView{
		Day: a.ExpectedDay, Initial: report.Initial, Done: true, Solves: report.Solves,
		Par: len(a.Moves), Steps: len(a.Moves), Final: &final,
		Reward: &QiSlideReward{Exp: qiSlideExp},
	}
}

// 洞府创角后即可挑战，奖励只增加问道修为。
func (sv *Save) CanPlayQiSlide() bool {
	return sv != nil && sv.Hero != nil && sv.Sect != nil
}

func (sv *Save) QiSlideViewForDay(userID int, now int64, gameDay string) *QiSlideView {
	return sv.qiSlideViewForDay(userID, now, gameDay, loadDailySealKeys(qiSlidePreviousKeys))
}

func (sv *Save) qiSlideViewForDay(userID int, now int64, gameDay string, keys []string) *QiSlideView {
	if !sv.CanPlayQiSlide() {
		return nil
	}
	day, latest := sv.qiSlideLedger().verifiedDay(userID, now, gameDay, keys)
	if day == "" {
		return nil
	}
	initial := qiSlideBoard(userID, now)
	v := &QiSlideView{Day: day, Initial: initial, Par: qiSlideDistance(initial)}
	if state := sv.QiSlide; state != nil {
		if state.Day == day {
			return latest.qiSlideView()
		}
		v.Solves = state.Solves
	}
	if latest != nil {
		v.History = latest.qiSlideView()
	}
	preview := *sv.Hero
	preview.tick(sv.Sect, now)
	v.Full = !(preview.expCapacity() >= qiSlideExp)
	return v
}

func (sv *Save) ApplyQiSlide(a QiSlideAction, userID int, now int64, gameDay string) (*QiSlideView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if !sv.CanPlayQiSlide() {
		return nil, nil, ErrUnavailable
	}
	keys := loadDailySealKeys(qiSlidePreviousKeys)
	v := sv.qiSlideViewForDay(userID, now, gameDay, keys)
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
		if r.QiSlide == nil || r.Sum != sum || a.ExpectedDay != r.QiSlide.Action.ExpectedDay || !slices.Equal(a.Moves, r.QiSlide.Action.Moves) {
			return nil, nil, ErrRequestReused
		}
		return r.qiSlideView(), slices.Clone(r.QiSlide.Events), ErrReplayed
	}
	if a.ExpectedDay != v.Day || v.Done || !a.solves(v.Initial) {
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
	reward := sectSealReward{Exp: qiSlideExp}
	events, err := sv.grantSectSealReward(reward, now, gameDay)
	if err != nil {
		return nil, nil, err
	}
	a.Moves = slices.Clone(a.Moves)
	report := &QiSlideReport{Action: a, Initial: v.Initial, Solves: v.Solves + 1, Reward: reward, Events: slices.Clone(events)}
	if v.History != nil {
		report.Previous = sv.QiSlide.Head
	}
	r = sv.Receipt(a.RequestID)
	r.QiSlide = report
	state, err := sv.qiSlideLedger().signedState(r, v.Day, userID, keys[0])
	if err != nil {
		return nil, nil, err
	}
	sv.QiSlide = state
	settled := r.qiSlideView()
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
