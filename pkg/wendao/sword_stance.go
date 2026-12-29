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
	"errors"
	"fmt"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
	"github.com/tidwall/gjson"
)

const (
	swordStanceExp          = 10
	swordStancePreviousKeys = "WENDAO_SWORD_STANCE_PREVIOUS_KEYS"
)

// ErrSwordStanceRetry 让存档事务回滚，同时向玩家返回本次五轮破招的反馈。
var ErrSwordStanceRetry = errors.New("wendao: sword stances can be retried")

// 用混合进制展开排列编号，五行各出现一次。相邻日、相邻账号分用奇偶编号，避免连续两日同谱。
func swordStanceBoard(userID int, now int64) [Elements]int {
	day := now / 86400
	digest := sha256.Sum256([]byte(fmt.Sprintf("wendao:sword-stance:v1:%d:%d", userID, day)))
	rank := int(binary.BigEndian.Uint64(digest[:8])%60)*2 + (userID&1 ^ int(day&1))
	board := [Elements]int{0, 1, 2, 3, 4}
	for i := range board {
		n := len(board) - i
		j := i + rank%n
		board[i], board[j] = board[j], board[i]
		rank /= n
	}
	return board
}

type SwordStanceAction struct {
	RequestID   string `json:"request_id"`
	ExpectedDay string `json:"expected_day"`
	Picks       []int  `json:"picks"`
}

func (a SwordStanceAction) Valid() bool {
	if !ValidStarRequestID(a.RequestID) || len(a.Picks) != Elements {
		return false
	}
	if _, err := time.Parse(time.DateOnly, a.ExpectedDay); err != nil {
		return false
	}
	// 重复出招也应得到逐轮提示。
	for _, pick := range a.Picks {
		if pick < 0 || pick >= Elements {
			return false
		}
	}
	return true
}

func (a *SwordStanceAction) UnmarshalJSON(data []byte) error {
	type wire SwordStanceAction
	var decoded wire
	if !utf8.Valid(data) || common.Unmarshal(data, &decoded) != nil || !SwordStanceAction(decoded).Valid() {
		return ErrStaleState
	}
	obj := gjson.ParseBytes(data)
	if !validRelicFields(obj, "request_id", "expected_day", "picks") {
		return ErrStaleState
	}
	// Go 的 int 会把 null、-0 解成金。原文只允许 0–4 的单个数字。
	picks := obj.Get("picks").Array()
	if len(picks) != Elements {
		return ErrStaleState
	}
	for _, p := range picks {
		if p.Type != gjson.Number || len(p.Raw) != 1 {
			return ErrStaleState
		}
	}
	*a = SwordStanceAction(decoded)
	return nil
}

func (a SwordStanceAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body SwordStanceAction
	}{"sword_stance", a})
}

// 已校验的招式按金木水火土编号，复用大比的金克木、木克土、土克水、水克火、火克金。
func (a SwordStanceAction) judge(enemy [Elements]int) [Elements]bool {
	var matches [Elements]bool
	for i, pick := range a.Picks {
		matches[i] = counters[pick] == enemy[i]
	}
	return matches
}

type SwordStanceState = sectSealState
type SwordStanceReport = sectSealReport[SwordStanceAction, [Elements]int]

type SwordStanceReward struct {
	Exp int `json:"exp"`
}

type SwordStanceView struct {
	Day          string             `json:"day"`
	EnemyStances [Elements]int      `json:"enemy_stances"`
	Done         bool               `json:"done"`
	Full         bool               `json:"full,omitempty"`
	Solves       int                `json:"solves"`
	Matches      *[Elements]bool    `json:"matches,omitempty"`
	Retryable    bool               `json:"retryable,omitempty"`
	Reward       *SwordStanceReward `json:"reward,omitempty"`
	History      *SwordStanceView   `json:"history,omitempty"`
}

func (r Receipt) swordStancePayload() (string, error) {
	report := *r.SwordStance
	report.MAC = ""
	r.SwordStance = &report
	data, err := common.Marshal(r)
	return string(data), err
}

func (sv *Save) swordStanceLedger() sectSealLedger[SwordStanceAction, [Elements]int] {
	return sectSealLedger[SwordStanceAction, [Elements]int]{
		save: sv, name: "sword_stance", state: sv.SwordStance, archive: &sv.SwordStanceArchive,
		report:       func(r *Receipt) *SwordStanceReport { return r.SwordStance },
		payload:      Receipt.swordStancePayload,
		validReceipt: func(r Receipt) bool { return r.swordStanceView() != nil },
	}
}

func (r Receipt) swordStanceView() *SwordStanceView {
	report := r.SwordStance
	if report == nil || report.Solves <= 0 || (report.Solves == 1 && report.Previous != "") {
		return nil
	}
	a := report.Action
	if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) ||
		!validElementSequence(report.Initial[:], Elements) {
		return nil
	}
	matches := a.judge(report.Initial)
	if slices.Contains(matches[:], false) || report.Reward != (sectSealReward{Exp: swordStanceExp}) ||
		!report.Reward.matches(report.Events) {
		return nil
	}
	if sum, err := a.sum(); err != nil || sum != r.Sum {
		return nil
	}
	return &SwordStanceView{
		Day: a.ExpectedDay, EnemyStances: report.Initial, Done: true, Solves: report.Solves,
		Matches: &matches, Reward: &SwordStanceReward{Exp: swordStanceExp},
	}
}

// 斗法只需创角，散修也可辨势。
func (sv *Save) CanPlaySwordStance() bool {
	return sv != nil && sv.Hero != nil && sv.Sect != nil
}

func (sv *Save) SwordStanceViewForDay(userID int, now int64, gameDay string) *SwordStanceView {
	return sv.swordStanceViewForDay(userID, now, gameDay, loadDailySealKeys(swordStancePreviousKeys))
}

func (sv *Save) swordStanceViewForDay(userID int, now int64, gameDay string, keys []string) *SwordStanceView {
	if !sv.CanPlaySwordStance() {
		return nil
	}
	day, latest := sv.swordStanceLedger().verifiedDay(userID, now, gameDay, keys)
	if day == "" {
		return nil
	}
	v := &SwordStanceView{Day: day, EnemyStances: swordStanceBoard(userID, now)}
	if state := sv.SwordStance; state != nil {
		if state.Day == day {
			return latest.swordStanceView()
		}
		v.Solves = state.Solves
	}
	if latest != nil {
		v.History = latest.swordStanceView()
	}
	preview := *sv.Hero
	preview.tick(sv.Sect, now)
	v.Full = !(preview.expCapacity() >= swordStanceExp)
	return v
}

func (sv *Save) ApplySwordStance(a SwordStanceAction, userID int, now int64, gameDay string) (*SwordStanceView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if !sv.CanPlaySwordStance() {
		return nil, nil, ErrUnavailable
	}
	keys := loadDailySealKeys(swordStancePreviousKeys)
	v := sv.swordStanceViewForDay(userID, now, gameDay, keys)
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
		if r.SwordStance == nil || r.Sum != sum || a.ExpectedDay != r.SwordStance.Action.ExpectedDay ||
			!slices.Equal(a.Picks, r.SwordStance.Action.Picks) {
			return nil, nil, ErrRequestReused
		}
		return r.swordStanceView(), slices.Clone(r.SwordStance.Events), ErrReplayed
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
	matches := a.judge(v.EnemyStances)
	if slices.Contains(matches[:], false) {
		v.Matches, v.Retryable = &matches, true
		return v, nil, ErrSwordStanceRetry
	}
	if err := sv.Admit(a.RequestID, sum, now); err != nil {
		if err == ErrReplayed {
			return nil, nil, ErrStaleState
		}
		return nil, nil, err
	}
	reward := sectSealReward{Exp: swordStanceExp}
	events, err := sv.grantSectSealReward(reward, now, gameDay)
	if err != nil {
		return nil, nil, err
	}
	a.Picks = slices.Clone(a.Picks)
	report := &SwordStanceReport{
		Action: a, Initial: v.EnemyStances, Solves: v.Solves + 1,
		Reward: reward, Events: slices.Clone(events),
	}
	if v.History != nil {
		report.Previous = sv.SwordStance.Head
	}
	r = sv.Receipt(a.RequestID)
	r.SwordStance = report
	state, err := sv.swordStanceLedger().signedState(r, v.Day, userID, keys[0])
	if err != nil {
		return nil, nil, err
	}
	sv.SwordStance = state
	settled := r.swordStanceView()
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
