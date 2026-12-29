package wendao

import (
	_ "embed"
	"maps"
	"time"

	"github.com/QuantumNous/new-api/common"
)

type daoRiddle struct {
	key     string
	correct int
}

// 选项从 0 起算。题序同时决定每日轮换和旧答卷的解读，不能按语言重排。
var daoRiddles = [...]daoRiddle{
	{"q01", 1}, {"q02", 0}, {"q03", 2}, {"q04", 1}, {"q05", 2}, {"q06", 0},
	{"q07", 0}, {"q08", 2}, {"q09", 1}, {"q10", 2}, {"q11", 0}, {"q12", 1},
	{"q13", 2}, {"q14", 0}, {"q15", 1}, {"q16", 2}, {"q17", 1}, {"q18", 0},
	{"q19", 2}, {"q20", 0}, {"q21", 1}, {"q22", 0}, {"q23", 2}, {"q24", 1},
}

// 注疏从七份词表提取。Vite 从公开语言包移除这些键，只有已答的当日视图携带原文。
//
//go:generate bun run ../../web/classic/scripts/dao-riddle.mjs
//go:embed dao_riddle_notes.json
var daoRiddleNotesJSON []byte

var daoRiddleNotes map[string]map[string]string

func init() {
	if err := common.Unmarshal(daoRiddleNotesJSON, &daoRiddleNotes); err != nil {
		panic(err)
	}
}

// DaoRiddleRecord 只留最近一签和实际入库的礼物，不保存题库、答案或注疏。
type DaoRiddleRecord struct {
	Day    string        `json:"day"`
	Choice int           `json:"choice,omitempty"`
	Streak int           `json:"streak,omitempty"`
	Gain   DaoRiddleGain `json:"gain"`
}

type DaoRiddleGain struct {
	Stone int `json:"stone,omitempty"`
	Qi    int `json:"qi,omitempty"` // 聚气丹
}

type DaoRiddleView struct {
	Day           string            `json:"day"`
	Key           string            `json:"key"`
	Streak        int               `json:"streak"`
	Answered      bool              `json:"answered"`
	Choice        *int              `json:"choice,omitempty"`
	CorrectChoice *int              `json:"correct_choice,omitempty"`
	Explanation   map[string]string `json:"explanation,omitempty"`
	Gain          *DaoRiddleGain    `json:"gain,omitempty"`
}

func daoRiddleForDay(today time.Time) daoRiddle {
	const n = int64(len(daoRiddles))
	days := today.Truncate(24*time.Hour).Unix() / 86400
	return daoRiddles[(days%n+n)%n]
}

// 只有昨日答对才能续胜。漏答时立即显示为零，不必在读档时写回。
func (s *Sect) daoRiddleStreak(today time.Time) int {
	last := s.DaoRiddle
	if last == nil || last.Day != today.AddDate(0, 0, -1).Format(time.DateOnly) {
		return 0
	}
	return max(0, last.Streak)
}

func (s *Sect) DaoRiddleView(now int64) *DaoRiddleView {
	if !s.IsFounded() {
		return nil
	}
	today := time.Unix(now, 0).UTC()
	q := daoRiddleForDay(today)
	v := &DaoRiddleView{Day: today.Format(time.DateOnly), Key: q.key}
	last := s.DaoRiddle
	if last != nil && last.Day == v.Day {
		if last.Choice < 0 || last.Choice > 2 {
			return v
		}
		snapshot := *last
		last = &snapshot
		v.Streak, v.Answered = max(last.Streak, 0), true
		v.Choice, v.CorrectChoice = &last.Choice, &q.correct
		v.Explanation, v.Gain = maps.Clone(daoRiddleNotes[q.key]), &last.Gain
	} else {
		v.Streak = s.daoRiddleStreak(today)
	}
	return v
}

func (s *Sect) answerDaoRiddle(a Action, now int64) ([]Ev, error) {
	if a.Choice < 0 || a.Choice > 2 {
		return nil, ErrAction
	}
	if !s.IsFounded() {
		return nil, ErrUnavailable
	}
	today := time.Unix(now, 0).UTC()
	day := today.Format(time.DateOnly)
	if now < s.Last || a.ExpectedDay != day || (s.DaoRiddle != nil && s.DaoRiddle.Day >= day) {
		return nil, ErrStaleState
	}

	// 先校验再结算。丹房满时照常作答，避免用容量错误试探正确选项。
	if !s.canTick(now) {
		return nil, ErrUnavailable
	}
	evs := s.Tick(now)
	record := &DaoRiddleRecord{Day: day, Choice: a.Choice}
	stone := 8
	if a.Choice == daoRiddleForDay(today).correct {
		record.Streak = s.daoRiddleStreak(today)
		record.Streak += stockGain(record.Streak, 1)
		stone = 30
		switch record.Streak {
		case 3:
			stone += 15
		case 7:
			stone += 35
		}
		if s.Pills == nil {
			s.Pills = map[string]int{}
		}
		if s.Pills[PillQi] >= 0 && s.Pills[PillQi] < MaxItemStack {
			s.Pills[PillQi]++
			record.Gain.Qi = 1
			evs = append(evs, Ev{K: "pill", S: PillQi, N: 1})
		}
	}
	record.Gain.Stone = stockGain(s.Res.Stone, stone)
	s.DaoRiddle = record
	return append(evs, s.gain(Cost{Stone: record.Gain.Stone})...), nil
}
