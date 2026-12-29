package wendao

import (
	"math"
	"strings"
	"time"
)

const (
	arrayStone    = 18
	ArrayMaxSteps = 12
)

type ArrayMilestone struct {
	At  int  `json:"at"`
	Lit bool `json:"lit"`
}

// 阵盘只下发初始五行，不保存解法。徽章随永久次数点亮，无需另行领取。
type ArrayTuningView struct {
	Day        string            `json:"day"`
	Nodes      [Elements]int     `json:"nodes"`
	Target     int               `json:"target"`
	Solved     bool              `json:"solved"`
	Solves     int               `json:"solves"`
	Milestones [4]ArrayMilestone `json:"milestones"`
	Stone      int               `json:"stone"`
	Full       bool              `json:"full,omitempty"`
}

func rotateArray(nodes *[Elements]int, index, delta int) {
	for offset := -1; offset <= 1; offset++ {
		i := (index + offset + Elements) % Elements
		nodes[i] = (nodes[i] + delta + Elements) % Elements
	}
}

func (h *Hero) ArrayTuningView(s *Sect, userID int, now int64) *ArrayTuningView {
	if h == nil || s == nil || userID <= 0 || now < 0 || s.Last > now || h.Last > now {
		return nil
	}
	today := time.Unix(now, 0).UTC().Truncate(24 * time.Hour)
	day := today.Format(time.DateOnly)
	if len(day) != len(time.DateOnly) || h.ArrayDay > day {
		return nil
	}
	// 只有旧档的空标记或有效的过去日期才能开放新一局。截断的日期不能按字典序当作昨日。
	if h.ArrayDay != "" && h.ArrayDay < day {
		if _, err := time.Parse(time.DateOnly, h.ArrayDay); err != nil {
			return nil
		}
	}
	// 独立随机流，查看和验算都不推进宗门随机数。
	rng := Rng{S: uint64(userID)}
	rng.S = rng.Next() ^ uint64(today.Unix()) ^ 0x6172726179 // array
	target := rng.Intn(Elements)
	goal := [Elements]int{target, target, target, target, target}
	nodes := goal
	var last int
	for range rng.Range(3, 5) {
		last = rng.Intn(Elements)
		rotateArray(&nodes, last, -1)
	}
	// 每次逆转让五行总和减 3，只有第 5 步可能回到目标。此时退回第 4 步。
	if nodes == goal {
		rotateArray(&nodes, last, 1)
	}
	v := &ArrayTuningView{
		Day: day, Nodes: nodes, Target: target, Solved: h.ArrayDay == day,
		Solves: max(0, h.ArraySolves), Stone: arrayStone,
	}
	v.Full = !v.Solved && stockGain(s.Res.Stone, arrayStone) < arrayStone
	for i, at := range [...]int{3, 7, 14, 30} {
		v.Milestones[i] = ArrayMilestone{At: at, Lit: v.Solves >= at}
	}
	return v
}

// 在切日和闭关前验算，失败时同一编号仍可重试。
func (sv *Save) checkArrayTuning(a HeroAction, now int64, day string) error {
	if a.UserID <= 0 || a.ExpectedDay == "" || strings.TrimSpace(a.RequestId) == "" ||
		len(a.RequestId) > RequestIdMaxLen || len(a.Steps) < 1 || len(a.Steps) > ArrayMaxSteps {
		return ErrAction
	}
	h := sv.Hero
	v := h.ArrayTuningView(sv.Sect, a.UserID, now)
	if v == nil || v.Day != a.ExpectedDay || v.Solved || h.Day > day || sv.dailyAheadOf(day) {
		return ErrStaleState
	}
	for _, index := range a.Steps {
		if index < 0 || index >= Elements {
			return ErrAction
		}
		rotateArray(&v.Nodes, index, 1)
	}
	for _, element := range v.Nodes {
		if element != v.Target {
			return ErrAction
		}
	}
	if v.Full {
		return ErrItemLimit
	}
	if h.Battle != nil || h.ArraySolves == math.MaxInt {
		return ErrUnavailable
	}
	return nil
}
