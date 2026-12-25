package wendao

import (
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const (
	beastHuntSide  = 4
	beastHuntSize  = beastHuntSide * beastHuntSide
	beastHuntTotal = 3
	beastHuntLimit = 5
)

// 首次嗅探才落盘。固定当天的私有种子，重启或换密钥也不会移动已开局的宝藏。
// 至多五条记录，通用收据被挤出后仍能按编号找回实收。
type BeastHuntState struct {
	Day    string           `json:"day"`
	Seed   uint64           `json:"seed"`
	Sniffs []beastHuntSniff `json:"sniffs"`
}

type beastHuntSniff struct {
	RequestId string `json:"request_id"`
	// 保留与通用收据相同的正文摘要，兼容未带摘要的旧记录。
	Sum        string `json:"sum,omitempty"`
	Settlement []Ev   `json:"settlement,omitempty"`
	BeastHuntCell
}

// 视图和事件只含已探格。提示按嗅探当时的未出土灵宝计算，之后不随挖掘更新。
type BeastHuntCell struct {
	Cell   int    `json:"cell"`
	Hint   string `json:"hint"`
	Herb   int    `json:"herb,omitempty"`
	Stone  int    `json:"stone,omitempty"`
	Bonus  bool   `json:"bonus,omitempty"`
	Capped bool   `json:"capped,omitempty"`
}

type BeastHuntView struct {
	Day       string          `json:"day"`
	Limit     int             `json:"limit"`
	Remaining int             `json:"remaining"`
	Total     int             `json:"total"`
	Found     int             `json:"found"`
	Cells     []BeastHuntCell `json:"cells"`
}

func (h *Hero) BeastHuntView(now int64) *BeastHuntView {
	if h == nil || now < 0 || now < h.Last {
		return nil
	}
	day := time.Unix(now, 0).UTC().Format(time.DateOnly)
	if len(day) != len(time.DateOnly) {
		return nil
	}
	v := &BeastHuntView{Day: day, Limit: beastHuntLimit, Remaining: beastHuntLimit, Total: beastHuntTotal, Cells: []BeastHuntCell{}}
	b := h.BeastHunt
	if b == nil {
		return v
	}
	if b.Day != day {
		if _, err := time.Parse(time.DateOnly, b.Day); err != nil || b.Day > day {
			return nil
		}
		return v
	}
	if len(b.Sniffs) > beastHuntLimit {
		return nil
	}
	var seen [beastHuntSize]bool
	for _, sniff := range b.Sniffs {
		if sniff.Cell < 0 || sniff.Cell >= beastHuntSize || seen[sniff.Cell] || v.Found == v.Total {
			return nil
		}
		seen[sniff.Cell] = true
		switch sniff.Hint {
		case "found":
			v.Found++
		case "hot", "warm", "cool":
		default:
			return nil
		}
		if sniff.Bonus != (v.Found == v.Total) {
			return nil
		}
		v.Cells = append(v.Cells, sniff.BeastHuntCell)
	}
	v.Remaining -= len(v.Cells)
	if v.Found == v.Total {
		v.Remaining = 0
	}
	return v
}

func (b *BeastHuntState) receipt(requestId string) *beastHuntSniff {
	if b == nil {
		return nil
	}
	for i := range b.Sniffs {
		if b.Sniffs[i].RequestId == requestId {
			return &b.Sniffs[i]
		}
	}
	return nil
}

// Replay 还原当时的完整收据，包括同次闭关突破或灵兽孵化。只返回已公开的事件。
func (b *BeastHuntState) Replay(requestId string) []Ev {
	sniff := b.receipt(requestId)
	if sniff == nil {
		return nil
	}
	cell := sniff.BeastHuntCell
	return append(slices.Clone(sniff.Settlement), Ev{K: "beast_sniff", BeastSniff: &cell})
}

// 在切日、闭关和孵化前拒绝无效请求。UTC 盘面与本地功课日期分别检查回拨。
func (sv *Save) checkBeastSniff(a HeroAction, now int64, day string) error {
	if a.UserID <= 0 || a.Cell == nil || *a.Cell < 0 || *a.Cell >= beastHuntSize ||
		a.ExpectedDay == "" || strings.TrimSpace(a.RequestId) == "" || len(a.RequestId) > RequestIdMaxLen {
		return ErrAction
	}
	h := sv.Hero
	v := h.BeastHuntView(now)
	if v == nil || v.Day != a.ExpectedDay || sv.ActivityClockAhead(now) || h.Day > day || sv.dailyAheadOf(day) {
		return ErrStaleState
	}
	if prev := h.BeastHunt.receipt(a.RequestId); prev != nil {
		if h.BeastHunt.Day != a.ExpectedDay || prev.Cell != *a.Cell {
			return ErrRequestReused
		}
		// 通用窗口已淘汰这次操作时，Admit 已暂存本次请求的摘要。
		if r := sv.Receipt(a.RequestId); r != nil && prev.Sum != "" && prev.Sum != r.Sum {
			return ErrRequestReused
		}
		return ErrReplayed
	}
	if h.Battle != nil || v.Remaining == 0 {
		return ErrUnavailable
	}
	for _, c := range v.Cells {
		if c.Cell == *a.Cell {
			return ErrUnavailable
		}
	}
	return nil
}

// 只在结算时无放回抽取，独立于宗门和斗法的随机序列。
func beastHuntTreasures(seed uint64) [beastHuntTotal]int {
	rng := Rng{S: seed}
	var cells [beastHuntSize]int
	for i := range cells {
		cells[i] = i
	}
	for i := range beastHuntTotal {
		j := i + rng.Intn(len(cells)-i)
		cells[i], cells[j] = cells[j], cells[i]
	}
	return [beastHuntTotal]int(cells[:beastHuntTotal])
}

func (sv *Save) sniffBeastHunt(a HeroAction, settlement []Ev) []Ev {
	h, s := sv.Hero, sv.Sect
	b := h.BeastHunt
	if b == nil || b.Day != a.ExpectedDay {
		digest := common.GenerateHMAC("wendao.beast_hunt/" + strconv.Itoa(a.UserID) + "/" + a.ExpectedDay)
		seed, _ := strconv.ParseUint(digest[:16], 16, 64)
		b = &BeastHuntState{Day: a.ExpectedDay, Seed: seed}
		h.BeastHunt = b
	}
	var dug [beastHuntSize]bool
	found := 0
	for _, sniff := range b.Sniffs {
		if sniff.Hint == "found" {
			dug[sniff.Cell] = true
			found++
		}
	}
	cell := *a.Cell
	nearest := 2 * beastHuntSide
	for _, target := range beastHuntTreasures(b.Seed) {
		if dug[target] {
			continue
		}
		dx := cell%beastHuntSide - target%beastHuntSide
		dy := cell/beastHuntSide - target/beastHuntSide
		nearest = min(nearest, max(dx, -dx)+max(dy, -dy))
	}
	result := BeastHuntCell{Cell: cell}
	switch nearest {
	case 0:
		result.Hint = "found"
		result.Bonus = found+1 == beastHuntTotal
		gift := Cost{Herb: 10}
		if result.Bonus {
			gift.Stone = 20
		}
		gain := gift.cappedByStock(s.Res)
		s.Res.Herb += gain.Herb
		s.Res.Stone += gain.Stone
		result.Herb, result.Stone, result.Capped = gain.Herb, gain.Stone, gain != gift
	case 1:
		result.Hint = "hot"
	case 2:
		result.Hint = "warm"
	default:
		result.Hint = "cool"
	}
	sniff := beastHuntSniff{RequestId: a.RequestId, Settlement: slices.Clone(settlement), BeastHuntCell: result}
	if r := sv.Receipt(a.RequestId); r != nil {
		sniff.Sum = r.Sum
	}
	b.Sniffs = append(b.Sniffs, sniff)
	return []Ev{{K: "beast_sniff", BeastSniff: &result}}
}
