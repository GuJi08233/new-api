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
	"encoding/binary"
	"encoding/hex"
	"slices"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const (
	peakSightExp          = 10
	peakSightCatalogSize  = 576
	peakSightPreviousKeys = "WENDAO_PEAK_SIGHT_PREVIOUS_KEYS"
)

// 与四宫道阵共用严格的 4×4 整数输入格式，判题和请求摘要独立。
type PeakSightGrid = FourPalaceGrid
type PeakSightAction FourPalaceAction

func (a PeakSightAction) Valid() bool { return FourPalaceAction(a).Valid() }

func (a *PeakSightAction) UnmarshalJSON(data []byte) error {
	return (*FourPalaceAction)(a).UnmarshalJSON(data)
}

// 收据中的线索依次为上、下、左、右。上下按列从左至右，左右按行从上至下。
func peakSightClues(grid PeakSightGrid) [16]int {
	var counts, highest [16]int
	for i := range 4 {
		for j := range 4 {
			for side, height := range [4]int{grid[j][i], grid[3-j][i], grid[i][j], grid[i][3-j]} {
				k := side*4 + i
				if height > highest[k] {
					highest[k] = height
					counts[k]++
				}
			}
		}
	}
	return counts
}

// 按字典序枚举 576 个拉丁方。仅缓存四边的可见数，同一题面的不同解分别计数。
var peakSightCatalog = sync.OnceValue(func() [][16]int {
	catalog := make([][16]int, 0, peakSightCatalogSize)
	var grid PeakSightGrid
	var rows, cols [4]int
	var visit func(int)
	visit = func(pos int) {
		if pos == 16 {
			catalog = append(catalog, peakSightClues(grid))
			return
		}
		r, c := pos/4, pos%4
		for height := 1; height <= 4; height++ {
			bit := 1 << height
			if (rows[r]|cols[c])&bit != 0 {
				continue
			}
			grid[r][c] = height
			rows[r] |= bit
			cols[c] |= bit
			visit(pos + 1)
			rows[r] &^= bit
			cols[c] &^= bit
		}
	}
	visit(0)
	return catalog
})

// 每侧保留两条线索。全部 6⁴ 种位置组合都能筛出一解或两解的题面。
// 用首次出现顺序选题，避免 map 遍历顺序或同题多解影响抽取。
func peakSightBoards(mask [4]byte) [][16]byte {
	pairs := [6][2]int{{0, 1}, {0, 2}, {0, 3}, {1, 2}, {1, 3}, {2, 3}}
	var keep [8]int
	for side, value := range mask {
		pair := pairs[value%6]
		keep[side*2], keep[side*2+1] = side*4+pair[0], side*4+pair[1]
	}
	catalog := peakSightCatalog()
	// 八条 1..4 的线索组成 16 位索引。每个计数只需区分 0、1、2、更多，
	// 用 16 KiB 的局部表代替按题面散列的 map，不跨请求缓存用户题面。
	var counts [1 << 14]byte
	var codes [peakSightCatalogSize]uint16
	unique := 0
	for i := range catalog {
		var code uint16
		for _, k := range keep {
			code = code<<2 | uint16(catalog[i][k]-1)
		}
		codes[i] = code
		slot, shift := &counts[code>>2], (code&3)*2
		n := (*slot >> shift) & 3
		if n == 0 {
			unique++
		}
		if n < 3 {
			*slot += 1 << shift
		}
	}
	boards := make([][16]byte, 0, unique)
	for i, code := range codes[:len(catalog)] {
		slot, shift := &counts[code>>2], (code&3)*2
		if n := (*slot >> shift) & 3; n == 0 || n > 2 {
			continue
		}
		*slot &^= 3 << shift
		var clues [16]byte
		for _, k := range keep {
			clues[k] = byte(catalog[i][k])
		}
		boards = append(boards, clues)
	}
	return boards
}

func peakSightBoard(userID int, day, key string) [16]int {
	seed, _ := hex.DecodeString(sectSealMAC("peak_sight", key, userID, "board", day))
	boards := peakSightBoards([4]byte(seed))
	board := boards[int(binary.BigEndian.Uint16(seed[4:]))%len(boards)]
	var clues [16]int
	for i, n := range board {
		clues[i] = int(n)
	}
	return clues
}

// 只验证行列和公开线索，无宫限制，也不比对生成时的某个答案。
func peakSightSolved(grid PeakSightGrid, clues [16]int) bool {
	var rows, cols [4]int
	for i, row := range grid {
		for j, height := range row {
			if height < 1 || height > 4 {
				return false
			}
			bit := 1 << height
			if (rows[i]|cols[j])&bit != 0 {
				return false
			}
			rows[i] |= bit
			cols[j] |= bit
		}
	}
	visible := peakSightClues(grid)
	for i, n := range clues {
		if n != 0 && n != visible[i] {
			return false
		}
	}
	return true
}

func (a PeakSightAction) sum() (string, error) {
	a.RequestID = ""
	return RequestSum(struct {
		Kind string
		Body PeakSightAction
	}{"peak_sight", a})
}

type PeakSightState = sectSealState
type PeakSightReport = sectSealReport[PeakSightAction, [16]int]

type PeakSightReward struct {
	Exp int `json:"exp"`
}

type PeakSightView struct {
	Day     string           `json:"day"`
	Top     [4]int           `json:"top"`
	Bottom  [4]int           `json:"bottom"`
	Left    [4]int           `json:"left"`
	Right   [4]int           `json:"right"`
	Done    bool             `json:"done"`
	Full    bool             `json:"full,omitempty"`
	Solves  int              `json:"solves"`
	Reward  *PeakSightReward `json:"reward,omitempty"`
	History *PeakSightView   `json:"history,omitempty"`
}

func peakSightView(day string, clues [16]int) *PeakSightView {
	return &PeakSightView{
		Day: day,
		Top: [4]int(clues[:4]), Bottom: [4]int(clues[4:8]),
		Left: [4]int(clues[8:12]), Right: [4]int(clues[12:]),
	}
}

func (v *PeakSightView) clues() [16]int {
	var clues [16]int
	copy(clues[:4], v.Top[:])
	copy(clues[4:8], v.Bottom[:])
	copy(clues[8:12], v.Left[:])
	copy(clues[12:], v.Right[:])
	return clues
}

func (r Receipt) peakSightPayload() (string, error) {
	report := *r.PeakSight
	report.MAC = ""
	r.PeakSight = &report
	data, err := common.Marshal(r)
	return string(data), err
}

func (sv *Save) peakSightLedger() sectSealLedger[PeakSightAction, [16]int] {
	return sectSealLedger[PeakSightAction, [16]int]{
		save: sv, name: "peak_sight", state: sv.PeakSight, archive: &sv.PeakSightArchive,
		report:       func(r *Receipt) *PeakSightReport { return r.PeakSight },
		payload:      Receipt.peakSightPayload,
		validReceipt: func(r Receipt) bool { return r.peakSightView() != nil },
	}
}

func (r Receipt) peakSightView() *PeakSightView {
	report := r.PeakSight
	if report == nil || report.Solves <= 0 || (report.Solves == 1 && report.Previous != "") {
		return nil
	}
	a := report.Action
	if !a.Valid() || a.RequestID != r.Id || a.ExpectedDay != time.Unix(r.At, 0).UTC().Format(time.DateOnly) ||
		!peakSightSolved(a.Grid, report.Initial) {
		return nil
	}
	if report.Reward != (sectSealReward{Exp: peakSightExp}) || !report.Reward.matches(report.Events) {
		return nil
	}
	if sum, err := a.sum(); err != nil || sum != r.Sum {
		return nil
	}
	v := peakSightView(a.ExpectedDay, report.Initial)
	v.Done, v.Solves = true, report.Solves
	v.Reward = &PeakSightReward{Exp: peakSightExp}
	return v
}

func (sv *Save) CanPlayPeakSight() bool {
	return sv != nil && sv.Hero != nil && sv.Sect != nil
}

func (sv *Save) PeakSightViewForDay(userID int, now int64, gameDay string) *PeakSightView {
	return sv.peakSightViewForDay(userID, now, gameDay, loadDailySealKeys(peakSightPreviousKeys))
}

func (sv *Save) peakSightViewForDay(userID int, now int64, gameDay string, keys []string) *PeakSightView {
	if !sv.CanPlayPeakSight() {
		return nil
	}
	day, latest := sv.peakSightLedger().verifiedDay(userID, now, gameDay, keys)
	if day == "" {
		return nil
	}
	if sv.PeakSight != nil && sv.PeakSight.Day == day {
		return latest.peakSightView()
	}
	v := peakSightView(day, peakSightBoard(userID, day, keys[len(keys)-1]))
	if state := sv.PeakSight; state != nil {
		v.Solves = state.Solves
	}
	if latest != nil {
		v.History = latest.peakSightView()
	}
	preview := *sv.Hero
	preview.tick(sv.Sect, now)
	v.Full = !(preview.expCapacity() >= peakSightExp)
	return v
}

func (sv *Save) ApplyPeakSight(a PeakSightAction, userID int, now int64, gameDay string) (*PeakSightView, []Ev, error) {
	if userID <= 0 || !a.Valid() {
		return nil, nil, ErrAction
	}
	if !sv.CanPlayPeakSight() {
		return nil, nil, ErrUnavailable
	}
	keys := loadDailySealKeys(peakSightPreviousKeys)
	v := sv.peakSightViewForDay(userID, now, gameDay, keys)
	if v == nil {
		return nil, nil, ErrStaleState
	}
	sum, err := a.sum()
	if err != nil {
		return nil, nil, err
	}
	if r := sv.retainedReceipt(a.RequestID, now); r != nil {
		if r.PeakSight == nil || r.Sum != sum || a != r.PeakSight.Action {
			return nil, nil, ErrRequestReused
		}
		return r.peakSightView(), slices.Clone(r.PeakSight.Events), ErrReplayed
	}
	clues := v.clues()
	if a.ExpectedDay != v.Day || v.Done || !peakSightSolved(a.Grid, clues) {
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
	reward := sectSealReward{Exp: peakSightExp}
	events, err := sv.grantSectSealReward(reward, now, gameDay)
	if err != nil {
		return nil, nil, err
	}
	report := &PeakSightReport{
		Action: a, Initial: clues, Solves: v.Solves + 1,
		Reward: reward, Events: slices.Clone(events),
	}
	if v.History != nil {
		report.Previous = sv.PeakSight.Head
	}
	r := sv.Receipt(a.RequestID)
	r.PeakSight = report
	state, err := sv.peakSightLedger().signedState(r, v.Day, userID, keys[0])
	if err != nil {
		return nil, nil, err
	}
	sv.PeakSight = state
	settled := r.peakSightView()
	if settled == nil {
		return nil, nil, ErrStaleState
	}
	return settled, events, nil
}
