package wendao

import (
	_ "embed"
	"maps"
	"time"

	"github.com/QuantumNous/new-api/common"
)

// 题号和应手顺序与七语题面一一对应。只在服务端保留最优应手与拆招评注。
type duelInsightQuestion struct {
	key     string
	correct int
}

var duelInsights = [...]duelInsightQuestion{
	{"q01", 1}, {"q02", 2}, {"q03", 0}, {"q04", 2}, {"q05", 1}, {"q06", 0},
	{"q07", 2}, {"q08", 0}, {"q09", 1}, {"q10", 1}, {"q11", 0}, {"q12", 2},
}

//go:embed duel_insight_notes.json
var duelInsightNotesJSON []byte

var duelInsightNotes map[string]map[string]string

func init() {
	if err := common.Unmarshal(duelInsightNotesJSON, &duelInsightNotes); err != nil {
		panic(err)
	}
}

// DuelInsightState 只保留最后一局与累计胜场。日期存在时，省略的选择即第零招。
type DuelInsightState struct {
	Day    string `json:"day,omitempty"`
	Chosen int    `json:"chosen,omitempty"`
	Won    bool   `json:"won,omitempty"`
	Wins   int    `json:"wins,omitempty"`
}

type DuelInsightView struct {
	Day           string            `json:"day"`
	Key           string            `json:"key"`
	Answered      bool              `json:"answered"`
	Wins          int               `json:"wins"`
	Chosen        *int              `json:"chosen,omitempty"`
	Correct       *int              `json:"correct,omitempty"`
	CommentaryKey string            `json:"commentary_key,omitempty"`
	Commentary    map[string]string `json:"commentary,omitempty"`
}

// 作答会结算修为，必须在切日和扣除次数前拒绝未初始化或损坏的主角。
func (h *Hero) duelInsightForDay(userID int, now int64) (string, duelInsightQuestion) {
	if !h.validCultivation() {
		return "", duelInsightQuestion{}
	}
	return h.duelInsightQuestionAt(userID, now)
}

// 创角前也能按用户和 UTC 日预览题号。读题、判题都不消耗宗门随机数。
func (h *Hero) duelInsightQuestionAt(userID int, now int64) (string, duelInsightQuestion) {
	today := time.Unix(now, 0).UTC().Truncate(24 * time.Hour)
	day := today.Format(time.DateOnly)
	if h == nil || userID <= 0 || h.Last > now || (h.DuelInsight != nil && h.DuelInsight.Day > day) {
		return "", duelInsightQuestion{}
	}
	days := today.Unix() / 86400
	const n = len(duelInsights)
	index := mod(int(days%int64(n))+userID%n, n)
	return day, duelInsights[index]
}

func (h *Hero) DuelInsightView(userID int, now int64) *DuelInsightView {
	day, q := h.duelInsightQuestionAt(userID, now)
	if day == "" {
		return nil
	}
	v := &DuelInsightView{Day: day, Key: q.key}
	last := h.DuelInsight
	if last == nil {
		return v
	}
	v.Wins = max(last.Wins, 0)
	if last.Day != day {
		return v
	}
	// 损坏或与题号不符的答卷不能触发揭晓，也不能抹掉当天的作答记录。
	if !h.validCultivation() || last.Chosen < 0 || last.Chosen > 2 || last.Won != (last.Chosen == q.correct) {
		return nil
	}
	v.Answered = true
	choice := last.Chosen
	v.Chosen, v.Correct = &choice, &q.correct
	v.CommentaryKey = "wendao.duelInsight." + q.key + ".note"
	v.Commentary = maps.Clone(duelInsightNotes[v.CommentaryKey])
	return v
}

func (h *Hero) answerDuelInsight(s *Sect, day string, q duelInsightQuestion, choice int) []Ev {
	record := &DuelInsightState{Day: day, Chosen: choice, Won: choice == q.correct}
	if h.DuelInsight != nil {
		record.Wins = max(h.DuelInsight.Wins, 0)
	}
	h.DuelInsight = record
	if !record.Won {
		return s.gain(Cost{Stone: stockGain(s.Res.Stone, 8)})
	}

	record.Wins += stockGain(record.Wins, 1)
	evs := s.gain(Cost{Stone: stockGain(s.Res.Stone, 30)})
	exp := 30.0
	if h.Layer == MaxLayer {
		exp = min(exp, ExpNeed(h.Realm, h.Layer)-h.Exp)
	}
	if exp <= 0 {
		return evs
	}
	// 闭关可能留下小数。按实际缺口补足瓶颈，整数事件只报告完整入账的点数。
	if n := int(exp); n > 0 {
		evs = append(evs, Ev{K: "hero_exp", N: n})
	}
	return append(evs, h.addExp(exp)...)
}
