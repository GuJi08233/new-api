package wendao

import "time"

const heartMirrorSteps = 3

// HeartMirrorState 首次抉择才落盘。三次抉择本身就是领礼标记，实收不随之后的境界或库存改变。
type HeartMirrorState struct {
	Day     string           `json:"day"`
	Choices []int            `json:"choices"`
	Gift    *HeartMirrorGift `json:"gift,omitempty"`
}

type HeartMirrorGift struct {
	Tier  string  `json:"tier"`
	Exp   float64 `json:"exp"`
	Stone int     `json:"stone"`
}

type HeartMirrorResult struct {
	Scene   string `json:"scene"`
	Choice  string `json:"choice"`
	Points  int    `json:"points"`
	Comment string `json:"comment"`
}

// HeartMirrorView 仅展示当前境象和已做出的抉择。评语由客户端按键翻译。
type HeartMirrorView struct {
	Day     string              `json:"day"`
	Step    int                 `json:"step"`
	Score   int                 `json:"score"`
	Scene   string              `json:"scene,omitempty"`
	Results []HeartMirrorResult `json:"results,omitempty"`
	Gift    *HeartMirrorGift    `json:"gift,omitempty"`
}

// 境象顺序与契合度决定当日旧答卷的解读。契合度只在服务端判分，不进入洞府规则或待选视图。
func heartMirrorResult(scene string, choice int) HeartMirrorResult {
	result := HeartMirrorResult{Scene: scene, Choice: "clear", Points: 1, Comment: scene + ".ripple"}
	if choice == 1 {
		result.Choice = "temper"
	}
	affinity := "clear"
	switch scene {
	case "wrath", "pride", "doubt":
		affinity = "temper"
	}
	if result.Choice == affinity {
		result.Points, result.Comment = 2, scene+".still"
	}
	return result
}

// HeartMirrorView 用玩家编号与 UTC 零时生成独立的无放回抽样，不消耗宗门随机数，不按本地记账日切换。
func (h *Hero) HeartMirrorView(userID int, now int64) *HeartMirrorView {
	today := time.Unix(now, 0).UTC().Truncate(24 * time.Hour)
	// 其他操作可能已经结算到下一 UTC 日，而心魔镜还停在昨日第二境。
	// 本地记账日未变时，也不能让时钟落后的节点再完成昨日试炼。
	if h == nil || userID <= 0 || h.Last > now || !h.validCultivation() {
		return nil
	}
	v := &HeartMirrorView{Day: today.Format(time.DateOnly)}
	var choices []int
	if state := h.HeartMirror; state != nil && state.Day == v.Day {
		choices = state.Choices
		if state.Gift != nil {
			gift := *state.Gift
			v.Gift = &gift
		}
	} else if state != nil && state.Day > v.Day {
		return nil
	}
	v.Step = len(choices)
	if v.Step > heartMirrorSteps || (v.Step == heartMirrorSteps) != (v.Gift != nil) {
		return nil
	}
	scenes := [...]string{"greed", "wrath", "delusion", "pride", "doubt", "illusion"}
	rng := Rng{S: uint64(userID)}
	rng.S = rng.Next() ^ uint64(today.Unix())
	for i := range heartMirrorSteps {
		j := i + rng.Intn(len(scenes)-i)
		scenes[i], scenes[j] = scenes[j], scenes[i]
		if i == v.Step {
			v.Scene = scenes[i]
			break
		}
		choice := choices[i]
		if choice < 0 || choice > 1 {
			return nil
		}
		result := heartMirrorResult(scenes[i], choice)
		v.Results = append(v.Results, result)
		v.Score += result.Points
	}
	return v
}

// 已在闭关结算前核对日期与步序。第三境和实收回执随同一份存档提交，没有独立领礼入口。
func (h *Hero) chooseHeartMirror(s *Sect, v *HeartMirrorView, choice int) []Ev {
	if v.Step == 0 {
		h.HeartMirror = &HeartMirrorState{Day: v.Day}
	}
	state := h.HeartMirror
	state.Choices = append(state.Choices, choice)
	result := heartMirrorResult(v.Scene, choice)
	score := v.Score + result.Points
	ev := Ev{K: "heart_mirror", S: result.Comment, N: result.Points, V: score}
	if len(state.Choices) < heartMirrorSteps {
		return []Ev{ev}
	}
	gift, evs := h.heartMirrorGift(s, score)
	state.Gift = gift
	ev.Exp, ev.Stone = gift.Exp, gift.Stone
	return append(evs, ev)
}
