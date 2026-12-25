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
	// 不能把 null 当成第零个节点，尤其不能误中已结算的收据。
	var picks []*int
	if err := common.Unmarshal(data, &picks); err != nil || len(picks) != 3 {
		return ErrAction
	}
	indices := make(ElementPicks, 3)
	for i, pick := range picks {
		if pick == nil {
			return ErrAction
		}
		indices[i] = *pick
	}
	if !indices.valid() {
		return ErrAction
	}
	*p = indices
	return nil
}

func (p ElementPicks) valid() bool {
	if len(p) != 3 {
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

// 两种五行盘都用 UTC 日期，不能让回拨的时钟或截断的领取日期开放新盘。
func (sv *Save) elementBoardDay(userID int, now int64, lastDay string) string {
	if userID <= 0 || now < 0 || sv.Sect == nil || sv.ActivityClockAhead(now) || sv.Sect.Created > now {
		return ""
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

// 两种五行盘的每档都产出四项资源。任一项能入账即可结算，避免前端大整数丢失精度。
func (sv *Save) elementRewardsFull() bool {
	res := sv.Sect.Res
	return res.Stone == math.MaxInt && res.Herb == math.MaxInt &&
		res.Ore == math.MaxInt && sv.Hero.Essence == math.MaxInt
}
