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
	"math"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

// ElementPicks 是灵脉采集与灵兽演阵共用的三个有序选择。用切片保留原始长度，避免截掉多余项。
type ElementPicks []int

func (p *ElementPicks) UnmarshalJSON(data []byte) error {
	indices, err := decodeElementSequence(data, 3)
	if err != nil {
		return err
	}
	*p = indices
	return nil
}

func decodeElementSequence(data []byte, size int) ([]int, error) {
	// 不能把 null 当成第零个节点，尤其不能误中已结算的收据。
	var picks []*int
	if err := common.Unmarshal(data, &picks); err != nil || len(picks) != size {
		return nil, ErrAction
	}
	indices := make([]int, size)
	for i, pick := range picks {
		if pick == nil {
			return nil, ErrAction
		}
		indices[i] = *pick
	}
	if !validElementSequence(indices, size) {
		return nil, ErrAction
	}
	return indices, nil
}

func (p ElementPicks) valid() bool {
	return validElementSequence(p, 3)
}

func validElementSequence(p []int, size int) bool {
	if len(p) != size {
		return false
	}
	var seen [Elements]bool
	for _, i := range p {
		if i < 0 || i >= Elements || seen[i] {
			return false
		}
		seen[i] = true
	}
	return true
}

func (a *HeroAction) validElementRequest() bool {
	return a.UserID > 0 && a.ExpectedDay != "" && strings.TrimSpace(a.RequestId) != "" &&
		len(a.RequestId) <= RequestIdMaxLen && a.Picks.valid()
}

// 五行盘都用 UTC 日期，不能让回拨的时钟或截断的领取日期开放新盘。
func (sv *Save) elementBoardDay(userID int, now int64, lastDay string) string {
	if userID <= 0 || now < 0 || sv.Sect == nil || sv.ActivityClockAhead(now) || sv.Sect.Created > now {
		return ""
	}
	// 有些操作只记收据，不推进 Seen、Hero.Last 或 Sect.Last。回拨时不能补领旧盘或重放过期奖励。
	for _, list := range append(sv.dailyReceiptArchives(), &sv.Receipts) {
		for i := range *list {
			if (*list)[i].At > now {
				return ""
			}
		}
	}
	day := time.Unix(now, 0).UTC().Format(time.DateOnly)
	if len(day) != len(time.DateOnly) || lastDay > day {
		return ""
	}
	if lastDay != "" && lastDay != day {
		if _, err := time.Parse(time.DateOnly, lastDay); err != nil {
			return ""
		}
	}
	return day
}

// 五行盘的每档都产出四项资源。任一项能入账即可结算，避免前端大整数丢失精度。
func (sv *Save) elementRewardsFull() bool {
	res := sv.Sect.Res
	return res.Stone == math.MaxInt && res.Herb == math.MaxInt &&
		res.Ore == math.MaxInt && sv.Hero.Essence == math.MaxInt
}
